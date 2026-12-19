import { avatarOf } from "./avatar";
/**
 * Warhol points: volume, API calls and referrals. Everything is computed from what already happened (done intents,
 * logged tool calls), so points cannot drift from the record and old activity counts too.
 *
 *  - Volume: 1 point per $1 of a completed trade (swaps, perps, bets, lending, orders, launches). Sends earn nothing;
 *    a swap between two dollar coins earns a tenth (cheap to loop). At most VOLUME_DAY_CAP points a day.
 *  - Calls: 0.1 point per successful Warhol tool call, at most CALLS_DAY_CAP a day.
 *  - Referrals: 20% of what each referred user earns, once they have traded $10.
 *  - Bonus: campaign grants (points_bonus).
 */
import { randomBytes } from "node:crypto";
import { sql } from "./db";

export const POINTS = {
  perUsd: 1, stableSwapFactor: 0.1, volumeDayCap: 5000,
  perCall: 0.1, callsDayCap: 20,
  referralShare: 0.2, referralMinUsd: 10,
} as const;
const EARNING_KINDS = ["swap", "perp_open", "perp_close", "bet", "bet_sell", "lend", "lend_withdraw", "limit", "dca", "combo", "launch"];
const STABLES = ["USDC", "USDT", "USDG", "CASH", "PYUSD", "USDS", "DAI"];

export type PointsRow = { userId: string; volume: number; calls: number; referral: number; bonus: number; total: number; volumeUsd: number };

/** Points of every user since `since` (null: all time). One query; the leaderboard and "my points" both use it. */
async function pointsSince(since: Date | null, onlyUser?: string): Promise<Map<string, PointsRow>> {
  const from = since ?? new Date(0);
  const rows = await sql()`
    with vol as (
      select user_id, date_trunc('day', created_at) d,
        sum(case when kind = 'swap' and upper(coalesce(quote->>'inSymbol','')) = any(${STABLES}) and upper(coalesce(quote->>'outSymbol','')) = any(${STABLES})
                 then usd * ${POINTS.stableSwapFactor}::numeric else usd end) v, sum(usd) raw
      from intents where status = 'done' and kind = any(${EARNING_KINDS}) and created_at >= ${from} group by 1, 2),
    volp as (select user_id, sum(least(v * ${POINTS.perUsd}::numeric, ${POINTS.volumeDayCap}::numeric)) p, sum(raw) usd from vol group by 1),
    callp as (select user_id, sum(p) p from (select user_id, least(count(*)::numeric * ${POINTS.perCall}::numeric, ${POINTS.callsDayCap}::numeric) p
      from tool_calls where ok and at >= ${from} group by user_id, date_trunc('day', at)) x group by 1),
    bon as (select user_id, sum(points) p from points_bonus where at >= ${from} group by 1),
    life as (select user_id, sum(usd) usd from intents where status = 'done' and kind = any(${EARNING_KINDS}) group by 1),
    own as (
      select u.id user_id, coalesce(volp.p, 0) volume, coalesce(callp.p, 0) calls, coalesce(bon.p, 0) bonus, coalesce(volp.usd, 0) volume_usd
      from users u left join volp on volp.user_id = u.id left join callp on callp.user_id = u.id left join bon on bon.user_id = u.id
      -- test accounts (the e2e scripts sign in as an OAuth client named "claude e2e") never rank
      where not exists (select 1 from agent_links al where al.user_id = u.id and al.client_name ilike '%e2e%')),
    refp as (
      select r.referrer_id user_id, sum((o.volume + o.calls) * ${POINTS.referralShare}::numeric) p
      from referrals r join own o on o.user_id = r.user_id join life l on l.user_id = r.user_id
      where l.usd >= ${POINTS.referralMinUsd} group by 1)
    select own.*, coalesce(refp.p, 0) referral from own left join refp on refp.user_id = own.user_id
    where (own.volume + own.calls + own.bonus + coalesce(refp.p, 0)) > 0 ${onlyUser ? sql()`and own.user_id = ${onlyUser}` : sql()``}`;
  const out = new Map<string, PointsRow>();
  for (const r of rows) {
    const v = Number(r.volume), c = Number(r.calls), rf = Number(r.referral), b = Number(r.bonus);
    out.set(r.user_id, { userId: r.user_id, volume: v, calls: c, referral: rf, bonus: b, total: v + c + rf + b, volumeUsd: Number(r.volume_usd) });
  }
  return out;
}

const weekStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d; };

