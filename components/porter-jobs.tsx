"use client";

import { Check, Loader2, LogOut, PackageCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./actions";
import { btn, input } from "./ui";

/** Picked up (with the seller's OTP), Delivered, or turn the job down before pickup. */
export function PorterJobActions({ dealId, stage }: { dealId: string; stage: string }) {
  const router = useRouter();
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  async function act(body: Record<string, string>) {
    setBusy(body.action);
    setError(null);
    try {
      await api(`/api/porter/jobs/${dealId}`, { body });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="mt-3 space-y-2">
      {stage === "assigned" ? (
        <>
          <label className="block text-sm">
            <span className="font-medium">Pickup OTP from the seller</span>
            <input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" className={input + " mono mt-1.5"} placeholder="1234" />
          </label>
          <button className={btn.primary + " w-full"} disabled={!!busy || otp.length !== 4} onClick={() => act({ action: "picked_up", otp })}>
            {busy === "picked_up" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Picked up
          </button>
          {declining ? (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm">Turn this job down? The shop will need another vehicle.</span>
              <button className={btn.danger + " py-2"} disabled={!!busy} onClick={() => act({ action: "decline" })}>
                {busy === "decline" && <Loader2 className="h-4 w-4 animate-spin" />} Yes, decline
              </button>
              <button className={btn.secondary + " py-2"} onClick={() => setDeclining(false)}>
                Keep
              </button>
            </div>
          ) : (
            <button className={btn.ghost + " -ml-2.5"} onClick={() => setDeclining(true)}>
              <X className="h-4 w-4" /> Can&apos;t do this job
            </button>
          )}
        </>
      ) : (
        <button className={btn.primary + " w-full"} disabled={!!busy} onClick={() => act({ action: "delivered" })}>
          {busy === "delivered" ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />} Delivered
        </button>
      )}
      {error && <p className="text-sm text-critical">{error}</p>}
    </div>
  );
}

export function PorterLogout() {
  const router = useRouter();
  return (
    <button
      className={btn.ghost}
      onClick={async () => {
        await api("/api/session", { method: "DELETE" }).catch(() => {});
        router.push("/login");
        router.refresh();
      }}
    >
      <LogOut className="h-4 w-4" /> Log out
    </button>
  );
}
