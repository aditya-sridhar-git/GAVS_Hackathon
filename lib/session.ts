import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SESSION_TTL_DAYS, signSession, verifySession } from "./auth";
import { ensureSeeded, getStore } from "./db";
import type { PaymentActor, Porter, Shop } from "./types";

// Who is looking at which shop. A signed cookie carries { shop, user }, or for a porter
// { k: "porter", porter, user }. Demo shops can be opened by anyone; a real shop needs its
// owner's login, and a porter session never opens a shop (or the other way round).

export const SESSION_COOKIE = "dukaan_session";

const COOKIE_OPTS = () => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_TTL_DAYS * 86400 });

export async function setSession(shopId: string, userId: string | null): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, signSession({ s: shopId, u: userId }), COOKIE_OPTS());
}

export async function setPorterSession(porterId: string, userId: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, signSession({ s: "", k: "porter", p: porterId, u: userId }), COOKIE_OPTS());
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * The session's shop. Wrapped in React's cache so the shop layout and the page it renders
 * share one lookup per request instead of each querying the database (route handlers aren't
 * rendered by React, so there it simply runs each time).
 */
export const currentShop = cache(async (): Promise<Shop | null> => {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session || session.k === "porter") return null;
  const store = getStore();
  await ensureSeeded(store);
  const shop = await store.getShop(session.s);
  if (!shop) return null;
  if (shop.is_demo) return shop;
  // Real shop: the session must belong to this shop's owner account.
  if (!session.u) return null;
  const user = await store.getUser(session.u);
  return user && user.shop_id === shop.id ? shop : null;
});

/** The logged-in porter: the session's login must be that porter's own. */
export async function currentPorter(): Promise<Porter | null> {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (session?.k !== "porter" || !session.p || !session.u) return null;
  const store = getStore();
  const [porter, user] = await Promise.all([store.getPorter(session.p), store.getUser(session.u)]);
  return porter && user && user.porter_id === porter.id ? porter : null;
}

export async function requirePorter(): Promise<Porter> {
  const porter = await currentPorter();
  if (!porter) redirect("/login");
  return porter;
}

/** For porter route handlers: the porter or a 401 response. */
export async function porterOr401(): Promise<{ porter: Porter } | { error: Response }> {
  const porter = await currentPorter();
  if (!porter) return { error: Response.json({ error: "Please log in" }, { status: 401 }) };
  return { porter };
}

/** The logged-in account's username (null for demo shops). */
export async function currentUsername(): Promise<string | null> {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session?.u) return null;
  return (await getStore().getUser(session.u))?.username ?? null;
}

export async function requireShop(): Promise<Shop> {
  const shop = await currentShop();
  if (!shop) redirect("/login");
  return shop;
}

/** The logged-in account's id (null for demo shops and when logged out). */
export async function currentUserId(): Promise<string | null> {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value)?.u ?? null;
}

/** For payment routes: who is asking, as a payment party, or a 401 response. */
export async function actorOr401(): Promise<{ actor: PaymentActor } | { error: Response }> {
  const shop = await currentShop();
  if (shop) return { actor: { kind: "shop", id: shop.id } };
  const porter = await currentPorter();
  if (porter) return { actor: { kind: "porter", id: porter.id } };
  return { error: Response.json({ error: "Please log in" }, { status: 401 }) };
}

/** For route handlers: returns the shop or a 401 response. */
export async function shopOr401(): Promise<{ shop: Shop } | { error: Response }> {
  const shop = await currentShop();
  if (!shop) return { error: Response.json({ error: "Please log in" }, { status: 401 }) };
  return { shop };
}
