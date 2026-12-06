import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import type { BudgetView } from "@/lib/guardrails";
import { t } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { cn, inr } from "@/lib/util";
import { CountUp } from "./count-up";

/** `tilt` is accepted for old call sites and ignored: the 3D hover was retired. */
export function Card({ className, children, delay = 0 }: { className?: string; children: React.ReactNode; delay?: number; tilt?: boolean }) {
  // Entrance stagger is capped so content further down never waits long.
  const delayStyle = { ["--d" as string]: `${Math.min(delay, 160)}ms` };
  return (
    <section className={cn("rise paper rounded-[22px] p-4", className)} style={delayStyle}>
      {children}
    </section>
  );
}

export function SectionTitle({ children, right, icon: Icon }: { children: React.ReactNode; right?: React.ReactNode; icon?: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink">
        {Icon && <Icon className="h-4 w-4 text-ink-3" />}
        {children}
      </h2>
      {right}
    </div>
  );
}

type Tone = "critical" | "warning" | "good" | "neutral" | "brand";

const toneClass: Record<Tone, string> = {
  critical: "bg-critical-soft text-critical",
  warning: "bg-warning-soft text-warning-text",
  good: "bg-good-soft text-good-text",
  neutral: "bg-surface-3 text-ink-2",
  brand: "bg-brand-soft text-brand",
};

const toneIcon: Record<Tone, React.ComponentType<{ className?: string }> | null> = {
  critical: CircleAlert,
  warning: AlertTriangle,
  good: CheckCircle2,
  neutral: null,
  brand: null,
};

/** Status always travels as icon + label, never colour alone. */
export function Badge({ tone = "neutral", children, icon = true }: { tone?: Tone; children: React.ReactNode; icon?: boolean }) {
  const Icon = icon ? toneIcon[tone] : null;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", toneClass[tone])}>
      {Icon && <Icon className="h-3.5 w-3.5" />}
      {children}
    </span>
  );
}

export function Stat({ label, value, sub, tone, prefix }: { label: string; value: number | string; sub?: string; tone?: Tone; prefix?: string }) {
  const Icon = tone ? toneIcon[tone] : null;
  return (
    <div className="paper rounded-[18px] p-3">
      <div className="flex items-center gap-1 text-xs text-ink-3">
        {Icon && <Icon className={cn("h-3.5 w-3.5 shrink-0", tone === "critical" && "text-critical", tone === "warning" && "text-warning-text", tone === "good" && "text-good-text")} />}
        <span className="truncate">{label}</span>
      </div>
      <div className="tabular mt-1 text-xl font-semibold tracking-tight text-ink">{typeof value === "number" ? <CountUp value={value} prefix={prefix} /> : value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-ink-3">{sub}</div>}
    </div>
  );
}

/*
 * Buttons: every pressable scales to 0.97 on :active (160ms ease-out, from the
 * theme default), so the press registers under the finger, not on release.
 */
const press = "transition-[transform,background-color,color,box-shadow,opacity] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";

export const btn = {
  primary: `btn-glow inline-flex items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-[15px] font-semibold text-brand-ink disabled:shadow-none ${press}`,
  secondary: `paper inline-flex items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-sm font-semibold text-ink hover:bg-surface-2 ${press}`,
  cta: `btn-marigold inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-white ${press}`,
  ghost: `inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink ${press}`,
  danger: `paper inline-flex items-center justify-center gap-2 rounded-[14px] px-4 py-3 text-sm font-semibold text-critical hover:bg-critical-soft ${press}`,
};

export const input =
  "w-full rounded-[14px] bg-surface px-3.5 py-3 text-ink shadow-[0_0_0_1px_var(--border-strong)] outline-none transition-[box-shadow] placeholder:text-ink-3 focus:shadow-[0_0_0_1px_var(--brand),0_0_0_4px_var(--brand-soft)]";

/**
 * Weekly budget: approved spend + khata reserve as filled segments, the rest
 * as remaining track. Legend carries identity; segments animate in.
 */
/**
 * Weekly budget: approved orders, drafts waiting for approval, the khata reserve, and what's left.
 * Drafts aren't spent yet, but "left" excludes them so it matches the suggested order.
 */
export function BudgetMeter({ budget, pending = 0, lang = "en" }: { budget: BudgetView; pending?: number; lang?: Lang }) {
  const total = Math.max(1, budget.weekly_budget);
  const spent = Math.min(budget.committed_7d, total);
  const drafts = Math.min(Math.max(0, pending), budget.available);
  const reserve = Math.min(budget.credit_reserve, total - spent - drafts);
  const left = Math.max(0, budget.available - drafts);
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-xs text-ink-3">{t("leftThisWeek", lang)}</div>
          <div className="tabular text-3xl font-semibold tracking-[-0.03em]">
            <CountUp value={left} prefix="₹" />
          </div>
        </div>
        <div className="tabular pb-1 text-xs text-ink-3">{t("ofBudget", lang, { x: inr(budget.weekly_budget) })}</div>
      </div>
      <div
        className="mt-3 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-track"
        role="img"
        aria-label={`${t("approved", lang)} ${inr(spent)}, ${t("drafts", lang)} ${inr(drafts)}, ${t("khataReserve", lang)} ${inr(reserve)}, ${t("left", lang)} ${inr(left)}`}
      >
        {spent > 0 && <div className="bar-grow h-full rounded-l-full bg-series-1" style={{ width: pct(spent) }} title={`${t("approved", lang)}: ${inr(spent)}`} />}
        {drafts > 0 && (
          <div className={cn("bar-grow h-full bg-warning", spent <= 0 && "rounded-l-full")} style={{ width: pct(drafts), ["--d" as string]: "200ms" }} title={`${t("drafts", lang)}: ${inr(drafts)}`} />
        )}
        {reserve > 0 && (
          <div className={cn("bar-grow h-full bg-series-2", spent <= 0 && drafts <= 0 && "rounded-l-full")} style={{ width: pct(reserve), ["--d" as string]: "350ms" }} title={`${t("khataReserve", lang)}: ${inr(reserve)}`} />
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <Legend color="bg-series-1" label={t("approved", lang)} value={spent} />
        {drafts > 0 && <Legend color="bg-warning" label={t("drafts", lang)} value={drafts} />}
        <Legend color="bg-series-2" label={t("khataReserve", lang)} value={reserve} />
        <Legend color="bg-track ring-1 ring-line-strong" label={t("left", lang)} value={left} />
      </div>
    </div>
  );
}

function Legend({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-full", color)} />
      {label} <span className="tabular text-ink">{inr(value)}</span>
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="well rounded-[16px] px-3 py-5 text-center text-sm text-ink-2">{children}</p>;
}
