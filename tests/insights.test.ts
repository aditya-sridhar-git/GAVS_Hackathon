import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MIN_SHOPS_FOR_INSIGHTS, aggregateDemand, clusterSnapshots } from "@/lib/cluster";
import { MemoryStore } from "@/lib/db/memory";
import { loadInsights } from "@/lib/insights";
import { generateSeed } from "@/lib/seed";

const NOW = new Date("2026-11-18T06:00:00Z");

async function demo() {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  return store;
}

describe("insights privacy", () => {
  it("never shows an item fewer than the minimum number of shops stock", async () => {
    const store = await demo();
    const snaps = await clusterSnapshots(store, "blr-koramangala", NOW);
    const agg = aggregateDemand(snaps)!;
    expect(agg.rows.length).toBeGreaterThan(0);
    expect(agg.rows.every((r) => r.shops >= MIN_SHOPS_FOR_INSIGHTS)).toBe(true);
  });

  it("pools only shops that turned on sharing, so a default shop stays out", async () => {
    const store = await demo();
    await store.updateShop("shop-balaji", { share_insights: false });
    const view = await loadInsights(store, "blr-koramangala", new Date(NOW.getTime() + 10 * 60_000));
    expect(view.agg).toBeNull(); // 2 sharing shops left: below the minimum
  });

  it("defaults to the demo area, not whatever real area comes first", async () => {
    const store = await demo();
    const real = { ...(await store.listShops())[0], id: "shop-real", is_demo: false, cluster_id: "pin-110001", share_insights: true };
    await store.createShop(real, []);
    const view = await loadInsights(store, undefined, new Date(NOW.getTime() + 20 * 60_000));
    expect(view.cluster).toBe("blr-koramangala");
    expect((await loadInsights(store, "no-such-area", new Date(NOW.getTime() + 30 * 60_000))).cluster).toBe("blr-koramangala");
  });
});
