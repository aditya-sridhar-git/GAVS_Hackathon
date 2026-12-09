import { z } from "zod";
import { ensureSeeded, getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { PORTER_VEHICLES, registerPorter } from "@/lib/porters";
import { NOTICE_VERSION } from "@/lib/privacy";
import { clientIp, isLimited, recordHit } from "@/lib/rate-limit";
import { setPorterSession } from "@/lib/session";
import type { VehicleType } from "@/lib/types";

// Field checks with owner-facing messages live in registerPorter; this only checks shapes.
const Body = z.object({
  username: z.string().max(64),
  password: z.string().max(200),
  name: z.string().max(80),
  phone: z.string().max(20),
  vehicle: z.enum(PORTER_VEHICLES as [VehicleType, ...VehicleType[]], "Pick your vehicle type"),
  vehicle_number: z.string().max(20),
  pincode: z.string().max(10),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  service_radius_km: z.number().optional(),
  upi: z.string().max(120).optional(),
  // DPDP s.6 consent to the notice, and s.9: accounts are for adults only.
  consent: z.literal(true),
  adult: z.literal(true),
});

const CONSENT_MSG: Record<string, string> = {
  consent: "Agree to the privacy notice to continue",
  adult: "Dukaan Saathi accounts are for people aged 18 or over",
  vehicle: "Pick your vehicle type",
};

/** Sign-up for delivery drivers: their own login, then the porter pages. */
export async function POST(req: Request) {
  const limitKey = `signup:${clientIp(req)}`;
  if (isLimited(limitKey, 10, 60 * 60_000)) return Response.json({ error: "Too many sign-ups from here. Try again later." }, { status: 429 });
  try {
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return Response.json({ error: CONSENT_MSG[String(parsed.error.issues[0]?.path[0])] ?? "Something in the form looks wrong. Check it and try again." }, { status: 400 });
    const store = getStore();
    await ensureSeeded(store);
    const { consent: _c, adult: _a, ...input } = parsed.data;
    const { porter, user } = await registerPorter(store, { ...input, privacy_notice_version: NOTICE_VERSION });
    recordHit(limitKey);
    await setPorterSession(porter.id, user.id);
    return Response.json({ ok: true, to: "/porter" });
  } catch (e) {
    return errorResponse(e);
  }
}
