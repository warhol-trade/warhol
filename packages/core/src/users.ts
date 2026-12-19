import { sql } from "./db";
import { id } from "./crypto";
import { backend, walletSigner, type SignScope, type WalletSigner } from "./signer";
import type { Address } from "@solana/kit";

export type AppKey = "phoenix" | "jupiter" | "staking" | "pump" | "kamino" | "predict";
/** worldGuard: no World bet within 2 minutes of the close or outside 3–97¢. On unless the user turns it off. */
export type Autopilot = { on: boolean; perTradeUsd: number; perDayUsd: number };
export type Limits = { perActionUsd: number; perDayUsd: number; maxLeverage: number; paused: boolean; worldGuard: boolean; autopilot: Autopilot; apps: Record<AppKey, boolean> };
export const APP_KEYS: AppKey[] = ["phoenix", "jupiter", "staking", "pump", "kamino", "predict"];
export type Account = { userId: string; loginKind: string; loginId: string; label: string | null; name: string | null; avatarUrl: string | null; wallet: string; evmAddress: string | null; limits: Limits; phoenixRegistered: boolean };

/** Find the user for a login, or create them with a fresh Warhol wallet and default limits. */
export async function upsertUser(loginKind: "solana" | "evm" | "privy", loginId: string): Promise<string> {
  const q = sql();
  const found = await q`select u.id, w.address from users u left join wallets w on w.user_id = u.id where u.login_kind = ${loginKind} and u.login_id = ${loginId}`;
  if (found[0]) {
    // a sign-up that stopped before its wallet was made gets the wallet now
    if (!found[0].address) await backend().createWallet(found[0].id as string);
    return found[0].id as string;
  }

  const userId = id("usr");
  await q.begin((tx) => [
    tx`insert into users (id, login_kind, login_id) values (${userId}, ${loginKind}, ${loginId}) on conflict do nothing`,
    tx`insert into limits (user_id) values (${userId}) on conflict do nothing`,
  ]);
  // the wallet keys are made and sealed by the signer, never here
  await backend().createWallet(userId);
  await backend().createEvmWallet(userId).catch(() => null); // made later by ensureEvmAddress if the signer is busy
  return userId;
}

