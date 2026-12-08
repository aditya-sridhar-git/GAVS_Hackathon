import { bulkDiscountRate, findJointOpportunities, nearbySnapshots, type NearbySnapshot } from "./cluster";
import type { Store } from "./db/store";
import { GuardrailError } from "./guardrails";
import type { JointItem, JointPledge, JointProposal, Shop } from "./types";
import { inr, uid } from "./util";
import { shortCode, type WaReply, type WaRow } from "./wa-reply";

// Joint orders: one shop sends "shall we order these together?" to every neighbour
// shop (lib/cluster.ts isNeighbour). Each neighbour adds its own quantity per item,
// from the app, Telegram or WhatsApp; the starting shop sees the combined totals and
// places one bigger order at the bulk rate. Nothing is ordered or paid for here.

export const JOINT_TTL_MS = 48 * 60 * 60_000;
export const MAX_JOINT_ITEMS = 6;
export const MAX_PLEDGE = 10_000;

const isOpen = (p: JointProposal, now: Date) => p.status === "open" && Date.parse(p.expires_at) > now.getTime();

/** Combined quantity, value and bulk rate per item, counting every neighbour who added in. */
export function jointTotals(p: JointProposal) {
  const items = p.items.map((it, i) => {
    const pledges = p.pledges.filter((x) => x.sku_id === it.sku_id);
    const qty = it.qty + pledges.reduce((s, x) => s + x.qty, 0);
    const value = Math.round(qty * it.unit_cost);
    const rate = bulkDiscountRate(value);
    return { no: i + 1, ...it, pledges, combined_qty: qty, combined_value: value, rate, my_saving: Math.round(it.qty * it.unit_cost * rate) };
  });
  const shops = new Set(p.pledges.map((x) => x.shop_id));
  return { items, shopsJoined: shops.size, saving: items.reduce((s, x) => s + x.my_saving, 0) };
}

/** What a neighbour would order of this item anyway: its suggested order, or its drafts if larger. */
function usualQty(snap: NearbySnapshot | undefined, skuId: string): number {
  if (!snap) return 0;
  const plan = snap.plan.lines.find((l) => l.sku_id === skuId)?.qty ?? 0;
  const drafts = snap.pending.flatMap((o) => o.items).filter((i) => i.sku_id === skuId).reduce((s, i) => s + i.qty, 0);
  return Math.max(plan, drafts);
}

export interface Started {
  proposal: JointProposal;
  recipients: Shop[];
  /** Per recipient shop id: sku id → the quantity it would likely want. */
  suggestions: Map<string, Map<string, number>>;
}

/**
 * Starts a joint order from this shop's waiting drafts: the items where a bulk rate is in reach
 * (same as the "Buy with neighbours" card). Any earlier open proposal of this shop is closed.
 */
export async function startJointProposal(store: Store, shop: Shop, now = new Date()): Promise<Started> {
  if (!shop.open_to_joint_orders) throw new GuardrailError("Turn on 'Work with neighbour shops' in Settings to order together", "not_allowed");
  const snaps = await nearbySnapshots(store, shop, now);
  const me = snaps.find((s) => s.shop.id === shop.id);
  if (!me) throw new GuardrailError("Shop not found", "not_allowed");
  const lines = me.pending.flatMap((o) => o.items.map((i) => ({ sku_id: i.sku_id, name: i.name, qty: i.qty, unit_cost: i.unit_cost, distributor_name: o.distributor_name })));
  const opportunities = findJointOpportunities(me, snaps, lines).slice(0, MAX_JOINT_ITEMS);
  if (!opportunities.length) throw new GuardrailError("Nothing in your draft orders is worth ordering together right now", "invalid_item");
  const neighbours = snaps.filter((s) => s.shop.id !== shop.id);
  if (!neighbours.length) throw new GuardrailError("No neighbour shops have 'Work with neighbour shops' turned on", "invalid_item");

  const items: JointItem[] = opportunities.map((o) => {
    const line = lines.find((l) => l.sku_id === o.sku_id)!;
    return { sku_id: o.sku_id, name: o.name, unit_cost: line.unit_cost, distributor_name: o.distributor_name, qty: o.my_qty };
  });

  for (const old of await store.listJointProposals()) {
    if (old.shop_id === shop.id && old.status === "open") await store.updateJointProposal(old.id, { status: "closed" }, old.version);
  }

  const proposal: JointProposal = {
    id: uid("jp"),
    shop_id: shop.id,
    shop_name: shop.name,
    status: "open",
    items,
    pledges: [],
    sent_to: neighbours.map((n) => n.shop.id),
    version: 0,
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + JOINT_TTL_MS).toISOString(),
  };
  await store.addJointProposal(proposal);

  const suggestions = new Map(neighbours.map((n) => [n.shop.id, new Map(items.map((it) => [it.sku_id, usualQty(n, it.sku_id)]))]));
  return { proposal, recipients: neighbours.map((n) => n.shop), suggestions };
}

