import type { Store } from "./db/store";
import { GuardrailError } from "./guardrails";
import { moveDealStock } from "./marketplace";
import { logPaymentEvent } from "./payment-log";
import { withDealLock, withShopLock } from "./shop-lock";
import { REPORT_REASONS, type MarketDeal, type MarketPayment, type PaymentActor, type PaymentEvent, type PaymentReport, type ReportReason } from "./types";
import { uid } from "./util";
import { parseUtr } from "./upi";

// Direct UPI payments for market deals. The site never touches the money: it tells the payer
// who to pay and how much (both from our records, never from the browser), records the UTR the
// payer gives, and waits for the payee to say the money arrived. Nothing here ever confirms a
// payment by itself. Every write to a payment's status goes through this file and is logged.

export interface PaymentView {
  payment: MarketPayment;
  /** The viewer's side of this payment. */
  role: "payer" | "payee";
  /** The viewer can pay now: they owe it, it's pending, the deal is accepted and there's a UPI ID. */
  can_pay: boolean;
  /** Why the payer can't pay yet, for the screen. */
  waiting_for: string | null;
  /** The payee hasn't added a UPI ID: show "Payment details not added". */
  details_missing: boolean;
  /** The payee's UPI ID is now different from the one on this order: warn before paying. */
  upi_changed: boolean;
  /** The UTR of a claim the payee answered "Not received", until the payer claims again. */
  rejected_utr: string | null;
  events: PaymentEvent[];
}

/** The payee's UPI ID as it is now (may differ from the copy on the payment). */
async function currentUpi(store: Store, p: MarketPayment): Promise<string | null> {
  return p.payee_kind === "porter" ? ((await store.getPorter(p.payee_id))?.upi_id ?? null) : ((await store.getShop(p.payee_id))?.upi_id ?? null);
}

const isPayer = (p: MarketPayment, a: PaymentActor) => a.kind === "shop" && p.payer_shop_id === a.id;
const isPayee = (p: MarketPayment, a: PaymentActor) => p.payee_kind === a.kind && p.payee_id === a.id;

/**
 * A deal's payments as one viewer may see them: only the ones they pay or receive, so a UPI ID
 * goes only to its owner and to whoever has to pay it. Anyone else gets "not found".
 */
export async function paymentsForDeal(store: Store, viewer: PaymentActor, dealId: string): Promise<{ deal: Omit<MarketDeal, "transport">; payments: PaymentView[] }> {
  let deal = await store.getDeal(dealId);
  const all = deal ? await store.listPayments({ dealId }) : [];
  const mine = all.filter((p) => isPayer(p, viewer) || isPayee(p, viewer));
  const party = viewer.kind === "shop" && !!deal && (deal.buyer_shop_id === viewer.id || deal.seller_shop_id === viewer.id);
  if (!deal || (!party && !mine.length)) throw new GuardrailError("Order not found", "not_allowed");
  // The seller confirmed the money but the stock move failed then: finish it now.
  const paid = all.find((p) => p.kind === "goods" && p.status === "confirmed");
  if (paid && !deal.stock_moved && (await moveDealStock(store, dealId, new Date(paid.confirmed_at!)).catch(() => false))) deal = (await store.getDeal(dealId))!;
  // The booking holds the pickup OTP, which a porter must only get from the seller.
  const publicDeal = { ...deal };
  delete publicDeal.transport;
  const status = deal.status;
  const payments = await Promise.all(
    mine.map(async (p): Promise<PaymentView> => {
      const role = isPayer(p, viewer) ? "payer" : "payee";
      const details_missing = !p.payee_upi;
      const current = await currentUpi(store, p);
      const upi_changed = !details_missing && p.status !== "confirmed" && p.status !== "cancelled" && current !== p.payee_upi;
      const waiting_for = p.status !== "pending" ? null : status === "requested" ? "Wait for the seller to accept before paying." : status !== "accepted" ? `This order was ${status}.` : null;
      // A payer gets the UPI ID only while there is something to pay (or they have paid it).
      const hidden = role === "payer" && (status !== "accepted" || p.status === "cancelled");
      const events = await store.listPaymentEvents(p.id);
      const last = [...events].reverse().find((e) => e.from_status !== e.to_status);
      const rejected_utr = role === "payer" && p.status === "pending" && last?.from_status === "claimed" && last.to_status === "pending" ? last.utr : null;
      return {
        payment: hidden ? { ...p, payee_upi: null } : p,
        role,
        can_pay: role === "payer" && p.status === "pending" && status === "accepted" && !details_missing,
        waiting_for: role === "payer" ? waiting_for : null,
        details_missing,
        upi_changed,
        rejected_utr,
        events,
      };
    }),
  );
  return { deal: publicDeal, payments };
}

