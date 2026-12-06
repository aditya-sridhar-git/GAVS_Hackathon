import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { composeBrief } from "@/lib/brief";
import { MemoryStore } from "@/lib/db/memory";
import { hasSecret } from "@/lib/http";
import { notifyOwner } from "@/lib/notify";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import type { Listing, MarketDeal, Shop } from "@/lib/types";
import { inSession } from "@/lib/whatsapp";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("cron secret", () => {
  it("accepts only the Authorization header, never ?key=", () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    expect(hasSecret(new Request("http://x/api/cron", { headers: { authorization: "Bearer s3cret-value" } }))).toBe(true);
    expect(hasSecret(new Request("http://x/api/cron?key=s3cret-value"))).toBe(false);
    expect(hasSecret(new Request("http://x/api/cron", { headers: { authorization: "Bearer s3cret-valuX" } }))).toBe(false);
    expect(hasSecret(new Request("http://x/api/cron", { headers: { authorization: "Bearer s3cret" } }))).toBe(false);
    vi.stubEnv("CRON_SECRET", "");
    expect(hasSecret(new Request("http://x/api/cron", { headers: { authorization: "Bearer " } }))).toBe(false);
  });
});

describe("demo reset", () => {
  it("keeps a real shop's deal with a demo shop, and the listing it points at", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const real: Shop = { ...(await store.getShop("shop-lakshmi"))!, id: "shop-real", name: "Real Kirana", is_demo: false };
    await store.createShop(real, []);
    const now = new Date().toISOString();
    const listing: Listing = (await store.listListings({ sellerIds: ["shop-sharma"] }))[0] ?? ({
      id: "lst-old", seller_shop_id: "shop-sharma", sku_id: "x", name: "X", qty_available: 1, unit_price: 10, seller_unit_cost: 12, mrp: 15, expiry_date: null, reason: "slow", status: "active", created_at: now, expires_at: now,
    } as Listing);
    if (!(await store.listListings({ sellerIds: ["shop-sharma"] })).length) await store.addListing(listing);
    const deal: MarketDeal = { id: "deal-real", listing_id: listing.id, seller_shop_id: "shop-sharma", buyer_shop_id: "shop-real", sku_id: listing.sku_id, name: listing.name, qty: 1, unit_price: 10, total: 10, expiry_date: null, status: "accepted", order_id: null, created_at: now, decided_at: now };
    const demoOnly: MarketDeal = { ...deal, id: "deal-demo", buyer_shop_id: "shop-lakshmi" };
    await store.addDeal(deal);
    await store.addDeal(demoOnly);

    await store.resetDemo(generateSeed());
    const ids = (await store.listDeals("shop-real")).map((d) => d.id);
    expect(ids).toContain("deal-real");
    expect((await store.listDeals("shop-lakshmi")).map((d) => d.id)).not.toContain("deal-demo");
    expect((await store.listListings({ sellerIds: ["shop-sharma"] })).map((l) => l.id)).toContain(listing.id);
    expect(await store.getShop("shop-real")).not.toBeNull();
  });
});

describe("morning brief", () => {
  it("Hindi brief uses Hindi expiry actions and suggested-order text", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const snap = (await buildSnapshot(store, "shop-sharma"))!;
    expect(snap.shop.language).toBe("hi");
    const text = composeBrief(snap, "whatsapp");
    for (const e of snap.expiring.filter((x) => x.risk.days_to_expiry <= 21).slice(0, 3)) {
      expect(text).toContain(e.action.label_hi);
      expect(text).not.toContain(`. ${e.action.label}`);
    }
    expect(text).not.toContain("Suggested order");
  });
});

describe("WhatsApp 24-hour window", () => {
  const shop = { id: "s1", owner_phone: "+919800000001", telegram_chat_id: null } as unknown as Shop;
  const twilio = () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "tok");
    vi.stubEnv("TWILIO_WHATSAPP_FROM", "+14155238886");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    vi.stubEnv("WHATSAPP_BUTTONS", "false");
  };

  it("uses the time stored on the shop, so a fresh cron instance knows the window", () => {
    const now = Date.now();
    expect(inSession("+919811111111", now)).toBe(false);
    expect(inSession("+919811111111", now, new Date(now - 2 * 3600_000).toISOString())).toBe(true);
    expect(inSession("+919811111111", now, new Date(now - 30 * 3600_000).toISOString())).toBe(false);
  });

  it("outside the window: sends the approved template, or refuses rather than send text WhatsApp drops", async () => {
    twilio();
    const calls: URLSearchParams[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      calls.push(new URLSearchParams(String(init.body)));
      return new Response("{}", { status: 201 });
    }));
    await expect(notifyOwner(shop, { text: "Brief\nline two" })).rejects.toThrow(/24-hour window/);
    expect(calls).toHaveLength(0);

    vi.stubEnv("TWILIO_NOTIFY_TEMPLATE_SID", "HX123");
    expect(await notifyOwner(shop, { text: "Brief\n\nline two" })).toBe("whatsapp");
    expect(calls[0].get("ContentSid")).toBe("HX123");
    expect(JSON.parse(calls[0].get("ContentVariables")!)).toEqual({ "1": "Brief · line two" });
  });

  it("inside the window: sends the full text", async () => {
    twilio();
    const calls: URLSearchParams[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      calls.push(new URLSearchParams(String(init.body)));
      return new Response("{}", { status: 201 });
    }));
    const recent = { ...shop, wa_last_inbound: new Date(Date.now() - 3600_000).toISOString() } as Shop;
    expect(await notifyOwner(recent, { text: "Brief\nline two" })).toBe("whatsapp");
    expect(calls[0].get("Body")).toBe("Brief\nline two");
  });
});
