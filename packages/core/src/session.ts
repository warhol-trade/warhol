import { SignJWT, jwtVerify } from "jose";
import { env } from "./env";

/** The signed-in session: a 30-day HS256 JWT in an httpOnly cookie. Each app reads/writes the cookie its own way. */
export const SESSION_COOKIE = "warhol_session";
/** Readable marker (no secret) so cached public pages can show "Open your wallet" in the browser. */
export const SIGNED_IN_COOKIE = "warhol_in";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

export type CookieOptions = { httpOnly: boolean; sameSite: "lax"; secure: boolean; path: "/"; maxAge: number };

export function sessionCookieOptions(httpOnly = true): CookieOptions {
  return { httpOnly, sameSite: "lax", secure: env.publicUrl.startsWith("https"), path: "/", maxAge: SESSION_MAX_AGE };
}

export async function signSession(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, typ: "session" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d").sign(env.sessionSecret);
}

/** The user id in a session token, or null when it is missing, expired or forged. */
export async function verifySession(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, env.sessionSecret);
    return payload.typ === "session" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Seconds since this session was signed in (its JWT's iat), or null when the token is not a valid session. */
export async function sessionAgeSec(token: string | null | undefined): Promise<number | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, env.sessionSecret);
    return payload.typ === "session" && typeof payload.iat === "number" ? Math.floor(Date.now() / 1000) - payload.iat : null;
  } catch {
    return null;
  }
}
