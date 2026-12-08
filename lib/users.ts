import "server-only";
import { sql } from "./db";
import { id, open, seal } from "./crypto";
import { newKeypairBytes, signerFromBytes } from "./solana";
import { getAddressDecoder } from "@solana/kit";

export type AppKey = "phoenix" | "jupiter" | "staking" | "pump" | "kamino" | "predict";
/** worldGuard: no World bet within 2 minutes of the close or outside 3–97¢. On unless the user turns it off. */
export type Limits = { perActionUsd: number; perDayUsd: number; maxLeverage: number; paused: boolean; worldGuard: boolean; apps: Record<AppKey, boolean> };
export const APP_KEYS: AppKey[] = ["phoenix", "jupiter", "staking", "pump", "kamino", "predict"];
export type Account = { userId: string; loginKind: string; loginId: string; label: string | null; name: string | null; avatarUrl: string | null; wallet: string; limits: Limits; phoenixRegistered: boolean };

/** Find the user for a login, or create them with a fresh Warhol wallet and default limits. */
export async function upsertUser(loginKind: "solana" | "privy", loginId: string): Promise<string> {
  const q = sql();
  const found = await q`select id from users where login_kind = ${loginKind} and login_id = ${loginId}`;
  if (found[0]) return found[0].id as string;

  const userId = id("usr");
  const kp = newKeypairBytes();
  const addr = getAddressDecoder().decode(kp.publicKey);
  await q.transaction([
    q`insert into users (id, login_kind, login_id) values (${userId}, ${loginKind}, ${loginId}) on conflict do nothing`,
    q`insert into wallets (user_id, address, secret_enc) values (${userId}, ${addr}, ${seal(kp.bytes)})`,
    q`insert into limits (user_id) values (${userId})`,
  ]);
  kp.bytes.fill(0);
  return userId;
}

export async function getAccount(userId: string): Promise<Account | null> {
  const rows = await sql()`
    select u.id, u.login_kind, u.login_id, u.label, u.display_name, u.avatar_url, w.address, w.phoenix_registered,
           l.per_action_usd, l.per_day_usd, l.max_leverage, l.paused, l.apps
    from users u join wallets w on w.user_id = u.id join limits l on l.user_id = u.id
    where u.id = ${userId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    userId: r.id,
    loginKind: r.login_kind,
    loginId: r.login_id,
    label: r.label ?? null,
    name: r.display_name ?? null,
    avatarUrl: r.avatar_url ?? null,
    wallet: r.address,
    phoenixRegistered: r.phoenix_registered,
    limits: {
      perActionUsd: Number(r.per_action_usd),
      perDayUsd: Number(r.per_day_usd),
      maxLeverage: Number(r.max_leverage),
      paused: r.paused,
      worldGuard: (r.apps ?? {}).worldGuard !== false,
      apps: Object.fromEntries(APP_KEYS.map((k) => [k, (r.apps ?? {})[k] !== false])) as Record<AppKey, boolean>,
    },
  };
}

/** The signer for a user's Warhol wallet. Only the intent executor calls this. */
export async function loadSigner(userId: string) {
  const rows = await sql()`select secret_enc from wallets where user_id = ${userId}`;
  if (!rows[0]) throw new Error("No wallet");
  const bytes = open(rows[0].secret_enc);
  try {
    return await signerFromBytes(bytes);
  } finally {
    bytes.fill(0);
  }
}

/** Raw 64-byte key for SDKs that sign with web3.js (pump.fun). The caller zeroes it after use. */
export async function loadSecret(userId: string): Promise<Uint8Array> {
  const rows = await sql()`select secret_enc from wallets where user_id = ${userId}`;
  if (!rows[0]) throw new Error("No wallet");
  return open(rows[0].secret_enc);
}

export async function setLimits(userId: string, l: Partial<Limits>) {
  const cur = (await getAccount(userId))!.limits;
  const n = { ...cur, ...l };
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  n.perActionUsd = clamp(n.perActionUsd, 1, 10_000);
  n.perDayUsd = clamp(Math.max(n.perDayUsd, n.perActionUsd), 1, 50_000);
  n.maxLeverage = clamp(n.maxLeverage, 1, 20);
  await sql()`update limits set per_action_usd = ${n.perActionUsd}, per_day_usd = ${n.perDayUsd},
    max_leverage = ${n.maxLeverage}, paused = ${n.paused}, apps = apps || ${JSON.stringify({ worldGuard: n.worldGuard })}::jsonb, updated_at = now() where user_id = ${userId}`;
  return n;
}

export async function savedAddresses(userId: string) {
  const rows = await sql()`select id, label, address from saved_addresses where user_id = ${userId} order by created_at`;
  return rows.map((r) => ({ id: r.id as string, label: r.label as string, address: r.address as string }));
}

export async function spentToday(userId: string): Promise<number> {
  const rows = await sql()`select coalesce(sum(usd), 0) as s from intents
    where user_id = ${userId} and kind <> 'convert' and status in ('signed', 'filling', 'done') and created_at > now() - interval '24 hours'`;
  return Number(rows[0].s);
}

export async function setProfile(userId: string, p: { label: string | null; name: string | null; avatar: string | null }) {
  await sql()`update users set label = coalesce(${p.label?.slice(0, 120) ?? null}, label), display_name = coalesce(${p.name?.slice(0, 80) ?? null}, display_name),
    avatar_url = coalesce(${p.avatar && /^https:\/\//.test(p.avatar) ? p.avatar.slice(0, 500) : null}, avatar_url) where id = ${userId}`;
}

export async function setLabel(userId: string, label: string) {
  await sql()`update users set label = ${label.slice(0, 120)} where id = ${userId}`;
}

export async function setApp(userId: string, key: AppKey, on: boolean) {
  await sql()`update limits set apps = apps || ${JSON.stringify({ [key]: on })}::jsonb, updated_at = now() where user_id = ${userId}`;
}