/**
 * Accepted orders where money this shop pays or receives is still unsettled. Found through the
 * payments, so an order can't drop off the screen because newer deals came in.
 */
export async function openOrders(store: Store, shopId: string): Promise<MarketDeal[]> {
  const mine = (await Promise.all([store.listPayments({ payer: shopId }), store.listPayments({ payee: { kind: "shop", id: shopId } })])).flat();
  const ids = [...new Set(mine.filter((p) => p.status === "pending" || p.status === "claimed").map((p) => p.deal_id))];
  const deals = await Promise.all(ids.map((id) => store.getDeal(id)));
  return deals.filter((d): d is MarketDeal => d?.status === "accepted").sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export interface PaymentChip {
  id: string;
  kind: MarketPayment["kind"];
  status: MarketPayment["status"];
  utr: string | null;
  disputed: boolean;
  role: "payer" | "payee";
}

/** Status and UTR (no UPI IDs) of the payments `viewer` pays or receives, per deal, for order lists. */
export async function paymentChips(store: Store, viewer: PaymentActor, dealIds: string[]): Promise<Map<string, PaymentChip[]>> {
  const out = new Map<string, PaymentChip[]>();
  for (const dealId of dealIds) {
    const chips = (await store.listPayments({ dealId }))
      .filter((p) => isPayer(p, viewer) || isPayee(p, viewer))
      .map((p): PaymentChip => ({ id: p.id, kind: p.kind, status: p.status, utr: p.utr, disputed: p.disputed, role: isPayer(p, viewer) ? "payer" : "payee" }));
    if (chips.length) out.set(dealId, chips);
  }
  return out;
}

/** The payment, if `actor` is its payer or payee. Anyone else gets the same "not found". */
async function loadFor(store: Store, actor: PaymentActor, paymentId: string): Promise<MarketPayment> {
  const p = await store.getPayment(paymentId);
  if (!p || (!isPayer(p, actor) && !isPayee(p, actor))) throw new GuardrailError("Payment not found", "not_allowed");
  return p;
}

/**
 * "I've paid": the payer says they sent the money and gives the UTR. Only the payer, only on a
 * pending payment of an accepted order, and only when there was a UPI ID to pay. The payee
 * still has to check their bank and confirm; this never confirms anything.
 */
export async function claimPayment(store: Store, actor: PaymentActor, paymentId: string, utrInput: string, now: Date = new Date()): Promise<MarketPayment> {
  const p = await loadFor(store, actor, paymentId);
  if (!isPayer(p, actor)) throw new GuardrailError("Only the one paying can mark this as paid", "not_allowed");
  return withShopLock(p.payer_shop_id, () => withDealLock(p.deal_id, async () => {
      const cur = (await store.getPayment(p.id))!;
      if (cur.status !== "pending") throw new GuardrailError(`This payment is already ${cur.status}`, "bad_transition");
      const deal = await store.getDeal(cur.deal_id);
      if (!deal || deal.status !== "accepted") throw new GuardrailError("The seller has to accept the order before you pay", "bad_transition");
      if (!cur.payee_upi) throw new GuardrailError(`${cur.payee_name} hasn't added payment details yet`, "bad_transition");
      const utr = parseUtr(utrInput);
      if (!utr) throw new GuardrailError("Enter the 12-digit UTR (transaction reference) from your UPI app", "invalid_item");
      const bound = await store.bindUtr(utr, cur.id);
      if (bound === "taken") throw new GuardrailError("This UTR was already used for another payment. Check the number in your UPI app.", "invalid_item");
      const at = now.toISOString();
      const patch = { status: "claimed" as const, utr, claimed_at: at };
      if (!(await store.updatePayment(cur.id, patch, "pending"))) {
        if (bound === "new") await store.unbindUtr(utr, cur.id);
        throw new GuardrailError("This payment just changed. Reload and try again.", "bad_transition");
      }
      await logPaymentEvent(store, cur.id, "pending", "claimed", actor, at, { utr });
      return { ...cur, ...patch };
  }));
}

/**
 * The payee's answer to a claim, after checking their bank or UPI app. Received → confirmed.
 * Not received → back to pending, without the UTR (it stays tied to this payment, so the payer
 * can enter it again here but never use it on another payment). Only the payee can answer, and
 * this is the only way a payment ever becomes confirmed.
 */
export async function confirmPayment(store: Store, actor: PaymentActor, paymentId: string, received: boolean, now: Date = new Date()): Promise<MarketPayment> {
  const p = await loadFor(store, actor, paymentId);
  if (!isPayee(p, actor)) throw new GuardrailError("Only the one being paid can confirm this", "not_allowed");
  return withShopLock(p.payer_shop_id, async () => {
    const cur = (await store.getPayment(p.id))!;
    if (cur.status !== "claimed") throw new GuardrailError(cur.status === "pending" ? "The buyer hasn't marked this as paid yet" : `This payment is already ${cur.status}`, "bad_transition");
    const at = now.toISOString();
    const patch: Partial<MarketPayment> = received ? { status: "confirmed", confirmed_at: at } : { status: "pending", utr: null, claimed_at: null };
    if (!(await store.updatePayment(cur.id, patch, "claimed"))) throw new GuardrailError("This payment just changed. Reload and try again.", "bad_transition");
    await logPaymentEvent(store, cur.id, "claimed", received ? "confirmed" : "pending", actor, at, { utr: cur.utr, note: received ? null : "Not received" });
    // The goods are paid for: the units now belong to the buyer.
    // A failed move is logged and retried when the order is next opened; the confirmation stands.
    if (received && cur.kind === "goods") await moveDealStock(store, cur.deal_id, now).catch(() => false);
    return { ...cur, ...patch };
  });
}

/**
 * "Report a problem": the payer or payee flags a payment for follow-up. It is stored, marked as
 * disputed and logged; the status stays as it is and no money moves (the site can't refund).
 */
export async function reportProblem(store: Store, actor: PaymentActor, paymentId: string, reason: ReportReason, details: string, now: Date = new Date()): Promise<PaymentReport> {
  const p = await loadFor(store, actor, paymentId);
  if (!REPORT_REASONS.includes(reason)) throw new GuardrailError("Pick what went wrong", "invalid_item");
  const text = details.trim();
  if (text.length > 500) throw new GuardrailError("Keep the details under 500 characters", "invalid_item");
  const at = now.toISOString();
  const report: PaymentReport = { id: uid("rpt"), payment_id: p.id, reporter_kind: actor.kind, reporter_id: actor.id, reason, details: text, created_at: at };
  await store.addPaymentReport(report);
  // Flag it, whatever its status is by now (a claim or confirm may land at the same moment).
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = (await store.getPayment(p.id))!;
    if (cur.disputed || (await store.updatePayment(cur.id, { disputed: true }, cur.status))) {
      await logPaymentEvent(store, cur.id, cur.status, cur.status, actor, at, { utr: cur.utr, note: `Problem reported: ${reason}` });
      break;
    }
  }
  return report;
}
