"use client";

import { Bike, Check, Loader2, Package, Phone, Route, ShieldCheck, Truck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TransportView, VehicleQuote } from "@/lib/transport";
import { t } from "@/lib/i18n";
import type { FareBreakdown, Lang, TransportBooking, VehicleType } from "@/lib/types";
import { cn, inr } from "@/lib/util";
import { api } from "./actions";
import { RouteMap } from "./directions";
import { btn } from "./ui";

type Booked = Pick<TransportBooking, "status" | "vehicle"> | null | undefined;

const VEHICLE_LABEL: Record<VehicleType, string> = {
  two_wheeler: "Bike",
  three_wheeler: "3-wheeler",
  tata_ace: "Tata Ace",
  pickup_8ft: "Pickup 8 ft",
  truck_14ft: "Truck 14 ft",
};

/**
 * Transport button next to Directions. On an accepted deal it books a vehicle;
 * on a request or a listing (`listingId` + `qty`) it shows the vehicle and fare estimate.
 */
export function TransportButton({
  dealId,
  listingId,
  qty,
  accepted = false,
  booked,
  className,
  lang: L = "en",
}: {
  dealId?: string;
  listingId?: string;
  qty?: number;
  accepted?: boolean;
  booked?: Booked;
  className?: string;
  lang?: Lang;
}) {
  const [open, setOpen] = useState(false);
  const has = booked?.status === "booked";
  const url = dealId ? `/api/market/deals/${encodeURIComponent(dealId)}/transport` : `/api/market/listings/${encodeURIComponent(listingId ?? "")}/transport?qty=${qty ?? 1}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(btn.ghost, "text-xs", has ? "text-good-text" : "text-brand", className)}>
        <Truck className="h-3.5 w-3.5" /> {has ? t("vehicleBooked", L, { v: VEHICLE_LABEL[booked!.vehicle] }) : t(accepted ? "bookVehicle" : "transportCost", L)}
      </button>
      {open && createPortal(<TransportSheet url={url} bookUrl={dealId ? `/api/market/deals/${encodeURIComponent(dealId)}/transport` : null} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function TransportSheet({ url, bookUrl, onClose }: { url: string; bookUrl: string | null; onClose: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<TransportView | null>(null);
  // The route is drawn once; polling the trip status must not rebuild the map.
  const [route, setRoute] = useState<Pick<TransportView, "from" | "to" | "path" | "routed"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<VehicleType | null>(null);
  const [help, setHelp] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  const changed = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await api<TransportView>(url, { method: "GET" });
      setData(d);
      setRoute((r) => r ?? { from: d.from, to: d.to, path: d.path, routed: d.routed });
      setPick((p) => p ?? d.vehicles.find((v) => v.recommended)?.type ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [url]);

  const shut = useCallback(() => {
    if (changed.current) router.refresh();
    close.current();
  }, [router]);

  useEffect(() => {
    load();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && shut();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [load, shut]);

  // Follow the trip while it's under way.
  const live = data?.booking?.status === "booked" && data.status?.stage !== "delivered";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [live, load]);

  async function act(method: "POST" | "DELETE", body?: unknown) {
    if (!bookUrl) return;
    setBusy(true);
    setError(null);
    try {
      await api(bookUrl, { method, body });
      changed.current = true;
      await load();
    } catch (e) {
      setError((e as Error).message);
      await load(); // e.g. the fare changed or the other shop booked: show the current state
    } finally {
      setBusy(false);
    }
  }

  const booking = data?.booking?.status === "booked" ? data.booking : null;
  const chosen = data?.vehicles.find((v) => v.type === pick) ?? null;
  const fare = chosen ? (help && chosen.fare_with_help ? chosen.fare_with_help : chosen.fare) : null;
  const hasMap = !!data?.from.point && !!data?.to.point;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={shut}
      role="dialog"
      aria-modal="true"
      aria-label="Arrange transport"
    >
      <div
        className="rise flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line bg-surface sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex items-start gap-3 p-4 pb-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Truck className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{booking ? "Vehicle booked" : data && !data.bookable ? "Transport estimate" : "Arrange transport"}</div>
            <div className="truncate text-xs text-ink-3">{data ? `${data.qty} × ${data.name}` : "Getting prices…"}</div>
          </div>
          <button type="button" onClick={shut} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-ink-3 hover:bg-surface-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto">
          <div className="relative h-40 bg-surface-2">
            {!data && !error && (
              <div className="absolute inset-0 grid place-items-center text-ink-3">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            )}
            {data && hasMap && route && <RouteMap data={route} fromLabel={route.from.name} />}
            {data && !hasMap && <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-ink-3">Both shops need a location set in Settings to book a vehicle.</p>}
          </div>

          <div className="space-y-4 p-4">
            {data && (
              <div className="grid grid-cols-2 gap-2 text-sm">
                <Fact
                  icon={Package}
                  label="Load"
                  value={`~${data.weight.total_kg} kg`}
                  sub={data.weight.known ? `${data.qty} × ${fmtKg(data.weight.unit_kg)} + packing` : "estimated, pack size has no weight"}
                />
                <Fact icon={Route} label="Distance" value={data.distance_km === null ? "—" : `${data.distance_km} km`} sub={`${data.from.name} → ${data.to.name}`} />
              </div>
            )}

            {data && booking && data.status && <BookingView booking={booking} status={data.status} mine={data.mine} busy={busy} onCancel={() => act("DELETE")} />}
            {data && booking?.provider === "direct" && data.mine && data.deal && (
              <a href={`/market/deals/${data.deal.id}`} className={cn(btn.cta, "w-full")}>
                Pay {booking.driver.name} {inr(booking.fare.total)} by UPI
              </a>
            )}

            {data && !booking && data.vehicles.length > 0 && (
              <>
                <div className="space-y-2" role="radiogroup" aria-label="Vehicle">
                  {data.vehicles.map((v) => (
                    <VehicleRow key={v.type} v={v} selected={pick === v.type} help={help} onPick={() => setPick(v.type)} />
                  ))}
                </div>

                {chosen?.fare_with_help && (
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">
                    <span>
                      Loading help <span className="text-ink-3">(driver helps load and unload)</span>
                    </span>
                    <input type="checkbox" checked={help} onChange={(e) => setHelp(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
                  </label>
                )}

                {fare && <FareTable fare={fare} title={data.bookable ? "Fare (locked when you book)" : `Estimated fare · ${chosen?.label}`} />}

                {data.note && <p className="rounded-2xl bg-warning-soft px-3 py-2.5 text-sm text-warning-text">{data.note}</p>}

                {data.bookable && (
                  <button
                    type="button"
                    disabled={!chosen?.fits || busy}
                    onClick={() =>
                      act("POST", {
                        vehicle: pick,
                        loading_help: help && !!chosen?.fare_with_help,
                        expected_total: fare?.total,
                      })
                    }
                    className={cn(btn.primary, "w-full")}
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}
                    {chosen && fare ? `Book ${chosen.label} · ${inr(fare.total)}` : "Pick a vehicle"}
                  </button>
                )}
                {data.bookable && data.porters.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-sm font-semibold">Porters near the seller</div>
                    <p className="text-xs text-ink-3">Registered drivers on Dukaan Saathi. You pay their fee straight to them by UPI on the order page.</p>
                    {data.porters.map((p) => (
                      <div key={p.porter_id} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3 text-sm">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{p.name}</div>
                          <div className="truncate text-xs text-ink-3">
                            {VEHICLE_LABEL[p.vehicle]} · {p.vehicle_number}
                            {p.km_to_pickup !== null ? ` · ${p.km_to_pickup} km away` : ""}
                          </div>
                        </div>
                        <button type="button" disabled={busy} className={cn(btn.secondary, "shrink-0 py-2")} onClick={() => act("POST", { vehicle: p.vehicle, loading_help: false, expected_total: p.fare.total, porter_id: p.porter_id })}>
                          Book · {inr(p.fare.total)}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-center text-[11px] text-ink-3">Vehicle list: demo booking, prices are indicative and no real vehicle is sent. Whoever books pays the fare.</p>
              </>
            )}

            {error && <p className="text-center text-sm text-critical">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

const fmtKg = (kg: number) => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg} kg`);