/** Open proposals this shop was sent (incoming), and its own latest open one. */
export async function jointFor(store: Store, shop: Shop, now = new Date()): Promise<{ incoming: JointProposal[]; mine: JointProposal | null }> {
  const all = (await store.listJointProposals()).filter((p) => isOpen(p, now));
  return {
    incoming: all.filter((p) => p.shop_id !== shop.id && p.sent_to.includes(shop.id)),
    mine: all.find((p) => p.shop_id === shop.id) ?? null,
  };
}

/**
 * A neighbour adds (or changes, or with 0 removes) its quantity of one item.
 * Compare-and-set with retries, so two shops adding at once both count.
 */
export async function pledgeJoint(store: Store, shop: Shop, proposalId: string, skuId: string, qty: number, now = new Date()): Promise<JointProposal> {
  if (!Number.isInteger(qty) || qty < 0 || qty > MAX_PLEDGE) throw new GuardrailError(`Quantity must be a whole number from 0 to ${MAX_PLEDGE}`, "invalid_item");
  if (!shop.open_to_joint_orders) throw new GuardrailError("Turn on 'Work with neighbour shops' in Settings to order together", "not_allowed");
  for (let attempt = 0; attempt < 5; attempt++) {
    const p = await store.getJointProposal(proposalId);
    if (!p || !p.sent_to.includes(shop.id)) throw new GuardrailError("That joint order wasn't sent to your shop", "not_allowed");
    if (!isOpen(p, now)) throw new GuardrailError(`${p.shop_name} has closed this joint order`, "bad_transition");
    if (!p.items.some((i) => i.sku_id === skuId)) throw new GuardrailError("That item isn't in this joint order", "invalid_item");
    const pledges: JointPledge[] = p.pledges.filter((x) => !(x.shop_id === shop.id && x.sku_id === skuId));
    if (qty > 0) pledges.push({ shop_id: shop.id, shop_name: shop.name, sku_id: skuId, qty, at: now.toISOString() });
    if (await store.updateJointProposal(p.id, { pledges }, p.version)) return { ...p, pledges, version: p.version + 1 };
  }
  throw new GuardrailError("Several shops are adding at once. Please try again.", "bad_transition");
}

/** The starting shop closes it (e.g. once the order is placed). */
export async function closeJoint(store: Store, shop: Shop, proposalId: string): Promise<JointProposal> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const p = await store.getJointProposal(proposalId);
    if (!p || p.shop_id !== shop.id) throw new GuardrailError("Only the shop that started a joint order can close it", "not_allowed");
    if (p.status === "closed") return p;
    if (await store.updateJointProposal(p.id, { status: "closed" }, p.version)) return { ...p, status: "closed", version: p.version + 1 };
  }
  throw new GuardrailError("Please try again.", "bad_transition");
}

/** Finds an open proposal sent to this shop by its 4-character code (JOIN 7631). */
export async function findIncomingByCode(store: Store, shop: Shop, code: string, now = new Date()): Promise<JointProposal | "ambiguous" | null> {
  const { incoming } = await jointFor(store, shop, now);
  const hits = incoming.filter((p) => shortCode(p.id) === code);
  return hits.length > 1 ? "ambiguous" : (hits[0] ?? null);
}

// ---------------------------------------------------------------------------
// Messages (Telegram / WhatsApp). Every button id is a typed command too.
// ---------------------------------------------------------------------------

type L = { hi: boolean };
const say = (l: L, en: string, hi: string) => (l.hi ? hi : en);
const until = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" });

/** Sent to every neighbour: the items, with one button per item to add a quantity. */
export function proposalAlert(p: JointProposal, recipient: Shop, suggest: Map<string, number> = new Map()): WaReply {
  const l = { hi: recipient.language === "hi" };
  const code = shortCode(p.id);
  const t = jointTotals(p);
  const lines = t.items.map((it) => {
    const usual = suggest.get(it.sku_id) ?? 0;
    return `${it.no}. *${it.name}*: ${p.shop_name} ${it.qty} ${say(l, "pcs", "pcs")}${usual ? say(l, ` · you need ~${usual}`, ` · aapko ~${usual} chahiye`) : ""}`;
  });
  const rows: WaRow[] = t.items.map((it) => ({
    id: `JOIN ${code} ${it.no}`,
    title: `➕ ${it.name}`,
    description: say(l, `Add your qty · ${inr(it.unit_cost)}/pc`, `Apni qty jodein · ${inr(it.unit_cost)}/pc`),
  }));
  const first = t.items[0];
  return {
    text: [
      say(l, `🤝 *${p.shop_name}* wants to order these together for the bulk rate:`, `🤝 *${p.shop_name}* thok rate ke liye ye saath mein mangwana chahte hain:`),
      ...lines,
      "",
      say(l, `Tap an item to add your quantity. Open till ${until(p.expires_at)}.`, `Apni qty jodne ke liye item dabayein. ${until(p.expires_at)} tak khula.`),
      say(l, `Or type *JOIN ${code} ${first.no} 24* to add 24 of item ${first.no}.`, `Ya likhein *JOIN ${code} ${first.no} 24* (item ${first.no} ke 24).`),
    ].join("\n"),
    list: { button: say(l, "Add my quantity", "Meri qty jodein"), rows },
  };
}

