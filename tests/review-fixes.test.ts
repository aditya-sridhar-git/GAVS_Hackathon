import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { SupabaseStore } from "@/lib/db/supabase";
import { decideDeal, publishListing, requestDeal, updateMyListing } from "@/lib/marketplace";
import { claimPayment, confirmPayment, paymentsForDeal } from "@/lib/payments";
import { registerPorter } from "@/lib/porters";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import { bookTransport, transportFor } from "@/lib/transport";
import type { Listing } from "@/lib/types";

// Placeholder UPI IDs on the made-up "demoupi" handle only.
const NOW = new Date("2026-11-18T06:00:00Z");
const DAY_LATER = new Date(NOW.getTime() + 25 * 3600_000);
const SELLER = "shop-sharma";
const BUYER = "shop-lakshmi";
const OTHER = "shop-balaji";
const shop = (id: string) => ({ kind: "shop" as const, id });
const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;

let store: MemoryStore;
let listing: Listing;
let stock: number;

const sellerStock = async () => Math.round((await buildSnapshot(store, SELLER, NOW))!.inventory.find((r) => r.sku.id === listing.sku_id)!.stats.stock);

beforeEach(async () => {
  store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  const seller = (await buildSnapshot(store, SELLER, NOW))!;
  const buyer = (await buildSnapshot(store, BUYER, NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    return r.stats.stock >= 6 && (b ? b.stats.velocity * 20 - b.stats.stock : 0) >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  listing = await publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
  stock = await sellerStock();
});

const realShops = async () => {
  for (const id of [SELLER, BUYER]) await store.updateShop(id, { is_demo: false });
};

async function accepted(qty = 3) {
  const deal = await requestDeal(store, BUYER, listing.id, qty, NOW);
  await decideDeal(store, SELLER, deal.id, "accept", NOW);
  const [payment] = await store.listPayments({ dealId: deal.id });
  return { deal, payment };
}

const porter = async () =>
  (
    await registerPorter(
      store,
      { username: "ravi_auto", password: "long enough pw", name: "Ravi Kumar", phone: "9845012345", vehicle: "three_wheeler", vehicle_number: "KA01AB1234", pincode: "560095", lat: 12.9352, lng: 77.6245, service_radius_km: 5, upi: "ravi.porter@demoupi" },
      NOW,
    )
  ).porter;
const book = (dealId: string, porterId: string, by = BUYER) => bookTransport(store, by, dealId, { vehicle: "three_wheeler", loading_help: false, porter_id: porterId }, NOW, undefined, noRoute);

describe("the order's payments response", () => {
  it("never carries the booking, so a porter can't read the pickup OTP", async () => {
    await realShops();
    const { deal } = await accepted();
    const p = await porter();
    const booking = await book(deal.id, p.id);
    const view = await paymentsForDeal(store, { kind: "porter", id: p.id }, deal.id);
    expect(JSON.stringify(view)).not.toContain("pickup_otp");
    expect(JSON.stringify(view)).not.toContain(booking.driver.phone);
  });

  it("gives the buyer the seller's UPI ID only while they have to pay", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const upi = async () => (await paymentsForDeal(store, shop(BUYER), deal.id)).payments[0].payment.payee_upi;
    expect(await upi()).toBeNull();
    await decideDeal(store, SELLER, deal.id, "accept", NOW);
    expect(await upi()).toBe("sharma.demo@demoupi");
    await decideDeal(store, BUYER, deal.id, "cancel", NOW);
    expect(await upi()).toBeNull();
  });
});

describe("demo shops are open to anyone, so they can't reach real people", () => {
  it("offer and book no registered porters", async () => {
    const { deal } = await accepted();
    const p = await porter();
    expect((await transportFor(store, BUYER, deal.id, NOW, noRoute)).porters).toEqual([]);
    await expect(book(deal.id, p.id)).rejects.toThrow(/porter/i);
  });

  it("can't hold a real shop's listing", async () => {
    await store.updateShop(SELLER, { is_demo: false });
    await expect(requestDeal(store, BUYER, listing.id, 3, NOW)).rejects.toThrow(/demo/i);
    expect((await store.getListing(listing.id))!.qty_available).toBe(5);
  });
});

describe("a request holds units for 24 hours at most", () => {
  it("lets the next buyer have them afterwards", async () => {
    const old = await requestDeal(store, BUYER, listing.id, 5, NOW);
    const next = await requestDeal(store, OTHER, listing.id, 5, DAY_LATER);
    expect(next.qty).toBe(5);
    expect((await store.getDeal(old.id))!.status).toBe("cancelled");
    expect((await store.listPayments({ dealId: old.id }))[0].status).toBe("cancelled");
  });

  it("can't be accepted once it has run out", async () => {
    const old = await requestDeal(store, BUYER, listing.id, 5, NOW);
    await expect(decideDeal(store, SELLER, old.id, "accept", DAY_LATER)).rejects.toThrow(/expired|already/i);
    expect((await store.getListing(listing.id))!.qty_available).toBe(5);
  });
});

describe("units already sold can't be sold again", () => {
  it("can't be listed again while the payment is outstanding", async () => {
    await accepted(5);
    const seller = (await buildSnapshot(store, SELLER, NOW))!;
    await expect(publishListing(store, seller, { sku_id: listing.sku_id, qty: stock - 4 }, NOW)).rejects.toThrow(/about/);
    expect((await publishListing(store, seller, { sku_id: listing.sku_id, qty: stock - 5 }, NOW)).qty_available).toBe(stock - 5);
  });

  it("aren't counted as on the shelf when accepting another request", async () => {
    await accepted(3);
    const second = await requestDeal(store, OTHER, listing.id, 2, NOW);
    // Counter sales leave 4 on the shelf, 3 of them already sold.
    await store.addEvents([{ id: "ev_counter", shop_id: SELLER, sku_id: listing.sku_id, type: "transfer_out", qty: stock - 4, source: "web", ts: NOW.toISOString() }]);
    await expect(decideDeal(store, SELLER, second.id, "accept", NOW)).rejects.toThrow(/fewer/);
  });

  it("editing a listing can't offer units a buyer is holding", async () => {
    await requestDeal(store, BUYER, listing.id, 3, NOW);
    await expect(updateMyListing(store, SELLER, listing.id, { action: "edit", qty: stock }, NOW)).rejects.toThrow(/about/);
    expect((await updateMyListing(store, SELLER, listing.id, { action: "edit", qty: stock - 3 }, NOW)).qty_available).toBe(stock - 3);
  });
});

describe("a step that fails halfway is finished later", () => {
  it("returns a declined request's units even if the listing couldn't be updated at first", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const real = store.updateListing.bind(store);
    store.updateListing = async () => false;
    await decideDeal(store, SELLER, deal.id, "decline", NOW);
    expect((await store.listPayments({ dealId: deal.id }))[0].status).toBe("cancelled");
    store.updateListing = real;
    await requestDeal(store, OTHER, listing.id, 5, NOW);
    expect((await store.getListing(listing.id))!.qty_available).toBe(0);
  });

  it("moves paid-for stock when the order is next opened, exactly once", async () => {
    const { deal, payment } = await accepted();
    await claimPayment(store, shop(BUYER), payment.id, "412345678901", NOW);
    const real = store.addBatches.bind(store);
    store.addBatches = async () => {
      throw new Error("database down");
    };
    expect((await confirmPayment(store, shop(SELLER), payment.id, true, NOW)).status).toBe("confirmed");
    store.addBatches = real;
    await Promise.all([paymentsForDeal(store, shop(BUYER), deal.id), paymentsForDeal(store, shop(SELLER), deal.id)]);
    expect((await store.getDeal(deal.id))!.stock_moved).toBe(true);
    expect((await store.listBatches(BUYER)).filter((b) => b.sku_id === listing.sku_id && b.purchased_at === NOW.toISOString())).toHaveLength(1);
    expect(await sellerStock()).toBe(stock - 3);
  });
});

