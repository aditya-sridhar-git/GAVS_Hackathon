import "server-only";
import type { Store } from "./db/store";
import type { MarketDeal } from "./types";
import { inr } from "./util";
import { sendWhatsApp, twilioConfigured } from "./whatsapp";

/** Best-effort WhatsApp ping to the other owner. Never blocks or fails the request. */
export async function notifyDeal(store: Store, deal: MarketDeal, event: "requested" | "accepted" | "declined"): Promise<void> {
  if (!twilioConfigured()) return;
  try {
    const toId = event === "requested" ? deal.seller_shop_id : deal.buyer_shop_id;
    const [to, other] = await Promise.all([store.getShop(toId), store.getShop(event === "requested" ? deal.buyer_shop_id : deal.seller_shop_id)]);
    if (!to?.owner_phone || !other) return;
    const what = `${deal.qty} × ${deal.name} (${inr(deal.total)})`;
    const body =
      event === "requested"
        ? `🤝 ${other.name} wants to buy ${what} from your market listing. Open Dukaan Saathi → Market to accept or decline.`
        : event === "accepted"
          ? `✅ ${other.name} accepted: ${what}. Added to your stock. Collect it from them.`
          : `❌ ${other.name} declined your request for ${what}.`;
    await sendWhatsApp(to.owner_phone, body);
  } catch (e) {
    console.error("market notify", e);
  }
}
