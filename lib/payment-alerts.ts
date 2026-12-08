import type { MarketPayment, PaymentActor, Shop } from "./types";
import { inr } from "./util";
import type { WaReply } from "./wa-reply";

// Texts for payment alerts (sent by lib/payment-notify.ts on Telegram or WhatsApp).
// Every alert repeats that the money goes directly between the two parties.

export type PaymentNotice = "claimed" | "confirmed" | "not_received" | "reported";

const say = (hi: boolean, en: string, hin: string) => (hi ? hin : en);

/** Who should hear about it: the payee about a claim, the payer about the answer, the other side about a report. */
export function paymentRecipient(p: MarketPayment, event: PaymentNotice, actor?: PaymentActor): PaymentActor {
  const payer: PaymentActor = { kind: "shop", id: p.payer_shop_id };
  const payee: PaymentActor = { kind: p.payee_kind, id: p.payee_id };
  if (event === "claimed") return payee;
  if (event === "reported") return actor && actor.kind === "shop" && actor.id === p.payer_shop_id ? payee : payer;
  return payer;
}

/** `recipient` is who reads it; `otherName` is the other party. */
export function paymentAlert(p: MarketPayment, event: PaymentNotice, recipient: Pick<Shop, "language">, otherName: string): WaReply {
  const hi = recipient.language === "hi";
  const amt = inr(p.amount);
  const what = p.kind === "goods" ? say(hi, "for goods", "maal ke liye") : say(hi, "delivery fee", "delivery ka kiraya");
  const text =
    event === "claimed"
      ? say(hi, `💸 ${otherName} says they paid ${amt} (${what}), UTR ${p.utr}. Check your bank or UPI app, then tap Received or Not received in the app.`, `💸 ${otherName} ne ${amt} (${what}) bheje, UTR ${p.utr}. Bank ya UPI app mein dekhein, phir app mein Received ya Not received dabayein.`)
      : event === "confirmed"
        ? say(hi, `✅ ${otherName} received your ${amt} (${what}).`, `✅ ${otherName} ko aapke ${amt} (${what}) mil gaye.`)
        : event === "not_received"
          ? say(hi, `⚠️ ${otherName} hasn't received your ${amt} (${what}). Check the UTR in your UPI app and mark it paid again, or use Report a problem.`, `⚠️ ${otherName} ko aapke ${amt} (${what}) nahi mile. UPI app mein UTR dekhein aur dobara bhejein, ya Report a problem dabayein.`)
          : say(hi, `🚩 ${otherName} reported a problem with the ${amt} payment (${what}). Open the order in the app to see it.`, `🚩 ${otherName} ne ${amt} payment (${what}) mein dikkat batayi. App mein order kholein.`);
  return { text: `${text}\n${say(hi, "Payments go directly between you; Dukaan Saathi doesn't verify or refund them.", "Paise seedhe aapke beech jaate hain; Dukaan Saathi inhein check ya refund nahi karta.")}` };
}

/** Sent to the owner whenever their UPI ID changes, so a change they didn't make doesn't go unnoticed. */
export function upiChangedAlert(owner: Pick<Shop, "language" | "upi_id">): WaReply {
  const hi = owner.language === "hi";
  return {
    text: say(
      hi,
      `🔐 Your UPI ID for payments was changed to ${owner.upi_id}. If this wasn't you, set your own UPI ID again in Settings now, and ask anyone about to pay you to wait.`,
      `🔐 Payment ke liye aapka UPI ID badal kar ${owner.upi_id} kiya gaya. Agar yeh aapne nahi kiya, to abhi Settings mein apna UPI ID dobara daalein, aur paise bhejne wale se rukne ko kahein.`,
    ),
  };
}
