import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { decideDeal, moveDealStock, publishListing, requestDeal, updateMyListing } from "@/lib/marketplace";
import { claimPayment, confirmPayment, paymentChips, paymentsForDeal, reportProblem } from "@/lib/payments";
import { generateSeed } from "@/lib/seed";
import { bookTransport } from "@/lib/transport";
import { buildSnapshot } from "@/lib/snapshot";
import type { Listing } from "@/lib/types";

// Demo shops carry placeholder UPI IDs (<name>.demo@demoupi); never real ones.
const NOW = new Date("2026-11-18T06:00:00Z");
const SELLER = "shop-sharma";
const BUYER = "shop-lakshmi";

/** 5 units of something the buyer sells, listed by the seller well under cost. */
async function listForBuyer(store: MemoryStore): Promise<Listing> {
  const seller = (await buildSnapshot(store, SELLER, NOW))!;
  const buyer = (await buildSnapshot(store, BUYER, NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    const room = b ? b.stats.velocity * 20 - b.stats.stock : 0;
    return r.stats.stock >= 6 && room >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  return publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
}

let store: MemoryStore;
let listing: Listing;
beforeEach(async () => {
  store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  listing = await listForBuyer(store);
});

describe("goods payment", () => {
  it("is created with the order, from the buyer to the seller's UPI ID at that moment", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const pays = await store.listPayments({ dealId: deal.id });
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({
      deal_id: deal.id,
      kind: "goods",
      status: "pending",
      payer_shop_id: BUYER,
      payee_kind: "shop",
      payee_id: SELLER,
      payee_name: "Sharma General Store",
      payee_upi: "sharma.demo@demoupi",
      amount: 3 * listing.unit_price,
      utr: null,
    });
  });

  it("if it can't be saved, the Buy is undone and the units go back", async () => {
    store.addPayment = async () => {
      throw new Error("database down");
    };
    await expect(requestDeal(store, BUYER, listing.id, 3, NOW)).rejects.toThrow(/database down/);
    expect((await store.getListing(listing.id))!.qty_available).toBe(5);
    const open = (await store.listDeals(BUYER)).filter((d) => d.status === "requested");
    expect(open).toHaveLength(0);
  });

  it("logs its creation: who, from no status to pending, and when", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const [p] = await store.listPayments({ dealId: deal.id });
    const log = await store.listPaymentEvents(p.id);
    expect(log).toEqual([expect.objectContaining({ payment_id: p.id, from_status: null, to_status: "pending", actor_kind: "shop", actor_id: BUYER, utr: null, at: NOW.toISOString() })]);
  });

  it("has no UPI ID when the seller hasn't added one", async () => {
    await store.updateShop(SELLER, { upi_id: null });
    const deal = await requestDeal(store, BUYER, listing.id, 1, NOW);
    const [p] = await store.listPayments({ dealId: deal.id });
    expect(p.payee_upi).toBeNull();
    expect(p.status).toBe("pending");
  });
});

const shopActor = (id: string) => ({ kind: "shop" as const, id });

describe("who sees a payment", () => {
  it("shows the buyer who to pay, but only once the seller has accepted", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    let v = await paymentsForDeal(store, shopActor(BUYER), deal.id);
    expect(v.payments).toHaveLength(1);
    expect(v.payments[0]).toMatchObject({ role: "payer", can_pay: false, details_missing: false });
    expect(v.payments[0].payment.payee_upi).toBeNull();
    expect(v.payments[0].waiting_for).toMatch(/seller to accept/);

    await decideDeal(store, SELLER, deal.id, "accept", NOW);
    v = await paymentsForDeal(store, shopActor(BUYER), deal.id);
    expect(v.payments[0]).toMatchObject({ role: "payer", can_pay: true, waiting_for: null });
    expect(v.payments[0].payment.payee_upi).toBe("sharma.demo@demoupi");
  });

  it("shows the seller the payment coming to them, without a pay button", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    await decideDeal(store, SELLER, deal.id, "accept", NOW);
    const v = await paymentsForDeal(store, shopActor(SELLER), deal.id);
    expect(v.payments[0]).toMatchObject({ role: "payee", can_pay: false });
    expect(v.payments[0].events.map((e) => e.to_status)).toEqual(["pending"]);
  });

  it("hides the deal and every UPI ID from a shop that isn't part of it", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    await expect(paymentsForDeal(store, shopActor("shop-balaji"), deal.id)).rejects.toThrow(/not found/i);
    await expect(paymentsForDeal(store, { kind: "porter", id: "shop-sharma" }, deal.id)).rejects.toThrow(/not found/i);
  });

  it("says payment details are missing when the seller has no UPI ID", async () => {
    await store.updateShop(SELLER, { upi_id: null });
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    await decideDeal(store, SELLER, deal.id, "accept", NOW);
    const v = await paymentsForDeal(store, shopActor(BUYER), deal.id);
    expect(v.payments[0]).toMatchObject({ details_missing: true, can_pay: false });
  });
});

