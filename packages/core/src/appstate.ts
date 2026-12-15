import { avatarOf, displayName, povAvatar } from "./avatar";
import { gasTank, gasTotals } from "./gas";
import { getAccount, savedAddresses, spentToday } from "./users";
import { getBalances } from "./solana";
import { phoenixAccount } from "./phoenix";
import { asterPositionsFor } from "./aster";
import { prices } from "./coingecko";
import { listIntents } from "./intents";
import { listAgents } from "./oauth";
import { holdings } from "./jupiter";
import { sql } from "./db";
import { listAutomations } from "./automations";
import { worldPositions, worldResult } from "./world";
import { evmHoldings } from "./evm";
import { CHAINS } from "./chains/registry";

/** Everything the dashboard shows, in one call. Each upstream degrades on its own. */
/** The parts of a stored Agent POV card the Cards page shows. */
export type CardDetail = {
  id?: string; print?: string; estimated?: boolean; scores: number[]; labels: { sk: string[] };
  type: { code: string; name: string; line: string; img: string }; pay: number | null; role: string;
  topic: string; topicNote?: string; best: string; dumbest: string;
  top: { name: string; id: string; sub: string; share: number }[]; gems: { name: string; id: string; sub: string }[];
};

export async function appState(userId: string, account?: NonNullable<Awaited<ReturnType<typeof getAccount>>>) {
  const acct = account ?? await getAccount(userId);
  if (!acct) return null;
  const [balances, phoenix, sol, spent, intents, agents, addresses, tokensAll, spendRows, automations, bets, evm, asterAcct] = await Promise.all([
    getBalances(acct.wallet).catch(() => null),
    phoenixAccount(acct.wallet).catch(() => null),
    prices(["solana"]).then((p) => p.prices.solana?.usd ?? null).catch(() => null),
    spentToday(userId),
    listIntents(userId, 30),
    listAgents(userId),
    savedAddresses(userId),
    holdings(acct.wallet).catch(() => null),
    sql()`select date_trunc('day', created_at) as d, coalesce(sum(usd), 0) as s from intents
      where user_id = ${userId} and kind <> 'convert' and status = 'done' and created_at > now() - interval '7 days' group by 1`,
    listAutomations(userId).catch(() => []),
    worldPositions(acct.wallet).catch(() => []),
    acct.evmAddress ? evmHoldings(acct.evmAddress).catch(() => null) : null,
    asterPositionsFor(userId, acct.evmAddress).catch(() => null),
  ]);
  // the user's own Aster account: its USDT (margin included) plus open profit or loss
  const asterUsd = asterAcct && asterAcct.usdt != null ? asterAcct.usdt + asterAcct.positions.reduce((a, p) => a + (p.unrealizedPnlUsd ?? 0), 0) : 0;
  const aster = asterAcct && asterUsd > 0.005 ? { usd: asterUsd, usdt: asterAcct.usdt, available: asterAcct.usdtAvailable, positions: asterAcct.positions } : null;
  // EVM money counts like any other: native coins, USDC and USDT on every EVM chain, as held
  const evmHeld = (evm?.holdings ?? []).filter((h) => h.amount > 0).map((h) => ({ ...h, chainName: CHAINS[h.chain].name, chainLogo: CHAINS[h.chain].logo }));
  const evmUsd = evmHeld.reduce((a, h) => a + (h.usd ?? 0), 0);
  // World outcome tokens are valued from World's own prices, not as loose tokens
  const betMints = new Set(bets.map((b) => b.mint));
  const tokens = tokensAll ? tokensAll.filter((t) => !betMints.has(t.mint)) : null;
  const betsUsd = bets.reduce((a, b) => a + (b.valueUsd ?? 0), 0);
  await markSettled(intents).catch(() => null);
  const tokenUsd = (tokens ?? []).reduce((a, t) => a + (t.valueUsd ?? 0), 0);
  const totalUsd = balances ? (tokens ? tokenUsd : balances.usdc) + (sol ? balances.sol * sol : 0) + (phoenix?.portfolioValueUsd ?? 0) + betsUsd + evmUsd + asterUsd : null;
  // one snapshot an hour feeds the Home chart; real values only
  if (totalUsd != null && sol != null && (!acct.evmAddress || (evm != null && !evm.failed.length))) { // a chain that did not answer would dent the chart
    await sql()`insert into snapshots (user_id, at, total_usd) select ${userId}, date_trunc('hour', now()), ${totalUsd}
      on conflict (user_id, at) do update set total_usd = excluded.total_usd`.catch(() => null);
  }
  // the user's Agent POV cards, newest first; the latest card's character is their picture until they pick one
  const cards = (await sql()`select id, payload->'type'->>'code' as code, payload->'type'->>'name' as name, payload->'type'->>'img' as img, created_at
      from pov_cards where user_id = ${userId} order by created_at desc limit 24`.catch(() => []))
    .map((r) => ({ id: r.id as string, code: r.code as string, name: r.name as string, img: povAvatar(String(r.img)), createdAt: new Date(r.created_at).toISOString() }));
  // the newest card in full, for the Cards page
  const latestCard = cards[0] ? ((await sql()`select payload from pov_cards where id = ${cards[0].id}`.catch(() => []))[0]?.payload ?? null) as CardDetail | null : null;
  const series = (await sql()`select at, total_usd from snapshots where user_id = ${userId} and at > now() - interval '90 days' order by at`)
    .map((r) => ({ at: new Date(r.at).toISOString(), usd: Number(r.total_usd) }));
  const byDay = new Map(spendRows.map((r) => [new Date(r.d).toISOString().slice(0, 10), Number(r.s)]));
  const spend7d = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() - (6 - i) * 86400_000).toISOString().slice(0, 10);
    return { day: d, usd: byDay.get(d) ?? 0 };
  });
  return {
    gasless: Boolean(await gasTank().catch(() => null)),
    gas: await gasTotals(userId).then((g) => ({ swappedUsd: g.swappedUsd, swaps: g.swaps })).catch(() => ({ swappedUsd: 0, swaps: 0 })),
    wallet: acct.wallet,
    evm: acct.evmAddress ? { address: acct.evmAddress, holdings: evmHeld, usd: evmUsd, unreachable: evm?.failed ?? [] } : null,
    login: acct.label ?? acct.loginId, loginKind: acct.loginKind,
    me: { name: displayName(acct), avatar: acct.avatarUrl && !acct.avatarUrl.startsWith("/avatars/pop/") ? avatarOf(acct.userId, acct.avatarUrl) : cards[0]?.img ?? avatarOf(acct.userId, null), via: acct.loginKind === "solana" ? "Solana wallet" : acct.label?.startsWith("@") ? "X" : acct.label?.includes("@") ? "Email" : "Warhol" },
    cards, latestCard,
    limits: acct.limits, balances, phoenix, aster, solPriceUsd: sol, totalUsd,
    spentToday: spent, intents, automations, agents, addresses, tokens: tokens ?? [], bets, betsUsd, series, spend7d, asOf: new Date().toISOString(),
  };
}
export type AppState = NonNullable<Awaited<ReturnType<typeof appState>>>;

