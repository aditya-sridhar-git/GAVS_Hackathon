import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyPayment } from "@/lib/payment-notify";
import { claimPayment } from "@/lib/payments";
import { rateLimited } from "@/lib/rate-limit";
import { actorOr401 } from "@/lib/session";

// Only the UTR comes from the browser. Amount and payee always come from the stored payment.
const Body = z.object({ utr: z.string().max(40) });

/** "I've paid": the payer gives the UTR. The payee still has to confirm. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await actorOr401();
  if ("error" in s) return s.error;
  if (rateLimited(`pay-claim:${s.actor.kind}:${s.actor.id}`, 20, 60 * 60_000)) return Response.json({ error: "Too many tries. Wait a while and try again." }, { status: 429 });
  try {
    const { utr } = Body.parse(await req.json());
    const store = getStore();
    const payment = await claimPayment(store, s.actor, (await params).id, utr);
    after(() => notifyPayment(store, payment, "claimed", s.actor));
    return Response.json({ payment });
  } catch (e) {
    return errorResponse(e);
  }
}
