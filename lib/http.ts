import "server-only";
import { timingSafeEqual } from "node:crypto";
import { ZodError } from "zod";
import { PublicError } from "./errors";
import { GuardrailError } from "./guardrails";

export function errorResponse(e: unknown): Response {
  if (e instanceof GuardrailError) return Response.json({ error: e.message, code: e.code }, { status: e.code === "not_allowed" ? 403 : 400 });
  if (e instanceof ZodError) return Response.json({ error: "Invalid request", issues: e.issues.slice(0, 5) }, { status: 400 });
  // req.json() on a body that isn't JSON: the client's mistake, and the parser's wording means nothing to an owner.
  if (e instanceof SyntaxError) return Response.json({ error: "That request wasn't valid. Reload the page and try again." }, { status: 400 });
  if (e instanceof PublicError) return Response.json({ error: e.message }, { status: e.status });
  // Anything else is ours (a database error, a bug): log the detail, show a plain line.
  console.error(e);
  return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
}

/**
 * Bearer check for cron/admin routes. Vercel Cron sends `Authorization: Bearer $CRON_SECRET`.
 * Header only: a secret in the URL ends up in access logs, history and Referer headers.
 */
export function hasSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
