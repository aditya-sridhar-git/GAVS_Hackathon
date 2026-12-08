import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { SupabaseStore } from "@/lib/db/supabase";
import { notifyPorterDecline } from "@/lib/market-notify";
import { decideDeal, loadMarket, publishListing, requestDeal } from "@/lib/marketplace";
import { upiChangedAlert } from "@/lib/payment-alerts";
import { claimPayment, confirmPayment, openOrders, paymentsForDeal } from "@/lib/payments";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import { recentUpiChange } from "@/lib/upi-settings";
import type { Listing, MarketDeal, Porter, TransportBooking } from "@/lib/types";

// Placeholder UPI IDs on the made-up "demoupi" handle only.
const NOW = new Date("2026-11-18T06:00:00Z");
const SELLER = "shop-sharma";
const BUYER = "shop-lakshmi";
const shop = (id: string) => ({ kind: "shop" as const, id });

let store: MemoryStore;
let listing: Listing;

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
});

async function accepted(qty = 3) {
  const deal = await requestDeal(store, BUYER, listing.id, qty, NOW);
  await decideDeal(store, SELLER, deal.id, "accept", NOW);
  const [payment] = await store.listPayments({ dealId: deal.id });
  return { deal, payment };
}

describe("1. the seller can release an order nobody paid for", () => {
  it("cancels it, returns the units and logs who did it", async () => {
    const { deal, payment } = await accepted();
    const done = await decideDeal(store, SELLER, deal.id, "cancel", NOW);
    expect(done.status).toBe("cancelled");
    expect((await store.getListing(listing.id))!.qty_available).toBe(5);
    expect((await store.getPayment(payment.id))!.status).toBe("cancelled");
    expect((await store.listPaymentEvents(payment.id)).at(-1)).toMatchObject({ to_status: "cancelled", actor_id: SELLER });
  });

  it("not once the buyer has said they paid, even if the seller answered Not received", async () => {
    const { deal, payment } = await accepted();
    await claimPayment(store, shop(BUYER), payment.id, "412345678901", NOW);
    await expect(decideDeal(store, SELLER, deal.id, "cancel", NOW)).rejects.toThrow(/paid/i);
    await confirmPayment(store, shop(SELLER), payment.id, false, NOW);
    await expect(decideDeal(store, SELLER, deal.id, "cancel", NOW)).rejects.toThrow(/paid/i);
    expect((await decideDeal(store, BUYER, deal.id, "cancel", NOW)).status).toBe("cancelled");
  });

  it("an open request is still declined, not cancelled, by the seller", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 1, NOW);
    await expect(decideDeal(store, SELLER, deal.id, "cancel", NOW)).rejects.toThrow(/buyer/i);
  });
});

describe("2. orders with money outstanding stay listed", () => {
  it("for both sides, however many newer deals there are, until settled", async () => {
    const { deal, payment } = await accepted();
    const old = (await store.getDeal(deal.id))!;
    for (let i = 0; i < 120; i++) await store.addDeal({ ...old, id: `deal_newer_${i}`, status: "declined", created_at: new Date(NOW.getTime() + 1000 + i).toISOString() });
    expect((await openOrders(store, BUYER)).map((d) => d.id)).toEqual([deal.id]);
    expect((await openOrders(store, SELLER)).map((d) => d.id)).toEqual([deal.id]);
    await claimPayment(store, shop(BUYER), payment.id, "412345678901", NOW);
    await confirmPayment(store, shop(SELLER), payment.id, true, NOW);
    expect(await openOrders(store, BUYER)).toEqual([]);
  });
});

describe("3. after Not received", () => {
  it("tells the payer, with the UTR they gave, until they claim again", async () => {
    const { deal, payment } = await accepted();
    const rejected = async () => (await paymentsForDeal(store, shop(BUYER), deal.id)).payments[0].rejected_utr;
    expect(await rejected()).toBeNull();
    await claimPayment(store, shop(BUYER), payment.id, "412345678901", NOW);
    await confirmPayment(store, shop(SELLER), payment.id, false, new Date(NOW.getTime() + 60_000));
    expect(await rejected()).toBe("412345678901");
    await claimPayment(store, shop(BUYER), payment.id, "412345678901", new Date(NOW.getTime() + 120_000));
    expect(await rejected()).toBeNull();
  });
});

describe("4. demo and real shops don't trade", () => {
  it("a real shop can't request a demo listing, and doesn't see it", async () => {
    await store.updateShop(BUYER, { is_demo: false });
    await expect(requestDeal(store, BUYER, listing.id, 1, NOW)).rejects.toThrow(/demo/i);
    const m = (await loadMarket(store, (await store.getShop(BUYER))!, NOW))!;
    expect(m.listings).toEqual([]);
    expect(m.neighbours.every((n) => !n.shop.is_demo)).toBe(true);
  });
});

describe("5. database errors", () => {
  const failing = (message: string) => {
    const query = { select: () => query, eq: () => query, order: () => query, range: async () => ({ data: null, error: { message } }) };
    const supa = new SupabaseStore("http://localhost:1", "test-key");
    Object.assign(supa, { db: { from: () => query } });
    return supa.listPayments({ dealId: "d" });
  };
  it("keep their real cause", async () => {
    await expect(failing("canceling statement due to statement timeout")).rejects.toThrow(/statement timeout/);
  });
  it("name the migration only when something is missing", async () => {
    await expect(failing("Could not find the table 'public.market_payments' in the schema cache")).rejects.toThrow(/0009_upi_payments/);
  });
});

describe("6 and 7. UPI ID changes", () => {
  it("show a porter a recent change, but not the ID they signed up with", () => {
    const porter = { created_at: NOW.toISOString(), upi_updated_at: NOW.toISOString() } as Porter;
    expect(recentUpiChange(porter, NOW)).toBeNull();
    const changed = { ...porter, upi_updated_at: new Date(NOW.getTime() + 3600_000).toISOString() };
    expect(recentUpiChange(changed, new Date(NOW.getTime() + 7200_000))).toBe(changed.upi_updated_at);
    expect(recentUpiChange(changed, new Date(NOW.getTime() + 8 * 86_400_000))).toBeNull();
  });

  it("the alert only asks for things the app can do", () => {
    for (const language of ["en", "hi"] as const) {
      const { text } = upiChangedAlert({ language, upi_id: "x.demo@demoupi" });
      expect(text).not.toMatch(/password (and|aur)|change your password/i);
      expect(text).toMatch(/Settings/);
    }
  });
});

describe("8. a porter declines", () => {
  it("both shops are told", async () => {
    const { deal } = await accepted();
    const told: [string, string][] = [];
    const booking = { booked_by_shop_id: BUYER, driver: { name: "Ravi Kumar" } } as TransportBooking;
    await notifyPorterDecline(store, (await store.getDeal(deal.id)) as MarketDeal, booking, { send: async (to, reply) => void told.push([to.id, reply.text]) });
    expect(told.map(([id]) => id).sort()).toEqual([BUYER, SELLER].sort());
    expect(told[0][1]).toMatch(/Ravi Kumar/);
  });
});
