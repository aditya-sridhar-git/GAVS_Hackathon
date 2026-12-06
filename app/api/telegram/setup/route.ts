import { hasSecret } from "@/lib/http";
import { getBotUsername, telegramConfigured, tg, webhookSecret } from "@/lib/telegram";

/**
 * One-time bot setup: points Telegram's webhook at this app and sets the bot's
 * command menu. Run once after deploying (or after starting a tunnel):
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your-app>/api/telegram/setup
 * The secret goes in a header, never the URL, so it stays out of logs.
 * The webhook URL is PUBLIC_BASE_URL if set, else the host you called.
 * Telegram needs a public HTTPS URL, so localhost won't work; use a tunnel.
 */
export async function GET() {
  return Response.json({ error: 'Send a POST with the header "Authorization: Bearer <CRON_SECRET>" (see README).' }, { status: 405 });
}

export async function POST(req: Request) {
  if (!hasSecret(req)) return Response.json({ error: 'Unauthorized. Send the header "Authorization: Bearer <CRON_SECRET>".' }, { status: 401 });
  if (!telegramConfigured()) return Response.json({ error: "Set TELEGRAM_BOT_TOKEN first (from @BotFather)" }, { status: 503 });

  const base = (process.env.PUBLIC_BASE_URL || origin(req)).replace(/\/$/, "");
  const url = `${base}/api/telegram`;
  if (!url.startsWith("https://") || /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(url)) {
    return Response.json({ error: `Telegram needs a public HTTPS URL, got ${url}. Open this page through your tunnel (e.g. ngrok) or set PUBLIC_BASE_URL.` }, { status: 400 });
  }
  try {
    await tg("setWebhook", { url, secret_token: webhookSecret(), allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
    await tg("setMyCommands", {
      commands: [
        { command: "start", description: "Start or link your shop" },
        { command: "help", description: "What I can do" },
      ],
    });
    const info = await tg<{ url: string; pending_update_count: number; last_error_message?: string }>("getWebhookInfo", {});
    const username = await getBotUsername();
    return Response.json({ ok: true, bot: username ? `https://t.me/${username}` : null, webhook: info.url, pending_updates: info.pending_update_count, last_error: info.last_error_message ?? null });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

function origin(req: Request): string {
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  return `${proto}://${host}`;
}
