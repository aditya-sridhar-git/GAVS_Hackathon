import { getStore } from "@/lib/db";
import { errorResponse, hasSecret } from "@/lib/http";
import { RETENTION } from "@/lib/privacy";

export const maxDuration = 60;

const DAY = 86_400_000;

/**
 * Daily retention job (vercel.json). Erases bot logs and original bill photos once their
 * period in lib/privacy.ts has passed, so data isn't kept longer than the notice says.
 */
export async function GET(req: Request) {
  if (!hasSecret(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const store = getStore();
    const now = Date.now();
    const runs = await store.purgeAgentRuns(new Date(now - RETENTION.agentRunsDays * DAY).toISOString());
    const photos = await store.purgeBillPhotos(new Date(now - RETENTION.billPhotosDays * DAY).toISOString());
    console.info("retention", { agent_runs_deleted: runs, bill_photos_deleted: photos });
    return Response.json({ agent_runs_deleted: runs, bill_photos_deleted: photos });
  } catch (e) {
    return errorResponse(e);
  }
}
