import type { PaymentPanel } from "@/components/deal-payments";
import type { PaymentView } from "./payments";
import { upiUri } from "./upi";
import { shortCode } from "./wa-reply";

/**
 * What a payment screen shows, built on the server from stored payments only. `names` maps shop
 * and porter ids to names for the history. The pay link exists only when the viewer can pay now.
 */
export function paymentPanels(dealId: string, views: PaymentView[], names: Map<string, string>): PaymentPanel[] {
  const code = shortCode(dealId);
  return views.map((v) => {
    const p = v.payment;
    return {
      id: p.id,
      kind: p.kind,
      role: v.role,
      status: p.status,
      amount: p.amount,
      payee_name: p.payee_name,
      payee_upi: p.payee_upi,
      payer_name: names.get(p.payer_shop_id) ?? "—",
      utr: p.utr,
      disputed: p.disputed,
      can_pay: v.can_pay,
      waiting_for: v.waiting_for,
      details_missing: v.details_missing,
      upi_changed: v.upi_changed,
      rejected_utr: v.rejected_utr,
      pay_uri: v.can_pay && p.payee_upi ? upiUri({ pa: p.payee_upi, pn: p.payee_name, am: p.amount, tn: `Dukaan Saathi ${code} ${p.kind === "goods" ? "goods" : "delivery"}` }) : null,
      events: v.events.map((e) => ({ at: e.at, from: e.from_status, to: e.to_status, who: names.get(e.actor_id) ?? (e.actor_id === p.payee_id ? p.payee_name : "—"), utr: e.utr, note: e.note })),
    };
  });
}