function Fact({ icon: Icon, label, value, sub }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; sub: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface-2 p-3">
      <div className="flex items-center gap-1.5 text-xs text-ink-3">
        <Icon className="h-3.5 w-3.5" /> {label}
      </div>
      <div className="tabular font-semibold">{value}</div>
      <div className="truncate text-[11px] text-ink-3">{sub}</div>
    </div>
  );
}

function VehicleRow({ v, selected, help, onPick }: { v: VehicleQuote; selected: boolean; help: boolean; onPick: () => void }) {
  const Icon = v.type === "two_wheeler" ? Bike : Truck;
  const total = (help && v.fare_with_help ? v.fare_with_help : v.fare).total;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={!v.fits}
      onClick={onPick}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition",
        selected ? "border-brand bg-brand-soft/60 ring-2 ring-brand/20" : "border-line hover:bg-surface-2",
        !v.fits && "cursor-not-allowed opacity-45",
      )}
    >
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", selected ? "bg-brand text-brand-ink" : "bg-surface-3 text-ink-2")}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 font-medium">
          {v.label}
          {v.recommended && <span className="rounded-md bg-good-soft px-2 py-0.5 text-[10px] font-semibold text-good-text">Best fit</span>}
        </span>
        <span className="block truncate text-xs text-ink-3">{v.fits ? `Up to ${v.max_kg} kg · ${v.hint} · pickup in ~${v.pickup_min} min` : `Too small · carries up to ${v.max_kg} kg`}</span>
      </span>
      <span className="tabular shrink-0 text-right font-semibold">{inr(total)}</span>
    </button>
  );
}

