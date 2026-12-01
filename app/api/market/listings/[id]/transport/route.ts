import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { shopOr401 } from "@/lib/session";
import { transportEstimate } from "@/lib/transport";

/** Vehicle and fare estimate for bringing `?qty=` units of a neighbour's listing to my shop. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const qty = Number(new URL(req.url).searchParams.get("qty")) || 1;
    return Response.json(await transportEstimate(getStore(), s.shop.id, (await params).id, qty));
  } catch (e) {
    return errorResponse(e);
  }
}
