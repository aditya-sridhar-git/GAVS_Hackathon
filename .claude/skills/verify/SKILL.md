---
name: verify
description: Build and drive Dukaan Saathi locally (in-memory, no live services) to verify a change in the real UI and API.
---

# Verify Dukaan Saathi locally

## Never touch live services
`.env.local` holds LIVE Supabase, Twilio, Telegram and Gemini keys. Next never overrides
an env var that is already set (even to empty), so blank them all on every build and start.
`NEXT_PUBLIC_*` are inlined at build time, so blank them for the build too.

```bash
export GEMINI_API_KEY= NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_ANON_KEY= \
  SUPABASE_URL= SUPABASE_SERVICE_ROLE_KEY= TWILIO_ACCOUNT_SID= TWILIO_AUTH_TOKEN= \
  TWILIO_WHATSAPP_FROM= TELEGRAM_BOT_TOKEN= CRON_SECRET= SESSION_SECRET=verify-only-secret \
  NEXT_DIST_DIR=.next-check
npx next build
npx next start -p 3108 -H 0.0.0.0     # run in the background
```
Before any write, confirm the app says "in-memory demo" (Settings, or the landing page).

## Drive it
- Sessions are cookies per host, so use a different host per user in one Chrome:
  `localhost:3108` (e.g. buyer), `127.0.0.1:3108` (seller), `porter.localhost:3108` (porter).
- Demo shop session over curl: `curl -c jar -H 'content-type: application/json' -d '{"shop_id":"shop-lakshmi"}' http://localhost:3108/api/session`
  (demo shops: shop-sharma, shop-lakshmi, shop-balaji; Sharma's UI is Hindi).
- Market flow: Sharma lists stock on /market → Lakshmi taps Request → Sharma accepts →
  Lakshmi's /market/deals/<id> page shows the UPI pay panel.
- Porter: sign up at /signup/porter with PIN 560095, then log in at /login. Demo shops can't
  see or book porters, so sign up two real shops (same PIN, location set, neighbour work on),
  make a deal between them and book from "Book a vehicle". The pickup OTP is in the booker's sheet.
- Use dummy UPI IDs only (`*@demoupi`).

## Clean up
- Stop the server: find the PID on port 3108 (`netstat -ano | grep :3108`) and check its
  command line is `next start -p 3108` before killing it. TaskStop alone may leave node running.
- `rm -rf .next-check`
- `next build` adds `.next-check/types/**/*.ts` to tsconfig.json `include`: remove that line.
