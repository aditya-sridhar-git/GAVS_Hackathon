import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyPayment } from "@/lib/payment-notify";
import { confirmPayment } from "@/lib/payments";
import { actorOr401 } from "@/lib/session";

const Body = z.object({ received: z.boolean() });

/** The payee's answer after checking their bank: Received (confirmed) or Not received (back to pending). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await actorOr401();
  if ("error" in s) return s.error;
  try {
    const { received } = Body.parse(await req.json());
    const store = getStore();
    const payment = await confirmPayment(store, s.actor, (await params).id, received);
    after(() => notifyPayment(store, payment, received ? "confirmed" : "not_received", s.actor));
    return Response.json({ payment });
  } catch (e) {
    return errorResponse(e);
  }
}
