import { ArrowLeft, ArrowRight, BarChart3, Check, Cloud, Cpu, Languages, MapPin, MessageCircle, Minus, ShieldCheck, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Pricing · Dukaan Saathi",
  description: "Free for every kirana. Saathi Pro with the WhatsApp & Telegram bot at ₹300/month, all inclusive.",
};

/*
 * Pricing. Two shop plans (Free, Pro at ₹300/month all inclusive) plus the
 * distributor/brand side that monetises the pooled demand data. The figures in
 * the unit-economics and market sections are planning assumptions, labelled
 * as such on the page.
 */

const PRO_MONTHLY = 300;
const PRO_YEARLY = 3000;

const plans = [
  {
    name: "Free",
    tag: "Every kirana",
    price: "₹0",
    per: "forever",
    blurb: "The full stock assistant in the app. No card, no time limit.",
    cta: { label: "Set up your shop", href: "/signup" },
    featured: false,
    includes: [
      "Snap distributor bills → stock & expiry",
      "Khata & shelf photo reading",
      "Expiry risk alerts (FEFO)",
      "Weekly reorder plan under your budget",
      "Festival-aware forecasts",
      "Ask Saathi in the app (5 languages)",
      "Market: buy, sell & transfer near-expiry stock",
      "Joint orders with neighbour shops",
    ],
    excludes: ["WhatsApp & Telegram bot", "07:00 morning brief", "Reply YES to approve orders"],
  },
  {
    name: "Saathi Pro",
    tag: "Most shops pick this",
    price: `₹${PRO_MONTHLY}`,
    per: "/ month, all inclusive",
    blurb: `Everything in Free, plus Saathi on WhatsApp & Telegram. Or ₹${PRO_YEARLY.toLocaleString("en-IN")}/year (2 months free).`,
    cta: { label: "Start with Pro", href: "/signup?plan=pro" },
    featured: true,
    includes: [
      "Everything in Free",
      "WhatsApp & Telegram bot: chat, voice notes",
      "Morning brief at 07:00 with a drafted reorder",
      "Reply YES / HAAN to approve, from your number only",
      "Send bill photos straight to the bot",
      "Market & transport by button taps on WhatsApp",
      "Joint-order & deal alerts",
      "No message limits, no add-ons, GST included",
    ],
    excludes: [],
  },
  {
    name: "Distributors & brands",
    tag: "The data side",
    price: "Custom",
    per: "per pincode cluster",
    blurb: "Anonymised next-7-day demand from opted-in shops. Never shown below 3 shops per pincode.",
    cta: { label: "See insights", href: "/insights" },
    featured: false,
    includes: [
      "Pincode-level demand forecast, 7 days ahead",
      "Category trends & festival uplift",
      "Stock-out & dead-stock heat by area",
      "Beat planning for sales reps",
      "API / CSV export",
    ],
    excludes: [],
  },
];

const onboarding = [
  { day: "Day 0", title: "Sign up in 5 minutes", body: "Shop name, locality, weekly budget. No POS, no billing software to adopt." },
  { day: "Day 1", title: "First bills scanned", body: "Snap the last few distributor bills. Stock and expiry dates are in." },
  { day: "Day 3", title: "Expiry alerts start", body: "Batches that won't sell in time are flagged with what to do." },
  { day: "Day 7", title: "Useful forecasts", body: "Sales velocity from purchase gaps and “khatam” messages. First budgeted reorder." },
  { day: "Day 30", title: "Paying for itself", body: "Less dead stock, fewer stock-outs, bulk rates through joint orders." },
];

const rollout = [
  { days: "Days 0–30", phase: "Pilot", where: "Koramangala, Bengaluru", shops: "50 shops", goal: "Prove retention & ₹ saved per shop" },
  { days: "Days 31–90", phase: "City", where: "10 Bengaluru pincodes", shops: "1,000 shops", goal: "First distributor insights contracts" },
  { days: "Days 91–180", phase: "South", where: "Karnataka + Tamil Nadu", shops: "10,000 shops", goal: "Kannada & Tamil already built in" },
  { days: "Days 181–365", phase: "National", where: "Top 8 metros", shops: "1,00,000 shops", goal: "Brand partnerships, FMCG data deals" },
];

