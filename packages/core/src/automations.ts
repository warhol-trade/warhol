import { sql } from "./db";
import { id } from "./crypto";
import { getAccount } from "./users";
import { findMarket, phoenixAccount } from "./phoenix";
import { resolveToken } from "./jupiter";
import { prepareEvmSwap } from "./relay-swap";
import { prices as cgPrices } from "./coingecko";
import {
  confirmIntent, insertIntent, fmtUsd, preparePerpClose, preparePerpOpen, prepareLend, prepareLaunch, prepareBet,
  type Check, type IntentView, type LaunchParams,
} from "./intents";

/**
 * Token buys on a schedule use Jupiter's own DCA (prepare_dca); this engine covers what Jupiter can't:
 * Phoenix perps, Kamino lending, pump.fun launches and prediction bets, on a schedule, at a time, or on a trigger
 * (price level, % move, trailing stop, position PnL).
 *
 * Automations: the user approves a strategy once on a card ("long SOL 10x with $10 every day, 30 times"),
 * then Warhol runs each round by itself. Every round is a normal intent that goes through the same limits,
 * price guard and balance checks as a hand-confirmed one; only the hold-to-confirm step is replaced by the
 * standing approval. Three skipped rounds in a row pause the automation.
 */

export type AutoAction =
  | { kind: "perp_open"; symbol: string; side: "long" | "short"; marginUsd: number; leverage: number; takeProfit?: number | null; stopLoss?: number | null }
  | { kind: "perp_close"; symbol: string }
  | { kind: "lend"; symbol: string; amount: number }
  | ({ kind: "launch" } & LaunchParams)
  | { kind: "bet"; marketId: string; side: "yes" | "no"; usd: number; title?: string }
  /** a token swap on an EVM chain (PancakeSwap or Relay): spend `usd` of `from` on `to`, e.g. buy CAKE with USDT on BNB Chain */
  | { kind: "swap"; chain: string; from: string; to: string; usd: number; toSymbol?: string; chainName?: string };
/**
 * price: coin crosses a level. move: coin moves pct% (signed) from where it was at setup. trailing: coin gives back
 * pct% from its best price since setup (high for a long, low for a short). pnl: the open position's PnL % crosses pct.
 * A trigger stored without `type` is a price trigger (rows from before triggers had types).
 */
export type AutoTrigger =
  | { type?: "price"; coin: string; op: "above" | "below"; price: number; cg?: string }
  | { type: "move"; coin: string; pct: number; base: number; cg?: string }
  | { type: "trailing"; coin: string; pct: number; side: "long" | "short"; best: number; cg?: string }
  | { type: "pnl"; coin: string; op: "above" | "below"; pct: number };
export type AutoParams = { action: AutoAction; everySec: number | null; times: number; when: AutoTrigger | null; startNow: boolean; startAt?: string | null };

export const AUTO_AGENT = "Warhol automation";
const MAX_FAILS = 3;
/** How often a price trigger is checked; the server timer ticks every minute. */
const POLL_SEC = 50;

export const everyLabel = (s: number | null) =>
  s == null ? "" : s % 604800 === 0 ? (s === 604800 ? "week" : `${s / 604800} weeks`) : s % 86400 === 0 ? (s === 86400 ? "day" : `${s / 86400} days`)
    : s % 3600 === 0 ? (s === 3600 ? "hour" : `${s / 3600} hours`) : `${Math.round(s / 60)} minutes`;

export function actionLabel(a: AutoAction): string {
  if (a.kind === "perp_open") return `${a.side === "long" ? "Long" : "Short"} ${a.symbol.toUpperCase()} ${a.leverage}x with ${fmtUsd(a.marginUsd)}`;
  if (a.kind === "perp_close") return `Close the ${a.symbol.toUpperCase()} position`;
  if (a.kind === "launch") return `Launch ${a.name} ($${a.symbol.toUpperCase()}) on pump.fun${a.devBuySol > 0 ? ` with a ${a.devBuySol} SOL first buy` : ""}`;
  if (a.kind === "swap") return `Buy ${fmtUsd(a.usd)} of ${a.toSymbol ?? a.to} with ${a.from.length > 12 ? "a token" : a.from.toUpperCase()} on ${a.chainName ?? a.chain}`;
  if (a.kind === "bet") return `Bet ${fmtUsd(a.usd)} on ${a.side.toUpperCase()}${a.title ? ` for "${a.title}"` : ""}`;
  return `Lend ${a.amount} ${a.symbol} on Kamino`;
}

