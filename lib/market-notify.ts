import "server-only";
import type { Store } from "./db/store";
import { notifyConfigured, notifyOwner } from "./notify";
import type { MarketDeal, Shop, TransportBooking } from "./types";
import { dealAlert, porterDeclinedAlert, transportAlert } from "./wa-commands";
import type { WaReply } from "./wa-reply";

// Best-effort pings to the other owner, on Telegram if linked, else WhatsApp
// (lib/notify.ts). They never block or fail the request. On WhatsApp, buttons
// ride along only inside the 24-hour window (an alert outside it is
// business-initiated and would need an approved template), so otherwise the
// options go out as commands to type.

/** A market request, acceptance, refusal or buyer's cancellation, to the other shop. */
export async function notifyDeal(store: Store, deal: MarketDeal, event: "requested" | "accepted" | "declined" | "cancelled" | "released"): Promise<void> {
  if (!notifyConfigured()) return;
  try {
    const toSeller = event === "requested" || event === "cancelled";
    const toId = toSeller ? deal.seller_shop_id : deal.buyer_shop_id;
    const [to, other] = await Promise.all([store.getShop(toId), store.getShop(toSeller ? deal.buyer_shop_id : deal.seller_shop_id)]);
    if (!to || !other) return;
    await notifyOwner(to, dealAlert(deal, event, to, other.name));
  } catch (e) {
    console.error("market notify", e);
  }
}

/** A vehicle booked or cancelled, to the shop that didn't book it (the seller gets the pickup OTP). */
export async function notifyTransport(store: Store, deal: MarketDeal, booking: TransportBooking, event: "booked" | "cancelled"): Promise<void> {
  if (!notifyConfigured()) return;
  try {
    const toId = booking.booked_by_shop_id === deal.seller_shop_id ? deal.buyer_shop_id : deal.seller_shop_id;
    const [to, booker] = await Promise.all([store.getShop(toId), store.getShop(booking.booked_by_shop_id)]);
    if (!to || !booker) return;
    await notifyOwner(to, transportAlert(deal, booking, event, to, booker.name));
  } catch (e) {
    console.error("transport notify", e);
  }
}

/** A porter turned the job down: both shops were expecting a vehicle. */
export async function notifyPorterDecline(store: Store, deal: MarketDeal, booking: TransportBooking, deps: { send?: (to: Shop, reply: WaReply) => Promise<unknown> } = {}): Promise<void> {
  if (!deps.send && !notifyConfigured()) return;
  const send = deps.send ?? notifyOwner;
  for (const id of [deal.buyer_shop_id, deal.seller_shop_id]) {
    try {
      const to = await store.getShop(id);
      if (to) await send(to, porterDeclinedAlert(deal, booking, to));
    } catch (e) {
      console.error("porter decline notify", id, e);
    }
  }
}
