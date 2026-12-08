import { z } from "zod";
import { DUMMY_HASH, verifyPassword } from "@/lib/auth";
import { ensureSeeded, getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { clearHits, clientIp, isLimited, recordHit } from "@/lib/rate-limit";
import { setPorterSession, setSession } from "@/lib/session";

const Body = z.object({ username: z.string().trim().toLowerCase().max(64), password: z.string().max(200) });
const WINDOW_MS = 10 * 60_000;

export async function POST(req: Request) {
  try {
    const { username, password } = Body.parse(await req.json());
    // Only failed attempts count. The per-account limit is keyed by account + IP, so
    // someone else guessing at a username can't lock its owner out.
    const ip = clientIp(req);
    const ipKey = `login:${ip}`;
    const pairKey = `login-user:${username}:${ip}`;
    if (isLimited(ipKey, 20, WINDOW_MS) || isLimited(pairKey, 8, WINDOW_MS)) {
      return Response.json({ error: "Too many attempts. Wait a few minutes and try again." }, { status: 429 });
    }
    const store = getStore();
    await ensureSeeded(store);
    const user = await store.findUserByUsername(username);
    // Always run the hash so timing doesn't reveal whether the username exists.
    const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      recordHit(ipKey);
      recordHit(pairKey);
      return Response.json({ error: "Wrong username or password" }, { status: 401 });
    }
    clearHits(pairKey);
    if (user.porter_id) {
      await setPorterSession(user.porter_id, user.id);
      return Response.json({ ok: true, to: "/porter" });
    }
    if (!user.shop_id) return Response.json({ error: "Wrong username or password" }, { status: 401 });
    await setSession(user.shop_id, user.id);
    return Response.json({ ok: true, to: "/dashboard" });
  } catch (e) {
    return errorResponse(e);
  }
}
