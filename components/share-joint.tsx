"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import { t } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { btn } from "./ui";

/**
 * Turns "Buy with neighbours" into something the owner can act on: a ready
 * message listing the combined quantities, sent through the phone's share sheet
 * (or WhatsApp on desktop). The owner picks who gets it; nothing is sent for them.
 */
export function ShareJoint({ shopName, lines, lang: L = "en" }: { shopName: string; lines: { name: string; combined_qty: number }[]; lang?: Lang }) {
  const [note, setNote] = useState<string | null>(null);
  const text = [`${shopName}: ${t("jointMessage", L)}`, ...lines.map((l) => `• ${l.name}: ${l.combined_qty} pcs`)].join("\n");

  async function share() {
    setNote(null);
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
      setNote(t("copied", L));
    } catch {
      /* clipboard blocked: the WhatsApp tab still has the text */
    }
  }

  return (
    <div className="mt-3">
      <button className={btn.secondary + " w-full"} onClick={share}>
        <Share2 className="h-4 w-4" /> {t("shareJoint", L)}
      </button>
      {note && <p className="mt-1.5 text-center text-xs text-ink-3">{note}</p>}
    </div>
  );
}
