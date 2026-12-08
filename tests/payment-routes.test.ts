import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PaymentActor } from "@/lib/types";

// The routes are thin: they check who is asking, read the body, and call lib/payments.ts.
// Only the login lookup (cookies) and Next's after() are replaced; the store and the payment
// logic are the real ones.
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void Promise.resolve().then(fn) }));
const who: { actor: PaymentActor | null; userId: string | null } = { actor: null, userId: null };
vi.mock("@/lib/session", () => ({
  actorOr401: async () => (who.actor ? { actor: who.actor } : { error: Response.json({ error: "Please log in" }, { status: 401 }) }),
  shopOr401: async () => {
    const shop = who.actor?.kind === "shop" ? await getStore().getShop(who.actor.id) : null;
    return shop ? { shop } : { error: Response.json({ error: "Please log in" }, { status: 401 }) };
  },
  currentUserId: async () => who.userId,
}));

import { GET as getPayments } from "@/app/api/market/deals/[id]/payments/route";
import { POST as claim } from "@/app/api/payments/[id]/claim/route";
import { POST as confirm } from "@/app/api/payments/[id]/confirm/route";
import { POST as report } from "@/app/api/payments/[id]/report/route";
import { PATCH as setUpi } from "@/app/api/upi/route";
import { hashPassword } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { MemoryStore } from "@/lib/db/memory";
import { decideDeal, publishListing, requestDeal } from "@/lib/marketplace";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";

const NOW = new Date("2026-11-18T06:00:00Z");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
let dealId: string;
let paymentId: string;

beforeEach(async () => {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  (globalThis as { __dukaanStore?: unknown }).__dukaanStore = store;
  expect(getStore()).toBe(store);
  const seller = (await buildSnapshot(store, "shop-sharma", NOW))!;
  const buyer = (await buildSnapshot(store, "shop-lakshmi", NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    return r.stats.stock >= 6 && (b ? b.stats.velocity * 20 - b.stats.stock : 0) >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  const l = await publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
  const deal = await requestDeal(store, "shop-lakshmi", l.id, 3, NOW);
  await decideDeal(store, "shop-sharma", deal.id, "accept", NOW);
  dealId = deal.id;
  paymentId = (await store.listPayments({ dealId }))[0].id;
});

describe("payment routes", () => {
  it("refuse anyone who isn't logged in", async () => {
    who.actor = null;
    expect((await getPayments(new Request("http://x"), ctx(dealId))).status).toBe(401);
    expect((await claim(post({ utr: "412345678901" }), ctx(paymentId))).status).toBe(401);
  });

  it("show the buyer the order's payment, and a stranger nothing", async () => {
    who.actor = { kind: "shop", id: "shop-lakshmi" };
    const ok = await getPayments(new Request("http://x"), ctx(dealId));
    expect(ok.status).toBe(200);
    expect((await ok.json()).payments[0].payment.payee_upi).toBe("sharma.demo@demoupi");
    who.actor = { kind: "shop", id: "shop-balaji" };
    const no = await getPayments(new Request("http://x"), ctx(dealId));
    expect(no.status).toBe(403);
    expect(JSON.stringify(await no.json())).not.toContain("@demoupi");
  });

  it("ignore an amount or UPI ID sent by the browser", async () => {
    who.actor = { kind: "shop", id: "shop-lakshmi" };
    const res = await claim(post({ utr: "412345678901", amount: 1, payee_upi: "attacker@demoupi" }), ctx(paymentId));
    expect(res.status).toBe(200);
    const p = (await getStore().getPayment(paymentId))!;
    expect(p.payee_upi).toBe("sharma.demo@demoupi");
    expect(p.amount).toBeGreaterThan(1);
  });

  it("answer a malformed body with 400", async () => {
    who.actor = { kind: "shop", id: "shop-lakshmi" };
    expect((await claim(post({ utr: 412345678901 }), ctx(paymentId))).status).toBe(400);
    who.actor = { kind: "shop", id: "shop-sharma" };
    expect((await confirm(post({ received: "yes" }), ctx(paymentId))).status).toBe(400);
    expect((await report(post({ reason: "made_up" }), ctx(paymentId))).status).toBe(400);
  });

  it("run the whole claim → confirm path", async () => {
    who.actor = { kind: "shop", id: "shop-lakshmi" };
    expect((await claim(post({ utr: "4123 4567 8901" }), ctx(paymentId))).status).toBe(200);
    who.actor = { kind: "shop", id: "shop-sharma" };
    const res = await confirm(post({ received: true }), ctx(paymentId));
    expect(res.status).toBe(200);
    expect((await res.json()).payment.status).toBe("confirmed");
  });
});

describe("PATCH /api/upi", () => {
  const patch = (body: unknown) => new Request("http://x/api/upi", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  beforeEach(async () => {
    const store = getStore();
    const [demo] = generateSeed(NOW).shops;
    await store.createShop({ ...demo, id: "shop-real", is_demo: false, upi_id: null }, []);
    await store.createUser({ id: "u-real", username: "real_owner", password_hash: await hashPassword("right password"), shop_id: "shop-real", created_at: NOW.toISOString() });
  });

  it("needs a login", async () => {
    who.actor = null;
    who.userId = null;
    expect((await setUpi(patch({ upi: "real.test@demoupi", password: "right password" }))).status).toBe(401);
  });

  it("refuses a wrong password with 403 and saves the ID with the right one", async () => {
    who.actor = { kind: "shop", id: "shop-real" };
    who.userId = "u-real";
    expect((await setUpi(patch({ upi: "real.test@demoupi", password: "nope" }))).status).toBe(403);
    expect((await getStore().getShop("shop-real"))!.upi_id).toBeNull();
    const ok = await setUpi(patch({ upi: "Real.Test@demoupi", password: "right password" }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ upi_id: "real.test@demoupi", notified: false });
    expect((await getStore().getShop("shop-real"))!.upi_id).toBe("real.test@demoupi");
  });

  it("answers a malformed body with 400", async () => {
    who.actor = { kind: "shop", id: "shop-real" };
    who.userId = "u-real";
    expect((await setUpi(patch({ upi: 5 }))).status).toBe(400);
  });
});
