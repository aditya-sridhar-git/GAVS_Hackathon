/**
 * One place for what the privacy notice promises (DPDP Act 2023, s.5; DPDP Rules 2025, Rule 3).
 * The notice page, the sign-up consent and the retention job all read from here, so the
 * notice can't drift from what the code does. Change NOTICE_VERSION whenever the notice
 * changes in substance: new sign-ups record the version they agreed to.
 */

export const NOTICE_VERSION = "2026-12-09";

/** Who people contact about their data (DPDP s.8(9), Rule 9) and grievances (s.8(10), Rule 14). */
export function privacyContact(): { name: string; email: string | null; configured: boolean } {
  const email = process.env.PRIVACY_CONTACT_EMAIL?.trim() || null;
  return { name: process.env.PRIVACY_CONTACT_NAME?.trim() || "Grievance Officer, Dukaan Saathi", email, configured: !!email };
}

/** Grievances are answered within this many days (Rule 14 sets 90 as the ceiling). */
export const GRIEVANCE_DAYS = 30;

/** How long each kind of record is kept. The retention job (app/api/cron/retention) enforces the ones with days. */
export const RETENTION = {
  /** Bot conversation logs (agent_runs). Rule 8(3): keep logs at least a year, then erase. */
  agentRunsDays: 395,
  /** Original bill/khata photos. What was read from them stays; the photo itself goes. */
  billPhotosDays: 90,
} as const;

/** Outside services that process personal data for us (DPDP s.8(2)). Listed in the notice. */
export const PROCESSORS: { name: string; what: string; where: string }[] = [
  { name: "Google (Gemini)", what: "Reads bill, khata and shelf photos, voice notes and chat messages to answer you", where: "Google Cloud (India region when configured, otherwise Google's global regions)" },
  { name: "Supabase", what: "Stores your account and shop records, and bill photos", where: "The region chosen for our database" },
  { name: "Vercel", what: "Runs the website and app", where: "Vercel's hosting regions" },
  { name: "Twilio (WhatsApp)", what: "Delivers WhatsApp messages, if you link WhatsApp", where: "United States" },
  { name: "Telegram", what: "Delivers Telegram messages, if you link Telegram", where: "Telegram's servers" },
];

/** What we collect, and why (Rule 3: an itemised list with the purpose of each). */
export const DATA_ITEMS: { item: string; purpose: string; who: "shop" | "porter" | "both" }[] = [
  { item: "Username and password (stored only as a scrambled hash)", purpose: "Logging you in", who: "both" },
  { item: "Your name", purpose: "Showing you as the owner or driver to people you deal with", who: "both" },
  { item: "Shop name, area and PIN code", purpose: "Finding neighbour shops, festivals and demand for your area", who: "shop" },
  { item: "Shop location from your phone's GPS (optional)", purpose: "Neighbour market distance and directions", who: "shop" },
  { item: "WhatsApp number or Telegram chat (only if you link one)", purpose: "Sending the morning brief and alerts, and taking your YES/NO approvals", who: "shop" },
  { item: "Bills, stock counts, orders and budget", purpose: "Stock, expiry and reorder planning", who: "shop" },
  { item: "Khata entries: your customers' names and what they owe", purpose: "Keeping your credit book and holding back cash against it. You collect these for your shop; we keep them only for you", who: "shop" },
  { item: "Photos and voice notes you send", purpose: "Reading bills, khata pages, shelves and spoken requests", who: "shop" },
  { item: "Messages to the bot", purpose: "Answering you; a log is kept to check the assistant's work", who: "shop" },
  { item: "UPI ID (optional)", purpose: "So neighbours or shops can pay you directly", who: "both" },
  { item: "Phone number, vehicle type and number", purpose: "So shops can book and reach you for a delivery", who: "porter" },
  { item: "Your base location and service radius (optional)", purpose: "Matching you to nearby delivery jobs", who: "porter" },
];