const scale = [
  { icon: Cloud, title: "Serverless", body: "Stateless Next.js on Vercel + Postgres. A new shop is a row, not a server." },
  { icon: Cpu, title: "LLM only for language", body: "Forecasts, budgets and approvals are deterministic code: cheap, testable, predictable." },
  { icon: Zap, title: "Model fallback", body: "Agent calls fall back across models with deadlines, so one provider outage isn't ours." },
  { icon: MessageCircle, title: "Channels shops already use", body: "WhatsApp & Telegram. No app install needed to get value." },
  { icon: Languages, title: "5 languages on day one", body: "Hindi, Hinglish, Kannada, Tamil, English. New ones are prompt work, not rebuilds." },
  { icon: MapPin, title: "Network effects by pincode", body: "Each shop makes joint orders, transfers and area insights better for the next." },
];

const faqs = [
  ["What does “all inclusive” mean?", "₹300 covers the bot, every message, voice note and photo, the morning brief and GST. No per-message charges, no add-ons."],
  ["Can I stay on Free?", "Yes, forever. Free has the whole stock assistant in the app. Pro adds Saathi on WhatsApp & Telegram."],
  ["How do I pay?", "UPI AutoPay monthly or yearly. Cancel any time from Settings; you drop back to Free and keep all your data."],
  ["Is my shop's data sold?", "No. Distributors only see anonymised totals from shops that opted in, and never for fewer than 3 shops in a pincode. You can download or delete all your data any time from Settings → Your data."],
];

