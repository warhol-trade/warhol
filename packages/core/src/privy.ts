import { importSPKI, jwtVerify } from "jose";

/** Privy sign-in (email, Google, Apple). Login methods come from the Privy dashboard, read live. */
const APP_ID = () => process.env.PRIVY_APP_ID || process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";
const SECRET = () => process.env.PRIVY_APP_SECRET || "";

export type PrivyLogin = { enabled: boolean; appId: string; email: boolean; google: boolean; apple: boolean; twitter: boolean };

let cfg: { at: number; v: { email: boolean; google: boolean; apple: boolean; twitter: boolean; fiat: boolean; key: string } } | null = null;

async function config() {
  if (cfg && Date.now() - cfg.at < 300_000) return cfg.v; // in-process cache (was Next fetch revalidate 300)
  const r = await fetch(`https://auth.privy.io/api/v1/apps/${APP_ID()}`, { signal: AbortSignal.timeout(12_000), headers: { "privy-app-id": APP_ID() }, cache: "no-store" });
  if (!r.ok) throw new Error(`Privy config ${r.status}`);
  const d = (await r.json()) as { email_auth?: boolean; google_oauth?: boolean; apple_oauth?: boolean; twitter_oauth?: boolean; fiat_on_ramp_enabled?: boolean; verification_key: string };
  cfg = { at: Date.now(), v: { email: Boolean(d.email_auth), google: Boolean(d.google_oauth), apple: Boolean(d.apple_oauth), twitter: Boolean(d.twitter_oauth), fiat: Boolean(d.fiat_on_ramp_enabled), key: d.verification_key } };
  return cfg.v;
}

export async function privyLogin(): Promise<PrivyLogin> {
  if (!APP_ID()) return { enabled: false, appId: "", email: false, google: false, apple: false, twitter: false };
  try {
    const c = await config();
    return { enabled: c.email || c.google || c.apple || c.twitter, appId: APP_ID(), email: c.email, google: c.google, apple: c.apple, twitter: c.twitter };
  } catch {
    return { enabled: false, appId: APP_ID(), email: false, google: false, apple: false, twitter: false };
  }
}

/** Verify a Privy access token; returns the Privy user id (did:privy:...). */
export async function verifyPrivyToken(token: string): Promise<string | null> {
  try {
    const c = await config();
    const key = await importSPKI(c.key, "ES256");
    const { payload } = await jwtVerify(token, key, { issuer: "privy.io", audience: APP_ID() });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Email (or provider handle) for display, read with the app secret. */
/** How the person signed in, for the dashboard: an email or @handle, a display name and a picture when the provider has one. */
export async function privyProfile(did: string): Promise<{ label: string | null; name: string | null; avatar: string | null }> {
  const none = { label: null, name: null, avatar: null };
  if (!SECRET()) return none;
  try {
    const r = await fetch(`https://auth.privy.io/api/v1/users/${encodeURIComponent(did)}`, { signal: AbortSignal.timeout(12_000),
      headers: { authorization: `Basic ${Buffer.from(`${APP_ID()}:${SECRET()}`).toString("base64")}`, "privy-app-id": APP_ID() },
      cache: "no-store",
    });
    if (!r.ok) return none;
    type A = { type: string; address?: string; email?: string; name?: string; username?: string; profile_picture_url?: string };
    const u = (await r.json()) as { linked_accounts?: A[] };
    let label: string | null = null, name: string | null = null, avatar: string | null = null;
    for (const a of u.linked_accounts ?? []) {
      if (a.type === "twitter_oauth") {
        if (a.username) label ??= `@${a.username}`;
        if (a.name) name ??= a.name;
        if (a.profile_picture_url) avatar ??= a.profile_picture_url.replace("_normal.", "_200x200.");
      }
      if ((a.type === "google_oauth" || a.type === "apple_oauth") && a.email) { label ??= a.email; if (a.name) name ??= a.name; }
      if (a.type === "email" && a.address) label ??= a.address;
    }
    return { label, name, avatar };
  } catch {
    return none;
  }
}

/** Whether Privy's card / Apple Pay onramp is switched on in the dashboard. */
export async function privyFiat(): Promise<boolean> {
  if (!APP_ID()) return false;
  try { return (await config()).fiat; } catch { return false; }
}
