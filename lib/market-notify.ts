import "server-only";
import type { Store } from "./db/store";
import type { MarketDeal, TransportBooking } from "./types";
import { dealAlert, transportAlert } from "./wa-commands";
import { inSession, sendReply, twilioConfigured } from "./whatsapp";

// Best-effort WhatsApp pings to the other owner. They never block or fail the
// request. Buttons ride along only inside the 24-hour window (an alert outside
// it is business-initiated and would need an approved template), so otherwise
// the options go out as commands to type.

/** A market request, acceptance or refusal, to the other shop. */
export async function notifyDeal(store: Store, deal: MarketDeal, event: "requested" | "accepted" | "declined"): Promise<void> {
  if (!twilioConfigured()) return;
  try {
    const toId = event === "requested" ? deal.seller_shop_id : deal.buyer_shop_id;
    const [to, other] = await Promise.all([store.getShop(toId), store.getShop(event === "requested" ? deal.buyer_shop_id : deal.seller_shop_id)]);
    if (!to?.owner_phone || !other) return;
    await sendReply(to.owner_phone, dealAlert(deal, event, to, other.name), { interactive: inSession(to.owner_phone) });
  } catch (e) {
    console.error("market notify", e);
  }
}

/** A vehicle booked or cancelled, to the shop that didn't book it (the seller gets the pickup OTP). */
export async function notifyTransport(store: Store, deal: MarketDeal, booking: TransportBooking, event: "booked" | "cancelled"): Promise<void> {
  if (!twilioConfigured()) return;
  try {
    const toId = booking.booked_by_shop_id === deal.seller_shop_id ? deal.buyer_shop_id : deal.seller_shop_id;
    const [to, booker] = await Promise.all([store.getShop(toId), store.getShop(booking.booked_by_shop_id)]);
    if (!to?.owner_phone || !booker) return;
    await sendReply(to.owner_phone, transportAlert(deal, booking, event, to, booker.name), { interactive: inSession(to.owner_phone) });
  } catch (e) {
    console.error("transport notify", e);
  }
}
