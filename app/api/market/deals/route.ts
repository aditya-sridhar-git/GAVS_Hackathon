import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyDeal } from "@/lib/market-notify";
import { requestDeal } from "@/lib/marketplace";
import { shopOr401 } from "@/lib/session";

const Body = z.object({ listing_id: z.string().max(80), qty: z.number().int().min(1).max(5000) });

/** Buyer asks a neighbour for part of their listing. The seller decides. */
export async function POST(req: Request) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const { listing_id, qty } = Body.parse(await req.json());
    const store = getStore();
    const deal = await requestDeal(store, s.shop.id, listing_id, qty);
    after(() => notifyDeal(store, deal, "requested"));
    return Response.json({ deal });
  } catch (e) {
    return errorResponse(e);
  }
}