function prepareFor(userId: string, a: AutoAction, agent: string) {
  // paying with a dollar coin: spend that many coins (a chain may have no USD price for its USDC, like Robinhood Chain)
  if (a.kind === "swap") return prepareEvmSwap(userId, { from: a.from, to: a.to, amount: a.usd, amountIn: /^(USDC|USDT|USD1|USDC\.E)$/i.test(a.from) ? "token" : "usd", chain: a.chain }, agent);
  if (a.kind === "perp_open") return preparePerpOpen(userId, { symbol: a.symbol, side: a.side, marginUsd: a.marginUsd, leverage: a.leverage, takeProfit: a.takeProfit ?? null, stopLoss: a.stopLoss ?? null }, agent);
  if (a.kind === "perp_close") return preparePerpClose(userId, { symbol: a.symbol }, agent);
  if (a.kind === "launch") { const { kind: _k, ...lp } = a; return prepareLaunch(userId, lp, agent); }
  if (a.kind === "bet") return prepareBet(userId, { marketId: a.marketId, side: a.side, usd: a.usd }, agent);
  return prepareLend(userId, { symbol: a.symbol, amount: a.amount }, agent);
}

/** Phoenix mark when Phoenix lists it, else Jupiter's price. */
export async function priceOf(coin: string, cg?: string): Promise<{ price: number; source: string } | null> {
  // a coin pinned to its CoinGecko id (EVM tokens): that price only, never a same-named token elsewhere
  if (cg) { const p = await cgPrices([cg]).then((x) => x.prices[cg]?.usd ?? null).catch(() => null); return p != null ? { price: p, source: "CoinGecko" } : null; }
  const m = await findMarket(coin).catch(() => null);
  if (m?.markPrice != null) return { price: m.markPrice, source: "Phoenix mark price" };
  const t = await resolveToken(coin).catch(() => null);
  return t?.priceUsd != null ? { price: t.priceUsd, source: "Jupiter price" } : null;
}

const C = (s: string) => s.toUpperCase();
export function triggerLabel(t: AutoTrigger | null): string {
  if (!t) return "";
  if (t.type === "move") return `${C(t.coin)} ${t.pct < 0 ? "drops" : "rises"} ${Math.abs(t.pct)}% from ${fmtUsd(t.base)}`;
  if (t.type === "trailing") return `${C(t.coin)} gives back ${t.pct}% from its ${t.side === "long" ? "high" : "low"} (trailing, best so far ${fmtUsd(t.best)})`;
  if (t.type === "pnl") return `the ${C(t.coin)} position's PnL goes ${t.op} ${t.pct > 0 ? "+" : ""}${t.pct}%`;
  return `${C(t.coin)} goes ${t.op} ${fmtUsd(t.price)}`;
}

/** Is the trigger met now? Also returns the trigger to store (trailing stops move their best price). */
async function evaluate(t: AutoTrigger, wallet: string): Promise<{ hit: boolean; note: string; next: AutoTrigger; price: number | null }> {
  if (t.type === "pnl") {
    const pos = (await phoenixAccount(wallet).catch(() => null))?.positions.find((x) => x.symbol.toUpperCase() === C(t.coin));
    if (!pos || pos.pnlPct == null) return { hit: false, note: `No ${C(t.coin)} position open`, next: t, price: null };
    const hit = t.op === "above" ? pos.pnlPct >= t.pct : pos.pnlPct <= t.pct;
    return { hit, note: `${C(t.coin)} position PnL is ${pos.pnlPct.toFixed(1)}%, waiting for ${t.op} ${t.pct}%`, next: t, price: pos.markPrice };
  }
  const px = await priceOf(t.coin, t.cg).catch(() => null);
  if (!px) return { hit: false, note: `No price for ${t.coin}`, next: t, price: null };
  const now = px.price;
  if (t.type === "move") {
    const level = t.base * (1 + t.pct / 100);
    return { hit: t.pct < 0 ? now <= level : now >= level, note: `${C(t.coin)} is ${fmtUsd(now)}, waiting for ${fmtUsd(level)}`, next: t, price: now };
  }
  if (t.type === "trailing") {
    const best = t.side === "long" ? Math.max(t.best, now) : Math.min(t.best, now);
    const level = t.side === "long" ? best * (1 - t.pct / 100) : best * (1 + t.pct / 100);
    const hit = t.side === "long" ? now <= level : now >= level;
    return { hit, note: `${C(t.coin)} is ${fmtUsd(now)}, best ${fmtUsd(best)}, fires at ${fmtUsd(level)}`, next: { ...t, best }, price: now };
  }
  const hit = t.op === "below" ? now <= t.price : now >= t.price;
  return { hit, note: `${C(t.coin)} is ${fmtUsd(now)}, waiting for ${t.op} ${fmtUsd(t.price)}`, next: t, price: now };
}

