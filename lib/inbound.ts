import "server-only";
import { runAgent } from "./agent/orchestrator";
import { geminiConfigured } from "./ai/gemini";
import { readDocument, reviewLines } from "./ai/read-document";
import type { Store } from "./db/store";
import { GuardrailError } from "./guardrails";
import { commitBill, recordCredit, recordStockEvents } from "./ingest";
import { normalizeName, similarity } from "./sku-match";
import { notifyDeal, notifyTransport } from "./market-notify";
import { decideOrder } from "./orders";
import { buildSnapshot } from "./snapshot";
import type { Shop } from "./types";
import { inr, istDate, round } from "./util";
import { rateLimited } from "./rate-limit";
import { parseCommand, runCommand } from "./wa-commands";
import { notifyPledge } from "./joint-notify";
import type { WaReply } from "./wa-reply";

// Approvals spend money, so only a reply that is *just* the keyword counts (or a tapped YES/NO
// button, which sends exactly that). "Haan Maggi khatam" or "ok thanks" is a normal message for
// the agent, never an approval of every draft.
const END = String.raw`\s*[.!🙏👍✅❌]*\s*$`;
const YES = new RegExp(String.raw`^\s*(yes|y|haan|haa|ha|han|ok|okay|approve|approved|हाँ|हां|ಹೌದು|ஆம்)` + END, "iu");
const NO = new RegExp(String.raw`^\s*(no|n|nahi|nahin|nako|cancel|reject|नहीं|ಬೇಡ|வேண்டாம்)` + END, "iu");

export interface Inbound {
  text: string;
  media: { base64: string; mimeType: string }[];
  /** True only when the sender's number is this shop's registered owner number. */
  verifiedOwner: boolean;
  /** Who sent it ("wa:+91…" or "tg:<chat id>"), for per-sender limits on AI use. */
  sender?: string;
}

/** AI (agent and photo reading) is the costly part: cap it per sender, tighter for strangers on the demo. */
function aiLimited(msg: Inbound): boolean {
  const who = msg.sender ?? "unknown";
  if (msg.verifiedOwner) return rateLimited(`bot-ai:${who}`, 20, 60_000);
  return rateLimited(`bot-ai:${who}`, 6, 60_000) || rateLimited(`bot-ai-day:${who}`, 60, 24 * 60 * 60_000);
}

/** Handles one WhatsApp or Telegram message (typed, or a button/list tap) and returns the reply. */
export async function handleInbound(store: Store, shop: Shop, msg: Inbound): Promise<WaReply> {
  const hi = shop.language === "hi";

  // 0) Market, directions and vehicle commands. Every button we send carries one
  // of these, so taps land here. Deterministic, like approvals. This runs before
  // YES/NO because "CANCEL 7631" must not reject drafts (a bare "cancel" still does).
  const cmd = msg.media.length ? null : parseCommand(msg.text);
  if (cmd) {
    return runCommand(store, shop, cmd, {
      verifiedOwner: msg.verifiedOwner,
      notify: {
        deal: (d, e) => notifyDeal(store, d, e),
        transport: (d, b, e) => notifyTransport(store, d, b, e),
        pledge: (p, from, sku, qty) => notifyPledge(store, p, from, sku, qty),
      },
    });
  }

  // 1) Approve / reject drafts. Deterministic: the LLM is never involved in approvals.
  if (!msg.media.length && (YES.test(msg.text) || NO.test(msg.text))) {
    const snap = await buildSnapshot(store, shop.id);
    if (snap?.pending.length) {
      if (!msg.verifiedOwner) {
        return {
          text: hi
            ? "Order approve karne ke liye Settings mein apna WhatsApp ya Telegram jodein."
            : "To approve orders here, link this WhatsApp number or Telegram chat in Settings.",
        };
      }
      const decision = YES.test(msg.text) ? "approve" : "reject";
      const done: string[] = [];
      const failed: string[] = [];
      for (const o of snap.pending) {
        try {
          await decideOrder(store, shop.id, o.id, decision, "owner");
          done.push(`${o.distributor_name.split(" (")[0]} ${inr(o.total)}`);
        } catch (e) {
          failed.push(`${o.distributor_name.split(" (")[0]}: ${e instanceof GuardrailError ? e.message : "error"}`);
        }
      }
      const head =
        decision === "approve"
          ? hi ? "✅ Approve ho gaya. Salesman ko yeh order dein:" : "✅ Approved. Give these to the salesman:"
          : hi ? "❌ Draft cancel kar diya." : "❌ Drafts dropped.";
      return { text: [head, ...done.map((d) => `• ${d}`), ...(failed.length ? ["", ...failed] : [])].join("\n") };
    }
  }

  if (aiLimited(msg)) {
    return { text: hi ? "Bahut saare message aa gaye. Ek minute baad phir likhein." : "That's a lot of messages. Please wait a minute and try again." };
  }

  // 2) Photos: bill, khata page or shelf.
  const images = msg.media.filter((m) => m.mimeType.startsWith("image/"));
  if (images.length && geminiConfigured()) {
    // Strangers talking to the demo shop can look, not change its records.
    if (!msg.verifiedOwner) {
      return {
        text: hi
          ? "Photo se bill/khata save karne ke liye Settings mein apna WhatsApp ya Telegram jodein."
          : "To save bills or khata from photos, link this WhatsApp number or Telegram chat in Settings.",
      };
    }
    const replies: string[] = [];
    for (const img of images.slice(0, 3)) replies.push(await ingestPhoto(store, shop, img, msg.text));
    return { text: replies.join("\n\n") };
  }

  // 3) Everything else (text, voice notes) goes to the agent.
  const audio = msg.media.filter((m) => m.mimeType.startsWith("audio/"));
  const out = await runAgent({ store, shopId: shop.id, channel: "whatsapp", message: msg.text, media: audio, readOnly: !msg.verifiedOwner });
  // The AI never acts on the market itself; what it found comes back as buttons for the owner to tap.
  const actions = out.actions ?? [];
  if (actions.length > 3) return { text: out.text, list: { button: hi ? "Chunein" : "Choose", rows: actions.slice(0, 10) } };
  return actions.length ? { text: out.text, buttons: actions } : { text: out.text };
}

