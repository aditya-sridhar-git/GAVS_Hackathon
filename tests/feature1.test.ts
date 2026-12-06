import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sessionSecret, signSession, verifySession } from "@/lib/auth";
import { ensureSeeded } from "@/lib/db";
import { MemoryStore } from "@/lib/db/memory";
import { PublicError } from "@/lib/errors";
import { GuardrailError } from "@/lib/guardrails";
import { errorResponse } from "@/lib/http";
import { generateSeed } from "@/lib/seed";

const g = globalThis as unknown as { __dukaanListingsOk?: boolean; __dukaanSessionSecret?: string };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("error responses", () => {
  it("bad JSON is a 400, owner-facing errors keep their text, anything else is a plain 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bad = await new Request("http://x", { method: "POST", body: "notjson" }).json().catch((e) => e);
    const r1 = errorResponse(bad);
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).not.toMatch(/Unexpected token|JSON/);

    const r2 = errorResponse(new PublicError("The AI service is busy right now.", 503));
    expect([r2.status, (await r2.json()).error]).toEqual([503, "The AI service is busy right now."]);

    const r3 = errorResponse(new Error('duplicate key value violates unique constraint "shops_pkey"'));
    expect(r3.status).toBe(500);
    expect((await r3.json()).error).not.toMatch(/duplicate|shops_pkey/);

    const r4 = errorResponse(new GuardrailError("Over budget", "over_budget"));
    expect(r4.status).toBe(400);
  });
});

describe("session secret", () => {
  it("without SESSION_SECRET, every instance derives the same key from another server secret", () => {
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("CRON_SECRET", "cron-abc");
    const a = sessionSecret();
    g.__dukaanSessionSecret = "some-other-process-random"; // a different instance's random fallback doesn't matter
    expect(sessionSecret()).toBe(a);
    expect(verifySession(signSession({ s: "shop-x", u: null }, a), sessionSecret())?.s).toBe("shop-x");
    vi.stubEnv("SESSION_SECRET", "explicit");
    expect(sessionSecret()).toBe("explicit");
  });
});

describe("demo seeding", () => {
  it("re-adds demo market listings if that step failed after the shops were seeded", async () => {
    const store = new MemoryStore();
    const seed = generateSeed();
    await store.seedDemo({ ...seed, listings: [], deals: [] });
    const demoIds = seed.shops.map((s) => s.id);
    expect(await store.listListings({ sellerIds: demoIds })).toHaveLength(0);
    g.__dukaanListingsOk = false;
    await ensureSeeded(store);
    expect((await store.listListings({ sellerIds: demoIds })).length).toBeGreaterThan(0);
  });

  it("an instance that loses the seeding race waits for the winner instead of seeding twice", async () => {
    const store = new MemoryStore();
    const seeds = vi.spyOn(store, "seedDemo").mockImplementation(async () => {
      setTimeout(() => void store.resetDemo(generateSeed()), 700); // the other instance finishes a moment later
      return "busy";
    });
    const reset = vi.spyOn(store, "resetDemo");
    await ensureSeeded(store);
    expect(seeds).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1); // only the "other instance" seeded
    expect((await store.listShops()).some((s) => s.is_demo)).toBe(true);
  });
});
