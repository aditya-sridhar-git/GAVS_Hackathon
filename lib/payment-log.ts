import type { Store } from "./db/store";
import type { PaymentActor, PaymentStatus } from "./types";
import { uid } from "./util";

/** Appends one line to a payment's history. Every status change goes through here. */
export async function logPaymentEvent(
  store: Store,
  paymentId: string,
  from: PaymentStatus | null,
  to: PaymentStatus,
  actor: PaymentActor,
  at: string,
  extra: { utr?: string | null; note?: string | null } = {},
): Promise<void> {
  await store.addPaymentEvent({ id: uid("pev"), payment_id: paymentId, from_status: from, to_status: to, actor_kind: actor.kind, actor_id: actor.id, utr: extra.utr ?? null, note: extra.note ?? null, at });
}
