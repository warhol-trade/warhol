/**
 * 42 (42.space) beyond buy and sell: the user's holdings with PnL, claiming winnings once a market is final,
 * categories, 24h price moves and the weekly leaderboard.
 * Reads: 42's public REST API (rest.ft.42.space/api/v1, no key; about 10 requests a second, so every read is cached),
 * and the market contract itself for the final answer and balances (readState, balanceOf).
 * Claim: market.claim(receiver, tokenIds[], amounts[]) on the market contract (42's MarketV2 ABI), from the user's own
 * address, only for a market 42's API lists as finalised and the router recognises as a 42 market.
 * The API fields and the claim shape follow wenlanbo/wenlanbot (MIT): SKILL.md 2.4-2.5, scripts/baw-42.ts cmdClaim.
 */
import { encodeFunctionData, getAddress, parseAbi } from "viem";
import { evmClient, type EvmCall } from "./evm";
import { ensureEvmAddress, getAccount } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";
import { bnbChain, feeCheck, fmtUnits, gasFields, getJson, sendBnbCalls } from "./bnb-bets";
import { FT_GAS, FT_ROUTER, fortyTwoMarket, ftUrl, pickOutcome, type FtMarket } from "./fortytwo";
import type { ListRow } from "./partner-markets";
import { afterFee, routerAtRun, routerFeeCheck, routerFtClaimCalls, routerOk, routerQuote } from "./warhol-router";

const API = "https://rest.ft.42.space/api/v1";
const SRC = "42 API (rest.ft.42.space)";
const MARKET = parseAbi([
  "struct MarketState { address market; address curve; uint128 timestampStart; uint256 totalMarketCap; address treasury; uint256 numOutcomes; uint128 timestampEnd; uint256 answer; bool isFinalised; }",
  "function readState() view returns (MarketState market)",
  "function balanceOf(address owner, uint256 id) view returns (uint256)",
  "function claim(address receiver, uint256[] tokenIds, uint256[] otToBurn) returns (uint256)",
]);
const ROUTER = parseAbi(["function isMarketVersion(address market) view returns (uint8)"]);
const n = (v: unknown) => (v == null || v === "" ? null : Number(v));
const usd = (x: number | null) => (x == null ? "n/a" : `${x < 0 ? "-" : ""}$${Math.abs(x).toFixed(2)}`);

// ---------- positions ----------

type RawPos = {
  marketAddress: string; tokenId: string; size: string; avgPrice: string; currentValue?: string; costBasis: string; cashPnl?: string; percentPnl?: string;
  curPrice: string; isClaimed: boolean; isFinalized: boolean; isWinner: boolean | null; outcome: { name: string; payout?: string };
  question: { title: string; image?: string | null; endDate: string; resolvedAnswer: string | null }; market: { status?: string };
};
export type FtPosition = {
  venue: "42"; marketId: string; title: string; image: string | null; outcome: string; tokenId: string; shares: number; avgPrice: number | null;
  costUsd: number | null; valueUsd: number | null; pnlUsd: number | null; pnlPct: number | null; status: string;
  result: "open" | "won" | "lost" | "pending"; claimable: boolean; claimed: boolean; endDate: string; url: string; source: string; asOf: string;
};

/** A token wins when the market's answer has its bit set (42 token ids are powers of two; the answer is the winning id). */
const wins = (answer: bigint, tokenId: bigint) => answer === tokenId || (answer & tokenId) !== 0n;

/**
 * 42 holdings of an EVM address, with cost, value and PnL as 42 reports them: open ones from market-data/positions,
 * plus won-but-unclaimed ones, which 42 moves to market-data/closed-positions once the market is final.
 */