export async function getAccount(userId: string): Promise<Account | null> {
  const rows = await sql()`
    select u.id, u.login_kind, u.login_id, u.label, u.display_name, u.avatar_url, w.address, w.evm_address, w.phoenix_registered,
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
    evmAddress: r.evm_address ?? null,
    phoenixRegistered: r.phoenix_registered,
    limits: {
      perActionUsd: Number(r.per_action_usd),
      perDayUsd: Number(r.per_day_usd),
      maxLeverage: Number(r.max_leverage),
      paused: r.paused,
      worldGuard: (r.apps ?? {}).worldGuard !== false,
      autopilot: readAutopilot((r.apps ?? {}).autopilot),
      apps: Object.fromEntries(APP_KEYS.map((k) => [k, (r.apps ?? {})[k] !== false])) as Record<AppKey, boolean>,
    },
  };
}

/**
 * The signer for a user's Warhol wallet. It holds no key: each signature is asked of the signer backend
 * with this scope ({ intentId } while that intent executes, or { read: true } for sign-in messages).
 */
export async function loadSigner(userId: string, scope: SignScope): Promise<WalletSigner> {
  const addr = await backend().addressOf({ userId });
  if (!addr) throw new Error("No wallet");
  return walletSigner(addr as Address, { userId }, scope);
}

/** The user's EVM address (one for every EVM chain); made by the signer the first time it is needed. */
export async function ensureEvmAddress(userId: string, known?: string | null): Promise<string | null> {
  if (known) return known;
  const has = await backend().evmAddressOf({ userId }).catch(() => null);
  if (has) return has;
  return backend().createEvmWallet(userId).catch(() => null);
}

function readAutopilot(v: unknown): Autopilot {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
  return { on: o.on === true, perTradeUsd: num(o.perTradeUsd, 5), perDayUsd: num(o.perDayUsd, 25) };
}

export async function setLimits(userId: string, l: Partial<Limits>) {
  const cur = (await getAccount(userId))!.limits;
  const n = { ...cur, ...l };
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // the user sets these; the ceilings only stop typos, and the market's own leverage cap still applies on every card
  n.perActionUsd = Math.round(clamp(n.perActionUsd, 1, 10_000_000) * 100) / 100;
  n.perDayUsd = Math.round(clamp(Math.max(n.perDayUsd, n.perActionUsd), 1, 100_000_000) * 100) / 100;
  n.maxLeverage = Math.round(clamp(n.maxLeverage, 1, 100));
  // autopilot caps are whatever the user sets. A cap above the card limits raises those limits to match (autopilot can
  // never spend more than a held card could), and lowering the card limits brings autopilot down with them.
  const ap = { ...cur.autopilot, ...(l.autopilot ?? {}) };
  ap.perTradeUsd = Math.round(clamp(ap.perTradeUsd, 1, 10_000_000) * 100) / 100;
  ap.perDayUsd = Math.round(clamp(Math.max(ap.perDayUsd, ap.perTradeUsd), 1, 100_000_000) * 100) / 100;
  if (l.autopilot) {
    n.perActionUsd = Math.max(n.perActionUsd, ap.perTradeUsd);
    n.perDayUsd = Math.max(n.perDayUsd, ap.perDayUsd, n.perActionUsd);
  } else {
    ap.perTradeUsd = Math.min(ap.perTradeUsd, n.perActionUsd);
    ap.perDayUsd = Math.min(ap.perDayUsd, n.perDayUsd);
  }
  n.autopilot = { on: ap.on === true, perTradeUsd: ap.perTradeUsd, perDayUsd: ap.perDayUsd };
  await sql()`update limits set per_action_usd = ${n.perActionUsd}, per_day_usd = ${n.perDayUsd},
    max_leverage = ${n.maxLeverage}, paused = ${n.paused}, apps = apps || ${JSON.stringify({ worldGuard: n.worldGuard, autopilot: n.autopilot })}::jsonb, updated_at = now() where user_id = ${userId}`;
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
  await sql()`update users set label = coalesce(${p.label?.slice(0, 120) ?? null}, label), display_name = coalesce(display_name, ${p.name?.slice(0, 80) ?? null}),
    avatar_url = coalesce(${p.avatar && /^https:\/\//.test(p.avatar) ? p.avatar.slice(0, 500) : null}, avatar_url) where id = ${userId}`;
}

/** A name the person picked shows on the leaderboard and their cards. Empty clears it. Returns the saved name or an error. */
export function cleanName(raw: unknown): { name: string | null } | { error: string } {
  if (typeof raw !== "string") return { error: "Type a name." };
  const n = raw.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim();
  if (!n) return { name: null };
  if ([...n].length < 2) return { error: "Use at least 2 characters." };
  if ([...n].length > 24) return { error: "Use 24 characters or fewer." };
  if (/[^@\s]+@[^@\s]+\.[a-z]{2,}/i.test(n)) return { error: "Don't use an email as your name: the leaderboard is public." };
  if (/https?:|www\.|\.(com|xyz|io|net|org|trade|fun)\b/i.test(n)) return { error: "Links can't be names." };
  return { name: n };
}

export async function setName(userId: string, name: string | null) {
  await sql()`update users set display_name = ${name} where id = ${userId}`;
}

export async function setLabel(userId: string, label: string) {
  await sql()`update users set label = ${label.slice(0, 120)} where id = ${userId}`;
}

export async function setApp(userId: string, key: AppKey, on: boolean) {
  await sql()`update limits set apps = apps || ${JSON.stringify({ [key]: on })}::jsonb, updated_at = now() where user_id = ${userId}`;
}
