import { isNeighbour } from "@/lib/cluster";
import { getStore } from "@/lib/db";
import { directionsBetween } from "@/lib/directions";
import { errorResponse } from "@/lib/http";
import { shopOr401 } from "@/lib/session";

/**
 * Route from my shop to another shop. Only for shops I can trade with: a
 * neighbour on the market, or a shop I've had a deal with.
 */
export async function GET(req: Request) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const id = new URL(req.url).searchParams.get("shop") ?? "";
    const store = getStore();
    const other = id && id !== s.shop.id ? await store.getShop(id) : null;
    if (!other) return Response.json({ error: "Shop not found" }, { status: 404 });
    const traded = (await store.listDeals(s.shop.id)).some((d) => d.buyer_shop_id === other.id || d.seller_shop_id === other.id);
    if (!isNeighbour(s.shop, other) && !traded) return Response.json({ error: "Directions are only available for shops in your market" }, { status: 403 });
    return Response.json(await directionsBetween(s.shop, other));
  } catch (e) {
    return errorResponse(e);
  }
}
