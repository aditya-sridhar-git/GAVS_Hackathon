import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { decideDeal, publishListing, requestDeal } from "@/lib/marketplace";
import { porterJobs, porterProgress, registerPorter } from "@/lib/porters";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import { claimPayment } from "@/lib/payments";
import { bookTransport, cancelTransport, porterDecline, tripStatus } from "@/lib/transport";
import type { MarketDeal, Porter, TransportBooking } from "@/lib/types";

const NOW = new Date("2026-11-18T06:00:00Z");
const HOURS_LATER = new Date(NOW.getTime() + 5 * 3600_000);
const SELLER = "shop-sharma";
const BUYER = "shop-lakshmi";
const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;

let store: MemoryStore;
let deal: MarketDeal;
let porter: Porter;
let other: Porter;
let booking: TransportBooking;

const signup = (username: string) => ({ username, password: "long enough pw", name: `Porter ${username}`, phone: "9845012345", vehicle: "three_wheeler" as const, vehicle_number: "KA01AB1234", pincode: "560095", lat: 12.9352, lng: 77.6245, service_radius_km: 5, upi: `${username}@demoupi` });

beforeEach(async () => {
  store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  // Real porters can only be booked by real (signed-up) shops.
  for (const id of ["shop-sharma", "shop-lakshmi"]) await store.updateShop(id, { is_demo: false });
  const seller = (await buildSnapshot(store, SELLER, NOW))!;
  const buyer = (await buildSnapshot(store, BUYER, NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    return r.stats.stock >= 6 && (b ? b.stats.velocity * 20 - b.stats.stock : 0) >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  const listing = await publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
  deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
  await decideDeal(store, SELLER, deal.id, "accept", NOW);
  porter = (await registerPorter(store, signup("ravi"), NOW)).porter;
  other = (await registerPorter(store, signup("suresh"), NOW)).porter;
  booking = await bookTransport(store, BUYER, deal.id, { vehicle: "three_wheeler", loading_help: false, porter_id: porter.id }, NOW, undefined, noRoute);
});

describe("a porter's jobs", () => {
  it("lists the deals booked with them, with pickup, drop and fare; not other porters' jobs", async () => {
    const jobs = await porterJobs(store, porter.id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ deal_id: deal.id, pickup: { name: "Sharma General Store" }, drop: { name: "Sri Lakshmi Kirana" }, fare: booking.fare.total, stage: "assigned" });
    expect(await porterJobs(store, other.id)).toHaveLength(0);
  });
});

describe("trip progress for a registered porter", () => {
  it("doesn't move on by itself: only the porter's updates move it", async () => {
    expect(tripStatus(booking, HOURS_LATER).stage).toBe("assigned");
  });

  it("needs the seller's pickup OTP to mark picked up, then can be delivered", async () => {
    await expect(porterProgress(store, porter.id, deal.id, "picked_up", NOW, "0000")).rejects.toThrow(/OTP/);
    await expect(porterProgress(store, porter.id, deal.id, "delivered", NOW)).rejects.toThrow(/picked up/);
    const picked = await porterProgress(store, porter.id, deal.id, "picked_up", NOW, booking.pickup_otp);
    expect(tripStatus(picked, NOW).stage).toBe("in_transit");
    const done = await porterProgress(store, porter.id, deal.id, "delivered", HOURS_LATER);
    expect(tripStatus(done, HOURS_LATER).stage).toBe("delivered");
    expect((await store.getDeal(deal.id))!.transport).toMatchObject({ picked_up_at: NOW.toISOString(), delivered_at: HOURS_LATER.toISOString() });
  });

  it("can only be updated by the booked porter, and not after a cancellation", async () => {
    await expect(porterProgress(store, other.id, deal.id, "picked_up", NOW, booking.pickup_otp)).rejects.toMatchObject({ code: "not_allowed" });
    await store.setDealTransport(deal.id, { ...booking, status: "cancelled", cancelled_at: NOW.toISOString() }, booking.id);
    await expect(porterProgress(store, porter.id, deal.id, "picked_up", NOW, booking.pickup_otp)).rejects.toThrow(/cancelled/);
  });
});

describe("calling off a porter booking", () => {
  const deliveryPayment = async () => (await store.listPayments({ dealId: deal.id })).find((p) => p.kind === "delivery")!;
  const orderTotal = async () => (await store.getOrder((await store.getDeal(deal.id))!.order_id!))!.total;
  const spy = { name: "mock-porter" as const, book: async () => { throw new Error("not used"); }, cancel: vi.fn(async () => {}) };

  it("by the shop cancels the unpaid delivery fee and takes the fare off the order", async () => {
    const total = await orderTotal();
    await cancelTransport(store, BUYER, deal.id, NOW, spy);
    expect((await store.getDeal(deal.id))!.transport!.status).toBe("cancelled");
    const p = await deliveryPayment();
    expect(p.status).toBe("cancelled");
    expect((await store.listPaymentEvents(p.id)).at(-1)).toMatchObject({ from_status: "pending", to_status: "cancelled", actor_kind: "shop", actor_id: BUYER });
    expect(await orderTotal()).toBe(total - booking.fare.total);
    expect(spy.cancel).not.toHaveBeenCalled(); // nothing to cancel at a provider
  });

  it("by the shop is refused once they've said they paid the porter", async () => {
    await claimPayment(store, { kind: "shop", id: BUYER }, (await deliveryPayment()).id, "612345678901", NOW);
    await expect(cancelTransport(store, BUYER, deal.id, NOW, spy)).rejects.toThrow(/paid/);
    expect((await store.getDeal(deal.id))!.transport!.status).toBe("booked");
  });

  it("by the porter (before pickup) does the same, logged as the porter", async () => {
    const total = await orderTotal();
    await expect(porterDecline(store, other.id, deal.id, NOW)).rejects.toMatchObject({ code: "not_allowed" });
    await porterDecline(store, porter.id, deal.id, NOW);
    expect((await store.getDeal(deal.id))!.transport!.status).toBe("cancelled");
    const p = await deliveryPayment();
    expect(p.status).toBe("cancelled");
    expect((await store.listPaymentEvents(p.id)).at(-1)).toMatchObject({ actor_kind: "porter", actor_id: porter.id });
    expect(await orderTotal()).toBe(total - booking.fare.total);
  });

  it("by the porter is refused after pickup", async () => {
    await porterProgress(store, porter.id, deal.id, "picked_up", NOW, booking.pickup_otp);
    await expect(porterDecline(store, porter.id, deal.id, NOW)).rejects.toThrow(/picked up/);
  });
});
