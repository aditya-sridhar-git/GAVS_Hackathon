import "server-only";
import { MIN_SHOPS_FOR_INSIGHTS, aggregateDemand, clusterSnapshots } from "./cluster";
import type { Store } from "./db/store";
import type { Shop } from "./types";

// Data for the public distributor page (/insights). Only shops whose owner turned on
// "Share anonymised demand" are pooled, and nothing is shown below MIN_SHOPS_FOR_INSIGHTS.

const TOP_ROWS = 25;
const CACHE_MS = 2 * 60_000;

export interface InsightsView {
  cluster: string | null;
  area: { locality: string; pincode: string } | null;
  agg: ReturnType<typeof aggregateDemand>;
  /** Shops low or out on at least one of the top rows shown. */
  lowOnTopItems: number;
}

const g = globalThis as unknown as { __dukaanInsights?: Map<string, { at: number; view: InsightsView }> };

const consents = (s: Shop) => s.share_insights === true;

/**
 * The area to show: the one asked for if it exists, otherwise the demo area, never an
 * arbitrary real one (store order is not something to publish by accident).
 */
function pickCluster(shops: Shop[], requested: string | undefined): string | null {
  if (requested && shops.some((s) => s.cluster_id === requested)) return requested;
  const demo = shops.find((s) => s.is_demo && consents(s));
  return demo?.cluster_id ?? null;
}

export async function loadInsights(store: Store, requested?: string, now = new Date()): Promise<InsightsView> {
  const shops = await store.listShops();
  const cluster = pickCluster(shops, requested);
  if (!cluster) return { cluster: null, area: null, agg: null, lowOnTopItems: 0 };

  // Each view rebuilds every shop's forecast; cache it briefly so a public page can't be used to load the database.
  const cache = (g.__dukaanInsights ??= new Map());
  const hit = cache.get(cluster);
  if (hit && now.getTime() - hit.at < CACHE_MS) return hit.view;

  const sharing = shops.filter((s) => s.cluster_id === cluster && consents(s));
  const snaps = sharing.length >= MIN_SHOPS_FOR_INSIGHTS ? (await clusterSnapshots(store, cluster, now)).filter((s) => consents(s.shop)) : [];
  const agg = aggregateDemand(snaps);
  const top = new Set((agg?.rows ?? []).slice(0, TOP_ROWS).map((r) => r.sku_id));
  const lowOnTopItems = snaps.filter((s) => s.inventory.some((r) => top.has(r.sku.id) && (r.status === "out" || r.status === "low"))).length;
  const first = sharing[0];
  const view: InsightsView = { cluster, area: first ? { locality: first.locality, pincode: first.pincode } : null, agg, lowOnTopItems };
  // Only cache real results: an empty view is cheap, and caching it would hide an area for minutes after shops opt in.
  if (agg) {
    if (cache.size > 200) cache.clear();
    cache.set(cluster, { at: now.getTime(), view });
  }
  return view;
}

export const INSIGHTS_TOP_ROWS = TOP_ROWS;

/** After a demo reset the cached numbers describe data that no longer exists. */
export function clearInsightsCache(): void {
  g.__dukaanInsights?.clear();
}
