import { clusterFromPincode, hashPassword, validatePassword, validateUsername } from "./auth";
import type { Store } from "./db/store";
import { PublicError } from "./errors";
import { haversineKm } from "./cluster";
import { GuardrailError } from "./guardrails";
import { isLimited, recordHit } from "./rate-limit";
import { fareFor, tripStatus, vehicleOf, type TripStage } from "./transport";
import type { AppUser, FareBreakdown, Porter, Shop, TransportBooking, VehicleType } from "./types";
import { normalizeUpi } from "./upi";
import { uid } from "./util";

// Porters: delivery drivers with their own login. A shop near them can book them for a market
// deal and pays the delivery fee straight to the porter's UPI ID (lib/payments.ts).

export const PORTER_VEHICLES: readonly VehicleType[] = ["two_wheeler", "three_wheeler", "tata_ace", "pickup_8ft", "truck_14ft"];

export interface PorterSignup {
  username: string;
  password: string;
  name: string;
  phone: string;
  vehicle: VehicleType;
  vehicle_number: string;
  pincode: string;
  lat?: number | null;
  lng?: number | null;
  service_radius_km?: number;
  upi?: string;
  /** The privacy notice version agreed to (set by the sign-up route once consent is given). */
  privacy_notice_version?: string;
}

const bad = (message: string) => new PublicError(message, 400);

/** "98450 12345", "+91-9845012345" → "+919845012345". Indian mobiles only. */
function normalizePhone(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, "").replace(/^\+?91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

/**
 * New porter and their login. The porter stays inactive (not bookable) until the login is
 * saved, so a failed sign-up never leaves a bookable porter nobody can log in as.
 */
export async function registerPorter(store: Store, input: PorterSignup, now: Date = new Date()): Promise<{ porter: Porter; user: AppUser }> {
  const username = input.username.trim().toLowerCase();
  const wrong = validateUsername(username) ?? validatePassword(input.password);
  if (wrong) throw bad(wrong);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) throw bad("Enter your name");
  const phone = normalizePhone(input.phone);
  if (!phone) throw bad("Enter a 10-digit mobile number");
  if (!PORTER_VEHICLES.includes(input.vehicle)) throw bad("Pick your vehicle type");
  const vehicle_number = input.vehicle_number.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(vehicle_number)) throw bad("Enter the vehicle number as on the number plate, like KA01AB1234");
  const pincode = input.pincode.trim();
  if (!/^[1-9]\d{5}$/.test(pincode)) throw bad("Enter a 6-digit PIN code");
  const radius = input.service_radius_km ?? 5;
  if (!Number.isFinite(radius) || radius <= 0 || radius > 50) throw bad("Pick a travel distance for jobs, up to 50 km");
  const lat = input.lat ?? null;
  const lng = input.lng ?? null;
  if ((lat !== null && (lat < -90 || lat > 90)) || (lng !== null && (lng < -180 || lng > 180)) || (lat === null) !== (lng === null)) throw bad("Couldn't read your location. Try again, or skip it.");
  let upi_id: string | null = null;
  if (input.upi?.trim()) {
    upi_id = normalizeUpi(input.upi);
    if (!upi_id) throw bad("That doesn't look like a UPI ID. It should look like name@bank.");
  }
  if (await store.findUserByUsername(username)) throw new PublicError("That username is taken", 409);

  const at = now.toISOString();
  const porter: Porter = {
    id: uid("por"),
    name,
    phone,
    vehicle: input.vehicle,
    vehicle_number,
    pincode,
    cluster_id: clusterFromPincode(pincode),
    lat,
    lng,
    service_radius_km: radius,
    upi_id,
    upi_updated_at: upi_id ? at : null,
    active: false,
    created_at: at,
    ...(input.privacy_notice_version ? { privacy_notice_version: input.privacy_notice_version, privacy_consent_at: at } : {}),
  };
  await store.createPorter(porter);
  const user: AppUser = { id: uid("usr"), username, password_hash: await hashPassword(input.password), shop_id: null, porter_id: porter.id, created_at: at };
  try {
    await store.createUser(user);
  } catch (e) {
    if (/duplicate|unique/i.test(String(e))) throw new PublicError("That username is taken", 409);
    throw e;
  }
  await store.updatePorter(porter.id, { active: true });
  return { porter: { ...porter, active: true }, user };
}

/** A porter a shop can book for a deal: enough to choose, but no phone, vehicle number or UPI ID until booked. */
export interface PorterOption {
  porter_id: string;
  name: string;
  vehicle: VehicleType;
  fare: FareBreakdown;
  /** From the porter's base to the pickup, when both have a location. */
  km_to_pickup: number | null;
}

