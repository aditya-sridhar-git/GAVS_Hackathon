import { ArrowLeft, ArrowRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Why Saathi · Dukaan Saathi",
  description: "Dukaan Saathi compared with Vyapar, myBillBook, Khatabook, OkCredit, Flipkart Wholesale's WhatsApp bot, KiranaPro and Kirana AI.",
};

/*
 * Named competitor comparison. Every competitor cell comes from the vendor's
 * own pages, app listings or press coverage (linked in `sources`), as of
 * December 2026. "—" means not offered or not found in public information;
 * never fill a cell from assumption. Keep "beats us at" honest.
 */

type Tone = "us" | "yes" | "part" | "no";
type Cell = [Tone, string];

const features = ["How stock gets in", "Expiry", "What to reorder", "Spend control", "On WhatsApp", "Neighbour shops", "Price"];

const rows: { name: string; kind: string; cells: Cell[] }[] = [
  {
    name: "Dukaan Saathi",
    kind: "AI stock assistant",
    cells: [
      ["us", "Photo of the distributor bill, khata page or shelf; voice note"],
      ["us", "Per batch: units that won't sell in time, ₹ at risk, what to do"],
      ["us", "Plan from inferred sales + festivals, within budget"],
      ["us", "Hard weekly budget cap; owner approves every order"],
      ["us", "Full bot: chat, voice, bill photos, reply YES to approve"],
      ["us", "Joint bulk orders, near-expiry transfers"],
      ["us", "Free · Pro ₹300/month"],
    ],
  },
  {
    name: "Vyapar",
    kind: "GST billing & inventory",
    cells: [
      ["part", "Typed or barcode, at billing and purchase entry"],
      ["yes", "Batch expiry with near-expiry alerts"],
      ["part", "Low-stock alerts at levels you set"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["yes", "Free basic mobile; paid ≈ ₹1,600–4,900/yr"],
    ],
  },
  {
    name: "myBillBook",
    kind: "GST billing & inventory",
    cells: [
      ["part", "Typed or barcode; batches entered at purchase"],
      ["yes", "Batch & expiry reports"],
      ["part", "Reorder-level alerts"],
      ["no", "—"],
      ["part", "Low-stock alerts"],
      ["no", "—"],
      ["yes", "≈ ₹399–3,990/yr"],
    ],
  },
  {
    name: "Khatabook",
    kind: "Digital khata",
    cells: [
      ["part", "Typed entries; inventory is limited"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["yes", "Free ledger"],
    ],
  },
  {
    name: "OkCredit",
    kind: "Digital khata",
    cells: [
      ["no", "Sales & udhaar entries; no inventory module found"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["part", "Invoice sharing"],
      ["no", "—"],
      ["yes", "Free with ads; ₹30–99 per 30 days"],
    ],
  },
  {
    name: "Flipkart Wholesale bot",
    kind: "B2B ordering on WhatsApp (Sarvam AI)",
    cells: [
      ["no", "Not a stock tool"],
      ["no", "—"],
      ["part", "Browse & order from Flipkart's catalogue"],
      ["no", "—"],
      ["yes", "Voice ordering in regional languages, pay in chat"],
      ["no", "—"],
      ["yes", "Free; Flipkart earns on what you buy"],
    ],
  },
  {
    name: "KiranaPro",
    kind: "Customer orders via ONDC",
    cells: [
      ["no", "Not a stock tool"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["no", "Store terms not public"],
    ],
  },
  {
    name: "Kirana AI (YC)",
    kind: "Camera-based AI store manager, US",
    cells: [
      ["part", "On-site cameras + GPU watch the shelves"],
      ["no", "—"],
      ["part", "Out-of-stock alerts; ordering planned"],
      ["no", "—"],
      ["no", "—"],
      ["no", "—"],
      ["no", "Not public · YC lists it as acquired"],
    ],
  },
];

const profiles = [
  {
    name: "Vyapar",
    what: "GST billing, accounting and inventory app for small businesses. Says it's trusted by 1.5 crore+ business owners.",
    beatsUs: "Full GST invoicing and accounts, a desktop app, and years of polish. Saathi doesn't make invoices.",
    diff: "Vyapar's stock is right only if every sale is billed, and most kiranas don't bill every packet. Saathi infers sales from the purchase bills they already get, caps spending at a budget and waits for the owner's YES.",
  },
  {
    name: "myBillBook",
    what: "GST billing and inventory with batch, expiry and low-stock alerts.",
    beatsUs: "Invoicing and reports for shops that already bill.",
    diff: "Its alerts fire when stock crosses a level you set yourself. Saathi works out the level from how fast each item sells, includes festival demand, and turns it into a budgeted order.",
  },
  {
    name: "Khatabook",
    what: "The best-known digital bahi khata: customer credit and reminders, now with basic billing.",
    beatsUs: "Huge install base and trust for udhaar tracking.",
    diff: "Tracks money owed, not stock. Saathi reads khata pages too, and holds back 20% of outstanding credit before planning any purchase.",
  },
  {
    name: "OkCredit",
    what: "Udhaar khata with one-tap billing and WhatsApp invoice sharing.",
    beatsUs: "Very low price and simple credit workflows.",
    diff: "No inventory module found, so nothing on expiry or reordering.",
  },
  {
    name: "Flipkart Wholesale bot",
    what: "Flipkart's WhatsApp bot, built with Sarvam AI, for voice ordering from Flipkart Wholesale in regional languages.",
    beatsUs: "Flipkart's catalogue, logistics and payments in one chat. The closest to Saathi in interface.",
    diff: "It's a seller's channel: it helps you buy from Flipkart. Saathi is on the shop's side, decides how much to buy (and what not to), and works with any distributor.",
  },
  {
    name: "KiranaPro",
    what: "ONDC app that brings 10–20 minute delivery orders from nearby customers to kiranas.",
    beatsUs: "Brings new customer demand to the shop.",
    diff: "Complementary, not competing: it's the front of the shop, Saathi is the stockroom behind it. More orders make stock-outs and dead stock costlier.",
  },
  {
    name: "Kirana AI (YC)",
    what: "US startup from Y Combinator: on-site cameras for theft detection and out-of-stock alerts. YC lists it as acquired.",
    beatsUs: "Real-time shelf visibility.",
    diff: "Needs cameras and a GPU in the store, built for US grocery stores. Saathi needs a phone and a photo of a bill.",
  },
];

const sources: [string, string][] = [
  ["Vyapar: grocery billing (batch & expiry)", "https://vyaparapp.in/grocery-billing-software"],
  ["Vyapar: low stock alerts", "https://vyaparapp.in/use-cases/low-stock-alerts"],
  ["myBillBook: inventory software", "https://mybillbook.in/s/best-inventory-management-software/"],
  ["Billing app pricing compared (Vanij)", "https://vanijbill.com/blog/billing-app-pricing-compared/"],
  ["Small-shop billing software, 2026 (Hisab Expert)", "https://hisabexpert.com/blog/best-billing-software-small-shops-india"],
  ["Khatabook on Capterra", "https://www.capterra.in/software/197475/khatabook"],
  ["OkCredit on the App Store", "https://apps.apple.com/app/id1488748286"],
  ["Flipkart × Sarvam AI WhatsApp ordering (MIT Sloan ME)", "https://www.mitsloanme.com/article/flipkart-brings-voice-led-wholesale-ordering-to-whatsapp-with-sarvam-ai/"],
  ["KiranaPro (Inc42)", "https://inc42.com/startups/how-kiranapro-is-empowering-local-stores-to-stand-strong-against-q-commerce-giants/"],
  ["Kirana AI (Y Combinator)", "https://www.ycombinator.com/companies/kirana-ai"],
];

const toneClass: Record<Tone, string> = {
  us: "bg-brand-soft font-semibold text-ink",
  yes: "text-ink",
  part: "text-ink-2",
  no: "text-ink-3",
};

export default function Compare() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6">
      <header className="flex items-center gap-2.5 whitespace-nowrap">
        <Link href="/" className="mono inline-flex items-center gap-1.5 rounded-md border-2 border-transparent px-2 py-1.5 text-xs font-bold hover:border-ink hover:bg-brand">
          <ArrowLeft className="h-4 w-4" /> Dukaan Saathi
        </Link>
        <Link href="/pricing" className="mono ml-auto inline-flex items-center rounded-md border-2 border-transparent px-2.5 py-1.5 text-xs font-bold hover:border-ink hover:bg-brand">
          Pricing
        </Link>
        <Link href="/login" className="btn-glow mono inline-flex items-center rounded-md px-4 py-1.5 text-xs font-bold transition">
          Log in
        </Link>
      </header>

      {/* Hero */}
      <section className="mt-10 max-w-3xl">
        <span className="rise mono inline-flex items-center gap-2 border-2 border-ink bg-brand px-3 py-1.5 text-xs font-bold text-ink">
          <span className="h-2 w-2 bg-ink" /> Why Saathi
        </span>
        <h1 className="rise mt-6 text-[2.5rem] sm:text-6xl" style={{ ["--d" as string]: "60ms" }}>
          Others record the shop. <span className="text-gradient mt-2">Saathi runs the stockroom.</span>
        </h1>
        <p className="rise mt-6 max-w-xl font-mono text-[15px] leading-relaxed text-ink-2" style={{ ["--d" as string]: "120ms" }}>
          Vyapar and myBillBook need every sale billed. Khatabook and OkCredit track credit. Flipkart&apos;s bot wants you to buy. Saathi decides what to order, what to clear and what to hold back, within your budget.
        </p>
      </section>

      {/* Matrix: named competitors */}
      <section className="mt-12">
        <div className="overflow-x-auto paper rounded-md">
          <table className="w-full min-w-[1080px] text-left text-[13px] leading-snug">
            <thead>
              <tr className="border-b-2 border-ink bg-surface-2">
                <th className="sticky left-0 z-10 w-[170px] bg-surface-2 p-3" />
                {features.map((f) => (
                  <th key={f} className="p-3 font-display text-[11px] font-black uppercase">
                    {f}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={r.name} className={`border-b-2 last:border-0 ${ri === 0 ? "border-ink" : "border-surface-3"}`}>
                  <th scope="row" className={`sticky left-0 z-10 p-3 align-top ${ri === 0 ? "bg-brand" : "bg-surface"}`}>
                    <div className="font-display text-sm font-black uppercase leading-tight">{r.name}</div>
                    <div className="mono mt-1 text-[10px] font-normal text-ink-3">{r.kind}</div>
                  </th>
                  {r.cells.map(([tone, text], ci) => (
                    <td key={ci} className={`p-3 align-top ${toneClass[tone]}`}>
                      {text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mono mt-4 text-[11px] text-ink-3">
          From each company&apos;s public pages, app listings and press, Dec 2026. “—” means not offered or not found. Competitor prices vary by source and plan.
        </p>
      </section>

      {/* Named profiles */}
      <section className="mt-20">
        <SectionHead kicker="One by one" title="What each does, and the difference" />
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          {profiles.map((c, i) => (
            <article key={c.name} className="rise paper flex flex-col rounded-md p-6" style={{ ["--d" as string]: `${i * 40}ms` }}>
              <h3 className="font-display text-xl font-black uppercase">{c.name}</h3>
              <p className="mt-2 text-sm text-ink-2">{c.what}</p>
              <dl className="mt-5 grid gap-3 text-sm">
                <Row label="Beats us at">{c.beatsUs}</Row>
                <Row label="Difference">{c.diff}</Row>
              </dl>
            </article>
          ))}
          <article className="khata flex flex-col justify-center rounded-md p-6">
            <h3 className="font-display text-xl font-black uppercase">The gap we fill</h3>
            <p className="mt-3 text-sm text-ink-2">
              None of these tell a kirana <em>how much</em> to buy this week, from records it already has, without going over a budget, and only with the owner&apos;s yes. That&apos;s Saathi.
            </p>
          </article>
        </div>
      </section>

      {/* CTA */}
      <section className="mt-20 khata flex flex-col items-start gap-5 rounded-md p-8 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-3xl font-black uppercase">Already use Vyapar or Khatabook?</h2>
          <p className="mono mt-2 text-xs text-ink-2">Keep them. Saathi works alongside, from the bills you already have.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/signup" className="btn-glow inline-flex items-center gap-2 rounded-md px-6 py-3.5 font-bold text-brand-ink">
            Set up free <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href="/pricing" className="inline-flex items-center gap-2 rounded-md border-2 border-[var(--border-strong)] px-6 py-3.5 font-bold">
            See pricing
          </Link>
        </div>
      </section>

      {/* Sources */}
      <section className="mt-12">
        <h2 className="mono text-xs font-bold">Sources</h2>
        <ul className="mt-3 grid gap-1.5 text-[12px] text-ink-2 sm:grid-cols-2">
          {sources.map(([label, href]) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline decoration-ink-3 underline-offset-2 hover:bg-brand-soft">
                {label} <ExternalLink className="h-3 w-3" />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_1fr] gap-3">
      <dt className="mono text-[11px] font-bold text-ink-3">{label}</dt>
      <dd className="text-ink-2">{children}</dd>
    </div>
  );
}

function SectionHead({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div>
      <span className="mono text-xs font-bold text-brand-text">{kicker}</span>
      <h2 className="mt-2 text-3xl font-black uppercase sm:text-4xl">{title}</h2>
    </div>
  );
}
