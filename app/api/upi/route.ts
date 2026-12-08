import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyOwner } from "@/lib/notify";
import { currentUserId, shopOr401 } from "@/lib/session";
import { setShopUpi } from "@/lib/upi-settings";

const Body = z.object({ upi: z.string().max(120), password: z.string().max(200) });

/** Changes this shop's UPI ID. Needs the account password again; the owner is told on Telegram/WhatsApp. */
export async function PATCH(req: Request) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const { upi, password } = Body.parse(await req.json());
    // The screen only says a message went out if one did (the shop may have no linked chat).
    let notified = false;
    const notify = async (...args: Parameters<typeof notifyOwner>) => {
      notified = !!(await notifyOwner(...args));
    };
    const saved = await setShopUpi(getStore(), s.shop.id, await currentUserId(), { upi, password }, new Date(), { notify });
    return Response.json({ upi_id: saved, notified });
  } catch (e) {
    return errorResponse(e);
  }
}