export async function fortyTwoPositions(address: string): Promise<{ rows: FtPosition[]; asOf: string; source: string }> {
  const user = getAddress(address);
  const [open, closed] = await Promise.all([
    getJson<{ data: RawPos[] }>(`${API}/market-data/positions?user=${user}&limit=100`),
    getJson<{ data: RawPos[] }>(`${API}/market-data/closed-positions?user=${user}&limit=100`).catch(() => ({ data: [] as RawPos[] })),
  ]);
  const asOf = new Date().toISOString();
  const unclaimed = (closed.data ?? []).filter((p) => p.isFinalized && p.isWinner && !p.isClaimed);
  const seen = new Set<string>();
  const rows = [...(open.data ?? []), ...unclaimed].filter((p) => Number(p.size) > 0).filter((p) => {
    const k = `${p.marketAddress.toLowerCase()}:${p.tokenId}`;
    return seen.has(k) ? false : (seen.add(k), true);
  }).map((p): FtPosition => {
    const ans = p.question.resolvedAnswer != null && p.question.resolvedAnswer !== "" ? BigInt(p.question.resolvedAnswer) : null;
    const won = p.isWinner ?? (ans != null ? wins(ans, BigInt(p.tokenId)) : null);
    const result = p.isFinalized ? (won ? "won" : "lost") : ans != null ? "pending" : "open";
    const shares = Number(p.size);
    // closed rows carry no currentValue: a final market pays size x payout per token; cost is size x average price
    const cost = p.currentValue == null && n(p.avgPrice) != null ? shares * n(p.avgPrice)! : n(p.costBasis);
    const value = p.currentValue == null ? (n(p.outcome.payout) != null ? shares * n(p.outcome.payout)! : null) : n(p.currentValue);
    const pnl = p.currentValue == null ? (value != null && cost != null ? value - cost : null) : n(p.cashPnl);
    return {
      venue: "42", marketId: getAddress(p.marketAddress), title: p.question.title, image: p.question.image ?? null, outcome: p.outcome.name, tokenId: p.tokenId,
      shares, avgPrice: n(p.avgPrice), costUsd: cost, valueUsd: value, pnlUsd: pnl, pnlPct: pnl != null && cost ? (pnl / cost) * 100 : n(p.percentPnl),
      status: p.market.status ?? (p.isFinalized ? "finalised" : "unknown"), result, claimable: result === "won" && !p.isClaimed, claimed: p.isClaimed,
      endDate: p.question.endDate, url: ftUrl({ address: p.marketAddress }), source: SRC, asOf,
    };
  });
  return { rows, asOf, source: SRC };
}

/** One sentence per holding, for the model. */
export function fortyTwoPositionsText(ps: FtPosition[], asOf: string): string {
  if (!ps.length) return "";
  return ` 42 positions (BNB Chain, ${SRC}, ${asOf}): ` + ps.map((p) =>
    `${p.outcome} on "${p.title}" [market_id ${p.marketId}]: ${p.shares.toFixed(2)} tokens, cost ${usd(p.costUsd)}, worth ${usd(p.valueUsd)} now, PnL ${p.pnlUsd != null && p.pnlUsd >= 0 ? "+" : ""}${usd(p.pnlUsd)}` +
    (p.result === "won" ? (p.claimable ? ", WON: claimable (prepare_sell_bet venue 42 with this market_id prepares the claim)" : ", won and claimed") :
      p.result === "lost" ? ", lost" : p.result === "pending" ? ", result proposed, claims open when 42 makes it final" : `, open until ${p.endDate.slice(0, 10)}`)).join("; ") + ".";
}

// ---------- claim ----------

export type FtClaimParams = { marketId: string; outcome?: string; side?: "yes" | "no" };

async function claimState(market: string, from: string, m: FtMarket) {
  const cl = evmClient("bnb"), addr = getAddress(market);
  const [st, version] = await Promise.all([
    cl.readContract({ address: addr, abi: MARKET, functionName: "readState" }),
    cl.readContract({ address: FT_ROUTER, abi: ROUTER, functionName: "isMarketVersion", args: [addr] }).catch(() => 0),
  ]);
  const held = await Promise.all(m.outcomes.map(async (o) => ({ o, raw: await cl.readContract({ address: addr, abi: MARKET, functionName: "balanceOf", args: [getAddress(from), BigInt(o.tokenId)] }) })));
  return { st, version: Number(version), held, winners: held.filter((h) => wins(st.answer, BigInt(h.o.tokenId))) };
}

/** What claiming pays, by simulating the claim from the user's address (eth_call; nothing is sent). */
async function claimPayout(market: string, from: string, ids: bigint[], amounts: bigint[]): Promise<bigint> {
  const { result } = await evmClient("bnb").simulateContract({ account: getAddress(from), address: getAddress(market), abi: MARKET, functionName: "claim", args: [getAddress(from), ids, amounts] });
  return result;
}

export function ftClaimCall(from: string, market: string, ids: bigint[], amounts: bigint[]): EvmCall {
  return { to: getAddress(market), data: encodeFunctionData({ abi: MARKET, functionName: "claim", args: [getAddress(from), ids, amounts] }) };
}

