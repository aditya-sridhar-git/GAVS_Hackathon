import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hashPassword } from "@/lib/auth";
import { MemoryStore } from "@/lib/db/memory";
import { paymentAlert, paymentRecipient, upiChangedAlert } from "@/lib/payment-alerts";
import { notifyPayment } from "@/lib/payment-notify";
import { generateSeed } from "@/lib/seed";
import type { MarketDeal, MarketPayment, Shop } from "@/lib/types";
import { setShopUpi } from "@/lib/upi-settings";
import { dealAlert } from "@/lib/wa-commands";
import type { WaReply } from "@/lib/wa-reply";

// Placeholder UPI IDs on the made-up "demoupi" handle only.
const NOW = new Date("2026-11-18T06:00:00Z");
const [demo] = generateSeed(NOW).shops;
const buyer: Shop = { ...demo, id: "shop-b", name: "Buyer Kirana", language: "en" };

const deal: MarketDeal = {
  id: "deal_76317d6b", listing_id: "l", seller_shop_id: "shop-s", buyer_shop_id: "shop-b", sku_id: "x", name: "Parle-G 250g", qty: 10,
  unit_price: 25, total: 250, expiry_date: null, status: "accepted", order_id: "o", created_at: NOW.toISOString(), decided_at: NOW.toISOString(), reserved: true, stock_moved: false,
};

const payment: MarketPayment = {
  id: "pay_1", deal_id: deal.id, kind: "goods", booking_id: null, payer_shop_id: "shop-b", payee_kind: "shop", payee_id: "shop-s", payee_name: "Seller Stores",
  payee_upi: "seller.demo@demoupi", amount: 250, status: "claimed", utr: "412345678901", disputed: false, created_at: NOW.toISOString(), claimed_at: NOW.toISOString(), confirmed_at: null,
};

describe("the accept alert to the buyer", () => {
  it("asks them to pay the seller, instead of saying the stock is theirs", () => {
    const r = dealAlert(deal, "accepted", buyer, "Seller Stores");
    expect(r.text).toMatch(/pay ₹250 to Seller Stores/i);
    expect(r.text).not.toMatch(/added to your stock/i);
  });
});

describe("who hears about a payment", () => {
  it("the payee hears of a claim; the payer of the answer; the other side of a report", () => {
    expect(paymentRecipient(payment, "claimed")).toEqual({ kind: "shop", id: "shop-s" });
    expect(paymentRecipient(payment, "confirmed")).toEqual({ kind: "shop", id: "shop-b" });
    expect(paymentRecipient(payment, "not_received")).toEqual({ kind: "shop", id: "shop-b" });
    expect(paymentRecipient(payment, "reported", { kind: "shop", id: "shop-b" })).toEqual({ kind: "shop", id: "shop-s" });
    expect(paymentRecipient(payment, "reported", { kind: "shop", id: "shop-s" })).toEqual({ kind: "shop", id: "shop-b" });
  });
});

describe("payment alert texts", () => {
  const seller: Shop = { ...buyer, id: "shop-s", name: "Seller Stores" };
  it("tells the payee to check their bank for the amount and UTR", () => {
    const t = paymentAlert(payment, "claimed", seller, "Buyer Kirana").text;
    expect(t).toMatch(/Buyer Kirana says they paid ₹250/);
    expect(t).toContain("412345678901");
    expect(t).toMatch(/check your bank/i);
  });
  it("tells the payer the money was received, or not", () => {
    expect(paymentAlert(payment, "confirmed", buyer, "Seller Stores").text).toMatch(/Seller Stores received your ₹250/);
    expect(paymentAlert({ ...payment, status: "pending" }, "not_received", buyer, "Seller Stores").text).toMatch(/Seller Stores hasn't received your ₹250/);
  });
  it("tells the other side about a report", () => {
    expect(paymentAlert(payment, "reported", seller, "Buyer Kirana").text).toMatch(/Buyer Kirana reported a problem with the ₹250 payment/);
  });
});

describe("a UPI ID change", () => {
  it("is announced with the new ID and what to do if it wasn't the owner", () => {
    const t = upiChangedAlert({ ...buyer, upi_id: "b.new@demoupi" }).text;
    expect(t).toContain("b.new@demoupi");
    expect(t).toMatch(/wasn't you/i);
  });

  it("notifies the owner once, and a failed attempt sends nothing", async () => {
    const store = new MemoryStore();
    await store.createShop({ ...buyer, is_demo: false, upi_id: null }, []);
    await store.createUser({ id: "u-b", username: "buyer_b", password_hash: await hashPassword("right password"), shop_id: "shop-b", created_at: NOW.toISOString() });
    const sent: { shop: Shop; reply: WaReply }[] = [];
    const notify = async (shop: Shop, reply: WaReply) => void sent.push({ shop, reply });

    await expect(setShopUpi(store, "shop-b", "u-b", { upi: "b.new@demoupi", password: "wrong" }, NOW, { notify })).rejects.toThrow();
    expect(sent).toHaveLength(0);
    await setShopUpi(store, "shop-b", "u-b", { upi: "b.new@demoupi", password: "right password" }, NOW, { notify });
    expect(sent).toHaveLength(1);
    expect(sent[0].shop.id).toBe("shop-b");
    expect(sent[0].reply.text).toContain("b.new@demoupi");
  });
});

describe("sending a payment alert", () => {
  it("goes to the recipient shop, naming the other party; a porter (no chat linked) gets nothing", async () => {
    const store = new MemoryStore();
    const seller: Shop = { ...buyer, id: "shop-s", name: "Seller Stores" };
    await store.createShop(buyer, []);
    await store.createShop(seller, []);
    const sent: { to: string; text: string }[] = [];
    const send = async (shop: Shop, reply: WaReply) => void sent.push({ to: shop.id, text: reply.text });

    expect(await notifyPayment(store, payment, "claimed", { kind: "shop", id: "shop-b" }, { send })).toBe(true);
    expect(sent).toEqual([{ to: "shop-s", text: expect.stringContaining("Buyer Kirana says they paid ₹250") }]);

    const toPorter: MarketPayment = { ...payment, kind: "delivery", payee_kind: "porter", payee_id: "por-1", payee_name: "Ravi" };
    expect(await notifyPayment(store, toPorter, "claimed", { kind: "shop", id: "shop-b" }, { send })).toBe(false);
    expect(sent).toHaveLength(1);
  });
});

describe("the buyer cancels an accepted order", () => {
  it("tells the seller, and that the units are back on the listing", () => {
    const seller: Shop = { ...buyer, id: "shop-s", name: "Seller Stores" };
    const t = dealAlert({ ...deal, status: "cancelled" }, "cancelled", seller, "Buyer Kirana").text;
    expect(t).toMatch(/Buyer Kirana cancelled/);
    expect(t).toMatch(/back on your listing/);
  });
});
