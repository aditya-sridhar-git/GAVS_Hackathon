import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { startJointProposal } from "@/lib/joint";
import { notifyProposal } from "@/lib/joint-notify";
import { rateLimited } from "@/lib/rate-limit";
import { shopOr401 } from "@/lib/session";

/**
 * Starts a joint order from this shop's drafts and tells every neighbour shop
 * (Telegram, else WhatsApp; all of them also see it in the app).
 */
export async function POST() {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  // Each send pings every neighbour: keep it from turning into spam.
  if (rateLimited(`joint-start:${s.shop.id}`, 5, 60 * 60_000)) {
    return Response.json({ error: "You've sent this a few times already. Wait an hour before sending again." }, { status: 429 });
  }
  try {
    const started = await startJointProposal(getStore(), s.shop);
    const sent = await notifyProposal(started);
    return Response.json({ id: started.proposal.id, sent });
  } catch (e) {
    return errorResponse(e);
  }
}