export async function refCode(userId: string): Promise<string> {
  const f = await sql()`select code from ref_codes where user_id = ${userId}`;
  if (f[0]) return f[0].code;
  for (let i = 0; i < 5; i++) {
    const code = randomBytes(5).toString("base64url").replace(/[-_]/g, "").slice(0, 6).toLowerCase();
    const r = await sql()`insert into ref_codes (user_id, code) values (${userId}, ${code}) on conflict do nothing returning code`;
    if (r[0]) return r[0].code;
    const again = await sql()`select code from ref_codes where user_id = ${userId}`;
    if (again[0]) return again[0].code;
  }
  throw new Error("Could not make a referral code");
}

/** Records who referred a new user. Only for accounts made in the last hour, never yourself, never twice. */
export async function claimReferral(userId: string, code: string | null | undefined) {
  const c = (code ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
  if (!c) return;
  await sql()`insert into referrals (user_id, referrer_id, code)
    select ${userId}, rc.user_id, rc.code from ref_codes rc join users u on u.id = ${userId}
    where rc.code = ${c} and rc.user_id <> ${userId} and u.created_at > now() - interval '1 hour'
    on conflict (user_id) do nothing`.catch(() => {});
}

// public: a picked name, an @handle, or a short address. Never the sign-in email.
const nameOf = (r: Record<string, unknown>) => (r.display_name as string) || (String(r.label ?? "").startsWith("@") ? (r.label as string) : "") || (r.address ? `${String(r.address).slice(0, 4)}…${String(r.address).slice(-4)}` : "Trader");

// Everyone's points take one full pass over intents and tool_calls (~100 ms, seconds when busy). The leaderboard and
// every "my points" call share one answer per period for 30 s, and concurrent callers share the same pending query.
const MEMO_MS = 30_000;
const memo = new Map<string, { at: number; p: Promise<Map<string, PointsRow>> }>();
function pointsCached(since: Date | null): Promise<Map<string, PointsRow>> {
  const key = since ? since.toISOString() : "all", hit = memo.get(key);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.p;
  for (const [k, v] of memo) if (Date.now() - v.at >= MEMO_MS) memo.delete(k);
  const p = pointsSince(since);
  memo.set(key, { at: Date.now(), p });
  p.catch(() => memo.delete(key));
  return p;
}

export async function leaderboard(period: "week" | "all" = "week", limit = 50) {
  const pts = await pointsCached(period === "week" ? weekStart() : null);
  const top = [...pts.values()].sort((a, b) => b.total - a.total).slice(0, limit);
  const ids = top.map((t) => t.userId);
  const info = ids.length ? await sql()`select u.id, u.display_name, u.label, u.avatar_url, w.address from users u left join wallets w on w.user_id = u.id where u.id = any(${ids})` : [];
  const by = new Map(info.map((r) => [r.id as string, r]));
  return top.map((t, i) => ({ rank: i + 1, userId: t.userId, name: nameOf(by.get(t.userId) ?? {}), avatar: avatarOf(t.userId, (by.get(t.userId)?.avatar_url as string) ?? null), points: Math.round(t.total), volumeUsd: Math.round(t.volumeUsd) }));
}

export async function myPoints(userId: string) {
  const [all, week, code, refs] = await Promise.all([
    pointsCached(null), pointsCached(weekStart()), refCode(userId),
    sql()`select count(*)::int n, count(*) filter (where l.usd >= ${POINTS.referralMinUsd})::int active from referrals r
      left join (select user_id, sum(usd) usd from intents where status = 'done' and kind = any(${EARNING_KINDS}) group by 1) l on l.user_id = r.user_id
      where r.referrer_id = ${userId}`,
  ]);
  const a = all.get(userId), w = week.get(userId);
  // rank among this week's players, the same order as the leaderboard
  const order = [...week.values()].sort((x, y) => y.total - x.total);
  const at = order.findIndex((r) => r.userId === userId);
  return {
    total: Math.round(a?.total ?? 0), week: Math.round(w?.total ?? 0), weekRank: at >= 0 ? at + 1 : null, players: order.length,
    split: { volume: Math.round(a?.volume ?? 0), calls: Math.round((a?.calls ?? 0) * 10) / 10, referral: Math.round(a?.referral ?? 0), bonus: Math.round(a?.bonus ?? 0) },
    referral: { code, invited: refs[0]?.n ?? 0, active: refs[0]?.active ?? 0 },
    rules: POINTS, weekStarts: weekStart().toISOString(),
  };
}