/** A Buy of 3 the seller has accepted, and its goods payment. */
async function acceptedOrder() {
  const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
  await decideDeal(store, SELLER, deal.id, "accept", NOW);
  const [payment] = await store.listPayments({ dealId: deal.id });
  return { deal, payment };
}

const LATER = new Date(NOW.getTime() + 10 * 60_000);
const UTR = "412345678901";

describe("claiming a payment (I've paid)", () => {
  it("moves it to claimed with the UTR, and logs who did it", async () => {
    const { payment } = await acceptedOrder();
    const p = await claimPayment(store, shopActor(BUYER), payment.id, "4123 4567 8901", LATER);
    expect(p).toMatchObject({ status: "claimed", utr: UTR, claimed_at: LATER.toISOString() });
    expect((await store.getPayment(payment.id))!.status).toBe("claimed");
    const log = await store.listPaymentEvents(payment.id);
    expect(log.at(-1)).toMatchObject({ from_status: "pending", to_status: "claimed", actor_kind: "shop", actor_id: BUYER, utr: UTR, at: LATER.toISOString() });
  });

  it("can only be done by the buyer", async () => {
    const { payment } = await acceptedOrder();
    await expect(claimPayment(store, shopActor(SELLER), payment.id, UTR, LATER)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(claimPayment(store, shopActor("shop-balaji"), payment.id, UTR, LATER)).rejects.toMatchObject({ code: "not_allowed" });
    expect((await store.getPayment(payment.id))!.status).toBe("pending");
  });

  it("isn't possible before the seller accepts", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const [payment] = await store.listPayments({ dealId: deal.id });
    await expect(claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER)).rejects.toThrow(/accept/);
  });

  it("needs a 12-digit UTR", async () => {
    const { payment } = await acceptedOrder();
    await expect(claimPayment(store, shopActor(BUYER), payment.id, "12345", LATER)).rejects.toThrow(/12-digit/);
    expect((await store.getPayment(payment.id))!.status).toBe("pending");
  });

  it("isn't possible when the seller has no UPI ID on the order", async () => {
    await store.updateShop(SELLER, { upi_id: null });
    const { payment } = await acceptedOrder();
    await expect(claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER)).rejects.toThrow(/payment details/i);
  });

  it("can't be claimed twice", async () => {
    const { payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await expect(claimPayment(store, shopActor(BUYER), payment.id, "512345678901", LATER)).rejects.toMatchObject({ code: "bad_transition" });
    expect((await store.getPayment(payment.id))!.utr).toBe(UTR);
  });
});

