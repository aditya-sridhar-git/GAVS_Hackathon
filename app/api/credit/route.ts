import { z } from "zod";
import { deleteKhataCustomer } from "@/lib/account";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { shopOr401 } from "@/lib/session";

const Body = z.object({ customer: z.string().trim().min(1).max(60) });

/** Erases one customer's khata, when they ask the shop to (DPDP s.12). */
export async function DELETE(req: Request) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const { customer } = Body.parse(await req.json());
    const removed = await deleteKhataCustomer(getStore(), s.shop.id, customer);
    return Response.json({ ok: true, removed });
  } catch (e) {
    return errorResponse(e);
  }
}