/** The card the user confirms once. Runs one dry preview of the action to check market, leverage, limits. */
export async function prepareAutomation(userId: string, p: AutoParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  if (p.everySec == null && !p.when && !p.startAt) throw new Error("Say how often (every hour, day or week), when (a trigger) or a start time.");
  if (p.everySec != null && p.everySec < 900) throw new Error("The shortest gap between rounds is 15 minutes.");
  if (!(p.times >= 1 && p.times <= 365)) throw new Error("Pick between 1 and 365 rounds.");
  if (p.action.kind === "launch" && p.times !== 1) throw new Error("A launch runs once: each coin can only be launched one time.");
  if (p.action.kind === "launch" && p.everySec) throw new Error("A launch runs once; give a start time or a trigger instead of a schedule.");
  const startAt = p.startAt ? new Date(p.startAt) : null;
  if (startAt && (isNaN(+startAt) || +startAt < Date.now() - 60_000 || +startAt > Date.now() + 90 * 86400_000)) throw new Error("The start time must be within the next 90 days (ISO time, e.g. 2026-12-08T21:00:00Z).");

  // dry run: what one round looks like right now; the preview intent is thrown away
  const pre = await prepareFor(userId, p.action, agent ?? AUTO_AGENT);
  await sql()`delete from intents where id = ${pre.intent.id} and user_id = ${userId}`;
  const usd = p.action.kind === "perp_close" ? 0 : pre.intent.usd;
  const checks: Check[] = (pre.intent.checks ?? []).map((c) =>
    c.ok ? c
    : c.funding || (p.action.kind === "swap" && c.name === "Balance") ? { name: c.name, ok: true, detail: `${c.detail}. The buy waits for money: add it to that chain before the price hits` }
    // a stop can be set before the position exists (next to a DCA): it watches and closes whatever is open then
    : p.action.kind === "perp_close" && c.name === "Position" ? { name: c.name, ok: true, detail: `${c.detail} yet. When it triggers, it closes whatever ${p.action.symbol.toUpperCase()} position is open` }
    : c);
  const perDayRounds = p.everySec ? Math.max(1, Math.round(86400 / p.everySec)) : 1;
  if (p.everySec && usd > 0) {
    const pace = usd * Math.min(perDayRounds, p.times);
    checks.push({ name: "Daily pace", ok: pace <= acct.limits.perDayUsd, detail: `${fmtUsd(pace)} a day of your ${fmtUsd(acct.limits.perDayUsd)} daily limit` });
  }
  let trigger: { now: number | null; source: string | null } = { now: null, source: null };
  if (p.when && p.when.type !== "pnl") {
    const px = await priceOf(p.when.coin, p.when.cg);
    if (!px) throw new Error(`No live price for ${p.when.coin}.`);
    trigger = { now: px.price, source: px.source };
    // relative triggers start from today's price
    if (p.when.type === "move") p.when = { ...p.when, base: px.price };
    if (p.when.type === "trailing") p.when = { ...p.when, best: px.price };
    checks.push({ name: "Trigger", ok: true, detail: `${C(p.when.coin)} is ${fmtUsd(px.price)} now (${px.source}); runs when ${triggerLabel(p.when)}` });
  } else if (p.when) {
    checks.push({ name: "Trigger", ok: true, detail: `Runs when ${triggerLabel(p.when)}; checked every minute` });
  }
  const pq = (pre.intent.quote ?? {}) as Record<string, unknown>;
  // name the market in the label, so "Bet $5 on YES" says what it's a bet on
  // keep the stored copy of a launch image, so the round at launch time doesn't depend on the original link
  if (p.action.kind === "launch" && typeof pq.image === "string") p.action = { ...p.action, imageUrl: pq.image, imageSvg: undefined };
  if (p.action.kind === "swap") p.action = { ...p.action, toSymbol: String(pq.outSymbol ?? p.action.to), chainName: String(pq.chainName ?? p.action.chain) };
  if (p.action.kind === "bet") p.action = { ...p.action, title: String(pq.eventTitle && pq.title ? `${pq.eventTitle}: ${pq.title}` : pq.title ?? pq.eventTitle ?? "") || undefined };
  const quote = {
    label: actionLabel(p.action), action: p.action, every: p.everySec ? everyLabel(p.everySec) : null, everySec: p.everySec,
    times: p.times, when: p.when, whenLabel: triggerLabel(p.when), triggerNow: trigger.now, triggerSource: trigger.source,
    startAt: startAt ? startAt.toISOString() : null,
    usdPerRound: usd, totalUsd: usd * p.times, startNow: p.startNow && !p.when && !startAt,
    logo: pq.logo ?? pq.outIcon ?? null, market: pq.market ?? null, venue: p.action.kind === "swap" ? String(pq.pancake ? "PancakeSwap" : pq.venue ?? "Relay") : p.action.kind === "lend" ? "Kamino" : p.action.kind === "launch" ? "pump.fun" : p.action.kind === "bet" ? "World" : "Phoenix",
    ...(p.action.kind === "swap" ? { chainId: pq.chainId ?? null, chainName: pq.chainName ?? null, pancake: pq.pancake ?? null } : {}),
    roundPreview: { kind: pre.intent.kind, quote: pq }, asOf: new Date().toISOString(), gasNeedSol: 0,
  };
  return insertIntent(acct, "automate", p, quote, 0, checks, agent);
}

