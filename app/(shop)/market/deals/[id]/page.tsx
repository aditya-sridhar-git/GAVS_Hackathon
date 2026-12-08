import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DealPayments } from "@/components/deal-payments";
import { Badge, Card } from "@/components/ui";
import { getStore } from "@/lib/db";
import { GuardrailError } from "@/lib/guardrails";
import { t, type Key } from "@/lib/i18n";
import { paymentPanels } from "@/lib/payment-panels";
import { paymentsForDeal } from "@/lib/payments";
import { requireShop } from "@/lib/session";
import { inr } from "@/lib/util";
import { shortCode } from "@/lib/wa-reply";

export const dynamic = "force-dynamic";

/** One market order and its payments, for the two shops in it (and nobody else). */
export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const shop = await requireShop();
  const store = getStore();
  const id = (await params).id;
  let view;
  try {
    view = await paymentsForDeal(store, { kind: "shop", id: shop.id }, id);
  } catch (e) {
    if (e instanceof GuardrailError) notFound();
    throw e;
  }
  const { deal, payments } = view;
  const L = shop.language;
  const names = new Map((await store.listShops()).map((s) => [s.id, s.name]));
  for (const p of payments) if (p.payment.payee_kind === "porter") names.set(p.payment.payee_id, p.payment.payee_name);
  const buying = deal.buyer_shop_id === shop.id;
  const other = names.get(buying ? deal.seller_shop_id : deal.buyer_shop_id) ?? "—";
  const code = shortCode(deal.id);

  const panels = paymentPanels(deal.id, payments, names);
  const untouched = deal.status === "accepted" && !deal.stock_moved && payments.length > 0 && payments.every((p) => p.payment.status === "pending" || p.payment.status === "cancelled");
  // The seller may also drop an order the buyer never said they paid.
  const canCancel = buying ? deal.status === "requested" || untouched : untouched && payments.every((p) => p.events.every((e) => e.to_status !== "claimed"));

  return (
    <div className="space-y-4">
      <Link href="/market" className="inline-flex items-center gap-1 text-sm font-semibold text-brand">
        <ArrowLeft className="h-4 w-4" /> {t("marketTitle", L)}
      </Link>
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">
              {deal.qty} × {deal.name}
            </h1>
            <p className="text-sm text-ink-3">
              {t(buying ? "fromX" : "toX", L, { x: other })} · {t("each", L, { x: inr(deal.unit_price, { decimals: 2 }) })} · <span className="mono">{code}</span>
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div className="tabular text-lg font-semibold">{inr(deal.total)}</div>
            <Badge tone={deal.status === "accepted" ? "good" : deal.status === "requested" ? "warning" : "neutral"}>{t(`deal_${deal.status}` as Key, L)}</Badge>
          </div>
        </div>
      </Card>
      <DealPayments dealId={deal.id} panels={panels} canCancel={canCancel} legacy={!payments.length && deal.status === "accepted"} lang={L} />
    </div>
  );
}
