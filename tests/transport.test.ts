import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { GuardrailError } from "@/lib/guardrails";
import { bookTransport, cancelTransport, transportEstimate, transportFor, dealWeight, fareFor, quoteVehicles, tripStatus, unitWeightKg, vehicleOf } from "@/lib/transport";
import type { MarketDeal, Shop } from "@/lib/types";

const shop = (id: string, lat: number | null, lng: number | null): Shop => ({
  id, name: `Shop ${id}`, owner_name: "O", owner_phone: null, locality: "Koramangala", pincode: "560095", region: "south", cluster_id: "c",
  cash_budget: 20000, language: "en", open_to_joint_orders: true, lat, lng, market_radius_km: 3, is_demo: true, link_code: null, link_code_expires: null, created_at: "",
});

const deal = (over: Partial<MarketDeal> = {}): MarketDeal => ({
  id: "deal-1", listing_id: "l", seller_shop_id: "a", buyer_shop_id: "b", sku_id: "aashirvaad-atta-5kg", name: "Aashirvaad Atta 5kg",
  qty: 10, unit_price: 250, total: 2500, expiry_date: null, status: "accepted", order_id: "o", created_at: "", decided_at: "", ...over,
});

const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;

async function setup(d = deal()) {
  const store = new MemoryStore();
  await store.createShop(shop("a", 12.9346, 77.619), []);
  await store.createShop(shop("b", 12.94, 77.626), []);
  await store.addDeal(d);
  return store;
}

describe("transport weight", () => {
  it("reads weight from the pack size", () => {
    expect(unitWeightKg({ pack: "500g", name: "" })).toEqual({ kg: 0.5, known: true });
    expect(unitWeightKg({ pack: "1L pouch", name: "" })).toEqual({ kg: 1, known: true });
    expect(unitWeightKg({ pack: "Loose", name: "Toor Dal 1kg" })).toEqual({ kg: 1, known: true });
    expect(unitWeightKg({ pack: "Loose", name: "Agarbatti" }).known).toBe(false);
  });
  it("multiplies multipacks", () => {
    expect(unitWeightKg({ pack: "", name: "Maggi 70g x 12" }).kg).toBeCloseTo(0.84);
    expect(unitWeightKg({ pack: "6 x 200ml", name: "" }).kg).toBeCloseTo(1.2);
    expect(unitWeightKg({ pack: "", name: "Soap 125g pack of 4" }).kg).toBeCloseTo(0.5);
  });
  it("adds packing on top", () => {
    expect(dealWeight(10, { pack: "5kg", name: "" }).total_kg).toBe(52.5);
  });
});

describe("vehicle choice", () => {
  it("recommends the smallest vehicle that carries the load", () => {
    expect(quoteVehicles(3, 12).find((v) => v.recommended)?.type).toBe("two_wheeler");
    expect(quoteVehicles(3, 52.5).find((v) => v.recommended)?.type).toBe("three_wheeler");
    expect(quoteVehicles(3, 600).find((v) => v.recommended)?.type).toBe("tata_ace");
    const q = quoteVehicles(3, 600);
    expect(q.filter((v) => !v.fits).map((v) => v.type)).toEqual(["two_wheeler", "three_wheeler"]);
  });
  it("prices base, distance, help, fee and GST", () => {
    const f = fareFor(vehicleOf("three_wheeler"), 4, true);
    expect(f).toEqual({ base: 230, distance: 44, loading_help: 150, platform_fee: 25, gst: 22, total: 471 });
    expect(fareFor(vehicleOf("two_wheeler"), 1, true).loading_help).toBe(0);
  });
});