/**
 * A World bet disappears from positions once its market is decided (winners turn into CASH, losers are burned),
 * so Activity says how it ended: "settled" on the bet (or on a combo's bet leg), with what it paid.
 */
async function markSettled(intents: Awaited<ReturnType<typeof listIntents>>) {
  // a bet sold before the market closed never reaches a result: its sale is the outcome
  const sold = new Set(intents.filter((it) => it.kind === "bet_sell" && it.status === "done").map((it) => String((it.params as { marketId?: string }).marketId ?? "").toUpperCase()));
  const legs = intents.filter((it) => it.status === "done" && (it.kind === "bet" || it.kind === "combo")).map((it) => {
    const p = it.params as { marketId?: string; side?: string; bet?: { marketId: string; side: string; usd: number } };
    const q = (it.quote ?? {}) as { filledContracts?: number | string; contracts?: number; results?: { kind: string; id: string }[] };
    return it.kind === "bet"
      ? { it, marketId: p.marketId!, side: p.side!, usd: it.usd, contracts: Number(q.filledContracts ?? q.contracts ?? 0), legId: null as string | null }
      : { it, marketId: p.bet!.marketId, side: p.bet!.side, usd: p.bet!.usd, contracts: 0, legId: q.results?.find((r) => r.kind === "bet")?.id ?? null };
  }).filter((l) => l.marketId && /^WX/i.test(l.marketId) && !sold.has(l.marketId.toUpperCase()));
  const legIds = legs.map((l) => l.legId).filter(Boolean) as string[];
  if (legIds.length) {
    const rows = await sql()`select id, quote->>'filledContracts' as c from intents where id = any(${legIds})`;
    const byId = new Map(rows.map((r) => [r.id as string, Number(r.c ?? 0)]));
    for (const l of legs) if (l.legId) l.contracts = byId.get(l.legId) ?? 0;
  }
  const markets = [...new Set(legs.map((l) => l.marketId))].slice(0, 12);
  const res = new Map(await Promise.all(markets.map(async (m) => [m, await worldResult(m).catch(() => null)] as const)));
  for (const l of legs) {
    const r = res.get(l.marketId);
    if (!r?.result) continue;
    const won = r.result === l.side;
    (l.it.quote as Record<string, unknown>).settled = { result: r.result, won, paidUsd: won ? l.contracts : 0, stakeUsd: l.usd };
  }
}