describe("one UTR, one payment", () => {
  /** A second accepted order on the same listing, by `buyer`. */
  async function secondOrder(buyer: string) {
    const deal = await requestDeal(store, buyer, listing.id, 2, NOW);
    await decideDeal(store, SELLER, deal.id, "accept", NOW);
    const [payment] = await store.listPayments({ dealId: deal.id });
    return payment;
  }

  it("refuses a UTR already used on another payment, and leaves both payments as they were", async () => {
    const first = (await acceptedOrder()).payment;
    await claimPayment(store, shopActor(BUYER), first.id, UTR, LATER);
    const second = await secondOrder(BUYER);
    await expect(claimPayment(store, shopActor(BUYER), second.id, UTR, LATER)).rejects.toThrow(/already used/);
    expect((await store.getPayment(second.id))!).toMatchObject({ status: "pending", utr: null });
    expect((await store.getPayment(first.id))!).toMatchObject({ status: "claimed", utr: UTR });
  });

  it("lets only one of two payments claim the same UTR at the same moment", async () => {
    const a = (await acceptedOrder()).payment;
    const b = await secondOrder("shop-balaji");
    const results = await Promise.allSettled([claimPayment(store, shopActor(BUYER), a.id, UTR, LATER), claimPayment(store, shopActor("shop-balaji"), b.id, UTR, LATER)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const claimed = [await store.getPayment(a.id), await store.getPayment(b.id)].filter((p) => p!.status === "claimed");
    expect(claimed).toHaveLength(1);
  });
});

describe("the payee confirms (Received / Not received)", () => {
  const LATEST = new Date(LATER.getTime() + 30 * 60_000);

  async function claimed() {
    const o = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), o.payment.id, UTR, LATER);
    return o;
  }

  it("Received marks it confirmed and logs the seller as the one who did it", async () => {
    const { payment } = await claimed();
    const p = await confirmPayment(store, shopActor(SELLER), payment.id, true, LATEST);
    expect(p).toMatchObject({ status: "confirmed", confirmed_at: LATEST.toISOString(), utr: UTR });
    expect((await store.listPaymentEvents(payment.id)).at(-1)).toMatchObject({ from_status: "claimed", to_status: "confirmed", actor_kind: "shop", actor_id: SELLER, at: LATEST.toISOString() });
  });

  it("Not received sends it back to pending without the UTR; the buyer can claim again with the same one", async () => {
    const { payment } = await claimed();
    const p = await confirmPayment(store, shopActor(SELLER), payment.id, false, LATEST);
    expect(p).toMatchObject({ status: "pending", utr: null, claimed_at: null, confirmed_at: null });
    expect((await store.listPaymentEvents(payment.id)).at(-1)).toMatchObject({ from_status: "claimed", to_status: "pending", actor_id: SELLER, utr: UTR });
    const again = await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATEST);
    expect(again.status).toBe("claimed");
  });

  it("can only be done by the payee", async () => {
    const { payment } = await claimed();
    await expect(confirmPayment(store, shopActor(BUYER), payment.id, true, LATEST)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(confirmPayment(store, shopActor("shop-balaji"), payment.id, true, LATEST)).rejects.toMatchObject({ code: "not_allowed" });
    expect((await store.getPayment(payment.id))!.status).toBe("claimed");
  });

  it("only answers a claim: a pending or already confirmed payment can't be confirmed", async () => {
    const { payment } = await acceptedOrder();
    await expect(confirmPayment(store, shopActor(SELLER), payment.id, true, LATEST)).rejects.toMatchObject({ code: "bad_transition" });
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await confirmPayment(store, shopActor(SELLER), payment.id, true, LATEST);
    await expect(confirmPayment(store, shopActor(SELLER), payment.id, false, LATEST)).rejects.toMatchObject({ code: "bad_transition" });
    expect((await store.getPayment(payment.id))!.status).toBe("confirmed");
  });
});

