import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hashPassword } from "@/lib/auth";
import { MemoryStore } from "@/lib/db/memory";
import { generateSeed } from "@/lib/seed";
import type { MarketPayment, Shop } from "@/lib/types";
import { setShopUpi } from "@/lib/upi-settings";

// Placeholder UPI IDs on the made-up "demoupi" handle only.
const NOW = new Date("2026-11-18T06:00:00Z");
const PASSWORD = "correct horse 42";
let store: MemoryStore;
let hash: string;

async function realShop(id: string, userId: string, username: string): Promise<Shop> {
  const [demo] = generateSeed(NOW).shops;
  const shop: Shop = { ...demo, id, name: `Shop ${id}`, is_demo: false, upi_id: null, upi_updated_at: null };
  await store.createShop(shop, []);
  await store.createUser({ id: userId, username, password_hash: hash, shop_id: id, created_at: NOW.toISOString() });
  return shop;
}

beforeEach(async () => {
  store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  hash ??= await hashPassword(PASSWORD);
  await realShop("shop-a", "user-a", "owner_a");
  await realShop("shop-b", "user-b", "owner_b");
});

describe("changing a shop's UPI ID", () => {
  it("saves it trimmed and lowercased, with the time, and audits the change", async () => {
    await setShopUpi(store, "shop-a", "user-a", { upi: "  A.Test@DemoUPI ", password: PASSWORD }, NOW);
    expect(await store.getShop("shop-a")).toMatchObject({ upi_id: "a.test@demoupi", upi_updated_at: NOW.toISOString() });
    await setShopUpi(store, "shop-a", "user-a", { upi: "a.second@demoupi", password: PASSWORD }, NOW);
    expect(await store.listUpiChanges("shop", "shop-a")).toEqual([
      expect.objectContaining({ owner_kind: "shop", owner_id: "shop-a", old_upi: null, new_upi: "a.test@demoupi", user_id: "user-a", at: NOW.toISOString() }),
      expect.objectContaining({ old_upi: "a.test@demoupi", new_upi: "a.second@demoupi" }),
    ]);
  });

  it("needs the account password, and saves nothing without it", async () => {
    await expect(setShopUpi(store, "shop-a", "user-a", { upi: "a.test@demoupi", password: "wrong password" }, NOW)).rejects.toThrow(/password/i);
    expect((await store.getShop("shop-a"))!.upi_id).toBeNull();
    expect(await store.listUpiChanges("shop", "shop-a")).toHaveLength(0);
  });

  it("refuses an ID that isn't name@handle", async () => {
    await expect(setShopUpi(store, "shop-a", "user-a", { upi: "not-an-id", password: PASSWORD }, NOW)).rejects.toMatchObject({ code: "invalid_item" });
    expect((await store.getShop("shop-a"))!.upi_id).toBeNull();
  });

  it("only lets a shop's own login change it", async () => {
    await expect(setShopUpi(store, "shop-a", "user-b", { upi: "b.hijack@demoupi", password: PASSWORD }, NOW)).rejects.toMatchObject({ code: "not_allowed" });
    expect((await store.getShop("shop-a"))!.upi_id).toBeNull();
  });

  it("can't change a demo shop's ID (it has no password)", async () => {
    await expect(setShopUpi(store, "shop-sharma", null, { upi: "x.test@demoupi", password: PASSWORD }, NOW)).rejects.toMatchObject({ code: "not_allowed" });
    expect((await store.getShop("shop-sharma"))!.upi_id).toBe("sharma.demo@demoupi");
  });
});

describe("payments waiting for a UPI ID", () => {
  const payment = (id: string, over: Partial<MarketPayment>): MarketPayment => ({
    id, deal_id: "deal-x", kind: "goods", booking_id: null, payer_shop_id: "shop-b", payee_kind: "shop", payee_id: "shop-a", payee_name: "Shop shop-a",
    payee_upi: null, amount: 100, status: "pending", utr: null, disputed: false, created_at: NOW.toISOString(), claimed_at: null, confirmed_at: null, ...over,
  });

  it("get the first ID the payee adds; payments that already had one, or are settled, keep theirs", async () => {
    await store.addPayment(payment("p-empty", {}));
    await store.addPayment(payment("p-had", { payee_upi: "a.old@demoupi" }));
    await store.addPayment(payment("p-done", { status: "cancelled" }));
    await store.addPayment(payment("p-other", { payee_id: "shop-b" }));
    await setShopUpi(store, "shop-a", "user-a", { upi: "a.test@demoupi", password: PASSWORD }, NOW);
    expect((await store.getPayment("p-empty"))!.payee_upi).toBe("a.test@demoupi");
    expect((await store.getPayment("p-had"))!.payee_upi).toBe("a.old@demoupi");
    expect((await store.getPayment("p-done"))!.payee_upi).toBeNull();
    expect((await store.getPayment("p-other"))!.payee_upi).toBeNull();
  });
});

describe("guessing the password", () => {
  it("is blocked after 5 wrong tries, even with the right password next", async () => {
    for (let i = 0; i < 5; i++) {
      await expect(setShopUpi(store, "shop-b", "user-b", { upi: "b.test@demoupi", password: `guess ${i}` }, NOW)).rejects.toThrow(/password/i);
    }
    await expect(setShopUpi(store, "shop-b", "user-b", { upi: "b.test@demoupi", password: PASSWORD }, NOW)).rejects.toThrow(/too many/i);
    expect((await store.getShop("shop-b"))!.upi_id).toBeNull();
  });
});