/** Called when the user holds Confirm on the automation card. */
export async function startAutomation(userId: string, it: IntentView) {
  const p = it.params as unknown as AutoParams;
  const q = (it.quote ?? {}) as { label: string };
  const aid = id("aut");
  const startAt = p.startAt ? new Date(p.startAt) : null;
  const first = p.startNow && !p.when && !startAt;
  const rows = await sql()`insert into automations (id, user_id, intent_id, label, action, every_sec, times, trigger, status, next_run_at)
    values (${aid}, ${userId}, ${it.id}, ${q.label}, ${JSON.stringify(p.action)}, ${p.everySec}, ${p.times}, ${p.when ? JSON.stringify(p.when) : null}, 'active',
      ${startAt ?? (first || p.when ? new Date() : new Date(Date.now() + (p.everySec ?? POLL_SEC) * 1000))})
    returning *`;
  // the first scheduled round runs right away, so the user sees it work
  const firstRound = first ? await runOne(rows[0]) : null;
  return { automationId: aid, firstRound };
}

type Row = Record<string, unknown>;

async function runOne(a: Row): Promise<{ status: string; reason: string | null; signature: string | null; intentId: string | null }> {
  const userId = a.user_id as string;
  const action = a.action as AutoAction;
  const when = a.trigger as AutoTrigger | null;
  const every = a.every_sec as number | null;
  if (when) {
    const acct = await getAccount(userId);
    const ev = await evaluate(when, acct!.wallet);
    if (JSON.stringify(ev.next) !== JSON.stringify(when)) await sql()`update automations set trigger = ${JSON.stringify(ev.next)} where id = ${a.id}`;
    if (!ev.hit) {
      // not yet: a pure trigger keeps polling; a scheduled one skips this round without counting it
      await sql()`update automations set next_run_at = now() + make_interval(secs => ${every ?? POLL_SEC}), checked_at = now(),
        last_price = ${ev.price} where id = ${a.id}`;
      return { status: "waiting", reason: ev.note, signature: null, intentId: null };
    }
  }
  let final: IntentView;
  try {
    const { intent } = await prepareFor(userId, action, AUTO_AGENT);
    if (action.kind === "perp_close" && intent.status === "blocked" && /^Position:/.test(intent.reason ?? "")) {
      // triggered but nothing to close: keep watching, don't count it as a failed round
      await sql()`delete from intents where id = ${intent.id}`;
      await sql()`update automations set next_run_at = now() + make_interval(secs => ${POLL_SEC}), checked_at = now() where id = ${a.id}`;
      return { status: "waiting", reason: `No ${action.symbol.toUpperCase()} position open to close`, signature: null, intentId: null };
    }
    final = intent.status === "needs_confirmation" ? await confirmIntent(userId, intent.id, { automation: a.id as string }) : intent;
    if (final.status === "needs_funding") {
      // nobody is there to fund it now: record the skip instead of leaving a card waiting
      await sql()`update intents set status = 'blocked', reason = ${"Automation round skipped: " + (final.reason ?? "wallet needs money")}, updated_at = now() where id = ${final.id}`;
      final = { ...final, status: "blocked", reason: `Automation round skipped: ${final.reason ?? "wallet needs money"}` };
    }
  } catch (e) {
    final = { id: null, status: "failed", reason: (e as Error).message.slice(0, 300), usd: 0, signature: null } as unknown as IntentView;
  }
  const ok = final.status === "done";
  const result = { at: new Date().toISOString(), status: final.status, reason: final.reason ?? final.error ?? null, signature: final.signature ?? null, intentId: final.id ?? null };
  await sql()`update automations set
      runs = runs + ${ok ? 1 : 0}, fails = case when ${ok} then 0 else fails + 1 end, spent_usd = spent_usd + ${ok ? Number(final.usd) : 0},
      last_run_at = now(), last_result = ${JSON.stringify(result)},
      next_run_at = now() + make_interval(secs => ${every ?? 3600}),
      status = case when runs + ${ok ? 1 : 0} >= times then 'done' when not ${ok} and fails + 1 >= ${MAX_FAILS} then 'paused' else status end,
      updated_at = now()
    where id = ${a.id}`;
  return result;
}

