import "server-only";
import type { Store } from "./db/store";
import { notifyOwner } from "./notify";
import { paymentAlert, paymentRecipient, type PaymentNotice } from "./payment-alerts";
import type { MarketPayment, PaymentActor, Shop } from "./types";
import type { WaReply } from "./wa-reply";

/**
 * Best-effort alert about a payment to the party who should act on it (Telegram if linked,
 * else WhatsApp). Porters have no linked chat yet: they see it in the app. Never throws.
 * Returns whether a message went out.
 */
export async function notifyPayment(
  store: Store,
  p: MarketPayment,
  event: PaymentNotice,
  actor: PaymentActor,
  deps: { send?: (shop: Shop, reply: WaReply) => Promise<unknown> } = {},
): Promise<boolean> {
  const send = deps.send ?? notifyOwner;
  try {
    const to = paymentRecipient(p, event, actor);
    if (to.kind !== "shop") return false;
    const shop = await store.getShop(to.id);
    if (!shop) return false;
    const otherName = to.id === p.payer_shop_id ? p.payee_name : ((await store.getShop(p.payer_shop_id))?.name ?? "The buyer");
    await send(shop, paymentAlert(p, event, shop, otherName));
    return true;
  } catch (e) {
    console.error("payment notify", p.id, e);
    return false;
  }
}
