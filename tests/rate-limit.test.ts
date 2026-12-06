import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { clearHits, clientIp, isLimited, rateLimited, recordHit } from "@/lib/rate-limit";
import { MemoryStore } from "@/lib/db/memory";
import { generateSeed } from "@/lib/seed";

const req = (headers: Record<string, string>) => new Request("http://x/api", { headers });

describe("rate limiter", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("isLimited only counts recorded hits", () => {
    const k = `t-${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(isLimited(k, 3, 60_000)).toBe(false);
    recordHit(k);
    recordHit(k);
    recordHit(k);
    expect(isLimited(k, 3, 60_000)).toBe(true);
    clearHits(k);
    expect(isLimited(k, 3, 60_000)).toBe(false);
  });

  it("an attacker's failures on one IP don't limit the same account from another IP", () => {
    for (let i = 0; i < 8; i++) recordHit("login-user:owner:6.6.6.6");
    expect(isLimited("login-user:owner:6.6.6.6", 8, 60_000)).toBe(true);
    expect(isLimited("login-user:owner:1.2.3.4", 8, 60_000)).toBe(false);
  });

  it("flooding with new keys never wipes an active limit", () => {
    const k = "victim-guard";
    for (let i = 0; i < 5; i++) recordHit(k);
    for (let i = 0; i < 6000; i++) rateLimited(`flood-${i}`, 1, 60_000);
    expect(isLimited(k, 5, 60_000)).toBe(true);
  });

  it("ignores forwarding headers unless a trusted proxy is configured", () => {
    expect(clientIp(req({ "x-forwarded-for": "9.9.9.9" }))).toBe("local");
    vi.stubEnv("TRUST_PROXY", "1");
    expect(clientIp(req({ "x-forwarded-for": "9.9.9.9, 10.0.0.7" }))).toBe("10.0.0.7");
    vi.unstubAllEnvs();
    vi.stubEnv("VERCEL", "1");
    expect(clientIp(req({ "x-vercel-forwarded-for": "5.5.5.5", "x-forwarded-for": "9.9.9.9" }))).toBe("5.5.5.5");
  });
});

describe("deleteNewShop", () => {
  it("removes the shop and its distributors only", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const before = (await store.listShops()).length;
    const shop = { ...(await store.listShops())[0], id: "shop-new", is_demo: false };
    await store.createShop(shop, [{ id: "dist-new", shop_id: "shop-new", name: "x", phone: null, kind: "distributor", visit_days: [], lead_days: 2, accepts_returns: true, categories: [] }]);
    await store.deleteNewShop("shop-new");
    expect((await store.listShops()).length).toBe(before);
    expect(await store.getShop("shop-new")).toBeNull();
    expect(await store.listDistributors("shop-new")).toEqual([]);
  });
});
