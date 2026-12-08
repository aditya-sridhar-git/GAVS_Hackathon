import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyPayment } from "@/lib/payment-notify";
import { reportProblem } from "@/lib/payments";
import { rateLimited } from "@/lib/rate-limit";
import { actorOr401 } from "@/lib/session";
import { REPORT_REASONS } from "@/lib/types";

const Body = z.object({ reason: z.enum(REPORT_REASONS), details: z.string().max(500).default("") });

/** "Report a problem" with a payment. Recorded and the other side is told; nothing else changes. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await actorOr401();
  if ("error" in s) return s.error;
  if (rateLimited(`pay-report:${s.actor.kind}:${s.actor.id}`, 10, 60 * 60_000)) return Response.json({ error: "Too many reports. Wait a while and try again." }, { status: 429 });
  try {
    const { reason, details } = Body.parse(await req.json());
    const store = getStore();
    const id = (await params).id;
    const report = await reportProblem(store, s.actor, id, reason, details);
    after(async () => {
      const p = await store.getPayment(id);
      if (p) await notifyPayment(store, p, "reported", s.actor);
    });
    return Response.json({ report });
  } catch (e) {
    return errorResponse(e);
  }
}