/** A bill saved in the last week with the same date, a matching supplier name and the same total. */
export async function recentSameBill(
  store: Store,
  shopId: string,
  distributor: string,
  billDate: string,
  lines: { qty: number; unit_cost: number | null; sku_id: string | null }[],
) {
  const total = Math.round(lines.reduce((s, l) => s + Math.round(l.qty) * (l.unit_cost ?? 0), 0));
  if (!total) return null;
  const since = Date.now() - 7 * 86_400_000;
  const name = normalizeName(distributor || "Unknown supplier");
  return (
    (await store.listBills(shopId)).find(
      (b) => Date.parse(b.created_at) >= since && b.bill_date === billDate && Math.abs(b.total - total) <= 1 && similarity(name, normalizeName(b.distributor_name)) >= 0.5,
    ) ?? null
  );
}

async function ingestPhoto(store: Store, shop: Shop, img: { base64: string; mimeType: string }, caption: string): Promise<string> {
  const snap = await buildSnapshot(store, shop.id);
  if (!snap) return "Shop not found";
  const hint = /khata|udhar|udhaar|credit/i.test(caption) ? "khata" : /shelf|rack/i.test(caption) ? "shelf" : undefined;
  const doc = await readDocument({ base64: img.base64, mimeType: img.mimeType, skus: [...snap.skuMap.values()], hint, today: istDate() });

  if (doc.doc_type === "distributor_bill" && doc.items.length) {
    const lines = reviewLines(doc, snap.matcher, snap.skuMap);
    const sure = lines.filter((l) => l.confident && l.sku_id);
    const unsure = lines.filter((l) => !(l.confident && l.sku_id));
    // A resent photo (e.g. after a delivery failure) must not add the stock twice.
    // Same per-unit cost rule as commitBill, so the totals compare like for like.
    const costed = sure.map((l) => ({ ...l, unit_cost: l.unit_cost && l.unit_cost > 0 ? round(l.unit_cost) : (snap.skuMap.get(l.sku_id!)?.cost ?? 0) }));
    const dup = await recentSameBill(store, shop.id, doc.distributor_name ?? "", doc.bill_date ?? istDate(), costed);
    if (dup) {
      return shop.language === "hi"
        ? `🧾 Yeh bill (${dup.distributor_name}, ${dup.bill_date}, ${inr(dup.total)}) pehle hi save ho chuka hai. Naya bill hai to Scan screen se jodein.`
        : `🧾 This bill (${dup.distributor_name}, ${dup.bill_date}, ${inr(dup.total)}) is already saved. If it's a different bill, add it from the Scan screen.`;
    }
    const res = await commitBill(store, shop.id, {
      distributor_name: doc.distributor_name ?? "Unknown supplier",
      bill_date: doc.bill_date,
      lines: sure.map((l) => ({ raw_name: l.raw_name, sku_id: l.sku_id, qty: l.qty, unit_cost: l.unit_cost, mrp: l.mrp, expiry_date: l.expiry_date })),
      parsed: doc,
    });
    const estimated = res.lines.filter((l) => l.expiry_estimated).length;
    const out = [`🧾 ${res.distributor}: ${res.lines.length} items saved (${inr(res.total)}).`];
    if (estimated) out.push(`Expiry not visible for ${estimated}; estimated from shelf life.`);
    if (unsure.length) {
      out.push("Not sure about these, please check them on the Scan screen:");
      for (const u of unsure.slice(0, 6)) out.push(`• "${u.raw_name}"${u.sku_name ? ` → ${u.sku_name}?` : ""}`);
    }
    return out.join("\n");
  }
  if (doc.doc_type === "khata" && doc.khata_entries.length) {
    const n = await recordCredit(store, shop.id, doc.khata_entries, "whatsapp");
    const after = await buildSnapshot(store, shop.id);
    return `📒 ${n} khata entries saved. Outstanding credit: ${inr(after?.budget.credit_outstanding ?? 0)}.`;
  }
  if (doc.doc_type === "shelf" && doc.shelf_counts.length) {
    const res = await recordStockEvents(store, shop.id, doc.shelf_counts.map((c) => ({ name: c.raw_name, sku_id: c.sku_id, type: "level" as const, qty: c.qty })), "whatsapp");
    return `📦 Counted ${res.filter((r) => r.matched).length} items from the shelf photo. Thanks, the forecast is updated.`;
  }
  return "I couldn't read that photo. Send a clear photo of a bill, a khata page or a shelf.";
}
