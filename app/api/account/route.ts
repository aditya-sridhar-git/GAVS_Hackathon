import { z } from "zod";
import { deletePorter, deleteShop, exportPorterData, exportShopData } from "@/lib/account";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { clearSession, currentPorter, currentShop, currentUserId } from "@/lib/session";

// DPDP Act s.11 (access) and s.12 / s.6(4) (erasure, withdrawing consent) for the logged-in
// shop or porter. Only ever acts on the caller's own account.

/** Download my data: a JSON file of everything held about this account. */
export async function GET() {
  try {
    const store = getStore();
    const userId = await currentUserId();
    const shop = await currentShop();
    const porter = shop ? null : await currentPorter();
    if (!shop && !porter) return Response.json({ error: "Please log in" }, { status: 401 });
    const data = shop ? await exportShopData(store, shop.id, userId) : await exportPorterData(store, porter!.id, userId);
    const name = `dukaan-saathi-${shop ? "shop" : "porter"}-data-${new Date().toISOString().slice(0, 10)}.json`;
    console.info("data export", shop ? `shop ${shop.id}` : `porter ${porter!.id}`);
    return new Response(JSON.stringify(data, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

const Body = z.object({ password: z.string().min(1, "Enter your password").max(200) });

/** Delete my account: erases it and everything in it, after the password again. Logs out. */
export async function DELETE(req: Request) {
  try {
    const { password } = Body.parse(await req.json());
    const store = getStore();
    const userId = await currentUserId();
    const shop = await currentShop();
    const porter = shop ? null : await currentPorter();
    if (!shop && !porter) return Response.json({ error: "Please log in" }, { status: 401 });
    if (shop) await deleteShop(store, shop.id, userId, password);
    else await deletePorter(store, porter!.id, userId, password);
    // Audit line without personal data: which account id was erased, and when.
    console.info("account deleted", shop ? `shop ${shop.id}` : `porter ${porter!.id}`, new Date().toISOString());
    await clearSession();
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof z.ZodError) return Response.json({ error: e.issues[0]?.message ?? "Enter your password" }, { status: 400 });
    return errorResponse(e);
  }
}
