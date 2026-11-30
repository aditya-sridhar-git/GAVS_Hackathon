import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { updateMyListing } from "@/lib/marketplace";
import { shopOr401 } from "@/lib/session";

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
    return Response.json({ listing: await updateMyListing(getStore(), s.shop.id, id, Body.parse(await req.json())) });
  } catch (e) {
    return errorResponse(e);
  }
}
