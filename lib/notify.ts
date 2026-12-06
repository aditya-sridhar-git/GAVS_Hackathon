import "server-only";
import { sendTelegram, telegramConfigured } from "./telegram";
import type { Shop } from "./types";
import type { WaReply } from "./wa-reply";
import { inSession, notifyTemplateSid, sendReply, sendTemplate, twilioConfigured } from "./whatsapp";

// Messages the app sends on its own (morning brief, market alerts) go to the
// owner's linked Telegram chat when there is one, otherwise to WhatsApp.
// Telegram has no 24-hour window, so buttons always go out there; on WhatsApp
// they only ride along inside the window. Outside it WhatsApp delivers only an approved
// template (TWILIO_NOTIFY_TEMPLATE_SID); free text there is accepted by Twilio and then dropped.

export function notifyConfigured(): boolean {
  return telegramConfigured() || twilioConfigured();
}

/** Whether this shop has a channel the app can message it on. */
export function canNotify(shop: Shop): boolean {
  return (telegramConfigured() && !!shop.telegram_chat_id) || (twilioConfigured() && !!shop.owner_phone);
}

/** Sends to the owner. Returns the channel used, or null if the shop has none linked. Throws if sending fails. */
export async function notifyOwner(shop: Shop, reply: WaReply): Promise<"telegram" | "whatsapp" | null> {
  if (telegramConfigured() && shop.telegram_chat_id) {
    try {
      await sendTelegram(shop.telegram_chat_id, reply);
      return "telegram";
    } catch (e) {
      // e.g. the owner blocked the bot. Don't lose the message if WhatsApp is linked too.
      if (!(twilioConfigured() && shop.owner_phone)) throw e;
      console.warn(`telegram send to ${shop.id} failed, using WhatsApp`, e);
    }
  }
  if (twilioConfigured() && shop.owner_phone) {
    if (inSession(shop.owner_phone, Date.now(), shop.wa_last_inbound)) {
      await sendReply(shop.owner_phone, reply, { interactive: true });
    } else if (notifyTemplateSid()) {
      await sendTemplate(shop.owner_phone, reply.text);
    } else {
      throw new Error("Outside WhatsApp's 24-hour window and no TWILIO_NOTIFY_TEMPLATE_SID is set, so WhatsApp would drop this message");
    }
    return "whatsapp";
  }
  return null;
}