describe("cancel and booking at the same moment", () => {
  it("never leaves a cancelled order with a porter booked", async () => {
    await realShops();
    const { deal } = await accepted();
    const p = await porter();
    // Hold the cancel between its checks and its save, while the seller books.
    const real = store.updateDeal.bind(store);
    store.updateDeal = async (id, patch, expect) => {
      if (patch.status === "cancelled") await new Promise((r) => setTimeout(r, 500));
      return real(id, patch, expect);
    };
    await Promise.allSettled([decideDeal(store, BUYER, deal.id, "cancel", NOW), book(deal.id, p.id, SELLER)]);
    const after = (await store.getDeal(deal.id))!;
    expect(after.status === "cancelled" && after.transport?.status === "booked").toBe(false);
    const fee = (await store.listPayments({ dealId: deal.id })).find((x) => x.kind === "delivery");
    if (after.status === "cancelled") expect(fee?.status ?? "cancelled").toBe("cancelled");
  });
});

describe("Supabase payment lists", () => {
  it("reads every row, not just the first page", async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({ id: `pay_${i}` }));
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: async (n: number) => ({ data: rows.slice(0, n), error: null }),
      range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
    };
    const supa = new SupabaseStore("http://localhost:1", "test-key");
    Object.assign(supa, { db: { from: () => query } });
    expect(await supa.listPayments({ payee: { kind: "porter", id: "por_1" } })).toHaveLength(1500);
  });
});
