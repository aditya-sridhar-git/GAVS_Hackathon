// Shared by orders and the neighbour market: anything that commits a shop's money
// goes through here, so two commitments can't both pass the budget check at once.

/**
 * Runs order changes for one shop one at a time (per server instance), so a web tap and a
 * WhatsApp "YES" can't both pass the budget check before either is saved. Approval also
 * re-checks the budget after saving, which covers requests on different instances.
 */
const g = globalThis as unknown as { __dukaanShopLocks?: Map<string, Promise<unknown>> };
export function withShopLock<T>(shopId: string, fn: () => Promise<T>): Promise<T> {
  const locks = (g.__dukaanShopLocks ??= new Map());
  const prev = locks.get(shopId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  locks.set(shopId, tail);
  void tail.then(() => {
    if (locks.get(shopId) === tail) locks.delete(shopId);
  });
  return run;
}


/** One at a time for changes to one order (cancel, booking, payment). Take it after any shop lock, never before. */
export const withDealLock = <T>(dealId: string, fn: () => Promise<T>): Promise<T> => withShopLock(`deal:${dealId}`, fn);
