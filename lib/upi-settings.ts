import { verifyPassword } from "./auth";
import type { Store } from "./db/store";
import { GuardrailError } from "./guardrails";
import { upiChangedAlert } from "./payment-alerts";
import { clearHits, isLimited, recordHit } from "./rate-limit";
import type { Porter, Shop } from "./types";
import type { WaReply } from "./wa-reply";
import { normalizeUpi } from "./upi";
import { uid } from "./util";

// Changing where money is paid is the most sensitive thing an account can do: whoever
// controls it can redirect a neighbour's payment. So it needs the account password again,
// only touches the caller's own record, and every change is kept in upi_id_changes.

/** Sets a shop's UPI ID. `userId` is the logged-in account (null on a demo shop, which has none). */
export async function setShopUpi(
  store: Store,
  shopId: string,
  userId: string | null,
  input: { upi: string; password: string },
  now: Date = new Date(),
  /** Tells the owner (Telegram/WhatsApp). Routes pass lib/notify's notifyOwner. */
  deps: { notify?: (shop: Shop, reply: WaReply) => Promise<unknown> } = {},
): Promise<string> {
  const shop = await store.getShop(shopId);
  const user = userId ? await store.getUser(userId) : null;
  if (!shop || shop.is_demo || !user || user.shop_id !== shop.id) throw new GuardrailError("Only the shop's own login can change its UPI ID", "not_allowed");
  await checkPassword(user.id, user.password_hash, input.password);
  const upi = normalizeUpi(input.upi);
  if (!upi) throw new GuardrailError("Enter a UPI ID like name@bank", "invalid_item");
  const at = now.toISOString();
  const old = shop.upi_id ?? null; // read before the update (the memory store returns live rows)
  await store.updateShop(shop.id, { upi_id: upi, upi_updated_at: at });
  await store.addUpiChange({ id: uid("upi"), owner_kind: "shop", owner_id: shop.id, old_upi: old, new_upi: upi, user_id: user.id, at });
  await fillMissingPayee(store, "shop", shop.id, upi);
  if (deps.notify) {
    try {
      await deps.notify({ ...shop, upi_id: upi }, upiChangedAlert({ language: shop.language, upi_id: upi }));
    } catch (e) {
      console.error("UPI change notice not sent", shop.id, e);
    }
  }
  return upi;
}

/** Sets a porter's UPI ID. Porters have no linked chat yet: they see the change on their profile. */
export async function setPorterUpi(store: Store, porterId: string, userId: string | null, input: { upi: string; password: string }, now: Date = new Date()): Promise<string> {
  const porter = await store.getPorter(porterId);
  const user = userId ? await store.getUser(userId) : null;
  if (!porter || !user || user.porter_id !== porter.id) throw new GuardrailError("Only the porter's own login can change their UPI ID", "not_allowed");
  await checkPassword(user.id, user.password_hash, input.password);
  const upi = normalizeUpi(input.upi);
  if (!upi) throw new GuardrailError("Enter a UPI ID like name@bank", "invalid_item");
  const at = now.toISOString();
  await store.updatePorter(porter.id, { upi_id: upi, upi_updated_at: at });
  await store.addUpiChange({ id: uid("upi"), owner_kind: "porter", owner_id: porter.id, old_upi: porter.upi_id ?? null, new_upi: upi, user_id: user.id, at });
  await fillMissingPayee(store, "porter", porter.id, upi);
  return upi;
}

const PW_TRIES = 5;
const PW_WINDOW_MS = 15 * 60_000;

/** The account's password again. Wrong guesses count per account; after 5, wait 15 minutes. */
export async function checkAccountPassword(userId: string, hash: string, password: string): Promise<void> {
  return checkPassword(userId, hash, password);
}

async function checkPassword(userId: string, hash: string, password: string): Promise<void> {
  const key = `upi-password:${userId}`;
  if (isLimited(key, PW_TRIES, PW_WINDOW_MS)) throw new GuardrailError("Too many wrong passwords. Wait 15 minutes and try again.", "not_allowed");
  if (!(await verifyPassword(password, hash))) {
    recordHit(key);
    throw new GuardrailError("That password isn't right", "not_allowed");
  }
  clearHits(key);
}

/**
 * Payments created while the payee had no UPI ID get the first one they add, so the payer can
 * pay. One that already has an ID keeps it: an order keeps the ID it was made with.
 */
async function fillMissingPayee(store: Store, kind: "shop" | "porter", id: string, upi: string): Promise<void> {
  for (const p of await store.listPayments({ payee: { kind, id } })) {
    if (p.status === "pending" && !p.payee_upi) await store.updatePayment(p.id, { payee_upi: upi }, "pending");
  }
}

/** When a porter's UPI ID was changed in the last week (not the one given at sign-up), for a notice on their page. */
export function recentUpiChange(porter: Pick<Porter, "created_at" | "upi_updated_at">, now: Date = new Date()): string | null {
  const at = porter.upi_updated_at;
  if (!at || Date.parse(at) <= Date.parse(porter.created_at)) return null;
  return now.getTime() - Date.parse(at) < 7 * 86_400_000 ? at : null;
}