describe("stock moves when the goods payment is confirmed", () => {
  const stockOf = async (shopId: string, skuId: string) => (await buildSnapshot(store, shopId, NOW))!.inventory.find((r) => r.sku.id === skuId)?.stats.stock ?? 0;
  const buyerBatches = async () => (await store.listBatches(BUYER)).filter((b) => b.sku_id === listing.sku_id && b.qty_in === 3 && b.unit_cost === listing.unit_price);

  it("stays with the seller through Buy, accept and the buyer's claim", async () => {
    const sellerBefore = await stockOf(SELLER, listing.sku_id);
    const { payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    expect(await stockOf(SELLER, listing.sku_id)).toBeCloseTo(sellerBefore, 5);
    expect(await buyerBatches()).toHaveLength(0);
  });

  it("moves to the buyer once, at the order's price and expiry, when the seller says Received", async () => {
    const sellerSnap = (await buildSnapshot(store, SELLER, NOW))!;
    const sellerBefore = await stockOf(SELLER, listing.sku_id);
    const { deal, payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await confirmPayment(store, shopActor(SELLER), payment.id, true, LATER);

    expect(await stockOf(SELLER, listing.sku_id)).toBeCloseTo(sellerBefore - 3, 0);
    const batches = await buyerBatches();
    expect(batches).toHaveLength(1);
    expect(batches[0].expiry_date).toBe(listing.expiry_date);
    expect((await store.getDeal(deal.id))!.stock_moved).toBe(true);
    // A transfer to a neighbour, not a write-off.
    expect((await buildSnapshot(store, SELLER, NOW))!.metrics.writeoff_value_30d).toBe(sellerSnap.metrics.writeoff_value_30d);
  });

  it("doesn't move on Not received", async () => {
    const { payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await confirmPayment(store, shopActor(SELLER), payment.id, false, LATER);
    expect(await buyerBatches()).toHaveLength(0);
  });
});

describe("moveDealStock", () => {
  it("leaves the deal marked as not moved when the stock can't be written, so it isn't lost", async () => {
    const { deal } = await acceptedOrder();
    store.addBatches = async () => {
      throw new Error("database down");
    };
    await expect(moveDealStock(store, deal.id, LATER)).rejects.toThrow(/database down/);
    expect((await store.getDeal(deal.id))!.stock_moved).toBe(false);
  });

  it("moves a deal's stock only once", async () => {
    const { deal } = await acceptedOrder();
    expect(await moveDealStock(store, deal.id, LATER)).toBe(true);
    expect(await moveDealStock(store, deal.id, LATER)).toBe(false);
    expect((await store.listBatches(BUYER)).filter((b) => b.sku_id === listing.sku_id && b.qty_in === 3)).toHaveLength(1);
  });
});

describe("the buyer cancels an unpaid order", () => {
  const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;

  it("after the seller accepted: frees the budget, gives the units back and cancels the payment", async () => {
    const before = (await buildSnapshot(store, BUYER, NOW))!.budget.committed_7d;
    const { deal, payment } = await acceptedOrder();
    const done = await decideDeal(store, BUYER, deal.id, "cancel", LATER);
    expect(done.status).toBe("cancelled");
    expect((await store.getDeal(deal.id))!.status).toBe("cancelled");
    expect((await store.getOrder(done.order_id!))!.status).toBe("cancelled");
    expect((await buildSnapshot(store, BUYER, NOW))!.budget.committed_7d).toBe(before);
    expect((await store.getListing(listing.id))!.qty_available).toBe(5);
    expect((await store.getPayment(payment.id))!.status).toBe("cancelled");
    expect((await store.listPaymentEvents(payment.id)).at(-1)).toMatchObject({ from_status: "pending", to_status: "cancelled", actor_kind: "shop", actor_id: BUYER, at: LATER.toISOString() });
  });

  it("isn't possible once the buyer has said they paid", async () => {
    const { deal, payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await expect(decideDeal(store, BUYER, deal.id, "cancel", LATER)).rejects.toThrow(/paid/);
    expect((await store.getDeal(deal.id))!.status).toBe("accepted");
    expect((await store.getListing(listing.id))!.qty_available).toBe(2);
  });

  it("isn't possible while a vehicle is booked", async () => {
    const { deal } = await acceptedOrder();
    await bookTransport(store, BUYER, deal.id, { vehicle: "tata_ace", loading_help: false }, NOW, undefined, noRoute);
    await expect(decideDeal(store, BUYER, deal.id, "cancel", LATER)).rejects.toThrow(/vehicle/);
    expect((await store.getDeal(deal.id))!.status).toBe("accepted");
  });

  it("can't be done by the seller", async () => {
    const { deal } = await acceptedOrder();
    await expect(decideDeal(store, SELLER, deal.id, "cancel", LATER)).rejects.toMatchObject({ code: "not_allowed" });
    expect((await store.getDeal(deal.id))!.status).toBe("accepted");
  });
});

describe("a request that ends before acceptance", () => {
  it("cancels its payment when the seller declines (logged as the seller)", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const [payment] = await store.listPayments({ dealId: deal.id });
    await decideDeal(store, SELLER, deal.id, "decline", LATER);
    expect((await store.getPayment(payment.id))!.status).toBe("cancelled");
    expect((await store.listPaymentEvents(payment.id)).at(-1)).toMatchObject({ to_status: "cancelled", actor_id: SELLER });
  });

  it("cancels its payment when the buyer cancels", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const [payment] = await store.listPayments({ dealId: deal.id });
    await decideDeal(store, BUYER, deal.id, "cancel", LATER);
    expect((await store.getPayment(payment.id))!.status).toBe("cancelled");
  });
});

describe("withdrawing a listing", () => {
  it("cancels the payments of the requests it declines", async () => {
    const deal = await requestDeal(store, BUYER, listing.id, 3, NOW);
    const [payment] = await store.listPayments({ dealId: deal.id });
    await updateMyListing(store, SELLER, listing.id, { action: "withdraw" }, LATER);
    expect((await store.getPayment(payment.id))!.status).toBe("cancelled");
  });
});

describe("Report a problem", () => {
  it("records the buyer's report, flags the payment and logs it, without changing its status", async () => {
    const { payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await confirmPayment(store, shopActor(SELLER), payment.id, false, LATER);
    const r = await reportProblem(store, shopActor(BUYER), payment.id, "paid_not_acknowledged", "  Money left my account at 10:05  ", LATER);
    expect(r).toMatchObject({ payment_id: payment.id, reporter_kind: "shop", reporter_id: BUYER, reason: "paid_not_acknowledged", details: "Money left my account at 10:05", created_at: LATER.toISOString() });
    expect(await store.listPaymentReports(payment.id)).toHaveLength(1);
    const p = (await store.getPayment(payment.id))!;
    expect(p).toMatchObject({ status: "pending", disputed: true });
    expect((await store.listPaymentEvents(payment.id)).at(-1)).toMatchObject({ from_status: "pending", to_status: "pending", actor_id: BUYER, note: expect.stringMatching(/report/i) });
  });

  it("can be raised by the payee too", async () => {
    const { payment } = await acceptedOrder();
    await reportProblem(store, shopActor(SELLER), payment.id, "other", "Buyer never collected the goods", LATER);
    expect((await store.getPayment(payment.id))!.disputed).toBe(true);
  });

  it("can't be raised by anyone else, and keeps nothing from them", async () => {
    const { payment } = await acceptedOrder();
    await expect(reportProblem(store, shopActor("shop-balaji"), payment.id, "other", "hello", LATER)).rejects.toMatchObject({ code: "not_allowed" });
    expect(await store.listPaymentReports(payment.id)).toHaveLength(0);
    expect((await store.getPayment(payment.id))!.disputed).toBe(false);
  });

  it("needs a known reason and at most 500 characters of detail", async () => {
    const { payment } = await acceptedOrder();
    await expect(reportProblem(store, shopActor(BUYER), payment.id, "made_up" as never, "x", LATER)).rejects.toMatchObject({ code: "invalid_item" });
    await expect(reportProblem(store, shopActor(BUYER), payment.id, "other", "x".repeat(501), LATER)).rejects.toMatchObject({ code: "invalid_item" });
    expect(await store.listPaymentReports(payment.id)).toHaveLength(0);
  });
});

describe("nothing confirms a payment by itself", () => {
  const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;

  it("stays unconfirmed through every action except the payee's Received", async () => {
    const confirmedCount = async (dealIds: string[]) => (await Promise.all(dealIds.map((id) => store.listPayments({ dealId: id })))).flat().filter((p) => p.status === "confirmed").length;
    const { deal, payment } = await acceptedOrder();
    const other = await requestDeal(store, "shop-balaji", listing.id, 2, NOW);
    const ids = [deal.id, other.id];

    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await confirmPayment(store, shopActor(SELLER), payment.id, false, LATER);
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    await reportProblem(store, shopActor(BUYER), payment.id, "paid_not_acknowledged", "", LATER);
    await bookTransport(store, BUYER, deal.id, { vehicle: "tata_ace", loading_help: false }, NOW, undefined, noRoute);
    await decideDeal(store, SELLER, other.id, "decline", LATER);
    await paymentsForDeal(store, shopActor(BUYER), deal.id);
    expect(await confirmedCount(ids)).toBe(0);

    await confirmPayment(store, shopActor(SELLER), payment.id, true, LATER);
    expect(await confirmedCount(ids)).toBe(1);
  });
});

describe("the payee changes their UPI ID after the order", () => {
  it("keeps the order's copy and warns the buyer", async () => {
    const { deal } = await acceptedOrder();
    await store.updateShop(SELLER, { upi_id: "sharma.new@demoupi" });
    const v = await paymentsForDeal(store, shopActor(BUYER), deal.id);
    expect(v.payments[0].payment.payee_upi).toBe("sharma.demo@demoupi");
    expect(v.payments[0].upi_changed).toBe(true);
  });

  it("doesn't warn when nothing changed", async () => {
    const { deal } = await acceptedOrder();
    const v = await paymentsForDeal(store, shopActor(BUYER), deal.id);
    expect(v.payments[0].upi_changed).toBe(false);
  });
});

describe("payment chips on the market list", () => {
  it("give each deal's status and UTR to its two shops, and nothing to anyone else", async () => {
    const { deal, payment } = await acceptedOrder();
    await claimPayment(store, shopActor(BUYER), payment.id, UTR, LATER);
    const mine = await paymentChips(store, shopActor(BUYER), [deal.id]);
    expect(mine.get(deal.id)).toEqual([{ id: payment.id, kind: "goods", status: "claimed", utr: UTR, disputed: false, role: "payer" }]);
    expect((await paymentChips(store, shopActor(SELLER), [deal.id])).get(deal.id)?.[0].role).toBe("payee");
    expect((await paymentChips(store, shopActor("shop-balaji"), [deal.id])).get(deal.id)).toBeUndefined();
  });
});
