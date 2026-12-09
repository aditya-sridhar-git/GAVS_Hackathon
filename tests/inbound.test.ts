import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { issueLinkCode } from "@/lib/auth";
import { MemoryStore } from "@/lib/db/memory";
import { commitBill } from "@/lib/ingest";
import { handleInbound, recentSameBill } from "@/lib/inbound";
import { createDraftOrders } from "@/lib/orders";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";

async function withDrafts() {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed());
  const shop = (await store.getShop("shop-sharma"))!;
  await createDraftOrders(store, (await buildSnapshot(store, shop.id))!, "cron");
  return { store, shop };
}
const pending = async (store: MemoryStore) => (await buildSnapshot(store, "shop-sharma"))!.pending.length;

// Each case rebuilds the demo seed (~0.5s), so these run long when the whole suite shares the CPU.
describe("WhatsApp/Telegram approvals", { timeout: 20_000 }, () => {
  it("only a bare YES/NO (or button tap) decides drafts; normal sentences don't", async () => {
    for (const text of ["Haan Maggi khatam ho gaya", "ok thanks", "Ha bhai 20 bacha", "Nahi, Parle-G nahi bacha", "no idea", "yesterday"]) {
      const { store, shop } = await withDrafts();
      const before = await pending(store);
      await handleInbound(store, shop, { text, media: [], verifiedOwner: true, sender: "wa:+910000000000" });
      expect({ text, left: await pending(store) }).toEqual({ text, left: before });
    }
  });
  it("still approves on a bare keyword", async () => {
    for (const text of ["YES", "haan 👍", "ok.", "हाँ"]) {
      const { store, shop } = await withDrafts();
      const r = await handleInbound(store, shop, { text, media: [], verifiedOwner: true, sender: "wa:+910000000001" });
      expect(r.text).toMatch(/Approve/);
      expect(await pending(store)).toBe(0);
    }
  });
});

describe("link codes", () => {
  it("are 8 digits and shared by WhatsApp and Telegram until they expire", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const shop = (await store.getShop("shop-lakshmi"))!;
    const a = await issueLinkCode(store, shop);
    expect(a.code).toMatch(/^\d{8}$/);
    const b = await issueLinkCode(store, (await store.getShop("shop-lakshmi"))!);
    expect(b.code).toBe(a.code);
  });
});

describe("duplicate bill photos", () => {
  it("spots a bill already saved with the same supplier, date and total", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const lines = [{ raw_name: "salt", sku_id: "tata-salt-1kg", qty: 24, unit_cost: 22.5 }];
    const today = new Date().toISOString().slice(0, 10);
    await commitBill(store, "shop-sharma", { distributor_name: "Sri Ganesh Agencies", bill_date: today, lines });
    expect(await recentSameBill(store, "shop-sharma", "SRI GANESH AGENCIES", today, lines)).not.toBeNull();
    expect(await recentSameBill(store, "shop-sharma", "Sri Ganesh Agencies", today, [{ ...lines[0], qty: 25 }])).toBeNull();
  });
});

describe("unlinked senders", () => {
  it("can't save anything through the agent's tools", async () => {
    const { runTool } = await import("@/lib/agent/tools");
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const before = (await store.listEvents("shop-sharma")).length;
    const ctx = { store, shopId: "shop-sharma", now: new Date(), channel: "whatsapp" as const, createdOrderIds: [], readOnly: true };
    const r = (await runTool("record_stock_update", { updates: [{ item: "Maggi", type: "stockout" }] }, ctx)) as { refused?: string };
    expect(r.refused).toMatch(/isn't linked/);
    expect((await store.listEvents("shop-sharma")).length).toBe(before);
    expect(await runTool("get_shop_overview", {}, ctx)).not.toHaveProperty("refused");
  });
  it("can't save a photo", async () => {
    const store = new MemoryStore();
    await store.resetDemo(generateSeed());
    const shop = (await store.getShop("shop-sharma"))!;
    vi.stubEnv("GEMINI_API_KEY", "test");
    const r = await handleInbound(store, shop, { text: "", media: [{ base64: "x", mimeType: "image/jpeg" }], verifiedOwner: false, sender: "wa:+919999999999" });
    vi.unstubAllEnvs();
    expect(r.text).toMatch(/link this WhatsApp|WhatsApp ya Telegram jodein/);
  });
});
