import "server-only";
import type { Store } from "./db/store";
import { notifyConfigured, notifyOwner } from "./notify";
import type { MarketDeal, TransportBooking } from "./types";
import { dealAlert, transportAlert } from "./wa-commands";

// Best-effort pings to the other owner, on Telegram if linked, else WhatsApp
// (lib/notify.ts). They never block or fail the request. On WhatsApp, buttons
// ride along only inside the 24-hour window (an alert outside it is
// business-initiated and would need an approved template), so otherwise the
// options go out as commands to type.

/** A market request, acceptance, refusal or buyer's cancellation, to the other shop. */
export async function notifyDeal(store: Store, deal: MarketDeal, event: "requested" | "accepted" | "declined" | "cancelled"): Promise<void> {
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
