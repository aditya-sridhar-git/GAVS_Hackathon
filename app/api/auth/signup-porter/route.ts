import { z } from "zod";
import { ensureSeeded, getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { PORTER_VEHICLES, registerPorter } from "@/lib/porters";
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
});

/** Sign-up for delivery drivers: their own login, then the porter pages. */
export async function POST(req: Request) {
  const limitKey = `signup:${clientIp(req)}`;
  if (isLimited(limitKey, 10, 60 * 60_000)) return Response.json({ error: "Too many sign-ups from here. Try again later." }, { status: 429 });
  try {
    const parsed = Body.safeParse(await req.json());
    if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.path[0] === "vehicle" ? "Pick your vehicle type" : "Something in the form looks wrong. Check it and try again." }, { status: 400 });
    const store = getStore();
    await ensureSeeded(store);
    const { porter, user } = await registerPorter(store, parsed.data);
    recordHit(limitKey);
    await setPorterSession(porter.id, user.id);
    return Response.json({ ok: true, to: "/porter" });
  } catch (e) {
    return errorResponse(e);
  }
}
