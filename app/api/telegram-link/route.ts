import { issueLinkCode } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { shopOr401 } from "@/lib/session";
import { getBotUsername, telegramConfigured } from "@/lib/telegram";


/**
 * Issue a one-time code plus a t.me deep link. Opening the link and pressing
 * Start sends "/start <code>" to the bot, which links that chat to this shop.
 */
export async function POST() {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  if (!telegramConfigured()) return Response.json({ error: "Telegram isn't set up on this server" }, { status: 503 });
  try {
    const store = getStore();
    const { code, expires } = await issueLinkCode(store, s.shop);
    const username = await getBotUsername();
    return Response.json({ code, expires, bot_username: username, tg_link: username ? `https://t.me/${username}?start=${code}` : null });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Unlink the current Telegram chat. */
export async function DELETE() {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    await getStore().updateShop(s.shop.id, { telegram_chat_id: null });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
