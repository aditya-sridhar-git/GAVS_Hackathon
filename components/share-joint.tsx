"use client";

import { Check, Minus, Plus, Send, Share2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { t } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { btn } from "./ui";

async function post(url: string, body?: object): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: typeof data.error === "string" ? data.error : `Error ${res.status}` };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "" };
  }
}

/**
 * "Buy with neighbours": sends the joint order to every neighbour shop (Telegram,
 * else WhatsApp, and always in their app), where each can add its own quantity.
 * The phone's share sheet stays as a fallback for shops not on the app.
 */
export function ShareJoint({ shopName, lines, lang: L = "en", resend = false }: { shopName: string; lines: { name: string; combined_qty: number }[]; lang?: Lang; resend?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const text = [`${shopName}: ${t("jointMessage", L)}`, ...lines.map((l) => `• ${l.name}: ${l.combined_qty} pcs`)].join("\n");

  async function send() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const r = await post("/api/joint");
    setBusy(false);
    if (!r.ok) return setNote({ text: r.error || t("jo_offline", L), bad: true });
    const s = r.data.sent as { shops: number; telegram: number; whatsapp: number; appOnly: number };
    const parts = [s.telegram && t("jo_sentTg", L, { n: s.telegram }), s.whatsapp && t("jo_sentWa", L, { n: s.whatsapp }), s.appOnly && t("jo_sentApp", L, { n: s.appOnly })].filter(Boolean);
    setNote({ text: `${t("jo_sent", L, { n: s.shops })} ${parts.join(" · ")}` });
    router.refresh();
  }

  async function shareOther() {
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch {
      return; // the owner closed the share sheet
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    try {
      await navigator.clipboard.writeText(text);
      setNote({ text: t("copied", L) });
    } catch {
      /* clipboard blocked: the WhatsApp tab still has the text */
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <button className={btn.primary + " w-full"} onClick={send} disabled={busy}>
        <Send className="h-4 w-4" /> {busy ? t("jo_sending", L) : resend ? t("jo_sendAgain", L) : t("jo_send", L)}
      </button>
      <button className={btn.ghost + " w-full"} onClick={shareOther}>
        <Share2 className="h-4 w-4" /> {t("jo_shareOther", L)}
      </button>
      {note && <p className={`text-center text-xs ${note.bad ? "text-critical" : "text-ink-3"}`} role="status">{note.text}</p>}
    </div>
  );
}

/** The starting shop closes its joint order once it has placed it. */
export function CloseJoint({ id, lang: L = "en" }: { id: string; lang?: Lang }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function close() {
    if (busy || !window.confirm(t("jo_closeConfirm", L))) return;
    setBusy(true);
    setErr(null);
    const r = await post(`/api/joint/${encodeURIComponent(id)}`, { action: "close" });
    setBusy(false);
    if (!r.ok) return setErr(r.error || t("jo_offline", L));
    router.refresh();
  }
  return (
    <div className="mt-3">
      <button className={btn.secondary + " w-full"} onClick={close} disabled={busy}>
        <X className="h-4 w-4" /> {t("jo_close", L)}
      </button>
      {err && <p className="mt-1.5 text-center text-xs text-critical">{err}</p>}
    </div>
  );
}

/** A neighbour's row for one item: pick a quantity and add it (0 / Remove takes it back). */
export function JoinItem({ id, skuId, initial, mine, lang: L = "en" }: { id: string; skuId: string; initial: number; mine: number; lang?: Lang }) {
  const router = useRouter();
  const [qty, setQty] = useState(mine || initial || 1);
  const [saved, setSaved] = useState(mine);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save(n: number) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await post(`/api/joint/${encodeURIComponent(id)}`, { action: "pledge", sku_id: skuId, qty: n });
    setBusy(false);
    if (!r.ok) return setErr(r.error || t("jo_offline", L));
    setSaved(n);
    router.refresh();
  }

  const step = (d: number) => setQty((q) => Math.max(1, Math.min(10000, q + d)));
  return (
    <div className="mt-2">
      <div className="flex items-center gap-2">
        <div className="flex items-center rounded-md border-2 border-ink">
          <button type="button" className="grid h-9 w-9 place-items-center" onClick={() => step(-1)} aria-label="−">
            <Minus className="h-4 w-4" />
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={10000}
            value={qty}
            aria-label={t("jo_qty", L)}
            onChange={(e) => setQty(Math.max(1, Math.min(10000, Math.floor(Number(e.target.value) || 1))))}
            className="tabular h-9 w-16 bg-transparent text-center text-sm outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          />
          <button type="button" className="grid h-9 w-9 place-items-center" onClick={() => step(1)} aria-label="+">
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <button className={btn.primary + " !py-2 flex-1"} onClick={() => save(qty)} disabled={busy || qty === saved}>
          {saved ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {saved ? (qty === saved ? t("jo_added", L, { n: saved }) : t("jo_update", L)) : t("jo_add", L)}
        </button>
        {saved > 0 && (
          <button className={btn.ghost} onClick={() => save(0)} disabled={busy}>
            {t("jo_remove", L)}
          </button>
        )}
      </div>
      {err && <p className="mt-1 text-xs text-critical">{err}</p>}
    </div>
  );
}
