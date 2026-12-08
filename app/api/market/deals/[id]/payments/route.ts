import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { paymentsForDeal } from "@/lib/payments";
import { actorOr401 } from "@/lib/session";

/** The order's payments the caller pays or receives (with the payee's UPI ID), and their history. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await actorOr401();
  if ("error" in s) return s.error;
  try {
    return Response.json(await paymentsForDeal(getStore(), s.actor, (await params).id));
  } catch (e) {
    return errorResponse(e);
  }
}
