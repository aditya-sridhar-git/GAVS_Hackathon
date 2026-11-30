import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { publishListing } from "@/lib/marketplace";
import { shopOr401 } from "@/lib/session";
import { buildSnapshot } from "@/lib/snapshot";

const Body = z.object({
  sku_id: z.string().max(80),
  qty: z.number().int().min(1).max(5000),
  unit_price: z.number().positive().max(100_000).optional(),
});

/** Owner publishes stock to the neighbour market. */
export async function POST(req: Request) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const body = Body.parse(await req.json());
    const store = getStore();
    const snap = await buildSnapshot(store, s.shop.id);
    if (!snap) return Response.json({ error: "Shop not found" }, { status: 404 });
    return Response.json({ listing: await publishListing(store, snap, body) });
  } catch (e) {
    return errorResponse(e);
  }
}