/** A card that claims the user's winning tokens on a finalised 42 market; blocked with the reason otherwise. */
export async function prepareFortyTwoClaim(userId: string, p: FtClaimParams, agent: string | null, known?: FtMarket) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = known ?? await fortyTwoMarket(p.marketId);
  const s = await claimState(m.address, from, m);
  const wantName = p.outcome || p.side ? pickOutcome(m.outcomes, p.outcome, p.side, "42").name : null;
  const mine = s.winners.filter((h) => h.raw > 0n && (!wantName || h.o.name === wantName));
  const winName = s.st.isFinalised ? (s.winners.map((h) => h.o.name).join(", ") || "none") : null;
  const rq = await routerOk(m.address) ? routerQuote(null) : null;
  const checks: Check[] = await baseChecks(acct, 0);
  routerFeeCheck(checks, rq);
  checks.push({ name: "42 market", ok: s.version > 0 && /usdt/i.test(m.collateralSymbol), detail: s.version > 0 ? `A 42 market (v${s.version}) paid in ${m.collateralSymbol}` : "42's router does not list this contract as a market" });
  const final = s.st.isFinalised && m.status === "finalised";
  checks.push({ name: "Final", ok: final, detail: final ? `42 made the result final: ${winName} won` : m.status === "live" ? "This market is still open; sell instead, or wait for the result" : `42 says this market is ${m.status}; claims open once the result is final` });
  const total = mine.reduce((a, h) => a + h.raw, 0n);
  const lostHeld = s.held.filter((h) => h.raw > 0n && !s.winners.includes(h));
  checks.push({ name: "Holding", ok: total > 0n, detail: total > 0n ? `${fmtUnits(total).toFixed(2)} winning ${mine.map((h) => h.o.name).join(", ")} tokens` :
    !final ? "Nothing to claim before the result is final" : lostHeld.length ? `This wallet holds only ${lostHeld.map((h) => h.o.name).join(", ")}, which lost; nothing to claim` : `This wallet holds no winning tokens of this market (${winName} won)` });
  let out: bigint | null = null;
  if (final && total > 0n) {
    try {
      out = await claimPayout(m.address, from, mine.map((h) => BigInt(h.o.tokenId)), mine.map((h) => h.raw));
      if (rq) out = afterFee(out, rq.feeBps);
      if (out === 0n) checks.push({ name: "Claim check", ok: false, detail: "42 would pay nothing for these tokens" });
    }
    catch (e) { checks.push({ name: "Claim check", ok: false, detail: `42 refused the claim in a dry run: ${(e as Error).message.split("\n")[0]}` }); }
  }
  const plan = await feeCheck(userId, from, checks, 1, FT_GAS);
  const top = mine[0]?.o ?? s.winners[0]?.o ?? m.outcomes[0];
  const yesNo = /^(yes|no)$/i.test(top.name);
  const value = out != null ? fmtUnits(out, m.collateralDecimals ?? 18) : null;
  const quote = {
    venue: "42", provider: "fortytwo", claim: true, ...bnbChain(), marketId: getAddress(m.address), eventTitle: m.question, title: null, image: m.image ?? null, logo: "/partners/42.png",
    side: yesNo ? top.name.toLowerCase() : "yes", outcome: yesNo ? null : mine.map((h) => h.o.name).join(", ") || top.name,
    tokenIds: mine.map((h) => h.o.tokenId), amountsRaw: mine.map((h) => h.raw.toString()), contracts: fmtUnits(total),
    valueUsd: value, payOut: m.collateralSymbol || "USDT", from, url: ftUrl(m), router: rq, ...gasFields(plan), asOf: new Date().toISOString(), source: `${SRC} and the market contract on BNB Chain`,
  };
  return insertIntent(acct, "bet_sell", { ...p, venue: "42", claim: true }, quote, 0, checks, agent);
}

export async function runFortyTwoClaim(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const m = await fortyTwoMarket(q.marketId);
  const s = await claimState(m.address, from, m);
  if (!(s.st.isFinalised && m.status === "finalised" && s.version > 0)) throw new Error("This 42 market is not final. Nothing was sent.");
  const ids: bigint[] = [], amounts: bigint[] = [];
  for (const id of q.tokenIds as string[]) {
    const h = s.winners.find((w) => w.o.tokenId === id);
    if (h && h.raw > 0n) { ids.push(BigInt(id)); amounts.push(h.raw); }
  }
  if (!ids.length) throw new Error("No winning tokens left in the wallet to claim. Nothing was sent.");
  const payout = await claimPayout(m.address, from, ids, amounts);
  const router = routerAtRun(q);
  // through the router: at least what the dry run pays, less Warhol's fee and 0.5% for rounding
  const calls = router ? await routerFtClaimCalls(router, from, m.address, ids, amounts, (afterFee(payout, router.feeBps) * 995n) / 1000n) : [ftClaimCall(from, m.address, ids, amounts)];
  return sendBnbCalls(userId, from, { intentId: it.id }, calls, "42", FT_GAS);
}

