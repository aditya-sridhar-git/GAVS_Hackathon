import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyDeal } from "@/lib/market-notify";
import { updateMyListing } from "@/lib/marketplace";
import { shopOr401 } from "@/lib/session";
import type { MarketDeal } from "@/lib/types";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("withdraw") }),
  z.object({ action: z.literal("edit"), qty: z.number().int().min(1).max(5000).optional(), unit_price: z.number().positive().max(100_000).optional() }),
]);

/** Seller edits or withdraws their own listing. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const { id } = await params;
    const store = getStore();
    const declined: MarketDeal[] = [];
    const listing = await updateMyListing(store, s.shop.id, id, Body.parse(await req.json()), new Date(), (d) => declined.push(d));
    // Withdrawing declines open requests: tell those buyers instead of leaving them waiting.
    for (const d of declined) after(() => notifyDeal(store, d, "declined"));
    return Response.json({ listing });
  } catch (e) {
    return errorResponse(e);
  }
}
