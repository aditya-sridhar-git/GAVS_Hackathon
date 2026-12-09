import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Porter } from "@/lib/types";

// Thin routes over lib/porters.ts. Only the login lookup (cookies) and after() are replaced.
vi.mock("server-only", () => ({}));
// Real password hashing and demo seeding: slower than the 5 s default when the whole suite runs at once.
vi.setConfig({ testTimeout: 30_000 });
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void Promise.resolve().then(fn) }));
const who: { porter: Porter | null; userId: string | null; sessions: string[] } = { porter: null, userId: null, sessions: [] };
vi.mock("@/lib/session", () => ({
  porterOr401: async () => (who.porter ? { porter: who.porter } : { error: Response.json({ error: "Please log in" }, { status: 401 }) }),
  currentUserId: async () => who.userId,
  setPorterSession: async (porterId: string) => void who.sessions.push(porterId),
}));

import { POST as signup } from "@/app/api/auth/signup-porter/route";
import { NOTICE_VERSION } from "@/lib/privacy";
import { POST as job } from "@/app/api/porter/jobs/[id]/route";
import { PATCH as setUpi } from "@/app/api/porter/upi/route";
import { getStore } from "@/lib/db";
import { MemoryStore } from "@/lib/db/memory";
import { decideDeal, publishListing, requestDeal } from "@/lib/marketplace";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import { bookTransport } from "@/lib/transport";

const NOW = new Date("2026-11-18T06:00:00Z");
const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;
const req = (body: unknown, method = "POST") => new Request("http://x/api", { method, headers: { "content-type": "application/json", "x-forwarded-for": "10.1.1.1" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const form = { username: "ravi_auto", password: "long enough pw", name: "Ravi Kumar", phone: "9845012345", vehicle: "three_wheeler", vehicle_number: "KA01AB1234", pincode: "560095", lat: 12.9352, lng: 77.6245, service_radius_km: 5, upi: "ravi.porter@demoupi", consent: true, adult: true };

beforeEach(async () => {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  // Real porters can only be booked by real (signed-up) shops.
  for (const id of ["shop-sharma", "shop-lakshmi"]) await store.updateShop(id, { is_demo: false });
  (globalThis as { __dukaanStore?: unknown }).__dukaanStore = store;
  who.porter = null;
  who.userId = null;
  who.sessions = [];
});

async function signedUp() {
  const res = await signup(req(form));
  expect(res.status).toBe(200);
  const user = (await getStore().findUserByUsername("ravi_auto"))!;
  who.porter = (await getStore().getPorter(user.porter_id!))!;
  who.userId = user.id;
  return who.porter;
}

describe("porter sign-up", () => {
  it("creates the porter and logs them in", async () => {
    const res = await signup(req(form));
    expect(await res.json()).toEqual({ ok: true, to: "/porter" });
    const user = (await getStore().findUserByUsername("ravi_auto"))!;
    expect(who.sessions).toEqual([user.porter_id]);
  });

  it("answers a taken username with 409 and bad details with 400", async () => {
    await signup(req(form));
    expect((await signup(req(form))).status).toBe(409);
    expect((await signup(req({ ...form, username: "other_one", pincode: "12" }))).status).toBe(400);
    expect((await signup(req({ ...form, username: "third_one", vehicle: "rocket" }))).status).toBe(400);
  });

  it("needs consent to the privacy notice and an 18+ declaration, and records the notice version", async () => {
    const noConsent = await signup(req({ ...form, consent: false }));
    expect(noConsent.status).toBe(400);
    expect((await noConsent.json()).error).toMatch(/privacy notice/);
    expect((await signup(req({ ...form, adult: undefined }))).status).toBe(400);
    expect(await getStore().findUserByUsername("ravi_auto")).toBeNull();
    const p = await signedUp();
    expect(p.privacy_notice_version).toBe(NOTICE_VERSION);
    expect(p.privacy_consent_at).toBeTruthy();
  });
});

describe("PATCH /api/porter/upi", () => {
  it("needs a porter login and the password", async () => {
    expect((await setUpi(req({ upi: "a.b@demoupi", password: "long enough pw" }, "PATCH"))).status).toBe(401);
    const p = await signedUp();
    expect((await setUpi(req({ upi: "a.b@demoupi", password: "wrong" }, "PATCH"))).status).toBe(403);
    const ok = await setUpi(req({ upi: "a.b@demoupi", password: "long enough pw" }, "PATCH"));
    expect(await ok.json()).toEqual({ upi_id: "a.b@demoupi" });
    expect((await getStore().getPorter(p.id))!.upi_id).toBe("a.b@demoupi");
  });
});

describe("POST /api/porter/jobs/[id]", () => {
  it("lets the booked porter pick up with the OTP; refuses anyone else", async () => {
    const p = await signedUp();
    const store = getStore();
    const seller = (await buildSnapshot(store, "shop-sharma", NOW))!;
    const buyer = (await buildSnapshot(store, "shop-lakshmi", NOW))!;
    const row = seller.inventory.find((r) => {
      const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
      return r.stats.stock >= 6 && (b ? b.stats.velocity * 20 - b.stats.stock : 0) >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
    })!;
    const l = await publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
    const deal = await requestDeal(store, "shop-lakshmi", l.id, 3, NOW);
    await decideDeal(store, "shop-sharma", deal.id, "accept", NOW);
    const b = await bookTransport(store, "shop-lakshmi", deal.id, { vehicle: "three_wheeler", loading_help: false, porter_id: p.id }, NOW, undefined, noRoute);

    expect((await job(req({ action: "picked_up", otp: "0000" }), ctx(deal.id))).status).toBe(403);
    const ok = await job(req({ action: "picked_up", otp: b.pickup_otp }), ctx(deal.id));
    expect(ok.status).toBe(200);
    expect((await ok.json()).booking.picked_up_at).toBeTruthy();
    expect((await job(req({ action: "teleport" }), ctx(deal.id))).status).toBe(400);
    who.porter = { ...p, id: "por-someone-else" };
    expect((await job(req({ action: "delivered" }), ctx(deal.id))).status).toBe(403);
  });
});
