# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Dukaan Saathi: an agentic stock assistant for Indian kirana shops. It is a Next.js 15 (App Router) + React 19 + Tailwind 4 PWA deployed on Vercel. Gemini (`@google/genai`) does the language work, Supabase stores the data, and owners use it from WhatsApp (Twilio) and Telegram as well as the web app. README.md describes the features and the deployment steps.

## Commands

```bash
npm run dev            # next dev --turbopack, http://localhost:3000
npm run build
npm run lint           # eslint (flat config, next/core-web-vitals + next/typescript)
npm test               # vitest run (all tests/**/*.test.ts, node environment)
npx vitest run tests/joint.test.ts          # one file
npx vitest run tests/joint.test.ts -t "pledge"   # tests whose name matches
npx tsc --noEmit       # type-check
```

Every env var is optional (see `.env.example`). With none set, the app runs on an in-memory store seeded with three demo Koramangala shops and six weeks of synthetic history. `NEXT_DIST_DIR` lets a second local server use its own build folder.

## Architecture

**Core principle: the LLM handles language, and deterministic code handles numbers, budgets and approvals.** The two hard rules live in `lib/guardrails.ts` and are never left to a prompt:
1. Purchases never exceed the owner's weekly cash budget, minus a 20% reserve against outstanding khata credit.
2. The owner approves every order. The agent and the cron job can only create drafts.

The agent has no tool to approve or place orders, or to change the budget. Don't add one. Anything that commits a shop's money runs inside `withShopLock` (`lib/shop-lock.ts`), and approval re-checks the budget after saving.

### Persistence: `lib/db/`
- `store.ts` defines the `Store` interface, the only persistence boundary. It has two implementations: `memory.ts` (`MemoryStore`) and `supabase.ts` (`SupabaseStore`, which calls PostgREST with the service-role key on the server only).
- `index.ts` `getStore()` picks Supabase when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set, and keeps the instance on `globalThis` so in-memory data survives hot reloads. `ensureSeeded()` creates the demo shops (`is_demo`) and demo market listings. Real shops are never touched by seeding or "Reset demo data".
- **Adding a persisted feature** touches four places: the method on `Store`, both implementations, and a new numbered SQL file in `supabase/migrations/` (also listed in README's deploy step). Migrations are run manually in the Supabase SQL editor. `isMissingSchema()` detects a migration that hasn't been run.

### Deterministic core: `lib/` (unit-tested)
- `snapshot.ts` `buildSnapshot(store, shopId, now)` assembles the per-shop view (stock, forecast, expiry risk, budget, pending drafts). Most features start from it.
- `forecast.ts` infers sales velocity without a POS (from purchase gaps, "khatam"/"20 bacha" reports and write-offs), de-seasonalized using `data/festivals.json`.
- `reorder.ts` makes the two-pass budget plan, `orders.ts` handles drafts, approval and decisions (`decideOrder`), and `ingest.ts` commits scanned bills, credit and stock events.
- `sku-match.ts` matches local item names to `data/catalog.ts` and shop aliases.
- `marketplace.ts` (neighbour buy/sell deals), `transport.ts` (a mock of a Porter-style vehicle booking), `joint.ts` (joint bulk orders between neighbours), `cluster.ts`, `insights.ts` (anonymized pincode demand, at least 3 opted-in shops). Neighbours are grouped by PIN code.

### AI: `lib/ai/`, `lib/agent/`
- `ai/gemini.ts` wraps model calls, falling back across `GEMINI_FALLBACK_MODELS` on 429/503. `ai/read-document.ts` reads photos of bills, khata pages and shelves.
- `agent/orchestrator.ts` `runAgent()` runs a Gemini function-calling loop: at most 6 steps, no new step after 40s, and a hard 52s deadline because Vercel's limit is 60s. Each run is audited to `agent_runs`. The system prompt holds the behavioural rules, and `readOnly` mode refuses write tools for unlinked senders on the demo shop.
- `agent/tools.ts` contains `TOOL_DECLARATIONS` and `runTool`.

### Channels
- `lib/inbound.ts` is the **shared message handler for WhatsApp and Telegram**. It routes each message to an approval (a strict regex for YES/HAAN/NO, accepted only from the verified owner number), a deterministic command, photo ingest, or the agent. Per-sender AI rate limits apply.
- `lib/wa-commands.ts`: `parseCommand`/`runCommand` handle button and typed commands (`ACCEPT 7631`, `BOOK 7631 AUTO 268`, `MENU`…) as deterministic code, never the LLM. Changes require the linked owner. The 4-character codes come from `shortCode` in `lib/wa-reply.ts` and also show on the app's Market cards.
- `lib/whatsapp.ts` (Twilio, Content API buttons and list-pickers, 24-hour window, template fallback) and `lib/telegram.ts` (`keyboardFor`) render replies. `lib/notify.ts`, `market-notify.ts` and `joint-notify.ts` push alerts, sending to Telegram when it's linked and WhatsApp otherwise.
- Webhooks: `app/api/whatsapp` (replies asynchronously via `after()`) and `app/api/telegram`. `app/api/cron/daily-brief` (Vercel Cron at 01:30 UTC, which is 07:00 IST, in `vercel.json`) drafts a reorder and sends the brief from `lib/brief.ts`.

### Web app and API conventions
- `app/(shop)/…` holds the shop screens (dashboard, inventory, scan, orders, market, chat, settings). `app/insights` is the aggregated view for distributors and brands.
- Auth: `lib/auth.ts` (scrypt passwords, HMAC-signed cookies) and `lib/session.ts` (`currentShop()`, `shopOr401()`). Demo shops are open to anyone. A real shop needs its owner's session.
- Route handler pattern: `const s = await shopOr401(); if ("error" in s) return s.error;`, then `try { … } catch (e) { return errorResponse(e); }` from `lib/http.ts`. `errorResponse` maps `GuardrailError`, `ZodError` and `PublicError` (`lib/errors.ts`, messages safe to show owners) to 4xx, and logs anything else as a generic 500. Cron, admin and setup routes use `hasSecret(req)` (`Authorization: Bearer $CRON_SECRET`, header only).
- `lib/rate-limit.ts` is per server instance, in memory.
- User-facing copy is written for shop owners in plain language. `lib/i18n.ts` holds UI strings, and the agent replies in Hindi, Hinglish, Kannada, Tamil or English.

## Tests

Tests import server modules directly. Every test file needs `vi.mock("server-only", () => ({}))` before its imports. The usual setup is `new MemoryStore()` plus `await store.resetDemo(generateSeed(NOW))` with a fixed `NOW`, then `buildSnapshot(store, "shop-sharma", NOW)`. The `@/` alias maps to the repo root.