/** After tapping an item: quantity choices for it. */
export function quantityPicker(p: JointProposal, itemNo: number, shop: Shop, usual: number): WaReply {
  const l = { hi: shop.language === "hi" };
  const code = shortCode(p.id);
  const it = p.items[itemNo - 1];
  const mine = p.pledges.find((x) => x.shop_id === shop.id && x.sku_id === it.sku_id)?.qty ?? 0;
  const base = usual || it.qty;
  const options = [...new Set([usual, Math.ceil(base / 2), base, base * 2].filter((n) => n > 0 && n <= MAX_PLEDGE))].sort((a, b) => a - b).slice(0, 5);
  const rows: WaRow[] = options.map((n) => ({
    id: `JOIN ${code} ${itemNo} ${n}`,
    title: `${say(l, "Add", "Jodein")} ${n} pcs`,
    description: `${inr(n * it.unit_cost)}${n === usual ? say(l, " · your usual", " · aapka usual") : ""}`,
  }));
  if (mine) rows.push({ id: `JOIN ${code} ${itemNo} 0`, title: say(l, "Remove my qty", "Meri qty hatayein"), description: say(l, `You added ${mine}`, `Aapne ${mine} jode`) });
  return {
    text: [
      `*${it.name}* · ${inr(it.unit_cost)}/pc`,
      mine ? say(l, `You've added ${mine}.`, `Aapne ${mine} jode hain.`) : say(l, `${p.shop_name} is ordering ${it.qty}.`, `${p.shop_name} ${it.qty} mangwa rahe hain.`),
      say(l, `Pick a quantity, or type *JOIN ${code} ${itemNo} <qty>*.`, `Qty chunein, ya likhein *JOIN ${code} ${itemNo} <qty>*.`),
    ].join("\n"),
    list: { button: say(l, "Choose quantity", "Qty chunein"), rows },
  };
}

/** Confirmation to the neighbour who added. */
export function pledgedReply(p: JointProposal, itemNo: number, shop: Shop, qty: number): WaReply {
  const l = { hi: shop.language === "hi" };
  const code = shortCode(p.id);
  const it = jointTotals(p).items[itemNo - 1];
  const text =
    qty > 0
      ? say(l, `✅ Added ${qty} × ${it.name}. Together: ${it.combined_qty} pcs (${inr(it.combined_value)}). ${p.shop_name} will place the order.`, `✅ ${qty} × ${it.name} jode. Kul: ${it.combined_qty} pcs (${inr(it.combined_value)}). ${p.shop_name} order denge.`)
      : say(l, `Removed your ${it.name}.`, `Aapka ${it.name} hata diya.`);
  return { text, buttons: [{ id: `JOIN ${code}`, title: say(l, "Add another item", "Aur item jodein") }] };
}

/** To the starting shop when a neighbour adds or changes a quantity. */
export function pledgeAlert(p: JointProposal, recipient: Shop, from: string, skuId: string, qty: number): WaReply {
  const l = { hi: recipient.language === "hi" };
  const t = jointTotals(p);
  const it = t.items.find((x) => x.sku_id === skuId)!;
  return {
    text: [
      qty > 0 ? say(l, `🤝 *${from}* added ${qty} × ${it.name}.`, `🤝 *${from}* ne ${qty} × ${it.name} jode.`) : say(l, `${from} removed their ${it.name}.`, `${from} ne apna ${it.name} hataya.`),
      say(l, `Together now: ${it.combined_qty} pcs (${inr(it.combined_value)})`, `Ab kul: ${it.combined_qty} pcs (${inr(it.combined_value)})`) + (it.rate ? say(l, ` · ${Math.round(it.rate * 1000) / 10}% bulk rate`, ` · ${Math.round(it.rate * 1000) / 10}% thok rate`) : ""),
      say(l, `${t.shopsJoined} shop(s) joined so far. See Orders in the app for the full list.`, `Ab tak ${t.shopsJoined} dukaan judi. Poori list app mein Orders par.`),
    ].join("\n"),
  };
}

/** Typed "TOGETHER": every open joint order sent to this shop. */
export function incomingList(list: JointProposal[], shop: Shop): WaReply {
  const l = { hi: shop.language === "hi" };
  if (!list.length) return { text: say(l, "No neighbour has asked to order together right now.", "Abhi kisi padosi ne saath mein order nahi maanga.") };
  return {
    text: say(l, `*Joint orders from neighbours* (${list.length})`, `*Padosiyon ke saath order* (${list.length})`),
    list: {
      button: say(l, "Open one", "Kholein"),
      rows: list.slice(0, 10).map((p) => ({ id: `JOIN ${shortCode(p.id)}`, title: p.shop_name, description: p.items.map((i) => i.name).join(", ") })),
    },
  };
}