// Illustrative unit economics at the Pro price. Costs are planning estimates.
const ARPU_YEAR = PRO_MONTHLY * 12;
const KIRANAS = 1_30_00_000; // ~13 million kiranas in India (commonly cited estimate)
const lakh = (n: number) => `${(n / 1_00_000).toLocaleString("en-IN")} lakh`;
const crore = (n: number) => `₹${(n / 1_00_00_000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;

export default function Pricing() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6">
      <header className="flex items-center gap-2.5 whitespace-nowrap">
        <Link href="/" className="mono inline-flex items-center gap-1.5 rounded-md border-2 border-transparent px-2 py-1.5 text-xs font-bold hover:border-ink hover:bg-brand">
          <ArrowLeft className="h-4 w-4" /> Dukaan Saathi
        </Link>
        <Link href="/compare" className="mono ml-auto inline-flex items-center rounded-md border-2 border-transparent px-2.5 py-1.5 text-xs font-bold hover:border-ink hover:bg-brand">
          Why Saathi
        </Link>
        <Link href="/login" className="btn-glow mono inline-flex items-center rounded-md px-4 py-1.5 text-xs font-bold transition">
          Log in
        </Link>
      </header>

      {/* Hero */}
      <section className="mt-10 max-w-3xl">
        <span className="rise mono inline-flex items-center gap-2 border-2 border-ink bg-brand px-3 py-1.5 text-xs font-bold text-ink">
          <span className="h-2 w-2 bg-ink" /> Pricing
        </span>
        <h1 className="rise mt-6 text-[2.5rem] sm:text-6xl" style={{ ["--d" as string]: "60ms" }}>
          Free for every shop. <span className="text-gradient mt-2">₹300 for the bot.</span>
        </h1>
        <p className="rise mt-6 max-w-xl font-mono text-[15px] leading-relaxed text-ink-2" style={{ ["--d" as string]: "120ms" }}>
          One flat subscription, all inclusive. Less than one expired carton of oil a month, and Saathi is built to stop several.
        </p>
      </section>

      {/* Plans */}
      <section className="mt-10 grid items-stretch gap-5 lg:grid-cols-3">
        {plans.map((p, i) => (
          <div key={p.name} className="rise min-w-0" style={{ ["--d" as string]: `${i * 60}ms` }}>
            <div className={`flex h-full flex-col rounded-md p-6 ${p.featured ? "khata" : "paper"}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-2xl font-black uppercase">{p.name}</h2>
                <span className={`mono border-2 px-2 py-0.5 text-[10px] font-bold ${p.featured ? "border-[var(--brand)] bg-brand text-brand-ink" : "border-ink"}`}>{p.tag}</span>
              </div>
              <div className="mt-5 flex items-baseline gap-2">
                <span className="tabular font-display text-5xl font-black">{p.price}</span>
                <span className="mono text-xs text-ink-2">{p.per}</span>
              </div>
              <p className="mt-3 text-sm text-ink-2">{p.blurb}</p>
              <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                {p.includes.map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <Check className={`mt-0.5 h-4 w-4 shrink-0 ${p.featured ? "text-[var(--brand)]" : "text-good-text"}`} /> {f}
                  </li>
                ))}
                {p.excludes.map((f) => (
                  <li key={f} className="flex gap-2.5 text-ink-3">
                    <Minus className="mt-0.5 h-4 w-4 shrink-0" /> {f}
                  </li>
                ))}
              </ul>
              <Link
                href={p.cta.href}
                className={`mt-7 inline-flex items-center justify-center gap-2 rounded-md px-5 py-3 font-bold transition ${p.featured ? "btn-glow text-brand-ink" : "paper hover:bg-brand-soft"}`}
              >
                {p.cta.label} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ))}
      </section>
      <p className="mono mt-5 text-[11px] text-ink-3">Prices in INR, GST included. Cancel any time; your data stays on Free.</p>

      {/* Onboarding days */}
      <section className="mt-20">
        <SectionHead kicker="Time to value" title="Useful in the first week" />
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {onboarding.map((s, i) => (
            <li key={s.day} className="rise paper rounded-md p-5" style={{ ["--d" as string]: `${i * 50}ms` }}>
              <span className={`mono inline-block border-2 border-ink px-2 py-0.5 text-xs font-bold ${i === onboarding.length - 1 ? "bg-brand" : ""}`}>{s.day}</span>
              <div className="mt-3 font-display text-base font-black uppercase leading-tight">{s.title}</div>
              <p className="mt-2 text-[13px] text-ink-2">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Rollout */}
      <section className="mt-20">
        <SectionHead kicker="Go-to-market" title="365-day rollout" sub="Pincode by pincode: each cluster unlocks joint orders and sellable demand data before we move on." />
        <div className="mt-8 grid gap-3 lg:grid-cols-4">
          {rollout.map((r, i) => (
            <div key={r.days} className={`rise rounded-md p-5 ${i === rollout.length - 1 ? "khata" : "paper"}`} style={{ ["--d" as string]: `${i * 60}ms` }}>
              <div className="mono text-xs font-bold">{r.days}</div>
              <div className="mt-2 font-display text-2xl font-black uppercase">{r.phase}</div>
              <div className="tabular mt-4 font-display text-3xl font-black">{r.shops}</div>
              <div className="mt-1 flex items-center gap-1.5 text-sm text-ink-2">
                <MapPin className="h-3.5 w-3.5" /> {r.where}
              </div>
              <p className="mono mt-4 border-t-2 border-[var(--border)] pt-3 text-[11px] text-ink-2">{r.goal}</p>
            </div>
          ))}
        </div>
        <p className="mono mt-4 text-[11px] text-ink-3">Shop counts are rollout targets.</p>
      </section>

      {/* Venture math */}
      <section className="mt-20">
        <SectionHead kicker="Why it's venture scale" title="The numbers" />
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric value="1.3 Cr" label="kiranas in India" note="~13M, commonly cited estimate" highlight />
          <Metric value={`₹${ARPU_YEAR.toLocaleString("en-IN")}`} label="Pro revenue per shop / year" note={`₹${PRO_MONTHLY} × 12`} />
          <Metric value="~80%" label="target gross margin" note="Deterministic core; LLM calls only for language" />
          <Metric value="2-sided" label="revenue" note="Shops pay for Pro, distributors pay for demand data" />
        </div>

        <div className="mt-6 overflow-x-auto paper rounded-md">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="mono border-b-2 border-ink bg-surface-2 text-[11px]">
                <th className="p-4">Pro adoption</th>
                <th className="p-4">Paying shops</th>
                <th className="p-4">Subscription ARR</th>
                <th className="p-4">+ Distributor data</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {[0.001, 0.01, 0.05].map((share) => {
                const shops = KIRANAS * share;
                return (
                  <tr key={share} className="border-b-2 border-surface-3 last:border-0">
                    <td className="p-4 font-bold">{(share * 100).toLocaleString("en-IN")}% of kiranas</td>
                    <td className="p-4">{shops >= 1_00_000 ? lakh(shops) : shops.toLocaleString("en-IN")}</td>
                    <td className="p-4 font-display text-lg font-black">{crore(shops * ARPU_YEAR)}</td>
                    <td className="p-4 text-ink-2">Per-cluster contracts on top</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mono mt-4 text-[11px] text-ink-3">Illustrative model at the ₹{PRO_MONTHLY}/month list price. Not a forecast.</p>
      </section>

      {/* Scalability */}
      <section className="mt-20">
        <SectionHead kicker="Built to scale" title="From 50 shops to 1 lakh on the same stack" />
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {scale.map((s, i) => (
            <li key={s.title} className="rise paper rounded-md p-5" style={{ ["--d" as string]: `${i * 40}ms` }}>
              <span className="grid h-10 w-10 place-items-center rounded-md border-2 border-ink bg-brand">
                <s.icon className="h-5 w-5" />
              </span>
              <div className="mt-4 font-display text-lg font-black uppercase">{s.title}</div>
              <p className="mt-1 text-[13px] text-ink-2">{s.body}</p>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-3 paper rounded-md p-5 text-sm">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <span>
            Guardrails in code, not prompts: orders never exceed the owner&apos;s budget and need the owner&apos;s approval, at any scale.
          </span>
        </div>
      </section>

      {/* FAQ */}
      <section className="mt-20 grid gap-8 lg:grid-cols-[1fr_1.4fr]">
        <SectionHead kicker="Questions" title="Plain answers" />
        <dl className="grid gap-3">
          {faqs.map(([q, a]) => (
            <div key={q} className="paper rounded-md p-5">
              <dt className="font-bold">{q}</dt>
              <dd className="mt-1.5 text-sm text-ink-2">{a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Final CTA */}
      <section className="mt-20 khata flex flex-col items-start gap-5 rounded-md p-8 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-3xl font-black uppercase">Start free today.</h2>
          <p className="mono mt-2 text-xs text-ink-2">Upgrade to Pro when you want Saathi on WhatsApp.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/signup" className="btn-glow inline-flex items-center gap-2 rounded-md px-6 py-3.5 font-bold text-brand-ink">
            Set up your shop <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href="/insights" className="inline-flex items-center gap-2 rounded-md border-2 border-[var(--border-strong)] px-6 py-3.5 font-bold">
            <BarChart3 className="h-4 w-4" /> For distributors
          </Link>
        </div>
      </section>
    </main>
  );
}

function SectionHead({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <div>
      <span className="mono text-xs font-bold text-brand-text">{kicker}</span>
      <h2 className="mt-2 text-3xl font-black uppercase sm:text-4xl">{title}</h2>
      {sub && <p className="mt-3 max-w-2xl text-sm text-ink-2">{sub}</p>}
    </div>
  );
}

function Metric({ value, label, note, highlight }: { value: string; label: string; note: string; highlight?: boolean }) {
  return (
    <div className={`paper rounded-md p-5 ${highlight ? "bg-brand" : ""}`}>
      <div className="tabular font-display text-4xl font-black">{value}</div>
      <div className="mt-2 text-sm font-bold">{label}</div>
      <div className="mono mt-1 text-[10.5px] text-ink-2">{note}</div>
    </div>
  );
}
