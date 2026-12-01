"use client";

import "leaflet/dist/leaflet.css";
import { Clock, ExternalLink, Loader2, MapPin, Navigation, Route, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Directions } from "@/lib/directions";
import { cn } from "@/lib/util";
import { api } from "./actions";
import { btn } from "./ui";

/** "Directions" button: opens a sheet with the route from my shop to `shopId`. */
export function DirectionsButton({ shopId, shopName, className, label = "Directions" }: { shopId: string; shopName: string; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(btn.ghost, "text-xs text-brand", className)} aria-label={`Directions to ${shopName}`}>
        <Navigation className="h-3.5 w-3.5" /> {label}
      </button>
      {/* Portal: cards animate with transforms, which would trap a fixed overlay under the header and nav. */}
      {open && createPortal(<DirectionsSheet shopId={shopId} shopName={shopName} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function DirectionsSheet({ shopId, shopName, onClose }: { shopId: string; shopName: string; onClose: () => void }) {
  const [data, setData] = useState<Directions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let live = true;
    api<Directions>(`/api/market/directions?shop=${encodeURIComponent(shopId)}`, { method: "GET" })
      .then((d) => live && setData(d))
      .catch((e) => live && setError((e as Error).message));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [shopId]);

  const hasMap = !!data?.from.point && !!data?.to.point;

  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Directions to ${shopName}`}>
      <div className="rise w-full max-w-lg overflow-hidden rounded-t-3xl border border-line bg-surface sm:rounded-3xl" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="flex items-start gap-3 p-4 pb-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Route className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{shopName}</div>
            <div className="truncate text-xs text-ink-3">{data ? data.to.address : "Finding the way…"}</div>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-ink-3 hover:bg-surface-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative h-[min(52vh,380px)] bg-surface-2">
          {!data && !error && (
            <div className="absolute inset-0 grid place-items-center text-ink-3">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          )}
          {error && <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-critical">{error}</p>}
          {data && hasMap && <RouteMap data={data} />}
          {data && !hasMap && (
            <div className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-ink-3">
              <div>
                <MapPin className="mx-auto mb-2 h-6 w-6" />
                {data.from.point ? `${shopName} hasn't set its location yet.` : "Set your shop's location in Settings to see the route here."} Google Maps can still search by address.
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3 p-4">
          {data && hasMap && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Route className="h-4 w-4 text-ink-3" />
                <span className="tabular font-semibold">{data.distance_km} km</span>
                {!data.routed && <span className="text-xs text-ink-3">(straight line)</span>}
              </span>
              {data.duration_min !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-ink-3" />
                  <span className="tabular font-semibold">~{data.duration_min} min</span>
                  <span className="text-xs text-ink-3">by road</span>
                </span>
              )}
            </div>
          )}
          <a href={data?.google_url ?? "#"} target="_blank" rel="noopener noreferrer" className={cn(btn.primary, "w-full", !data && "pointer-events-none opacity-40")} aria-disabled={!data}>
            <Navigation className="h-4 w-4" /> Start in Google Maps <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}

const pin = (label: string, tone: "me" | "them") =>
  `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center">` +
  `<span style="white-space:nowrap;font:600 11px/1.2 system-ui,sans-serif;padding:3px 7px;border-radius:999px;color:#fff;background:${tone === "me" ? "#2563eb" : "#16a34a"};box-shadow:0 2px 6px rgba(0,0,0,.35)">${label}</span>` +
  `<span style="width:12px;height:12px;margin-top:2px;border-radius:999px;border:3px solid #fff;background:${tone === "me" ? "#2563eb" : "#16a34a"};box-shadow:0 1px 4px rgba(0,0,0,.4)"></span></div>`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Leaflet map with OpenStreetMap tiles, both shops pinned and the route drawn. */
export function RouteMap({ data, fromLabel = "You" }: { data: Pick<Directions, "from" | "to" | "path" | "routed">; fromLabel?: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current || !data.from.point || !data.to.point) return;
      map = L.map(el.current, { zoomControl: true, attributionControl: true });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        subdomains: "abc",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const a: [number, number] = [data.from.point.lat, data.from.point.lng];
      const b: [number, number] = [data.to.point.lat, data.to.point.lng];
      const path = data.path.length >= 2 ? data.path : [a, b];
      L.polyline(path, { color: "#ffffff", weight: 8, opacity: 0.9 }).addTo(map);
      L.polyline(path, { color: "#16a34a", weight: 5, opacity: 0.95, dashArray: data.routed ? undefined : "8 8" }).addTo(map);
      L.marker(a, { icon: L.divIcon({ className: "", html: pin(escapeHtml(fromLabel), "me"), iconSize: [0, 0] }), keyboard: false }).addTo(map);
      L.marker(b, { icon: L.divIcon({ className: "", html: pin(escapeHtml(data.to.name), "them"), iconSize: [0, 0] }), keyboard: false }).addTo(map);
      map.fitBounds(L.latLngBounds([a, b, ...path]), { padding: [48, 48] });
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [data, fromLabel]);
  return <div ref={el} className="absolute inset-0 z-0" />;
}
