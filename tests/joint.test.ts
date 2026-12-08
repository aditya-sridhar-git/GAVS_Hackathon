import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { MemoryStore } from "@/lib/db/memory";
import { GuardrailError } from "@/lib/guardrails";
import { closeJoint, jointFor, jointTotals, pledgeJoint, proposalAlert, startJointProposal } from "@/lib/joint";
import { createDraftOrders } from "@/lib/orders";
import { generateSeed } from "@/lib/seed";
import { buildSnapshot } from "@/lib/snapshot";
import { keyboardFor } from "@/lib/telegram";
import { parseCommand, runCommand } from "@/lib/wa-commands";
import { shortCode } from "@/lib/wa-reply";

const NOW = new Date("2026-11-18T06:00:00Z");

async function fresh() {
  const store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
  // Make sure Sharma has drafts to propose from.
  const snap = (await buildSnapshot(store, "shop-sharma", NOW))!;
  if (!snap.pending.length) await createDraftOrders(store, snap, "owner");
  const shop = async (id: string) => (await store.getShop(id))!;
  return { store, shop };
}

describe("joint orders", () => {
  it("sends to every neighbour shop, never to shops outside the area", async () => {
    const { store, shop } = await fresh();
    const started = await startJointProposal(store, await shop("shop-sharma"), NOW);
    expect(started.proposal.items.length).toBeGreaterThan(0);
    expect(started.proposal.sent_to.sort()).toEqual(["shop-balaji", "shop-lakshmi"]);
    expect(started.recipients.map((s) => s.id)).not.toContain("shop-hsr");
    const lakshmi = await jointFor(store, await shop("shop-lakshmi"), NOW);
    expect(lakshmi.incoming.map((p) => p.id)).toEqual([started.proposal.id]);
    expect((await jointFor(store, await shop("shop-hsr"), NOW)).incoming).toEqual([]);
    expect((await jointFor(store, await shop("shop-sharma"), NOW)).mine?.id).toBe(started.proposal.id);
  });

  it("adds, replaces and removes a neighbour's quantity, and totals it", async () => {
    const { store, shop } = await fresh();
    const { proposal } = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const item = proposal.items[0];
    const lakshmi = await shop("shop-lakshmi");
    await pledgeJoint(store, lakshmi, proposal.id, item.sku_id, 12, NOW);
    let p = await pledgeJoint(store, lakshmi, proposal.id, item.sku_id, 20, NOW);
    p = await pledgeJoint(store, await shop("shop-balaji"), proposal.id, item.sku_id, 5, NOW);
    const t = jointTotals(p);
    expect(t.items[0].combined_qty).toBe(item.qty + 25);
    expect(t.shopsJoined).toBe(2);
    p = await pledgeJoint(store, lakshmi, proposal.id, item.sku_id, 0, NOW);
    expect(jointTotals(p).items[0].combined_qty).toBe(item.qty + 5);
  });

  it("keeps both of two pledges made at the same time", async () => {
    const { store, shop } = await fresh();
    const { proposal } = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const sku = proposal.items[0].sku_id;
    await Promise.all([pledgeJoint(store, await shop("shop-lakshmi"), proposal.id, sku, 3, NOW), pledgeJoint(store, await shop("shop-balaji"), proposal.id, sku, 4, NOW)]);
    expect((await store.getJointProposal(proposal.id))!.pledges.map((x) => x.qty).sort()).toEqual([3, 4]);
  });

  it("refuses shops it wasn't sent to, the starter, closed or expired ones, and bad quantities", async () => {
    const { store, shop } = await fresh();
    const sharma = await shop("shop-sharma");
    const { proposal } = await startJointProposal(store, sharma, NOW);
    const sku = proposal.items[0].sku_id;
    const lakshmi = await shop("shop-lakshmi");
    await expect(pledgeJoint(store, await shop("shop-hsr"), proposal.id, sku, 5, NOW)).rejects.toThrow(GuardrailError);
    await expect(pledgeJoint(store, sharma, proposal.id, sku, 5, NOW)).rejects.toThrow(GuardrailError);
    await expect(pledgeJoint(store, lakshmi, proposal.id, sku, 2.5, NOW)).rejects.toThrow(/whole number/);
    await expect(pledgeJoint(store, lakshmi, proposal.id, "nope", 5, NOW)).rejects.toThrow(/isn't in this/);
    await expect(pledgeJoint(store, lakshmi, proposal.id, sku, 5, new Date(NOW.getTime() + 49 * 3600_000))).rejects.toThrow(/closed/);
    await expect(closeJoint(store, lakshmi, proposal.id)).rejects.toThrow(GuardrailError);
    await closeJoint(store, sharma, proposal.id);
    await expect(pledgeJoint(store, lakshmi, proposal.id, sku, 5, NOW)).rejects.toThrow(/closed/);
  });

  it("closes the shop's earlier open proposal when it sends a new one", async () => {
    const { store, shop } = await fresh();
    const a = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const b = await startJointProposal(store, await shop("shop-sharma"), NOW);
    expect((await store.getJointProposal(a.proposal.id))!.status).toBe("closed");
    expect((await jointFor(store, await shop("shop-lakshmi"), NOW)).incoming.map((p) => p.id)).toEqual([b.proposal.id]);
  });

  it("needs 'Work with neighbour shops' on", async () => {
    const { store, shop } = await fresh();
    await expect(startJointProposal(store, { ...(await shop("shop-sharma")), open_to_joint_orders: false }, NOW)).rejects.toThrow(/Settings/);
  });
});

describe("joint orders over Telegram / WhatsApp", () => {
  it("alert has one Telegram button per item, each a JOIN command", async () => {
    const { store, shop } = await fresh();
    const { proposal } = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const alert = proposalAlert(proposal, await shop("shop-lakshmi"));
    const kb = keyboardFor(alert)!.inline_keyboard.flat();
    expect(kb).toHaveLength(proposal.items.length);
    expect(kb[0].callback_data).toBe(`JOIN ${shortCode(proposal.id)} 1`);
    expect(alert.text).toContain("Sharma General Store");
  });

  it("parses JOIN forms, including 0 to remove", () => {
    expect(parseCommand("JOIN AB12")).toEqual({ verb: "JOIN", code: "AB12", item: undefined, qty: undefined });
    expect(parseCommand("join ab12 2")).toMatchObject({ verb: "JOIN", item: 2, qty: undefined });
    expect(parseCommand("JOIN AB12 2 24")).toMatchObject({ verb: "JOIN", item: 2, qty: 24 });
    expect(parseCommand("JOIN AB12 2 0")).toMatchObject({ qty: 0 });
    expect(parseCommand("JOIN AB12 two")).toBeNull();
    expect(parseCommand("TOGETHER")).toEqual({ verb: "TOGETHER" });
  });

  it("tap item → quantity choices → add, and tells the starting shop", async () => {
    const { store, shop } = await fresh();
    const { proposal } = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const code = shortCode(proposal.id);
    const lakshmi = await shop("shop-lakshmi");
    const pledged: number[] = [];
    const ctx = { verifiedOwner: true, now: NOW, notify: { deal: async () => {}, transport: async () => {}, pledge: async (_p: unknown, _f: string, _s: string, q: number) => void pledged.push(q) } };

    const picker = await runCommand(store, lakshmi, parseCommand(`JOIN ${code} 1`)!, ctx);
    expect(picker.list!.rows.every((r) => r.id.startsWith(`JOIN ${code} 1 `))).toBe(true);
    const done = await runCommand(store, lakshmi, parseCommand(`JOIN ${code} 1 24`)!, ctx);
    expect(done.text).toContain("Added 24");
    expect(pledged).toEqual([24]);
    expect((await store.getJointProposal(proposal.id))!.pledges[0]).toMatchObject({ shop_id: "shop-lakshmi", qty: 24 });

    const list = await runCommand(store, lakshmi, parseCommand("TOGETHER")!, ctx);
    expect(list.list!.rows[0].id).toBe(`JOIN ${code}`);
  });

  it("an unlinked chat can look but not add", async () => {
    const { store, shop } = await fresh();
    const { proposal } = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const code = shortCode(proposal.id);
    const lakshmi = await shop("shop-lakshmi");
    const ctx = { verifiedOwner: false, now: NOW };
    expect((await runCommand(store, lakshmi, parseCommand(`JOIN ${code} 1`)!, ctx)).list).toBeTruthy();
    expect((await runCommand(store, lakshmi, parseCommand(`JOIN ${code} 1 5`)!, ctx)).text).toMatch(/link/i);
    expect((await store.getJointProposal(proposal.id))!.pledges).toEqual([]);
  });

  it("a shop outside the area can't find it by code", async () => {
    const { store, shop } = await fresh();
    const { proposal } = await startJointProposal(store, await shop("shop-sharma"), NOW);
    const r = await runCommand(store, await shop("shop-hsr"), parseCommand(`JOIN ${shortCode(proposal.id)} 1 5`)!, { verifiedOwner: true, now: NOW });
    expect(r.text).toMatch(/No open joint order/);
  });
});
