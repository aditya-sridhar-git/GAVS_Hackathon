import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { haversineKm, isNeighbour, nearbySnapshots } from "@/lib/cluster";
import { MemoryStore } from "@/lib/db/memory";
import { GuardrailError } from "@/lib/guardrails";
import { decideDeal, deliveryEstimate, loadMarket, publishListing, recommendDeals, requestDeal, seedDemoListings, suggestListings, updateMyListing } from "@/lib/marketplace";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import type { Listing } from "@/lib/types";

const NOW = new Date("2026-11-18T06:00:00Z");

async function fresh() {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  return store;
}

/** A listing from `seller` for an item `buyer` sells, priced well under cost. */
async function listForBuyer(store: MemoryStore, sellerId: string, buyerId: string): Promise<Listing> {
  const seller = (await buildSnapshot(store, sellerId, NOW))!;
  const buyer = (await buildSnapshot(store, buyerId, NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    const room = b ? b.stats.velocity * 20 - b.stats.stock : 0; // buyer could sell a few more before the listing's goods expire
    return r.stats.stock >= 6 && room >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  return publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
}

describe("radius", () => {
  it("measures distance", () => {
    expect(haversineKm({ lat: 12.9346, lng: 77.619 }, { lat: 12.94, lng: 77.626 })).toBeCloseTo(0.97, 1);
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0);
  });

  it("pools shops within the radius and widens with it", async () => {
    const store = await fresh();
    const sharma = (await store.getShop("shop-sharma"))!;
    const ids = (await nearbySnapshots(store, sharma, NOW)).map((s) => s.shop.id);
    expect(ids).toEqual(expect.arrayContaining(["shop-sharma", "shop-lakshmi", "shop-balaji"]));
    expect(ids).not.toContain("shop-hsr");
    const wide = (await nearbySnapshots(store, { ...sharma, market_radius_km: 5 }, NOW)).map((s) => s.shop.id);
    expect(wide).toContain("shop-hsr");
  });

  it("falls back to the pincode cluster without coordinates", async () => {
    const store = await fresh();
    const sharma = { ...(await store.getShop("shop-sharma"))!, lat: null, lng: null };
    const hsr = (await store.getShop("shop-hsr"))!;
    const lakshmi = (await store.getShop("shop-lakshmi"))!;
    expect(isNeighbour(sharma, lakshmi)).toBe(true);
    expect(isNeighbour(sharma, hsr)).toBe(false);
    expect(isNeighbour(sharma, { ...lakshmi, open_to_joint_orders: false })).toBe(false);
  });
});

describe("suggestions and recommendations", () => {
  it("suggests listing stuck stock below cost", async () => {
    const store = await fresh();
    const snaps = await Promise.all(["shop-sharma", "shop-lakshmi", "shop-balaji", "shop-hsr"].map((id) => buildSnapshot(store, id, NOW)));
    const all = snaps.flatMap((s) => suggestListings(s!, []));
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expect(s.unit_price).toBeLessThan(s.unit_cost);
      expect(s.qty).toBeGreaterThanOrEqual(2);
      if (s.days_to_expiry !== null) expect(s.days_to_expiry).toBeGreaterThanOrEqual(3);
    }
  });

  it("recommends only listings the buyer can sell, never their own", async () => {
    const store = await fresh();
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const lakshmi = (await buildSnapshot(store, "shop-lakshmi", NOW))!;
    // No locations (same PIN code): no delivery estimate, so the saving is the price difference.
    const sellers = new Map([["shop-sharma", { name: "Sharma", distance_km: null as number | null }]]);
    const recs = recommendDeals(lakshmi, [l], sellers, NOW);
    expect(recs).toHaveLength(1);
    expect(recs[0].saving).toBeGreaterThan(0);
    expect(recs[0].delivery_est).toBeNull();
    expect(recs[0].suggested_qty).toBeLessThanOrEqual(5);
    // 1 km away, a bike costs more than this small discount: not a deal.
    const far = recommendDeals(lakshmi, [l], new Map([["shop-sharma", { name: "Sharma", distance_km: 1 }]]), NOW);
    const bike = deliveryEstimate(1, recs[0].suggested_qty, lakshmi.skuMap.get(l.sku_id)!)!;
    expect(bike).toBeGreaterThan(recs[0].gross_saving);
    expect(far).toHaveLength(0);

    const sharma = (await buildSnapshot(store, "shop-sharma", NOW))!;
    expect(recommendDeals(sharma, [l], new Map([["shop-sharma", { name: "me", distance_km: 0 }]]), NOW)).toHaveLength(0);
    // A buyer with no sales of the item gets nothing.
    const nobody = { ...lakshmi, inventory: lakshmi.inventory.filter((r) => r.sku.id !== l.sku_id) };
    expect(recommendDeals(nobody, [l], sellers, NOW)).toHaveLength(0);
  });

  it("seeds demo listings that show up for neighbours", async () => {
    const store = await fresh();
    expect(await seedDemoListings(store, NOW)).toBeGreaterThan(0);
    const views = await Promise.all(["shop-sharma", "shop-lakshmi", "shop-balaji"].map(async (id) => loadMarket(store, (await store.getShop(id))!, NOW)));
    expect(views.some((v) => v!.recommendations.length > 0)).toBe(true);
  });
});

