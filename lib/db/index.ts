import "server-only";
import { PublicError } from "../errors";
import { seedDemoListings } from "../marketplace";
import { generateSeed } from "../seed";
import { MemoryStore } from "./memory";
import type { Store } from "./store";
import { SupabaseStore } from "./supabase";

const g = globalThis as unknown as { __dukaanStore?: Store; __dukaanSeeding?: Promise<void>; __dukaanListings?: Promise<void>; __dukaanListingsOk?: boolean };

export function supabaseConfigured(): boolean {
  return !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

/** Accepts the project URL with or without a trailing /rest/v1 or slash. */
function supabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
}

export function getStore(): Store {
  if (!g.__dukaanStore) {
    g.__dukaanStore = supabaseConfigured() ? new SupabaseStore(supabaseUrl(), process.env.SUPABASE_SERVICE_ROLE_KEY!.trim()) : new MemoryStore();
  } else if (process.env.NODE_ENV !== "production") {
    // The store outlives hot reloads (that's how in-memory data survives), but its class is
    // reloaded: give the kept instance the current class's methods, so new methods exist.
    const Current = g.__dukaanStore.constructor.name === SupabaseStore.name ? SupabaseStore : MemoryStore;
    if (Object.getPrototypeOf(g.__dukaanStore) !== Current.prototype) Object.setPrototypeOf(g.__dukaanStore, Current.prototype);
  }
  return g.__dukaanStore;
}

/** True when Supabase is reachable but the migration hasn't been run. */
export function isMissingSchema(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /schema cache|does not exist|PGRST205|PGRST204|42703|relation .* does not exist/i.test(msg);
}

/** Another instance is seeding: wait (up to ~25s) for its demo shops to appear. */
async function waitForDemo(store: Store): Promise<void> {
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if ((await store.listShops()).some((s) => s.is_demo)) return;
  }
  throw new PublicError("The demo is still being set up. Try again in a few seconds.");
}

/**
 * Demo market listings go in after the shops. If that step failed (or every listing has
 * since gone), add them again, checked once per server process.
 */
async function ensureDemoListings(store: Store, demoIds: string[]): Promise<void> {
  if (g.__dukaanListingsOk) return;
  g.__dukaanListings ??= (async () => {
    try {
      if (!(await store.listListings({ sellerIds: demoIds })).length) await seedDemoListings(store);
      g.__dukaanListingsOk = true;
    } catch (e) {
      console.error("demo listings not seeded; will retry", e);
    } finally {
      g.__dukaanListings = undefined;
    }
  })();
  await g.__dukaanListings;
}

/**
 * Stores already known to have their demo shops and listings. Demo shops are only ever updated
 * in place (reset upserts them, nothing deletes them), so once seen they stay: later requests
 * skip the shops-table read that this check would otherwise cost on every page and message.
 */
const seeded = new WeakSet<Store>();

/** Makes sure the demo shops (and a few market listings) exist. Real shops are never touched. */
export async function ensureSeeded(store: Store = getStore()): Promise<void> {
  if (seeded.has(store)) return;
  await store.checkSchema();
  const demos = (await store.listShops()).filter((s) => s.is_demo);
  if (demos.length) {
    await ensureDemoListings(store, demos.map((s) => s.id));
    if (g.__dukaanListingsOk) seeded.add(store);
    return;
  }
  g.__dukaanSeeding ??= (async () => {
    // seedDemo is safe across instances: only one seeds, the rest wait for it.
    if ((await store.seedDemo(generateSeed())) === "busy") return waitForDemo(store);
    g.__dukaanListingsOk = false;
    const ids = (await store.listShops()).filter((s) => s.is_demo).map((s) => s.id);
    await ensureDemoListings(store, ids);
  })().finally(() => {
    g.__dukaanSeeding = undefined;
  });
  await g.__dukaanSeeding;
}

export type { Store };