/** The scheduler tick: claim due automations (a claim moves next_run_at, so two ticks never run one twice) and run them. */
export async function runDue(limit = 8) {
  const due = await sql()`update automations set next_run_at = now() + interval '10 minutes', updated_at = now()
    where id in (select id from automations where status = 'active' and next_run_at <= now() order by next_run_at limit ${limit})
      and status = 'active' and next_run_at <= now()
    returning *`;
  const out: { id: string; label: string; result: Awaited<ReturnType<typeof runOne>> }[] = [];
  for (const a of due) {
    const acct = await getAccount(a.user_id as string);
    if (!acct || acct.limits.paused) {
      await sql()`update automations set next_run_at = now() + interval '1 hour' where id = ${a.id}`;
      continue;
    }
    out.push({ id: a.id as string, label: a.label as string, result: await runOne(a) });
  }
  return out;
}

export async function listAutomations(userId: string) {
  const rows = await sql()`select * from automations where user_id = ${userId} and status in ('active', 'paused')
    or (user_id = ${userId} and updated_at > now() - interval '3 days') order by (status in ('active', 'paused')) desc, created_at desc limit 30`;
  return rows.map((r) => ({
    id: r.id as string, label: r.label as string, status: r.status as string,
    every: everyLabel(r.every_sec as number | null) || null, trigger: r.trigger as AutoTrigger | null, when: triggerLabel(r.trigger as AutoTrigger | null) || null,
    runs: Number(r.runs), times: Number(r.times), spentUsd: Number(r.spent_usd), fails: Number(r.fails),
    nextRunAt: r.status === "active" ? (r.next_run_at as Date).toISOString() : null,
    lastResult: r.last_result as { at: string; status: string; reason: string | null; signature: string | null } | null,
    lastPrice: r.last_price != null ? Number(r.last_price) : null,
  }));
}

/** Stopping only ever stops spending, so the model may call it directly. */
export async function stopAutomation(userId: string, automationId: string) {
  const rows = await sql()`update automations set status = 'cancelled', updated_at = now()
    where id = ${automationId} and user_id = ${userId} and status in ('active', 'paused') returning id, label, runs, times`;
  if (!rows[0]) throw new Error("No running automation with that id. Call automations to list them.");
  return rows[0] as { id: string; label: string; runs: number; times: number };
}
export { runOne as runAutomationRound };