describe("booking", () => {
  const now = new Date("2026-12-01T10:00:00Z");

  it("books the vehicle on the deal with a locked fare", async () => {
    const store = await setup();
    const b = await bookTransport(store, "b", "deal-1", { vehicle: "three_wheeler", loading_help: true }, now, undefined, noRoute);
    expect(b.status).toBe("booked");
    expect(b.weight_kg).toBe(52.5);
    expect(b.fare.loading_help).toBe(150);
    expect(b.fare.total).toBe(fareFor(vehicleOf("three_wheeler"), b.distance_km, true).total);
    expect((await store.getDeal("deal-1"))?.transport?.id).toBe(b.id);
  });

  it("refuses a vehicle too small for the load, a second booking, and requested deals", async () => {
    const store = await setup();
    await expect(bookTransport(store, "b", "deal-1", { vehicle: "two_wheeler", loading_help: false }, now, undefined, noRoute)).rejects.toThrow(/up to 20 kg/);
    await bookTransport(store, "b", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute);
    await expect(bookTransport(store, "a", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute)).rejects.toThrow(/already booked/);
    const s2 = await setup(deal({ status: "requested" }));
    await expect(bookTransport(s2, "b", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute)).rejects.toThrow(GuardrailError);
  });

  it("only lets the shops in the deal book, and only the booker cancel before pickup", async () => {
    const store = await setup();
    await store.createShop(shop("c", 12.93, 77.62), []);
    await expect(bookTransport(store, "c", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute)).rejects.toThrow(/not found/);
    const b = await bookTransport(store, "a", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute);
    await expect(cancelTransport(store, "b", "deal-1", now)).rejects.toThrow(/Only the shop/);
    const later = new Date(now.getTime() + 60 * 60_000);
    expect(tripStatus(b, later).stage).toBe("delivered");
    await expect(cancelTransport(store, "a", "deal-1", later)).rejects.toThrow(/picked up/);
    expect((await cancelTransport(store, "a", "deal-1", now)).status).toBe("cancelled");
  });

  it("moves the trip through its stages over time", async () => {
    const store = await setup();
    const b = await bookTransport(store, "b", "deal-1", { vehicle: "three_wheeler", loading_help: false }, now, undefined, noRoute);
    const at = (min: number) => tripStatus(b, new Date(now.getTime() + min * 60_000)).stage;
    expect(at(0)).toBe("assigned");
    expect(at(10)).toBe("at_pickup");
    expect(at(16)).toBe("in_transit");
    expect(at(60)).toBe("delivered");
  });

  it("only lets accepted deals be booked, and estimates a listing before any deal", async () => {
    const store = await setup(deal({ status: "requested" }));
    const v = await transportFor(store, "b", "deal-1", now, noRoute);
    expect(v.bookable).toBe(false);
    expect(v.note).toMatch(/once the seller accepts/);
    expect(v.vehicles.find((x) => x.recommended)?.type).toBe("three_wheeler");

    await store.addListing({ id: "l1", seller_shop_id: "a", sku_id: "aashirvaad-atta-5kg", name: "Atta 5kg", qty_available: 3, unit_price: 250, seller_unit_cost: 268, mrp: 295, expiry_date: null, reason: "slow", status: "active", created_at: "", expires_at: "2099-01-01T00:00:00Z" });
    const e = await transportEstimate(store, "b", "l1", 50, now, noRoute);
    expect(e.qty).toBe(3); // capped at what's listed
    expect(e.deal).toBeNull();
    expect(e.bookable).toBe(false);
    expect(e.vehicles.find((x) => x.recommended)?.type).toBe("two_wheeler"); // 15.8 kg
  });

  it("never overwrites a live or delivered booking, even when two shops book at once", async () => {
    const store = await setup();
    const [x, y] = await Promise.allSettled([
      bookTransport(store, "a", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute),
      bookTransport(store, "b", "deal-1", { vehicle: "tata_ace", loading_help: false }, now, undefined, noRoute),
    ]);
    expect([x.status, y.status].sort()).toEqual(["fulfilled", "rejected"]);
    const won = (x.status === "fulfilled" ? x : (y as PromiseFulfilledResult<Awaited<ReturnType<typeof bookTransport>>>)).value;
    expect((await store.getDeal("deal-1"))?.transport?.id).toBe(won.id);

    const later = new Date(now.getTime() + 2 * 60 * 60_000);
    expect(tripStatus(won, later).stage).toBe("delivered");
    await expect(bookTransport(store, "a", "deal-1", { vehicle: "tata_ace", loading_help: false }, later, undefined, noRoute)).rejects.toThrow(/already booked/);
    expect((await transportFor(store, "a", "deal-1", later, noRoute)).bookable).toBe(false);
  });

  it("refuses to charge a fare other than the one the owner saw", async () => {
    const store = await setup();
    await expect(bookTransport(store, "b", "deal-1", { vehicle: "three_wheeler", loading_help: false, expected_total: 1 }, now, undefined, noRoute)).rejects.toThrow(/fare changed/);
    expect((await store.getDeal("deal-1"))?.transport ?? null).toBeNull();
    const v = await transportFor(store, "b", "deal-1", now, noRoute);
    const quoted = v.vehicles.find((q) => q.type === "three_wheeler")!.fare.total;
    const b = await bookTransport(store, "b", "deal-1", { vehicle: "three_wheeler", loading_help: false, expected_total: quoted }, now, undefined, noRoute);
    expect(b.fare.total).toBe(quoted);
  });

  it("keeps a booking's timeline when the mock speed setting changes later", async () => {
    const store = await setup();
    process.env.TRANSPORT_MOCK_SPEED = "1";
    const b = await bookTransport(store, "b", "deal-1", { vehicle: "three_wheeler", loading_help: false }, now, undefined, noRoute);
    process.env.TRANSPORT_MOCK_SPEED = "10";
    expect(tripStatus(b, new Date(now.getTime() + 3 * 60_000)).stage).toBe("assigned");
    delete process.env.TRANSPORT_MOCK_SPEED;
  });

  it("tells the seller to accept, and the buyer to wait", async () => {
    const store = await setup(deal({ status: "requested" }));
    expect((await transportFor(store, "a", "deal-1", now, noRoute)).note).toMatch(/^Accept this request/);
    expect((await transportFor(store, "b", "deal-1", now, noRoute)).note).toMatch(/once the seller accepts/);
  });
});

