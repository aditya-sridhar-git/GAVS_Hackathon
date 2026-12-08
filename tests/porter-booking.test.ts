import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { decideDeal, publishListing, requestDeal } from "@/lib/marketplace";
import { claimPayment, confirmPayment, paymentsForDeal } from "@/lib/payments";
import { registerPorter } from "@/lib/porters";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import { bookTransport, transportFor } from "@/lib/transport";
import type { MarketDeal, Porter } from "@/lib/types";

// Placeholder UPI IDs on the made-up "demoupi" handle only.
const NOW = new Date("2026-11-18T06:00:00Z");
const LATER = new Date(NOW.getTime() + 10 * 60_000);
const SELLER = "shop-sharma";
const BUYER = "shop-lakshmi";
const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;
const shop = (id: string) => ({ kind: "shop" as const, id });

let store: MemoryStore;
let deal: MarketDeal;
let porter: Porter;

beforeEach(async () => {
  store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  // Real porters can only be booked by real (signed-up) shops.
  for (const id of ["shop-sharma", "shop-lakshmi"]) await store.updateShop(id, { is_demo: false });
  const seller = (await buildSnapshot(store, SELLER, NOW))!;
  const buyer = (await buildSnapshot(store, BUYER, NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    return r.stats.stock >= 6 && (b ? b.stats.velocity * 20 - b.stats.stock : 0) >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  const listing = await publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
  deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
  await decideDeal(store, SELLER, deal.id, "accept", NOW);
  porter = (
    await registerPorter(
      store,
      { username: "ravi_auto", password: "long enough pw", name: "Ravi Kumar", phone: "9845012345", vehicle: "three_wheeler", vehicle_number: "KA01AB1234", pincode: "560095", lat: 12.9352, lng: 77.6245, service_radius_km: 5, upi: "ravi.porter@demoupi" },
      NOW,
    )
  ).porter;
});

const book = (by: string, porterId?: string) => bookTransport(store, by, deal.id, { vehicle: "three_wheeler", loading_help: false, porter_id: porterId }, NOW, undefined, noRoute);
const delivery = async () => (await store.listPayments({ dealId: deal.id })).filter((p) => p.kind === "delivery");

describe("booking a registered porter", () => {
  it("books that porter and creates a delivery payment from the booking shop to the porter", async () => {
    const b = await book(BUYER, porter.id);
    expect(b).toMatchObject({ provider: "direct", porter_id: porter.id, driver: { name: "Ravi Kumar", vehicle_number: "KA01AB1234" } });
    const [p] = await delivery();
    expect(p).toMatchObject({
      booking_id: b.id,
      payer_shop_id: BUYER,
      payee_kind: "porter",
      payee_id: porter.id,
      payee_name: "Ravi Kumar",
      payee_upi: "ravi.porter@demoupi",
      amount: b.fare.total,
      status: "pending",
    });
    expect((await store.listPaymentEvents(p.id)).map((e) => e.to_status)).toEqual(["pending"]);
  });

  it("is refused for a porter who doesn't serve the seller's area, and nothing is booked", async () => {
    await store.updatePorter(porter.id, { lat: 13.1, lng: 77.6 });
    await expect(book(BUYER, porter.id)).rejects.toThrow(/porter/i);
    expect((await store.getDeal(deal.id))!.transport ?? null).toBeNull();
    expect(await delivery()).toHaveLength(0);
  });

  it("with the mock provider creates no delivery payment (its fare goes to the provider)", async () => {
    await book(BUYER);
    expect(await delivery()).toHaveLength(0);
  });

  it("undoes the booking if the delivery payment can't be saved", async () => {
    const orderBefore = (await store.getOrder((await store.getDeal(deal.id))!.order_id!))!.total;
    store.addPayment = async () => {
      throw new Error("db down");
    };
    await expect(book(BUYER, porter.id)).rejects.toThrow();
    expect((await store.getDeal(deal.id))!.transport?.status ?? "none").not.toBe("booked");
    expect((await store.getOrder((await store.getDeal(deal.id))!.order_id!))!.total).toBe(orderBefore);
  });
});

describe("the delivery payment", () => {
  it("shows the porter's UPI ID to the shop that pays it, and not to the other shop", async () => {
    await book(BUYER, porter.id);
    const buyerView = await paymentsForDeal(store, shop(BUYER), deal.id);
    expect(buyerView.payments.find((v) => v.payment.kind === "delivery")?.payment.payee_upi).toBe("ravi.porter@demoupi");
    const sellerView = await paymentsForDeal(store, shop(SELLER), deal.id);
    expect(sellerView.payments.map((v) => v.payment.kind)).toEqual(["goods"]);
  });

  it("is confirmed by the porter only", async () => {
    await book(BUYER, porter.id);
    const [p] = await delivery();
    await claimPayment(store, shop(BUYER), p.id, "512345678901", LATER);
    await expect(confirmPayment(store, shop(SELLER), p.id, true, LATER)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(confirmPayment(store, shop(BUYER), p.id, true, LATER)).rejects.toMatchObject({ code: "not_allowed" });
    const done = await confirmPayment(store, { kind: "porter", id: porter.id }, p.id, true, LATER);
    expect(done.status).toBe("confirmed");
  });

  it("warns the payer when the porter changes their UPI ID after booking", async () => {
    await book(BUYER, porter.id);
    await store.updatePorter(porter.id, { upi_id: "ravi.new@demoupi" });
    const v = await paymentsForDeal(store, shop(BUYER), deal.id);
    expect(v.payments.find((x) => x.payment.kind === "delivery")?.upi_changed).toBe(true);
  });
});

describe("the vehicle screen", () => {
  it("offers nearby registered porters once the deal is accepted", async () => {
    const v = await transportFor(store, BUYER, deal.id, NOW, noRoute);
    expect(v.porters.map((p) => p.porter_id)).toEqual([porter.id]);
    expect(JSON.stringify(v.porters)).not.toContain("demoupi");
  });
});
