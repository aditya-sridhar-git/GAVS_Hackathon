import { getStore } from "@/lib/db";
import { errorResponse, hasSecret } from "@/lib/http";
import { clearInsightsCache } from "@/lib/insights";
import { seedDemoListings } from "@/lib/marketplace";
import { clientIp, isLimited, recordHit } from "@/lib/rate-limit";
import { generateSeed } from "@/lib/seed";
import { currentShop } from "@/lib/session";

export const maxDuration = 60;

/** A browser POST from this site: the Origin header (always sent on POST) must match the host. */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Reloads the demo shops with fresh synthetic history.
 * - With CRON_SECRET (Authorization header): always allowed.
 * - Otherwise only from the "Reset demo data" button: in memory mode or with ALLOW_DEMO_RESET=true,
 *   from a demo-shop session on this site, at most 3 times per 10 minutes per visitor and once a
 *   minute overall, so nobody can keep wiping the demo under other visitors.
 */
export async function POST(req: Request) {
  const store = getStore();
  if (!hasSecret(req)) {
    if (store.kind !== "memory" && process.env.ALLOW_DEMO_RESET !== "true") return Response.json({ error: "Not allowed" }, { status: 403 });
    const shop = await currentShop();
    if (!shop?.is_demo || !sameOrigin(req)) return Response.json({ error: "Open a demo shop to reset it" }, { status: 403 });
    const ipKey = `reset:${clientIp(req)}`;
    if (isLimited(ipKey, 3, 10 * 60_000) || isLimited("reset:all", 1, 60_000)) {
      return Response.json({ error: "The demo was reset a moment ago. Try again in a minute." }, { status: 429 });
    }
    recordHit(ipKey);
    recordHit("reset:all");
  }
  try {
    const seed = generateSeed();
    await store.resetDemo(seed);
    const listings = await seedDemoListings(store);
    clearInsightsCache();
    return Response.json({ ok: true, listings, shops: seed.shops.length, batches: seed.batches.length, events: seed.events.length });
  } catch (e) {
    return errorResponse(e);
  }
}
