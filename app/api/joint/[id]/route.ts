import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { MAX_PLEDGE, closeJoint, pledgeJoint } from "@/lib/joint";
import { notifyPledge } from "@/lib/joint-notify";
import { shopOr401 } from "@/lib/session";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pledge"), sku_id: z.string().min(1).max(80), qty: z.number().int().min(0).max(MAX_PLEDGE) }),
  z.object({ action: z.literal("close") }),
]);

/** A neighbour adds its quantity of one item (0 removes it); the starting shop closes it. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const { id } = await params;
    const body = Body.parse(await req.json());
    const store = getStore();
    if (body.action === "close") return Response.json({ proposal: await closeJoint(store, s.shop, id) });
    const proposal = await pledgeJoint(store, s.shop, id, body.sku_id, body.qty);
    after(() => notifyPledge(store, proposal, s.shop.name, body.sku_id, body.qty));
    return Response.json({ proposal });
  } catch (e) {
    return errorResponse(e);
  }
}
