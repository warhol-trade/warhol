import { SESSION_COOKIE, SIGNED_IN_COOKIE, sessionAgeSec, sessionCookieOptions, signSession, verifySession } from "@warhol/core/session";
import { cookies } from "./context";

export async function setSession(userId: string) {
  cookies.set(SESSION_COOKIE, await signSession(userId), sessionCookieOptions());
  cookies.set(SIGNED_IN_COOKIE, crypto.randomUUID(), sessionCookieOptions(false));
}

export function ensureSessionMarker() {
  const marker = cookies.get(SIGNED_IN_COOKIE);
  if (!marker || marker === "1") cookies.set(SIGNED_IN_COOKIE, crypto.randomUUID(), sessionCookieOptions(false));
}

export function clearSession() {
  cookies.delete(SESSION_COOKIE);
  cookies.delete(SIGNED_IN_COOKIE);
}

export async function sessionUserId(): Promise<string | null> {
  return verifySession(cookies.get(SESSION_COOKIE));
}

export async function requireUser(): Promise<string | Response> {
  const id = await sessionUserId();
  return id ?? Response.json({ error: "Sign in again." }, { status: 401 });
}

/** Seconds since the current session signed in (null when signed out). */
export async function sessionAge(): Promise<number | null> {
  return sessionAgeSec(cookies.get(SESSION_COOKIE));
}