describe("delivery fare and the buyer's budget", () => {
  const order = { id: "o", shop_id: "b", distributor_id: null, distributor_name: "Neighbour: Shop a", status: "approved" as const, total: 2500, items: [], created_by: "owner" as const, note: "market:deal-1", joint_group_id: null, created_at: "", decided_at: new Date().toISOString() };
  it("adds a buyer-booked fare to the market order and removes it on cancel", async () => {
    const store = await setup();
    await store.addOrder(order);
    const v = await transportFor(store, "b", "deal-1", new Date(), noRoute);
    const fare = v.vehicles.find((x) => x.recommended)!.fare.total;
    const b = await bookTransport(store, "b", "deal-1", { vehicle: v.vehicles.find((x) => x.recommended)!.type, loading_help: false, expected_total: fare }, new Date(), undefined, noRoute);
    expect((await store.getOrder("o"))!.total).toBe(2500 + b.fare.total);
    await cancelTransport(store, "b", "deal-1");
    expect((await store.getOrder("o"))!.total).toBe(2500);
  });
  it("refuses a buyer booking that doesn't fit the budget; a seller booking isn't charged to the buyer", async () => {
    const store = await setup();
    await store.addOrder(order);
    await store.updateShop("b", { cash_budget: 2600 });
    const v = await transportFor(store, "b", "deal-1", new Date(), noRoute);
    const rec = v.vehicles.find((x) => x.recommended)!;
    await expect(bookTransport(store, "b", "deal-1", { vehicle: rec.type, loading_help: false, expected_total: rec.fare.total }, new Date(), undefined, noRoute)).rejects.toMatchObject({ code: "over_budget" });
    await bookTransport(store, "a", "deal-1", { vehicle: rec.type, loading_help: false, expected_total: rec.fare.total }, new Date(), undefined, noRoute);
    expect((await store.getOrder("o"))!.total).toBe(2500);
  });
});
