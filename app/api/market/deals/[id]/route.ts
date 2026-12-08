import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyDeal } from "@/lib/market-notify";
import { decideDeal } from "@/lib/marketplace";
import { shopOr401 } from "@/lib/session";
import type { MarketDeal } from "@/lib/types";

const Body = z.object({ action: z.enum(["accept", "decline", "cancel"]) });

/** Seller accepts/declines; buyer cancels a request; either side cancels an unpaid order. Accepting charges the buyer's budget. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const { id } = await params;
    const { action } = Body.parse(await req.json());
    const store = getStore();
    const autoDeclined: MarketDeal[] = [];
    const deal = await decideDeal(store, s.shop.id, id, action, new Date(), (d) => autoDeclined.push(d));
    if (action !== "cancel") after(() => notifyDeal(store, deal, action === "accept" ? "accepted" : "declined"));
    // An accepted order called off before payment: the other side should know.
    else if (deal.order_id) after(() => notifyDeal(store, deal, s.shop.id === deal.seller_shop_id ? "released" : "cancelled"));
    // Requests this accept pushed out (not enough left) hear about it too.
    for (const d of autoDeclined) after(() => notifyDeal(store, d, "declined"));
    return Response.json({ deal });
  } catch (e) {
    return errorResponse(e);
  }
}
