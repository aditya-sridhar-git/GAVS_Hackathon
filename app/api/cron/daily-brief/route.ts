import { briefButtons, briefMarket, composeBrief } from "@/lib/brief";
import { loadMarket } from "@/lib/marketplace";
import { ensureSeeded, getStore } from "@/lib/db";
import type { Store } from "@/lib/db/store";
import { errorResponse, hasSecret } from "@/lib/http";
import { createDraftOrders } from "@/lib/orders";
import { buildSnapshot } from "@/lib/snapshot";
import type { Shop } from "@/lib/types";
import { uid } from "@/lib/util";
import { canNotify, notifyOwner } from "@/lib/notify";

export const maxDuration = 60;

/** Shops worked on at once: enough to finish a few hundred shops inside maxDuration without flooding the database. */
const PARALLEL = 8;

type Result = { shop: string; drafted: number; sent: string | false; value_at_risk?: number; error?: string };

async function briefOne(store: Store, shop: Shop): Promise<Result | null> {
  let snap = await buildSnapshot(store, shop.id);
  if (!snap) return null;
  let drafted = 0;
  if (!snap.pending.length && snap.plan.lines.length) {
    try {
      drafted = (await createDraftOrders(store, snap, "cron", { note: "Prepared by the morning agent" })).length;
      snap = (await buildSnapshot(store, shop.id))!;
    } catch (e) {
      console.warn(`draft for ${shop.id} skipped`, e);
    }
  }
  const market = shop.open_to_joint_orders ? await loadMarket(store, shop).catch(() => null) : null;
  const brief = composeBrief(snap, "whatsapp", briefMarket(market));
  let sent: string | false = false;
  if (canNotify(shop)) {
    try {
      // Telegram if linked (buttons always), else WhatsApp (lib/notify.ts handles the 24-hour window).
      sent = (await notifyOwner(shop, { text: brief, buttons: briefButtons(snap, briefMarket(market)) })) ?? false;
    } catch (e) {
      console.error(`brief to ${shop.id} failed`, e);
    }
  }
  await store.addAgentRun({ id: uid("run"), shop_id: shop.id, channel: "cron", input: "morning brief", steps: [{ tool: "create_draft_order", args: {}, result: `${drafted} drafts` }], output: brief, created_at: new Date().toISOString() });
  return { shop: shop.id, drafted, sent, value_at_risk: snap.metrics.value_at_risk };
}

/**
 * The scheduled agent (vercel.json: 01:30 UTC = 07:00 IST). For every shop it
 * drafts a reorder within budget if none is waiting, then sends the morning brief
 * on Telegram or WhatsApp. It only ever creates drafts; the owner approves.
 * Each shop is handled on its own: one shop's bad data never stops the others.
 */
export async function GET(req: Request) {
  if (!hasSecret(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const store = getStore();
    await ensureSeeded(store);
    const shops = await store.listShops();
    const results: Result[] = [];
    for (let i = 0; i < shops.length; i += PARALLEL) {
      const batch = shops.slice(i, i + PARALLEL);
      const settled = await Promise.allSettled(batch.map((s) => briefOne(store, s)));
      settled.forEach((r, j) => {
        if (r.status === "fulfilled") {
          if (r.value) results.push(r.value);
        } else {
          console.error(`morning brief for ${batch[j].id} failed`, r.reason);
          results.push({ shop: batch[j].id, drafted: 0, sent: false, error: "failed" });
        }
      });
    }
    return Response.json({ ok: true, failed: results.filter((r) => r.error).length, results });
  } catch (e) {
    return errorResponse(e);
  }
}
