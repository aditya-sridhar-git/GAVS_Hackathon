import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { handleInbound } from "@/lib/inbound";
import { publishListing } from "@/lib/marketplace";
import { createDraftOrders } from "@/lib/orders";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import type { Listing, MarketDeal, Shop, TransportBooking } from "@/lib/types";
import { WA_LIMITS, normalizeReply, replyText, shortCode, type WaReply } from "@/lib/wa-reply";
import { parseCommand, runCommand } from "@/lib/wa-commands";
import { sendReply } from "@/lib/whatsapp";

const NOW = new Date("2026-11-18T06:00:00Z");
const noRoute = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch;

async function fresh() {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  return store;
}

/** A listing from `seller` for an item `buyer` sells, priced well under cost. */
async function listForBuyer(store: MemoryStore, sellerId: string, buyerId: string): Promise<Listing> {
  const seller = (await buildSnapshot(store, sellerId, NOW))!;
  const buyer = (await buildSnapshot(store, buyerId, NOW))!;
  const row = seller.inventory.find((r) => {
    const b = buyer.inventory.find((x) => x.sku.id === r.sku.id);
    const room = b ? b.stats.velocity * 20 - b.stats.stock : 0;
    return r.stats.stock >= 6 && room >= 3 && !r.risks.some((k) => k.days_to_expiry < 25);
  })!;
  return publishListing(store, seller, { sku_id: row.sku.id, qty: 5, unit_price: Math.ceil(row.unit_cost * 0.6) }, NOW);
}

/** Drives the bot the way a phone does: by sending a button's id. Records every reply and alert. */
function bot(store: MemoryStore) {
  const replies: WaReply[] = [];
  const alerts: string[] = [];
  const notify = {
    deal: async (d: MarketDeal, e: string) => void alerts.push(`deal:${e}:${shortCode(d.id)}`),
    transport: async (d: MarketDeal, b: TransportBooking, e: string) => void alerts.push(`van:${e}:${shortCode(d.id)}:${b.vehicle}`),
  };
  async function tap(shop: Shop, id: string, verifiedOwner = true): Promise<WaReply> {
    const cmd = parseCommand(id);
    if (!cmd) throw new Error(`not a command: ${id}`);
    const r = await runCommand(store, shop, cmd, { verifiedOwner, now: NOW, fetchImpl: noRoute, notify });
    replies.push(r);
    return r;
  }
  const ids = (r: WaReply) => (r.list?.rows ?? r.buttons ?? []).map((x) => x.id);
  return { tap, ids, replies, alerts };
}

describe("parsing", () => {
  it("reads typed commands and button ids the same way", () => {
    expect(parseCommand("accept 7631")).toEqual({ verb: "ACCEPT", code: "7631" });
    expect(parseCommand("BOOK 7631 tempo ₹362 help")).toEqual({ verb: "BOOK", code: "7631", vehicle: "tata_ace", price: 362, help: true });
    expect(parseCommand("BOOK 7631")).toEqual({ verb: "VAN", code: "7631" });
    expect(parseCommand("cancel van 7631")).toEqual({ verb: "CANCELVAN", code: "7631" });
    expect(parseCommand("SELL K3P9 11 180")).toEqual({ verb: "SELL", code: "K3P9", qty: 11, price: 180 });
    expect(parseCommand("Namaste")).toEqual({ verb: "MENU" });
    expect(parseCommand("market")).toEqual({ verb: "DEALS" });
  });

  it("leaves free text, and a bare yes/no/cancel, to the existing handlers", () => {
    expect(parseCommand("cancel")).toBeNull();
    expect(parseCommand("no")).toBeNull();
    expect(parseCommand("Maggi khatam ho gaya")).toBeNull();
    expect(parseCommand("help me order atta")).toBeNull();
    expect(parseCommand("accept everything please")).toBeNull();
  });
});