describe("deals", () => {
  let store: MemoryStore;
  beforeEach(async () => {
    store = await fresh();
  });

  it("won't accept more than the seller still has on the shelf, and tells declined buyers", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const deal = await requestDeal(store, "shop-lakshmi", l.id, 3, NOW);
    // The seller sold most of it over the counter since listing: count shows 1 left.
    await store.addEvents([{ id: "ev-count", shop_id: "shop-sharma", sku_id: l.sku_id, type: "level", qty: 1, source: "web", ts: NOW.toISOString() }]);
    await expect(decideDeal(store, "shop-sharma", deal.id, "accept", NOW)).rejects.toThrow(/about 1/);
    expect((await store.getDeal(deal.id))!.status).toBe("requested");
    // The 3 stay held for this buyer while the seller decides.
    expect((await store.getListing(l.id))!.qty_available).toBe(2);
    // Withdrawing declines the open request and reports it.
    const told: string[] = [];
    await updateMyListing(store, "shop-sharma", l.id, { action: "withdraw" }, NOW, (d) => told.push(d.id));
    expect(told).toEqual([deal.id]);
  });

  it("charges the buyer's budget on accept, but moves no stock until the goods are paid for", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const sellerSnap = (await buildSnapshot(store, "shop-sharma", NOW))!;
    const sellerBefore = sellerSnap.inventory.find((r) => r.sku.id === l.sku_id)!.stats.stock;
    const buyerBefore = (await buildSnapshot(store, "shop-lakshmi", NOW))!;

    const deal = await requestDeal(store, "shop-lakshmi", l.id, 3, NOW);
    expect(deal.total).toBe(Math.round(3 * l.unit_price));
    await expect(decideDeal(store, "shop-lakshmi", deal.id, "accept", NOW)).rejects.toThrow(/Only the seller/);
    const done = await decideDeal(store, "shop-sharma", deal.id, "accept", NOW);
    expect(done.status).toBe("accepted");

    // Reserved at Buy, not taken again on accept.
    expect((await store.getListing(l.id))!.qty_available).toBe(2);
    const seller = (await buildSnapshot(store, "shop-sharma", NOW))!;
    const buyer = (await buildSnapshot(store, "shop-lakshmi", NOW))!;
    expect(seller.inventory.find((r) => r.sku.id === l.sku_id)!.stats.stock).toBeCloseTo(sellerBefore, 0);
    expect(buyer.budget.committed_7d).toBe(buyerBefore.budget.committed_7d + deal.total);
    expect(buyer.orders.some((o) => o.id === done.order_id && o.status === "approved")).toBe(true);
    expect((await store.listBatches("shop-lakshmi")).some((b) => b.sku_id === l.sku_id && b.qty_in === 3)).toBe(false);

    await expect(decideDeal(store, "shop-sharma", deal.id, "accept", NOW)).rejects.toThrow(GuardrailError);
  });

  it("still takes the units on accept for a request made before holds existed", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    await store.addDeal({
      id: "deal-old", listing_id: l.id, seller_shop_id: "shop-sharma", buyer_shop_id: "shop-lakshmi", sku_id: l.sku_id, name: l.name,
      qty: 2, unit_price: l.unit_price, total: Math.round(2 * l.unit_price), expiry_date: l.expiry_date, status: "requested", order_id: null,
      created_at: NOW.toISOString(), decided_at: null,
    });
    await decideDeal(store, "shop-sharma", "deal-old", "accept", NOW);
    expect((await store.getListing(l.id))!.qty_available).toBe(3);
  });

  it("holds the units on Buy, so a second buyer can't take the last ones", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi"); // 5 listed
    const d = await requestDeal(store, "shop-lakshmi", l.id, 5, NOW);
    expect(d.reserved).toBe(true);
    const after = (await store.getListing(l.id))!;
    expect(after.qty_available).toBe(0);
    expect(after.status).toBe("sold_out");
    await expect(requestDeal(store, "shop-balaji", l.id, 1, NOW)).rejects.toThrow(/no longer available/);
  });

  it("lets only one of two simultaneous buyers have the last units", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const results = await Promise.allSettled([requestDeal(store, "shop-lakshmi", l.id, 4, NOW), requestDeal(store, "shop-balaji", l.id, 4, NOW)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await store.getListing(l.id))!.qty_available).toBe(1);
  });

  it("gives the units back when the seller declines or the buyer cancels a request", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const a = await requestDeal(store, "shop-lakshmi", l.id, 5, NOW);
    await decideDeal(store, "shop-sharma", a.id, "decline", NOW);
    let now = (await store.getListing(l.id))!;
    expect(now.qty_available).toBe(5);
    expect(now.status).toBe("active");

    const b = await requestDeal(store, "shop-balaji", l.id, 2, NOW);
    expect((await store.getListing(l.id))!.qty_available).toBe(3);
    await decideDeal(store, "shop-balaji", b.id, "cancel", NOW);
    now = (await store.getListing(l.id))!;
    expect(now.qty_available).toBe(5);
    // Releasing twice (a repeated cancel) gives nothing extra back.
    await expect(decideDeal(store, "shop-balaji", b.id, "cancel", NOW)).rejects.toThrow(GuardrailError);
    expect((await store.getListing(l.id))!.qty_available).toBe(5);
  });

  it("refuses requests over budget, over quantity, duplicates and out of radius", async () => {
    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    await expect(requestDeal(store, "shop-lakshmi", l.id, 6, NOW)).rejects.toThrow(/about 5/);
    await expect(requestDeal(store, "shop-sharma", l.id, 1, NOW)).rejects.toThrow(/own listing/);
    await expect(requestDeal(store, "shop-hsr", l.id, 1, NOW)).rejects.toThrow(/radius/);

    await requestDeal(store, "shop-lakshmi", l.id, 1, NOW);
    await expect(requestDeal(store, "shop-lakshmi", l.id, 1, NOW)).rejects.toThrow(/already asked/);

    await store.updateShop("shop-balaji", { cash_budget: 0 });
    await expect(requestDeal(store, "shop-balaji", l.id, 1, NOW)).rejects.toMatchObject({ code: "over_budget" });
  });

  it("validates listing price and declines open requests on withdraw", async () => {
    const seller = (await buildSnapshot(store, "shop-sharma", NOW))!;
    const row = seller.inventory.find((r) => r.stats.stock >= 4 && !r.risks.some((k) => k.days_to_expiry < 10))!;
    await expect(publishListing(store, seller, { sku_id: row.sku.id, qty: 2, unit_price: row.unit_cost * 1.5 }, NOW)).rejects.toThrow(/at or below your cost/);
    await expect(publishListing(store, seller, { sku_id: row.sku.id, qty: 2, unit_price: row.unit_cost * 0.1 }, NOW)).rejects.toThrow(/too low/);

    const l = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const d = await requestDeal(store, "shop-lakshmi", l.id, 1, NOW);
    await updateMyListing(store, "shop-sharma", l.id, { action: "withdraw" }, NOW);
    expect((await store.getDeal(d.id))!.status).toBe("declined");
    await expect(requestDeal(store, "shop-lakshmi", l.id, 1, NOW)).rejects.toThrow(/no longer available/);
  });
});
