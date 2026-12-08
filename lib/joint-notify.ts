import "server-only";
import type { Store } from "./db/store";
import { pledgeAlert, proposalAlert, type Started } from "./joint";
import { canNotify, notifyConfigured, notifyOwner } from "./notify";
import type { JointProposal } from "./types";

// Joint-order alerts go out on each owner's linked Telegram chat, else WhatsApp
// (lib/notify.ts). Every neighbour still sees the proposal in the app (Orders).

export interface SendReport {
  shops: number;
  telegram: number;
  whatsapp: number;
  /** Shops with no linked chat, or whose send failed: they see it in the app only. */
  appOnly: number;
}

/** Tells every neighbour about a new joint order. Never throws. */
export async function notifyProposal(started: Started): Promise<SendReport> {
  const report: SendReport = { shops: started.recipients.length, telegram: 0, whatsapp: 0, appOnly: 0 };
  const results = await Promise.allSettled(
    started.recipients.map(async (shop) => {
      if (!notifyConfigured() || !canNotify(shop)) return null;
      return notifyOwner(shop, proposalAlert(started.proposal, shop, started.suggestions.get(shop.id)));
    }),
  );
  for (const r of results) {
    if (r.status === "fulfilled" && r.value) report[r.value]++;
    else {
      report.appOnly++;
      if (r.status === "rejected") console.error("joint notify", r.reason);
    }
  }
  return report;
}

/** Tells the starting shop that a neighbour added (or changed) a quantity. Best effort. */
export async function notifyPledge(store: Store, p: JointProposal, fromName: string, skuId: string, qty: number): Promise<void> {
  if (!notifyConfigured()) return;
  try {
    const owner = await store.getShop(p.shop_id);
    if (owner && canNotify(owner)) await notifyOwner(owner, pledgeAlert(p, owner, fromName, skuId, qty));
  } catch (e) {
    console.error("joint pledge notify", e);
  }
}