describe("whatsapp market flow, by tapping only", () => {
  it("buys, accepts, books a vehicle, tracks and cancels it", async () => {
    const store = await fresh();
    const listing = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const buyer = (await store.getShop("shop-lakshmi"))!;
    const seller = (await store.getShop("shop-sharma"))!;
    const { tap, ids, replies, alerts } = bot(store);

    expect(ids(await tap(buyer, "hi"))).toEqual(["DEALS", "MYDEALS", "SELLMENU"]);
    const deals = await tap(buyer, "DEALS");
    const pick = ids(deals).find((id) => id === `PICK ${shortCode(listing.id)}`);
    expect(pick).toBeDefined();
    const detail = await tap(buyer, pick!);
    const buy = ids(detail).find((id) => id.startsWith("BUY "))!;
    const requested = await tap(buyer, buy);
    expect(requested.text).toMatch(/Requested/);
    const dealCode = ids(requested)[0].split(" ")[1];
    expect(alerts).toContain(`deal:requested:${dealCode}`);

    // Seller: request waiting → review → accept.
    const mine = await tap(seller, "MYDEALS");
    expect(ids(mine)).toContain(`DEAL ${dealCode}`);
    expect(ids(await tap(seller, `DEAL ${dealCode}`))).toEqual([`ACCEPT ${dealCode}`, `DECLINE ${dealCode}`, `ROUTE ${dealCode}`]);
    const accepted = await tap(seller, `ACCEPT ${dealCode}`);
    expect(accepted.text).toMatch(/^Ho gaya/); // Sharma's shop is set to Hindi
    // Stock changes hands only once the seller confirms the buyer's payment.
    expect(accepted.text).not.toMatch(/Stock update ho gaya/);
    expect(accepted.text).toMatch(/payment/i);
    expect(alerts).toContain(`deal:accepted:${dealCode}`);

    // Buyer: vehicle list → book the best fit → track → cancel.
    const vans = await tap(buyer, `VAN ${dealCode}`);
    const best = vans.list!.rows.find((r) => r.title.includes("best"))!;
    expect(best.id).toMatch(new RegExp(`^BOOK ${dealCode} [A-Z]+ \\d+$`));
    const booked = await tap(buyer, best.id);
    expect(booked.text).toMatch(/Vehicle booked/);
    expect(booked.text).toMatch(/Pickup OTP/);
    expect(alerts.some((a) => a.startsWith(`van:booked:${dealCode}`))).toBe(true);
    expect(ids(booked)).toContain(`CANCELVAN ${dealCode}`);

    expect((await tap(buyer, `TRACK ${dealCode}`)).text).toMatch(/OTP/);
    expect((await tap(buyer, `TRACK ${dealCode}`, false)).text).not.toMatch(/OTP/); // unlinked sender
    expect((await tap(seller, `TRACK ${dealCode}`)).text).toMatch(/aap denge|denge/);

    const cancelled = await tap(buyer, `CANCELVAN ${dealCode}`);
    expect(cancelled.text).toMatch(/cancelled/);
    expect(alerts.some((a) => a.startsWith(`van:cancelled:${dealCode}`))).toBe(true);

    // Every reply fits WhatsApp's limits and every option is a command the bot understands.
    for (const r of replies) {
      expect(r.buttons?.length ?? 0).toBeLessThanOrEqual(WA_LIMITS.buttons);
      expect(r.list?.rows.length ?? 0).toBeLessThanOrEqual(WA_LIMITS.rows);
      const n = normalizeReply(r);
      for (const o of n.list?.rows ?? n.buttons ?? []) {
        expect(parseCommand(o.id), o.id).not.toBeNull();
        expect(o.title.length).toBeLessThanOrEqual(n.list ? WA_LIMITS.rowTitle : WA_LIMITS.buttonTitle);
      }
    }
  });

  it("shows new prices instead of booking at a stale one", async () => {
    const store = await fresh();
    const listing = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const buyer = (await store.getShop("shop-lakshmi"))!;
    const seller = (await store.getShop("shop-sharma"))!;
    const { tap, ids } = bot(store);
    const req = await tap(buyer, `BUY ${shortCode(listing.id)} 3`);
    const code = ids(req)[0].split(" ")[1];
    await tap(seller, `ACCEPT ${code}`);
    const r = await tap(buyer, `BOOK ${code} AUTO 1`);
    expect(r.text).toMatch(/fare changed/);
    expect(r.list?.rows.length).toBeGreaterThan(0);
    expect((await store.getDeal((await store.listDeals("shop-lakshmi"))[0].id))?.transport ?? null).toBeNull();
  });

  it("refuses writes from an unlinked number, unknown codes, and the wrong side of a deal", async () => {
    const store = await fresh();
    const listing = await listForBuyer(store, "shop-sharma", "shop-lakshmi");
    const buyer = (await store.getShop("shop-lakshmi"))!;
    const seller = (await store.getShop("shop-sharma"))!;
    const { tap, ids } = bot(store);
    const code = shortCode(listing.id);

    expect((await tap(buyer, `BUY ${code} 2`, false)).text).toMatch(/link this number/);
    expect(await store.listDeals("shop-lakshmi")).toHaveLength(0);
    expect((await tap(buyer, "DEAL ZZZZ")).text).toMatch(/couldn't find/);
    expect((await tap(seller, `BUY ${code} 2`)).text).toMatch(/couldn't find|nahi mila/); // own listing isn't on your market

    const req = await tap(buyer, `BUY ${code} 2`);
    const dealCode = ids(req)[0].split(" ")[1];
    expect((await tap(buyer, `ACCEPT ${dealCode}`)).text).toMatch(/Only the seller/);
    expect((await store.listDeals("shop-lakshmi"))[0].status).toBe("requested");
  });

  it("CANCEL with a code doesn't touch drafts, a bare 'cancel' still drops them", async () => {
    const store = await fresh();
    const shop = (await store.getShop("shop-lakshmi"))!;
    const snap = (await buildSnapshot(store, shop.id, NOW))!;
    const drafts = await createDraftOrders(store, snap, "agent");
    expect(drafts.length).toBeGreaterThan(0);
    const msg = (text: string) => ({ text, media: [], verifiedOwner: true });

    const before = (await store.getOrder(drafts[0].id))?.status;
    expect(before).not.toBe("rejected");
    expect((await handleInbound(store, shop, msg("CANCEL 7631"))).text).toMatch(/couldn't find/);
    expect((await store.getOrder(drafts[0].id))?.status).toBe(before);
    expect((await handleInbound(store, shop, msg("cancel"))).text).toMatch(/dropped/);
    expect((await store.getOrder(drafts[0].id))?.status).toBe("rejected");
  });
});

describe("sending buttons through Twilio", () => {
  afterEach(() => vi.unstubAllEnvs());

  function twilio(failContent = false) {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC_test");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "secret");
    vi.stubEnv("TWILIO_WHATSAPP_FROM", "+14155238886");
    const calls: { url: string; body: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      if (url.includes("content.twilio.com")) return failContent ? new Response("bad", { status: 400 }) : Response.json({ sid: "HX123" });
      return Response.json({ sid: "SM1" });
    }) as unknown as typeof fetch;
    return { f, calls };
  }
  const reply: WaReply = { text: "Sri Lakshmi wants 43 × Oil", buttons: [{ id: "ACCEPT 7631", title: "Accept" }, { id: "DECLINE 7631", title: "Decline" }] };

  it("creates the button template once and sends it by ContentSid", async () => {
    const { f, calls } = twilio();
    await sendReply("+919800000001", reply, { fetchImpl: f });
    await sendReply("+919800000001", reply, { fetchImpl: f });
    const created = calls.filter((c) => c.url.includes("content.twilio.com"));
    expect(created).toHaveLength(1);
    expect(JSON.parse(created[0].body).types["twilio/quick-reply"].actions[0]).toEqual({ id: "ACCEPT 7631", title: "Accept" });
    const sent = calls.filter((c) => c.url.includes("Messages.json"));
    expect(sent).toHaveLength(2);
    expect(new URLSearchParams(sent[0].body).get("ContentSid")).toBe("HX123");
  });

  it("falls back to text with typed commands when buttons can't be sent", async () => {
    const { f, calls } = twilio(true);
    await sendReply("+919800000001", { ...reply, text: reply.text + " (fallback)" }, { fetchImpl: f });
    const sent = calls.filter((c) => c.url.includes("Messages.json"));
    expect(sent).toHaveLength(1);
    expect(new URLSearchParams(sent[0].body).get("Body")).toBe(replyText({ ...reply, text: reply.text + " (fallback)" }));
    expect(new URLSearchParams(sent[0].body).get("Body")).toMatch(/reply \*ACCEPT 7631\*/);
  });

  it("sends plain text when buttons are switched off", async () => {
    const { f, calls } = twilio();
    vi.stubEnv("WHATSAPP_BUTTONS", "false");
    await sendReply("+919800000001", reply, { fetchImpl: f });
    expect(calls).toHaveLength(1);
    expect(new URLSearchParams(calls[0].body).get("Body")).toMatch(/reply \*ACCEPT 7631\*/);
  });

  it("sends plain text outside the 24-hour window", async () => {
    const { f, calls } = twilio();
    await sendReply("+919800000001", reply, { fetchImpl: f, interactive: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/Messages\.json/);
  });
});
