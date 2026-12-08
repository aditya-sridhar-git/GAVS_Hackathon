"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** A QR code for a upi://pay link, drawn in the browser. Nothing is sent anywhere. */
export function UpiQr({ uri, size = 200, label }: { uri: string; size?: number; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
      .then((svg) => live && setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [uri]);
  return (
    <div className="inline-block border-2 border-ink bg-white p-2" style={{ width: size + 20, height: size + 20 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local data: URL, nothing for next/image to optimise */}
      {src && <img src={src} width={size} height={size} alt={label} />}
    </div>
  );
}
