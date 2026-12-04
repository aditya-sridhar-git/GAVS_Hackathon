"use client";

import { Check, Loader2, Minus, Plus, Send, Tag, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn, inr } from "@/lib/util";
import { api } from "./actions";
import { btn } from "./ui";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run };
}

function Stepper({ value, min = 1, max, onChange }: { value: number; min?: number; max: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)));
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" aria-label="less" className="grid h-8 w-8 place-items-center rounded-xl bg-surface-3 disabled:opacity-40" disabled={value <= min} onClick={() => set(value - 1)}>
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        inputMode="numeric"
        aria-label="Quantity"
        className="tabular w-11 rounded-lg bg-transparent py-1 text-center font-semibold outline-none"
        value={value}
        onChange={(e) => set(Number(e.target.value.replace(/\D/g, "")) || min)}
      />
      <button type="button" aria-label="more" className="grid h-8 w-8 place-items-center rounded-xl bg-surface-3 disabled:opacity-40" disabled={value >= max} onClick={() => set(value + 1)}>
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Buyer: choose a quantity and send a request to the seller. */
export function RequestDeal({ listingId, suggested, max, unitPrice }: { listingId: string; suggested: number; max: number; unitPrice: number }) {
  const [qty, setQty] = useState(Math.max(1, Math.min(suggested, max)));
  const { busy, error, run } = useAction();
  return (
    <div>
      <div className="flex items-center gap-2">
        <Stepper value={qty} max={max} onChange={setQty} />
        <button className={btn.primary + " tabular min-w-0 flex-1 whitespace-nowrap py-2.5"} disabled={!!busy} onClick={() => run("req", () => api("/api/market/deals", { body: { listing_id: listingId, qty } }))}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Request · {inr(Math.round(qty * unitPrice))}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-critical">{error}</p>}
    </div>
  );
}

/** Seller: accept or decline. Buyer: cancel. */
export function DealActions({ dealId, role }: { dealId: string; role: "seller" | "buyer" }) {
  const { busy, error, run } = useAction();
  const act = (action: "accept" | "decline" | "cancel") => run(action, () => api(`/api/market/deals/${dealId}`, { method: "PATCH", body: { action } }));
  return (
    <div>
      <div className="flex gap-2">
        {role === "seller" ? (
          <>
            <button className={btn.primary + " flex-1 py-2.5"} disabled={!!busy} onClick={() => act("accept")}>
              {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Accept
            </button>
            <button className={btn.danger + " px-3.5 py-2.5"} disabled={!!busy} onClick={() => act("decline")} aria-label="Decline">
              {busy === "decline" ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
            </button>
          </>
        ) : (
          <button className={btn.secondary + " w-full py-2.5"} disabled={!!busy} onClick={() => act("cancel")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Cancel request
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-critical">{error}</p>}
    </div>
  );
}

/** Seller: publish a suggestion (quantity and price editable). */
export function PublishListing({ skuId, qty: initialQty, maxQty, unitPrice, unitCost }: { skuId: string; qty: number; maxQty: number; unitPrice: number; unitCost: number }) {
  const [qty, setQty] = useState(initialQty);
  const [price, setPrice] = useState(String(unitPrice));
  const { busy, error, run } = useAction();
  const p = Number(price);
  const off = unitCost > 0 && p > 0 ? Math.round((1 - p / unitCost) * 100) : 0;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Stepper value={qty} max={maxQty} onChange={setQty} />
        <label className="flex min-w-0 flex-1 items-center gap-1 rounded-xl bg-surface-3 px-2.5 py-1.5 text-sm">
          <span className="text-ink-3">₹</span>
          <input inputMode="decimal" aria-label="Price per unit" className="tabular w-full min-w-0 bg-transparent font-semibold outline-none" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} />
          <span className={cn("shrink-0 text-xs", off > 0 ? "text-good-text" : "text-ink-3")}>{off > 0 ? `−${off}%` : "/unit"}</span>
        </label>
        <button className={btn.primary + " w-full py-2.5 sm:w-auto"} disabled={!!busy || !(p > 0)} onClick={() => run("pub", () => api("/api/market/listings", { body: { sku_id: skuId, qty, unit_price: p } }))}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />} List {qty} · {inr(Math.round(qty * (p || 0)))}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-critical">{error}</p>}
    </div>
  );
}

/** Seller: take a listing down. */
export function WithdrawListing({ listingId }: { listingId: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="inline-flex flex-col items-end">
      <button className={btn.ghost + " text-xs"} disabled={!!busy} onClick={() => run("w", () => api(`/api/market/listings/${listingId}`, { method: "PATCH", body: { action: "withdraw" } }))}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Withdraw
      </button>
      {error && <span className="text-xs text-critical">{error}</span>}
    </span>
  );
}
