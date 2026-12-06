import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { generateSeed } from "@/lib/seed";
import { notifyOwner } from "@/lib/notify";
import { keyboardFor, sendTelegram, validWebhookSecret, webhookSecret } from "@/lib/telegram";

describe("telegram", () => {
  beforeEach(() => vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:abc"));
  afterEach(() => vi.unstubAllEnvs());

  it("turns buttons into one keyboard row whose data is the command", () => {
    const kb = keyboardFor({ text: "Deal?", buttons: [{ id: "ACCEPT 7631", title: "Accept" }, { id: "DECLINE 7631", title: "Decline" }] });
    expect(kb).toEqual({ inline_keyboard: [[{ text: "Accept", callback_data: "ACCEPT 7631" }, { text: "Decline", callback_data: "DECLINE 7631" }]] });
  });

  it("turns list rows into one button per row and skips oversized data", () => {
    const kb = keyboardFor({ text: "Pick", list: { button: "Choose", rows: [{ id: "BUY A1B2", title: "Atta", description: "2 km" }, { id: "X".repeat(70), title: "Too long" }] } });
    expect(kb?.inline_keyboard).toEqual([[{ text: "Atta · 2 km", callback_data: "BUY A1B2" }]]);
    expect(keyboardFor({ text: "plain" })).toBeUndefined();
  });

  it("checks the webhook secret, derived from the token when unset", () => {
    expect(webhookSecret()).toMatch(/^[a-f0-9]{48}$/);
    expect(validWebhookSecret(webhookSecret())).toBe(true);
    expect(validWebhookSecret("wrong")).toBe(false);
    expect(validWebhookSecret(null)).toBe(false);
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "my_secret");
    expect(validWebhookSecret("my_secret")).toBe(true);
  });

  it("sends Markdown with buttons, and retries as plain text if Markdown is rejected", async () => {
    const calls: Record<string, unknown>[] = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      const ok = !body.parse_mode;
      return new Response(JSON.stringify(ok ? { ok: true, result: {} } : { ok: false, description: "can't parse entities" }), { status: ok ? 200 : 400 });
    }) as unknown as typeof fetch;
    await sendTelegram("42", { text: "*Brief* under_score", buttons: [{ id: "YES", title: "Approve" }] }, fetchImpl);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ chat_id: "42", parse_mode: "Markdown" });
    expect(calls[1]).toMatchObject({ chat_id: "42", text: "*Brief* under_score", reply_markup: { inline_keyboard: [[{ callback_data: "YES" }]] } });
    expect(calls[1].parse_mode).toBeUndefined();
  });

  it("finds a shop by its linked chat in the memory store", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const [shop] = await store.listShops();
    expect(await store.findShopByTelegram("999")).toBeNull();
    await store.updateShop(shop.id, { telegram_chat_id: "999" });
    expect((await store.findShopByTelegram("999"))?.id).toBe(shop.id);
  });

  it("falls back to WhatsApp when the Telegram send fails", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "tok");
    vi.stubEnv("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886");
    const hosts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
      const host = new URL(String(url)).hostname;
      hosts.push(host);
      if (host === "api.telegram.org") return new Response(JSON.stringify({ ok: false, description: "Forbidden: bot was blocked by the user" }), { status: 403 });
      return new Response("{}", { status: 201 });
    }));
    const [shop] = generateSeed().shops;
    const both = { ...shop, telegram_chat_id: "42", owner_phone: "+919800000000", wa_last_inbound: new Date().toISOString() };
    expect(await notifyOwner(both, { text: "brief" })).toBe("whatsapp");
    expect(hosts).toContain("api.twilio.com");
    await expect(notifyOwner({ ...both, owner_phone: null }, { text: "brief" })).rejects.toThrow(/blocked/);
    vi.unstubAllGlobals();
  });
});
