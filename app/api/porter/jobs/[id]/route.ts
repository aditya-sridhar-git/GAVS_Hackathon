import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyPorterDecline } from "@/lib/market-notify";
import { porterProgress } from "@/lib/porters";
import { porterOr401 } from "@/lib/session";
import { porterDecline } from "@/lib/transport";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("picked_up"), otp: z.string().max(8) }),
  z.object({ action: z.literal("delivered") }),
  z.object({ action: z.literal("decline") }),
]);

/** The booked porter moves a job on (picked up with the seller's OTP, delivered) or turns it down before pickup. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await porterOr401();
  if ("error" in s) return s.error;
  try {
    const body = Body.parse(await req.json());
    const store = getStore();
    const dealId = (await params).id;
    const booking =
      body.action === "decline" ? await porterDecline(store, s.porter.id, dealId) : await porterProgress(store, s.porter.id, dealId, body.action, new Date(), body.action === "picked_up" ? body.otp : undefined);
    if (body.action === "decline") {
      const deal = await store.getDeal(dealId);
      if (deal) after(() => notifyPorterDecline(store, deal, booking));
    }
    return Response.json({ booking });
  } catch (e) {
    return errorResponse(e);
  }
}
