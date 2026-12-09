import { ArrowDown, ArrowRight, BarChart3, Camera, CheckCheck, MessageCircle, Users } from "lucide-react";
import Link from "next/link";
import { HeroShowcase } from "@/components/hero-showcase";
import { ShopPicker } from "@/components/shop-picker";
import { Tilt } from "@/components/tilt";
import { ensureSeeded, getStore, isMissingSchema } from "@/lib/db";

export const dynamic = "force-dynamic";

const features = [
  { icon: Camera, title: "Snap bills", body: "Stock & expiry, no typing" },
  { icon: MessageCircle, title: "WhatsApp it", body: "“Maggi khatam” is enough" },
  { icon: CheckCheck, title: "You approve", body: "Never over your budget" },
  { icon: Users, title: "Buy together", body: "Bulk rates with neighbours" },
];

export default async function Home() {
  const store = getStore();
  try {
    await ensureSeeded(store);
  } catch (e) {
    if (isMissingSchema(e)) return <SetupNeeded />;
    throw e;
  }
  const shops = (await store.listShops()).filter((s) => s.is_demo);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6">
      <header className="relative z-30 flex items-center gap-2.5 whitespace-nowrap">
        <span className="grid h-9 w-9 place-items-center rounded-md bg-ink font-display text-sm text-[var(--brand)]">DS</span>
        <span className="font-display text-lg font-black uppercase tracking-tight">
          Dukaan <span className="border-2 border-ink bg-brand px-1">Saathi</span>
        </span>
        <Link href="/compare" className="mono hidden sm:ml-auto items-center rounded-md border-2 border-transparent px-2.5 py-1.5 text-xs font-bold text-ink transition hover:border-ink hover:bg-brand sm:inline-flex sm:px-3">
          Why Saathi
        </Link>
        <Link href="/pricing" className="mono ml-auto sm:ml-0 inline-flex items-center rounded-md border-2 border-transparent px-2.5 py-1.5 text-xs font-bold text-ink transition hover:border-ink hover:bg-brand sm:px-3">
          Pricing
        </Link>
        <Link href="/insights" className="mono inline-flex items-center gap-1.5 rounded-md border-2 border-transparent px-2.5 py-1.5 text-xs font-bold text-ink transition hover:border-ink hover:bg-brand sm:px-3" aria-label="For distributors">
          <BarChart3 className="h-4 w-4" /> <span className="hidden lg:inline">For distributors</span>
        </Link>
        <Link href="/login" className="btn-glow mono inline-flex items-center rounded-md px-4 py-1.5 text-xs font-bold transition">
          Log in
        </Link>
      </header>

      {/* Ticker */}
      <div className="relative z-20 -mx-4 mt-5 overflow-hidden border-y-2 border-ink bg-ink py-2.5 sm:mx-0 sm:border-2" aria-hidden>
        <div className="marquee flex w-max gap-10 whitespace-nowrap font-mono text-xs font-bold uppercase tracking-[0.25em]">
          {[0, 1].map((k) => (
            <div key={k} className="flex gap-10">
              {["Snap a bill", "★ No dead stock", "Owner approves", "★ Within budget", "WhatsApp native", "★ Buy with neighbours"].map((w, i) => (
                <span key={w} className={i % 2 ? "text-white" : "text-[var(--brand)]"}>
                  {w}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Hero: copy + 3D shelf */}
      <section className="relative z-0 grid items-center lg:min-h-[640px] lg:grid-cols-[1fr_1.1fr]">
        <div className="relative z-10 order-2 min-w-0 pt-2 lg:order-1 lg:pt-0">
          <span className="rise mono inline-flex items-center gap-2 border-2 border-ink bg-brand px-3 py-1.5 text-xs font-bold text-ink">
            <span className="h-2 w-2 bg-ink" /> AI stock assistant / kiranas
          </span>
          <h1 className="rise mt-6 text-[2.7rem] sm:text-6xl lg:text-[5.2rem]" style={{ ["--d" as string]: "60ms" }}>
            Stop losing money to <span className="text-gradient mt-2">dead stock.</span>
          </h1>
          <p className="rise mt-6 max-w-md font-mono text-[15px] leading-relaxed text-ink-2" style={{ ["--d" as string]: "120ms" }}>
            Knows what&apos;s expiring, what&apos;s running out, and what to order, from the bills you already have.
          </p>
          <div className="rise mt-8 flex flex-wrap gap-3" style={{ ["--d" as string]: "180ms" }}>
            <Link href="/signup" className="btn-glow inline-flex items-center gap-2 rounded-md px-6 py-4 text-lg font-bold text-brand-ink transition-[transform,background-color]">
              Set up your shop <ArrowRight className="h-4 w-4" />
            </Link>
            <a href="#demo" className="inline-flex items-center gap-2 rounded-md paper px-6 py-4 text-lg font-bold transition-[transform,background-color] hover:bg-brand-soft">
              Try a demo <ArrowDown className="h-4 w-4" />
            </a>
          </div>
        </div>

        <div className="relative order-1 -mx-4 h-[420px] overflow-hidden sm:h-[520px] lg:order-2 lg:mx-0 lg:h-[680px] lg:overflow-visible">
          <HeroShowcase />
                  </div>
      </section>

      {/* Numbers */}
      <section className="mt-14 grid grid-cols-3 gap-3 lg:mt-4">
        {[
          ["15–20%", "of capital stuck in dead stock"],
          ["₹5–10k", "expires every month"],
          ["1 week", "to start helping"],
        ].map(([v, l], i) => (
          <div key={l} className="rise min-w-0" style={{ ["--d" as string]: `${i * 60}ms` }}>
            <Tilt className={`h-full paper rounded-md p-3.5 sm:p-6 ${i === 0 ? "bg-brand" : ""}`}>
              <div className="tabular whitespace-nowrap font-display text-[1.3rem] font-black sm:text-5xl">{v}</div>
              <div className="mono mt-2 text-[10px] text-ink-2 sm:text-xs">{l}</div>
            </Tilt>
          </div>
        ))}
      </section>

      {/* Features + demo */}
      <section className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_1.05fr]">
        <ul className="grid min-w-0 grid-cols-2 gap-3">
          {features.map((f, i) => (
            <li key={f.title} className="rise min-w-0" style={{ ["--d" as string]: `${i * 50}ms` }}>
              <Tilt className="h-full paper rounded-md p-4 sm:p-5">
                <span className="grid h-11 w-11 place-items-center rounded-md border-2 border-ink bg-brand text-ink">
                  <f.icon className="h-5 w-5" />
                </span>
                <div className="mt-4 font-display text-lg font-black uppercase">{f.title}</div>
                <div className="mt-1 font-mono text-[13px] text-ink-2">{f.body}</div>
              </Tilt>
            </li>
          ))}
        </ul>

        <div id="demo" className="rise min-w-0 scroll-mt-6" style={{ ["--d" as string]: "120ms" }}>
          <Tilt className="paper rounded-md p-5 sm:p-6">
            <h2 className="text-2xl font-black uppercase">Try a demo shop</h2>
            <p className="mono mb-5 mt-1 text-[10.5px] text-ink-3">No sign-up · Koramangala, Bengaluru · 6 weeks of data</p>
            <div className="depth-sm">
              <ShopPicker shops={shops.map((s) => ({ id: s.id, name: s.name, owner_name: s.owner_name, locality: s.locality }))} />
            </div>
            {store.kind === "memory" && <p className="mt-4 text-xs text-ink-3">Demo mode: data resets on restart.</p>}
          </Tilt>
        </div>
      </section>

      {/* Pricing teaser */}
      <section className="mt-6 khata flex flex-col gap-5 rounded-md p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div>
          <span className="mono text-xs font-bold text-[var(--brand)]">Pricing</span>
          <h2 className="mt-2 text-2xl font-black uppercase sm:text-3xl">Free in the app. ₹300/month for the bot.</h2>
          <p className="mono mt-2 text-xs text-ink-2">Saathi Pro: WhatsApp &amp; Telegram, morning brief, YES-to-approve. All inclusive.</p>
        </div>
        <Link href="/pricing" className="btn-glow inline-flex shrink-0 items-center gap-2 rounded-md px-6 py-3.5 font-bold text-brand-ink">
          See plans <ArrowRight className="h-4 w-4" />
        </Link>
      </section>

      <footer className="mono mt-10 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-ink-3">
        <Link href="/privacy" className="underline underline-offset-2 hover:text-ink">Privacy notice</Link>
        <Link href="/pricing" className="underline underline-offset-2 hover:text-ink">Pricing</Link>
        <Link href="/compare" className="underline underline-offset-2 hover:text-ink">Why Saathi</Link>
      </footer>
    </main>
  );
}

function SetupNeeded() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold">One step left</h1>
      <p className="mt-2 text-ink-2">Supabase is connected, but some tables or columns are missing.</p>
      <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-ink-2">
        <li>Supabase → SQL Editor → New query</li>
        <li>
          Run <code className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">supabase/migrations/0001_init.sql</code>, then{" "}
          <code className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">0002_accounts.sql</code> and{" "}
          <code className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">0003_marketplace.sql</code> through{" "}
          <code className="rounded bg-surface-2 px-1.5 py-0.5 text-ink">0010_privacy.sql</code>, in order (skip any you&apos;ve already run)
        </li>
        <li>Reload this page</li>
      </ol>
    </main>
  );
}
