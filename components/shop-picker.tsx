"use client";

import { ChevronRight, Loader2, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function ShopPicker({ shops }: { shops: { id: string; name: string; owner_name: string; locality: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(id: string, replace = false) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shop_id: id, replace }) });
      if (res.ok) return router.push("/dashboard");
      const data = (await res.json().catch(() => ({}))) as { code?: string; shop_name?: string };
      if (res.status === 409 && data.code === "logged_in") {
        // A real owner is logged in on this browser: opening a demo replaces that login.
        if (confirm(`You're logged in to ${data.shop_name}. Open the demo shop and log out?`)) return pick(id, true);
        return setBusy(null);
      }
      setError("Couldn't open that shop. Try again.");
    } catch {
      // Offline or the server didn't answer: unlock the buttons instead of spinning forever.
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setBusy(null);
  }

  return (
    <div className="space-y-2">
      {shops.map((s) => (
        <button
          key={s.id}
          onClick={() => pick(s.id)}
          disabled={!!busy}
          className="group flex w-full items-center gap-3 rounded-[16px] bg-surface-2 p-3.5 text-left transition-[transform,background-color] hover:bg-surface-3 active:scale-[0.98] disabled:opacity-60"
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-surface text-brand shadow-[var(--shadow-card)]">
            <Store className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{s.name}</span>
            <span className="block truncate text-xs text-ink-2">
              {s.owner_name} · {s.locality}
            </span>
          </span>
          {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin text-ink-3" /> : <ChevronRight className="h-4 w-4 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" />}
        </button>
      ))}
      {error && <p className="text-sm text-critical">{error}</p>}
    </div>
  );
}
