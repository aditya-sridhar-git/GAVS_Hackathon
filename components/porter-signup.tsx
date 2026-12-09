"use client";

import { Loader2, LocateFixed } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { VEHICLE_LABELS } from "@/lib/vehicles";
import { api } from "./actions";
import { ConsentBoxes } from "./signup-wizard";
import { btn, input } from "./ui";

/** Sign-up for delivery drivers. Every field is checked again on the server. */
export function PorterSignup() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", phone: "", vehicle: "three_wheeler", vehicle_number: "", pincode: "", service_radius_km: 5, upi: "", username: "", password: "" });
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [adult, setAdult] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setError(null);
    setF({ ...f, [k]: k === "service_radius_km" ? Number(e.target.value) : e.target.value });
  };
  const field = (label: string, el: React.ReactNode, hint?: string) => (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      <span className="mt-1.5 block">{el}</span>
    </label>
  );

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!adult) return setError("Dukaan Saathi accounts are for people aged 18 or over");
        if (!consent) return setError("Agree to the privacy notice to continue");
        setBusy(true);
        setError(null);
        try {
          await api("/api/auth/signup-porter", { body: { ...f, consent, adult, lat: loc?.lat ?? null, lng: loc?.lng ?? null } });
          router.push("/porter");
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      {field("Your name", <input className={input} value={f.name} onChange={set("name")} required maxLength={60} autoComplete="name" />)}
      {field("Mobile number", <input className={input} value={f.phone} onChange={set("phone")} required inputMode="tel" maxLength={16} autoComplete="tel" />, "Shops see it only after they book you")}
      {field(
        "Vehicle",
        <select className={input} value={f.vehicle} onChange={set("vehicle")}>
          {Object.entries(VEHICLE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>,
      )}
      {field("Vehicle number", <input className={input + " mono uppercase"} value={f.vehicle_number} onChange={set("vehicle_number")} required maxLength={14} placeholder="KA01AB1234" />)}
      {field("PIN code you work in", <input className={input + " mono"} value={f.pincode} onChange={set("pincode")} required inputMode="numeric" maxLength={6} />)}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          className={btn.secondary + " py-2"}
          onClick={() =>
            navigator.geolocation?.getCurrentPosition(
              (p) => setLoc({ lat: Math.round(p.coords.latitude * 1e5) / 1e5, lng: Math.round(p.coords.longitude * 1e5) / 1e5 }),
              () => setError("Couldn't get your location. Allow location access, or skip it."),
            )
          }
        >
          <LocateFixed className="h-4 w-4" /> {loc ? "Location saved" : "Use my location (optional)"}
        </button>
        <label className="flex items-center gap-2">
          Up to
          <select className={input + " w-auto py-2"} value={f.service_radius_km} onChange={set("service_radius_km")}>
            {[2, 3, 5, 8, 10, 15].map((k) => (
              <option key={k} value={k}>
                {k} km
              </option>
            ))}
          </select>
        </label>
      </div>
      {field("UPI ID for delivery fees (optional)", <input className={input + " mono"} value={f.upi} onChange={set("upi")} maxLength={100} placeholder="yourname@bank" autoCapitalize="none" />, "Shops pay your fee straight to this. You can add it later.")}
      {field("Username", <input className={input} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} required autoComplete="username" autoCapitalize="none" maxLength={32} />)}
      {field("Password", <input className={input} type="password" value={f.password} onChange={set("password")} required minLength={8} autoComplete="new-password" />, "At least 8 characters")}
      <ConsentBoxes consent={consent} setConsent={setConsent} adult={adult} setAdult={setAdult} />
      <button className={btn.primary + " w-full"} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Create porter account
      </button>
      {error && <p className="text-sm text-critical">{error}</p>}
    </form>
  );
}