/**
 * Registered porters who could carry this load from `seller`: active, with a vehicle big enough,
 * and serving the seller's area (within their radius of it, or in its PIN code when either side
 * has no location). Priced with the same fares as the vehicle list.
 */
export async function porterOptions(store: Store, seller: Shop, weightKg: number, distanceKm: number): Promise<PorterOption[]> {
  const out: PorterOption[] = [];
  for (const p of await store.listPorters()) {
    if (!p.active) continue;
    const v = vehicleOf(p.vehicle);
    if (!v || v.max_kg < weightKg) continue;
    const located = p.lat !== null && p.lng !== null && typeof seller.lat === "number" && typeof seller.lng === "number";
    const km = located ? haversineKm({ lat: p.lat!, lng: p.lng! }, { lat: seller.lat!, lng: seller.lng! }) : null;
    const serves = km !== null ? km <= Number(p.service_radius_km) : p.pincode === seller.pincode || p.cluster_id === seller.cluster_id;
    if (!serves) continue;
    out.push({ porter_id: p.id, name: p.name, vehicle: p.vehicle, fare: fareFor(v, distanceKm, false), km_to_pickup: km === null ? null : Math.round(km * 10) / 10 });
  }
  return out.sort((a, b) => (a.km_to_pickup ?? 99) - (b.km_to_pickup ?? 99) || a.fare.total - b.fare.total);
}

export interface PorterJob {
  deal_id: string;
  booking_id: string;
  what: string;
  pickup: { name: string; address: string; lat: number | null; lng: number | null };
  drop: { name: string; address: string; lat: number | null; lng: number | null };
  fare: number;
  vehicle: VehicleType;
  booked_at: string;
  status: TransportBooking["status"];
  stage: TripStage;
}

/** The deals this porter is booked on (current booking only), newest first. */
export async function porterJobs(store: Store, porterId: string): Promise<PorterJob[]> {
  const dealIds = [...new Set((await store.listPayments({ payee: { kind: "porter", id: porterId } })).map((p) => p.deal_id))];
  const jobs: PorterJob[] = [];
  for (const id of dealIds) {
    const deal = await store.getDeal(id);
    const b = deal?.transport;
    if (!deal || !b || b.porter_id !== porterId) continue;
    const [seller, buyer] = await Promise.all([store.getShop(deal.seller_shop_id), store.getShop(deal.buyer_shop_id)]);
    const place = (s: Shop | null) => ({ name: s?.name ?? "—", address: [s?.locality, s?.pincode].filter(Boolean).join(", "), lat: s?.lat ?? null, lng: s?.lng ?? null });
    jobs.push({ deal_id: deal.id, booking_id: b.id, what: `${deal.qty} × ${deal.name}`, pickup: place(seller), drop: place(buyer), fare: b.fare.total, vehicle: b.vehicle, booked_at: b.booked_at, status: b.status, stage: tripStatus(b).stage });
  }
  return jobs.sort((a, b) => b.booked_at.localeCompare(a.booked_at));
}

/**
 * The booked porter moves their own job on: "picked_up" needs the pickup OTP the seller has
 * (so a porter can't claim a pickup they didn't make), "delivered" comes after it.
 */
export async function porterProgress(store: Store, porterId: string, dealId: string, step: "picked_up" | "delivered", now: Date = new Date(), otp?: string): Promise<TransportBooking> {
  const deal = await store.getDeal(dealId);
  const b = deal?.transport;
  if (!deal || !b || b.provider !== "direct" || b.porter_id !== porterId) throw new GuardrailError("Job not found", "not_allowed");
  if (b.status === "cancelled") throw new GuardrailError("This job was cancelled", "bad_transition");
  let next: TransportBooking;
  if (step === "picked_up") {
    if (b.picked_up_at) throw new GuardrailError("Already marked picked up", "bad_transition");
    const key = `pickup-otp:${porterId}:${dealId}`;
    if (isLimited(key, 5, 15 * 60_000)) throw new GuardrailError("Too many wrong OTPs. Ask the seller for the OTP and try again in 15 minutes.", "not_allowed");
    if ((otp ?? "").trim() !== b.pickup_otp) {
      recordHit(key);
      throw new GuardrailError("That OTP isn't right. Ask the seller for the pickup OTP.", "not_allowed");
    }
    next = { ...b, picked_up_at: now.toISOString() };
  } else {
    if (!b.picked_up_at) throw new GuardrailError("Mark it picked up first", "bad_transition");
    if (b.delivered_at) throw new GuardrailError("Already marked delivered", "bad_transition");
    next = { ...b, delivered_at: now.toISOString() };
  }
  if (!(await store.setDealTransport(deal.id, next, b.id))) throw new GuardrailError("This job just changed. Reload and try again.", "bad_transition");
  return next;
}