// ---------- categories, 24h moves, leaderboard ----------

type FtCategory = { id: number; name: string; slug: string; liveMarketCount: number };

/** 42's categories with live markets (Blitz token races left out: Warhol does not trade them). */
export async function fortyTwoCategories(): Promise<FtCategory[]> {
  const r = await getJson<{ data: FtCategory[] }>(`${API}/markets/categories`, undefined, 10 * 60_000);
  return (r.data ?? []).filter((c) => c.slug !== "blitz");
}

/** The category the user means, by name or slug; a clear error naming the live ones otherwise. */
export async function fortyTwoCategory(want: string): Promise<FtCategory> {
  const cats = await fortyTwoCategories();
  const k = want.trim().toLowerCase().replace(/\s+/g, "-");
  const hit = cats.find((c) => c.slug === k || c.name.toLowerCase() === want.trim().toLowerCase()) ?? cats.find((c) => c.slug.startsWith(k) || k.startsWith(c.slug));
  if (!hit) throw new Error(`42 has no "${want}" category. Live ones: ${cats.filter((c) => c.liveMarketCount > 0).map((c) => c.name).join(", ")}.`);
  return hit;
}

export async function fortyTwoCategoryRows(): Promise<{ rows: ListRow[]; text: string }> {
  const cats = (await fortyTwoCategories()).filter((c) => c.liveMarketCount > 0).sort((a, b) => b.liveMarketCount - a.liveMarketCount);
  if (!cats.length) throw new Error("42 lists no category with live markets right now.");
  return {
    rows: cats.map((c) => ({ title: c.name, sub: `${c.liveMarketCount} live market${c.liveMarketCount === 1 ? "" : "s"}`, right: String(c.liveMarketCount), rightSub: "live", href: "https://www.42.space" })),
    text: `42 categories with live markets: ${cats.map((c) => `${c.name} (${c.liveMarketCount})`).join(", ")}. Pass category to partner_markets app 42 to list one`,
  };
}

/** Per-outcome 24h price change in percent, by tokenId, from 42's market stats (singular market param). */
export async function fortyTwoChanges(market: string): Promise<Map<string, number>> {
  type Stat = { tokenId: string; priceChange24h?: number | null };
  const r = await getJson<{ outcomeStats?: Stat[] }[]>(`${API}/market-data/stats?market=${getAddress(market)}`, undefined, 60_000);
  const st = (Array.isArray(r) ? r[0]?.outcomeStats : null) ?? [];
  return new Map(st.filter((o) => o.priceChange24h != null && Number.isFinite(Number(o.priceChange24h))).map((o) => [o.tokenId, Number(o.priceChange24h)]));
}

type FtLeader = { rank: number; walletAddress: string; pnl: number; pnlPct: number; winRate: number; totalVolume: number; tradeCount: number };

/** Top 42 traders by PnL over the last 7 days (read-only). */
export async function fortyTwoLeaderboardRows(): Promise<{ rows: ListRow[]; text: string }> {
  const r = await getJson<{ data: FtLeader[] }>(`${API}/market-data/leaderboard?sort_by=pnl&period=7d&limit=10`, undefined, 5 * 60_000);
  const top = (r.data ?? []).slice(0, 10);
  if (!top.length) throw new Error("42's leaderboard is empty right now.");
  const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;
  return {
    rows: top.map((t) => ({ title: `#${t.rank} ${short(t.walletAddress)}`, sub: `${t.tradeCount} trade${t.tradeCount === 1 ? "" : "s"}, $${Math.round(t.totalVolume).toLocaleString("en-US")} volume, ${(t.winRate * 100).toFixed(0)}% win rate`,
      right: `${t.pnl >= 0 ? "+" : "-"}$${Math.abs(t.pnl).toLocaleString("en-US", { maximumFractionDigits: 0 })}`, rightSub: `${t.pnlPct >= 0 ? "+" : ""}${t.pnlPct.toFixed(1)}%`, tone: t.pnl >= 0 ? "ok" : "bad",
      href: `https://bscscan.com/address/${t.walletAddress}` })),
    text: `Top 42 traders by PnL, last 7 days: ${top.map((t) => `#${t.rank} ${t.walletAddress} PnL ${t.pnl >= 0 ? "+" : "-"}$${Math.abs(t.pnl).toFixed(0)} (${t.pnlPct.toFixed(1)}%), ${t.tradeCount} trades, win rate ${(t.winRate * 100).toFixed(0)}%`).join("; ")}`,
  };
}
