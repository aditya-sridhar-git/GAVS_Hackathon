import { beforeEach, describe, expect, it, vi } from "vitest";

// Real session code; only Next's cookie jar is replaced by a plain map.
vi.mock("server-only", () => ({}));
// Real password hashing and demo seeding in every test: slower than the 5 s default when the whole suite runs at once.
vi.setConfig({ testTimeout: 30_000 });
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
  }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));

import { POST as loginRoute } from "@/app/api/auth/login/route";
import { hashPassword, signSession } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { MemoryStore } from "@/lib/db/memory";
import { registerPorter } from "@/lib/porters";
import { generateSeed } from "@/lib/seed";
import { SESSION_COOKIE, actorOr401, currentPorter, currentShop, porterOr401, setPorterSession, setSession } from "@/lib/session";

const NOW = new Date("2026-11-18T06:00:00Z");
let porterId: string;
let porterUser: string;

beforeEach(async () => {
  jar.clear();
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  (globalThis as { __dukaanStore?: unknown }).__dukaanStore = store;
  expect(getStore()).toBe(store);
  const [demo] = generateSeed(NOW).shops;
  await store.createShop({ ...demo, id: "shop-real", is_demo: false }, []);
  await store.createUser({ id: "u-shop", username: "shop_owner", password_hash: "x", shop_id: "shop-real", created_at: NOW.toISOString() });
  const r = await registerPorter(store, { username: "ravi_auto", password: "long enough pw", name: "Ravi", phone: "9845012345", vehicle: "three_wheeler", vehicle_number: "KA01AB1234", pincode: "560034" }, NOW);
  porterId = r.porter.id;
  porterUser = r.user.id;
});

describe("sessions", () => {
  it("keep old shop cookies (no kind) working", async () => {
    jar.set(SESSION_COOKIE, signSession({ s: "shop-real", u: "u-shop" }));
    expect((await currentShop())?.id).toBe("shop-real");
    expect(await currentPorter()).toBeNull();
  });

  it("let a porter in as a porter, and never as a shop", async () => {
    await setPorterSession(porterId, porterUser);
    expect((await currentPorter())?.id).toBe(porterId);
    expect(await currentShop()).toBeNull();
    const a = await actorOr401();
    expect("actor" in a && a.actor).toEqual({ kind: "porter", id: porterId });
  });

  it("refuse a porter cookie whose login belongs to someone else", async () => {
    jar.set(SESSION_COOKIE, signSession({ s: "", k: "porter", p: porterId, u: "u-shop" }));
    expect(await currentPorter()).toBeNull();
    const r = await porterOr401();
    expect("error" in r && r.error.status).toBe(401);
  });

  it("refuse a shop cookie at porter-only routes", async () => {
    await setSession("shop-real", "u-shop");
    const r = await porterOr401();
    expect("error" in r && r.error.status).toBe(401);
    const a = await actorOr401();
    expect("actor" in a && a.actor).toEqual({ kind: "shop", id: "shop-real" });
  });
});

describe("logging in", () => {
  const login = (username: string, password: string) =>
    loginRoute(new Request("http://x/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.9" }, body: JSON.stringify({ username, password }) }));

  it("sends a porter to the porter pages with a porter session", async () => {
    const res = await login("ravi_auto", "long enough pw");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, to: "/porter" });
    expect((await currentPorter())?.id).toBe(porterId);
    expect(await currentShop()).toBeNull();
  });

  it("sends a shop owner to the shop, as before", async () => {
    await getStore().createUser({ id: "u-2", username: "owner_two", password_hash: await hashPassword("owner password"), shop_id: "shop-real", created_at: NOW.toISOString() });
    const res = await login("owner_two", "owner password");
    expect(await res.json()).toEqual({ ok: true, to: "/dashboard" });
    expect((await currentShop())?.id).toBe("shop-real");
  });
});
