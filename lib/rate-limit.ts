import "server-only";

// Best-effort, per-instance limiter (resets on cold start). Enough to slow
// password guessing in a demo; use a shared store (e.g. Upstash) for production.

const hits = new Map<string, number[]>();
const MAX_KEYS = 5000;
const MAX_WINDOW_MS = 24 * 60 * 60_000; // longest window any caller uses (the agent's daily cap)

function recent(key: string, windowMs: number, now: number): number[] {
  return (hits.get(key) ?? []).filter((t) => now - t < windowMs);
}

/**
 * Drop stale keys; if still too many, drop the keys with the fewest hits first.
 * Flooding with fresh keys (1 hit each) therefore can't push out a key that is
 * close to its limit, so nobody can reset a lockout by spamming new usernames.
 */
function evict(now: number) {
  if (hits.size <= MAX_KEYS) return;
  for (const [k, ts] of hits) if (now - ts[ts.length - 1] >= MAX_WINDOW_MS) hits.delete(k);
  if (hits.size <= MAX_KEYS) return;
  const byCount = [...hits].sort((a, b) => a[1].length - b[1].length);
  for (const [k] of byCount) {
    if (hits.size <= MAX_KEYS * 0.8) break;
    hits.delete(k);
  }
}

/** True when `key` already has `max` hits in the window. Does not record a hit. */
export function isLimited(key: string, max: number, windowMs: number): boolean {
  return recent(key, windowMs, Date.now()).length >= max;
}

/** Record one hit for `key`. */
export function recordHit(key: string): void {
  const now = Date.now();
  const ts = recent(key, MAX_WINDOW_MS, now);
  ts.push(now);
  hits.delete(key);
  hits.set(key, ts);
  evict(now);
}

export function clearHits(key: string): void {
  hits.delete(key);
}

/** Check and record in one step: every call counts. */
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const limited = isLimited(key, max, windowMs);
  recordHit(key);
  return limited;
}

/**
 * The caller's IP, from headers a client can't forge.
 * On Vercel the platform sets x-vercel-forwarded-for. Behind your own proxy set
 * TRUST_PROXY=1 and the last x-forwarded-for hop (added by that proxy) is used.
 * Otherwise forwarding headers are ignored, since anyone can send them.
 */
export function clientIp(req: Request): string {
  const h = req.headers;
  if (process.env.VERCEL) return h.get("x-vercel-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  if (process.env.TRUST_PROXY === "1") {
    const hop = h.get("x-forwarded-for")?.split(",").pop()?.trim();
    return hop || h.get("x-real-ip") || "unknown";
  }
  return "local";
}
