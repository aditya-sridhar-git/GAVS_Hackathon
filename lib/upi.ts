// UPI helpers for direct payments between shops and porters. The site never moves money:
// it shows who to pay, builds the standard upi://pay link, and records the UTR the payer
// gives. Nothing here contacts a bank or payment app.

/** name@handle: 2–64 characters before the @, a handle starting with a letter after it. */
const UPI_RE = /^[a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9.-]{1,31}$/;

/** The UPI ID trimmed and lowercased, or null if it isn't a valid name@handle. */
export function normalizeUpi(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  return UPI_RE.test(v) ? v : null;
}

/**
 * upi://pay link (NPCI deep-link format). Every value is URL-encoded, except that the @ in
 * the payee address stays readable: several UPI apps fail to read "%40". Leave out `am` for
 * a test QR that only shows who the money would go to.
 */
export function upiUri(p: { pa: string; pn: string; am?: number; tn?: string }): string {
  const enc = (s: string) => encodeURIComponent(s);
  const parts = [`pa=${enc(p.pa).replace(/%40/g, "@")}`, `pn=${enc(p.pn)}`];
  if (p.am !== undefined) parts.push(`am=${p.am.toFixed(2)}`);
  parts.push("cu=INR");
  if (p.tn) parts.push(`tn=${enc(p.tn)}`);
  return `upi://pay?${parts.join("&")}`;
}

/** The 12-digit UTR (bank reference) with spaces removed, or null if it isn't 12 digits. */
export function parseUtr(raw: string): string | null {
  const v = raw.replace(/\s+/g, "");
  return /^\d{12}$/.test(v) ? v : null;
}