function FareTable({ fare, title }: { fare: FareBreakdown; title: string }) {
  const rows: [string, number][] = [
    ["Base fare", fare.base],
    ["Distance", fare.distance],
    ["Loading help", fare.loading_help],
    ["Platform fee", fare.platform_fee],
    ["GST (5%)", fare.gst],
  ];
  return (
    <div className="rounded-2xl bg-surface-2 p-3 text-sm">
      <div className="mb-1.5 text-xs font-medium text-ink-3">{title}</div>
      {rows
        .filter(([, n]) => n > 0)
        .map(([k, n]) => (
          <div key={k} className="flex justify-between py-0.5 text-ink-2">
            <span>{k}</span>
            <span className="tabular">{inr(n)}</span>
          </div>
        ))}
      <div className="mt-1.5 flex justify-between border-t border-line pt-1.5 font-semibold">
        <span>Total</span>
        <span className="tabular">{inr(fare.total)}</span>
      </div>
    </div>
  );
}

function BookingView({ booking, status, mine, busy, onCancel }: { booking: TransportBooking; status: NonNullable<TransportView["status"]>; mine: boolean; busy: boolean; onCancel: () => void }) {
  const canCancel = mine && (status.stage === "assigned" || status.stage === "at_pickup");
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
    });
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand text-brand-ink">
          {booking.vehicle === "two_wheeler" ? <Bike className="h-5 w-5" /> : <Truck className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{booking.driver.name}</div>
          <div className="truncate text-xs text-ink-3">
            {VEHICLE_LABEL[booking.vehicle]} · {booking.driver.vehicle_number}
          </div>
        </div>
        <a href={`tel:${booking.driver.phone}`} className={cn(btn.ghost, "text-brand")} aria-label={`Call ${booking.driver.name}`}>
          <Phone className="h-4 w-4" />
        </a>
      </div>

      <div className="flex items-center justify-between rounded-2xl border border-dashed border-line px-3 py-2.5 text-sm">
        <span className="flex items-center gap-1.5 text-ink-2">
          <ShieldCheck className="h-4 w-4 text-ink-3" /> Pickup OTP for the driver
        </span>
        <span className="tabular text-lg font-semibold tracking-[0.2em]">{booking.pickup_otp}</span>
      </div>

      <ol className="space-y-0">
        {status.steps.map((s, i) => {
          const current = s.stage === status.stage;
          return (
            <li key={s.stage} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={cn("grid h-5 w-5 place-items-center rounded-full", s.done ? "bg-good text-white" : "border-2 border-line bg-surface")}>{s.done && <Check className="h-3 w-3" />}</span>
                {i < status.steps.length - 1 && <span className={cn("w-0.5 flex-1", s.done ? "bg-good" : "bg-line")} style={{ minHeight: 18 }} />}
              </div>
              <div className="flex flex-1 justify-between gap-2 pb-2 text-sm">
                <span className={cn(current ? "font-semibold" : s.done ? "text-ink-2" : "text-ink-3")}>{s.label}</span>
                <span className="tabular shrink-0 text-xs text-ink-3">{s.done ? time(s.at) : `~${time(s.at)}`}</span>
              </div>
            </li>
          );
        })}
      </ol>

      <FareTable fare={booking.fare} title={`Final fare · ${mine ? "you pay" : "paid by the other shop"} · ref ${booking.provider_ref}`} />

      {canCancel && (
        <button type="button" onClick={onCancel} disabled={busy} className={cn(btn.danger, "w-full")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />} Cancel booking
        </button>
      )}
    </div>
  );
}
