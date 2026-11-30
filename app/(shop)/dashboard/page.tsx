import { ArrowRight, ChevronDown, Flame, Handshake, Hourglass, MessageCircle, PackageX, Sparkles, Turtle } from "lucide-react";
import Link from "next/link";
import { CreateDraftButton } from "@/components/actions";
import { CountUp } from "@/components/count-up";
import { GettingStarted } from "@/components/getting-started";
import { Tilt } from "@/components/tilt";
import { Card, BudgetMeter, Empty, SectionTitle } from "@/components/ui";
import { briefMarket, composeBrief } from "@/lib/brief";
import { getStore } from "@/lib/db";
import { t } from "@/lib/i18n";
import { loadMarket } from "@/lib/marketplace";
import { requireShop } from "@/lib/session";
import { buildSnapshot } from "@/lib/snapshot";
import { cn, inr } from "@/lib/util";

const ACTION_STYLE: Record<string, string> = {
  return: "bg-series-1/12 text-series-1",
  discount: "bg-warning-soft text-warning-text",
  bundle: "bg-brand-soft text-brand",
  writeoff: "bg-critical-soft text-critical",
  transfer: "bg-brand-soft text-brand",
};

export default async function Dashboard() {
  const shop = await requireShop();
  const store = getStore();
  // The market view already contains this shop's snapshot, so build it only once.
  const market = shop.open_to_joint_orders ? await loadMarket(store, shop) : null;
  const snap = market?.me ?? (await buildSnapshot(store, shop.id));
  if (!snap) return null;
  // Brand-new shop with no bills yet: guide them to the first one.
  if (snap.inventory.length === 0) return <GettingStarted shop={shop} />;
  const L = shop.language;
  const m = snap.metrics;
  const fest = snap.festivals.find((f) => f.days_away <= 14);
  const short = snap.inventory
    .filter((r) => r.status === "out" || r.status === "low")
    .sort((a, b) => b.stats.velocity * b.unit_cost - a.stats.velocity * a.unit_cost);
  const pendingTotal = snap.pending.reduce((s, o) => s + o.total, 0);
  const suppliers = new Set(snap.plan.lines.map((l) => l.distributor_name)).size;
  const hour = Number(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  const hello = L === "hi" ? "Namaste" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-4">
      {/* Greeting */}
      <div className="rise flex items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-3">{new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "short" })}</p>
          <h1 className="text-[1.75rem] font-semibold leading-tight">
            {hello}, {shop.owner_name.split(" ")[0]}
          </h1>
        </div>
        {fest && (
          <span className="paper inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs">
            🪔 <span className="max-w-[9rem] truncate">{fest.name.split(" / ")[0]}</span>
            <span className="font-semibold text-brand">{fest.days_away}d</span>
          </span>
        )}
      </div>

      {/* Hero: the day's khata page */}
      <section className="rise khata overflow-hidden rounded-[28px] py-5 pl-10 pr-5" style={{ ["--d" as string]: "60ms" }}>
        <div className="flex items-center gap-2 text-sm text-ink-2">
          <span className={cn("h-2 w-2 rounded-full bg-critical", m.value_at_risk > 0 && "pulse-dot")} />
          {t("moneyAtRisk", L)}
        </div>
        <div className="font-display tabular mt-1 text-[3.25rem] font-bold leading-none">
          <CountUp value={m.value_at_risk} prefix="₹" />
        </div>
        <p className="mt-3 max-w-[30ch] text-sm text-ink-2">
          {snap.expiring.length > 0
            ? `${snap.expiring.length} ${L === "hi" ? "चीज़ें" : snap.expiring.length === 1 ? "item" : "items"} ${t("actBelow", L)}`
            : t("nothingExpiring", L)}
        </p>
      </section>

      {/* Shelf check: one tap into each problem list */}
      <section className="rise" style={{ ["--d" as string]: "100ms" }}>
        <SectionTitle>{t("shelfCheck", L)}</SectionTitle>
        <div className="grid grid-cols-4 gap-2.5">
          <ShelfTile icon={PackageX} label={t("out", L)} value={m.out_count} tone="bg-critical-soft text-critical" href="/inventory?status=out" />
          <ShelfTile icon={Flame} label={t("low", L)} value={m.low_count} tone="bg-warning-soft text-warning-text" href="/inventory?status=low" />
          <ShelfTile icon={Hourglass} label={t("expiringShort", L)} value={snap.expiring.length} tone="bg-series-2/15 text-[#c2551a]" href="/inventory?status=at_risk" />
          <ShelfTile icon={Turtle} label={t("slow", L)} value={inr(m.slow_stock_value)} tone="bg-surface-3 text-ink-2" href="/inventory?status=slow" />
        </div>
      </section>

      {/* Drafts waiting */}
      {snap.pending.length > 0 && (
        <Link href="/orders" className="rise lift flex items-center gap-3 rounded-[26px] border border-warning/40 bg-[#fff6e2] p-4 shadow-[0_10px_24px_-16px_rgba(154,98,0,0.5)]" style={{ ["--d" as string]: "120ms" }}>
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white text-lg shadow-sm">🧾</span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{snap.pending.length} draft{snap.pending.length > 1 ? "s" : ""} to approve</span>
            <span className="tabular block text-sm text-ink-2">{inr(pendingTotal)}</span>
          </span>
          <ArrowRight className="h-5 w-5 text-warning-text" />
        </Link>
      )}

      {/* Act now: expiry carousel */}
      <section className="rise" style={{ ["--d" as string]: "160ms" }}>
        <SectionTitle right={snap.expiring.length > 0 && <span className="text-xs text-ink-3">{snap.expiring.length} item{snap.expiring.length === 1 ? "" : "s"}</span>}>{t("expiring", L)}</SectionTitle>
        {snap.expiring.length === 0 ? (
          <Empty>All clear 👍</Empty>
        ) : (
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
            {snap.expiring.slice(0, 8).map((e) => {
              const urgent = e.risk.days_to_expiry <= 7;
              return (
                <Tilt key={e.risk.batch_id} max={6} className="paper w-[15.5rem] shrink-0 snap-start rounded-[24px] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className={cn("depth grid h-12 w-12 shrink-0 place-items-center rounded-2xl", urgent ? "bg-critical-soft text-critical" : "bg-warning-soft text-warning-text")}>
                      <div className="text-center leading-none">
                        <div className="tabular text-lg font-bold">{e.risk.expired ? "!" : e.risk.days_to_expiry}</div>
                        <div className="text-[9px] font-medium uppercase">{e.risk.expired ? "exp" : "days"}</div>
                      </div>
                    </div>
                    <div className="tabular text-right">
                      <div className="font-display text-lg font-semibold">{inr(e.risk.value_at_risk)}</div>
                      <div className="text-xs text-ink-3">{e.risk.units_at_risk} pcs</div>
                    </div>
                  </div>
                  <div className="mt-3 line-clamp-1 font-medium">{e.sku.name}</div>
                  <div className={cn("mt-3 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", ACTION_STYLE[e.action.kind])} title={e.action.detail}>
                    {e.action.label}
                  </div>
                </Tilt>
              );
            })}
          </div>
        )}
      </section>

      {/* Budget */}
      <Card delay={200} tilt>
        <BudgetMeter budget={snap.budget} />
      </Card>

      {/* Neighbour market */}
      {market && (market.recommendations.length > 0 || market.incoming.length > 0 || market.suggestions.length > 0) && (
        <Link href="/market" className="rise block" style={{ ["--d" as string]: "220ms" }}>
          <div className="paper flex items-center gap-3 rounded-[26px] p-4 transition hover:bg-surface-2">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-good-soft text-good-text">
              <Handshake className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Neighbour market</div>
              <div className="truncate text-xs text-ink-3">
                {[
                  market.incoming.length > 0 && `${market.incoming.length} request${market.incoming.length > 1 ? "s" : ""} for your stock`,
                  market.recommendations.length > 0 && `${market.recommendations.length} deal${market.recommendations.length > 1 ? "s" : ""} nearby, save ${inr(market.recommendations.reduce((x, r) => x + r.saving, 0))}`,
                  market.suggestions.length > 0 && `${market.suggestions.length} item${market.suggestions.length > 1 ? "s" : ""} you could sell`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-ink-3" />
          </div>
        </Link>
      )}

      {/* Running out */}
      <Card delay={240}>
        <SectionTitle right={<Link href="/inventory?status=out" className="text-xs font-medium text-brand">All</Link>}>{t("runningLow", L)}</SectionTitle>
        {short.length === 0 ? (
          <Empty>Shelves look full</Empty>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {short.slice(0, 8).map((r) => {
              const out = r.status === "out";
              const cover = Math.min(1, (Number.isFinite(r.stats.days_cover) ? r.stats.days_cover : 0) / 7);
              return (
                <div key={r.sku.id} className="well rounded-2xl p-3">
                  <div className="truncate text-sm font-medium">{r.sku.name}</div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white">
                      <div className={cn("bar-grow h-full rounded-full", out ? "bg-critical" : "bg-warning")} style={{ width: `${Math.max(4, cover * 100)}%` }} />
                    </div>
                    <span className={cn("tabular text-xs font-semibold", out ? "text-critical" : "text-warning-text")}>{out ? "0" : `~${Math.round(r.stats.stock)}`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Suggested order */}
      <Card delay={280}>
        <SectionTitle icon={Sparkles}>{t("suggested", L)}</SectionTitle>
        {snap.plan.lines.length === 0 ? (
          <p className="text-ink-2">{snap.pending.length ? "Your drafts cover it." : "Nothing needed right now."}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {snap.plan.lines.slice(0, 6).map((l) => (
                <span key={l.sku_id} className="well rounded-full px-3 py-1 text-[13px] text-ink">
                  {l.name.split(" ").slice(0, 2).join(" ")} <span className="text-ink-3">×{l.qty}</span>
                </span>
              ))}
              {snap.plan.lines.length > 6 && <span className="rounded-full px-2 py-1 text-xs text-ink-3">+{snap.plan.lines.length - 6} more</span>}
            </div>
            <p className="mt-3 text-xs text-ink-3">
              {snap.plan.lines.length} items from {suppliers} supplier{suppliers === 1 ? "" : "s"}
              {snap.plan.held_back.length > 0 && `. Skipping ${snap.plan.held_back.length} with expiring stock.`}
            </p>
            <div className="mt-4 flex items-center gap-3 rounded-full bg-navy p-1.5 pl-5 shadow-[0_14px_30px_-14px_rgba(14,47,63,0.7)]">
              <div className="font-display tabular min-w-0 flex-1 truncate text-xl font-semibold text-white">
                <CountUp value={snap.plan.total} prefix="₹" />
              </div>
              <CreateDraftButton label={t("createDraft", L)} variant="cta" />
            </div>
          </>
        )}
      </Card>

      {/* WhatsApp preview */}
      <Card delay={320} className="p-0">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-3 p-4">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#25d366]/15">
              <MessageCircle className="h-4.5 w-4.5 text-[#128c4a]" />
            </span>
            <span className="flex-1 text-sm font-medium">Morning WhatsApp brief</span>
            <ChevronDown className="h-4 w-4 text-ink-3 transition group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4">
            <div className="rounded-2xl rounded-tl-sm bg-[#dcf8c6] p-3 text-sm leading-relaxed whitespace-pre-wrap text-[#1f2c22] shadow-sm">{composeBrief(snap, "whatsapp", briefMarket(market)).replace(/\*/g, "")}</div>
          </div>
        </details>
      </Card>
    </div>
  );
}

function ShelfTile({ icon: Icon, label, value, tone, href }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number | string; tone: string; href: string }) {
  return (
    <Link href={href} className="paper lift flex min-w-0 flex-col items-center rounded-[22px] px-1 pb-2.5 pt-3 text-center focus-visible:outline-2 focus-visible:outline-brand">
      <span className={cn("grid h-11 w-11 place-items-center rounded-2xl", tone)}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="font-display tabular mt-1.5 max-w-full truncate text-lg font-semibold leading-tight">{typeof value === "number" ? <CountUp value={value} /> : value}</span>
      <span className="text-xs text-ink-3">{label}</span>
    </Link>
  );
}
