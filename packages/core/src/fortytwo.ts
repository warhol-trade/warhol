/**
 * 42 (42.space): event markets on BNB Chain where every outcome is its own token on a bonding curve, paid in USDT.
 * Buying mints outcome tokens on the curve; selling redeems them back (a redeem tax applies before resolution). When
 * the market resolves, the whole pool goes to holders of the winning outcome, pro rata, so a token's payout is not a
 * fixed $1: the card shows what the user's tokens would pay at today's pool.
 * Reads: 42's public REST API (rest.ft.42.space, no key) for listings; quotes on chain through FTLensV2.
 * Trades: FTRouterProxy.swap on chain from the user's own address (approve USDT, or the outcome token, first).
 * Addresses: docs.42.space/for-developers/deployments and github.com/fortytwo-protocol/ft-contracts-public
 * deployments/56-core.json, checked on chain 15 Dec 2026.
 */
import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData, getAddress, parseAbi, parseUnits, zeroAddress, type Hex } from "viem";
import { evmClient, type EvmCall } from "./evm";
import { ensureEvmAddress, getAccount } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";
import { BSC_USDT, ERC20, bnbChain, feeCheck, fmtUnits, gasFields, getJson, sendBnbCalls, tokenBalance } from "./bnb-bets";
import type { ListRow } from "./partner-markets";
import { afterFee, routerAtRun, routerFeeCheck, routerFtBuyCalls, routerFtSellCalls, routerOk, routerQuote } from "./warhol-router";
import { fortyTwoCategory, fortyTwoCategoryRows, fortyTwoChanges, fortyTwoLeaderboardRows, prepareFortyTwoClaim, runFortyTwoClaim } from "./fortytwo-account";

const API = "https://rest.ft.42.space/api/v1";
export const FT_SOURCE = "42 API (rest.ft.42.space) and 42's contracts on BNB Chain";
export const FT_ROUTER = "0x888888886619275d33c00D3BC62DF94D700DCD42" as const; // FTRouterProxy
export const FT_LENS = "0x25F1625255bf85Bc9cb748F3f9197876aA37996c" as const; // FTLensV2
export const MIN_FT_BET_USD = 1;
const SLIPPAGE_BPS = 300n;
/** Gas per 42 call: the curve math is heavy and eth_estimateGas can come in low (42's own guidance is ~800k). */
export const FT_GAS = 800_000n;

/**
 * dataGuess for a buy (mint): abi-encoded (guess, maxIter, eps) that seeds the router's on-chain Newton solve with the
 * Lens quote, so it converges fast and does not revert on lopsided curves. eps is the tolerance in 1e18 units: loose
 * for tiny buys, 0.1% for normal ones, 1/amount for large ones. Sells (redeem) are closed form and must pass "0x".
 * Idea from 42's frontend as documented in wenlanbo/wenlanbot (MIT), SKILL.md "dataGuess encoding".
 */
export function ftGuess(otOut: bigint, usd: number, maxIter = 50n): Hex {
  if (otOut < 0n || !(usd > 0)) throw new Error("A 42 buy needs a positive amount");
  const eps = usd < 5 ? 2n * 10n ** 17n : usd <= 3000 ? 10n ** 15n : BigInt(Math.floor(1e18 / usd));
  return encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [otOut, maxIter, eps]);
}

const LENS = parseAbi([
  "struct OtSnapshot { uint256 tokenId; uint256 price; uint256 supply; uint256 totalMarketCap; uint256 payoutPerOt; uint256 marketCap; }",
  "struct MintQuote { uint256 collateralFromUser; uint256 collateralToTreasury; uint256 collateralToIntegrator; uint256 otToUser; }",
  "struct RedeemQuote { uint256 collateralToUser; uint256 collateralToTreasury; uint256 collateralToIntegrator; uint256 otFromUser; uint256 collateralMintValue; }",
  "function simulateMint(address market, uint256 tokenId, uint256 amount, bool isExactIn, bytes dataSwap, bytes dataGuess, uint256 integratorFeeBps) returns (OtSnapshot pre, OtSnapshot post, MintQuote quote)",
  "function simulateRedeem(address market, uint256 tokenId, uint256 amount, bool isExactIn, bytes dataSwap, bytes dataGuess, uint256 integratorFeeBps) returns (OtSnapshot pre, OtSnapshot post, RedeemQuote quote)",
]);
const ROUTER = parseAbi([
  "struct SwapParams { bool isMint; uint256 amount; bool isExactIn; uint256 minOutOrMaxIn; }",
  "function swap(address market, address receiver, uint256 tokenId, SwapParams params, bytes dataSwap, bytes dataGuess, address integrator, uint256 integratorFeeBps)",
  "function isMarketVersion(address market) view returns (uint8)",
]);
const OT = parseAbi([
  "function balanceOf(address owner, uint256 id) view returns (uint256)", "function allowance(address owner, address spender, uint256 id) view returns (uint256)",
  "function approve(address spender, uint256 id, uint256 amount) returns (bool)",
]);

type FtOutcome = { tokenId: string; name: string; index: number; price: number; payout: number; volume: number };
export type FtMarket = {
  address: string; question: string; slug: string; status: string; endDate: string; startDate: string; image?: string | null; contractVersion: number;
  collateralAddress: string; collateralSymbol: string; collateralDecimals: number; outcomes: FtOutcome[]; volume?: number; volume24h?: number;
};

export const ftUrl = (m: { slug?: string; address: string }) => `https://www.42.space/event/${m.address}`;
const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s.trim());
const pct = (x: number) => (x * 100 < 0.1 ? (x * 100).toFixed(3) : (x * 100).toFixed(2));

/** Live markets, most traded first, or those whose question matches the query. */
export async function fortyTwoMarkets(query?: string, limit = 8, category?: string): Promise<FtMarket[]> {
  const q = query?.trim().replace(/[%_]/g, " ").trim();
  const url = `${API}/markets?status=live&order=volume_24h&limit=${q ? 20 : Math.max(limit, 10)}${q ? `&title=${encodeURIComponent(`%${q}%`)}` : ""}${category ? `&category=${encodeURIComponent(category)}` : ""}`;
  const r = await getJson<{ data: FtMarket[] }>(url);
  const now = Date.now();
  return r.data.filter((m) => m.status === "live" && Date.parse(m.endDate) > now && /usdt/i.test(m.collateralSymbol)).slice(0, limit);
}

export async function fortyTwoMarket(address: string): Promise<FtMarket> {
  if (!isAddr(address)) throw new Error("A 42 market id is its contract address (0x...). Call partner_markets with app 42 to find one.");
  return getJson<FtMarket>(`${API}/markets/${getAddress(address.trim())}`, undefined, 10_000);
}

/** The pay-if-it-wins multiple at today's pool: payout per token over its price. */
const multiple = (o: FtOutcome) => (o.price > 0 ? o.payout / o.price : 0);

export async function fortyTwoRows(query?: string, category?: string): Promise<{ rows: ListRow[]; text: string }> {
  const cat = category?.trim() ? await fortyTwoCategory(category) : null;
  const ms = await fortyTwoMarkets(query, 6, cat?.name);
  if (!ms.length) throw new Error(query?.trim() ? `No live 42 market matches "${query.trim()}"${cat ? ` in ${cat.name}` : ""}.` : `No live 42 market${cat ? ` in ${cat.name}` : ""} right now.`);
  // 24h moves per outcome (42's stats API); a market whose stats fail just shows no move
  const moves = await Promise.all(ms.map((m) => fortyTwoChanges(m.address).catch(() => new Map<string, number>())));
  const mv = (x: number | undefined) => (x == null ? "" : `${x >= 0 ? "+" : ""}${x.toFixed(1)}% 24h`);
  const rows = ms.map((m, i): ListRow => {
    const top = [...m.outcomes].sort((a, b) => b.price - a.price)[0];
    const ch = top ? moves[i].get(top.tokenId) : undefined;
    return {
      title: m.question, sub: `${m.outcomes.length} outcomes · ends ${m.endDate.slice(0, 10)} · ${m.outcomes.slice(0, 3).map((o) => `${o.name} ${multiple(o).toFixed(1)}x`).join(", ")}`,
      right: top ? top.name.slice(0, 14) : "n/a", rightSub: ch != null ? `most backed, ${mv(ch)}` : "most backed", tone: ch == null || ch === 0 ? undefined : ch > 0 ? "ok" : "bad", img: m.image ?? null, href: ftUrl(m),
    };
  });
  const text = (cat ? `Category ${cat.name}. ` : "") + ms.map((m, i) => `"${m.question}" [market_id ${m.address}, ends ${m.endDate.slice(0, 10)}]: ` +
    m.outcomes.map((o) => `${o.name} ${pct(o.price)}¢ a token${moves[i].has(o.tokenId) ? ` (${mv(moves[i].get(o.tokenId))})` : ""}, pays about ${multiple(o).toFixed(1)}x if it wins`).join("; ")).join("\n");
  return { rows, text };
}

/** partner_markets app 42: query "categories" lists them, "leaderboard" shows top traders, else markets (optionally in a category). */
export async function fortyTwoList(query?: string, category?: string): Promise<{ rows: ListRow[]; text: string }> {
  const q = query?.trim().toLowerCase();
  if (q === "categories" || q === "category") return fortyTwoCategoryRows();
  if (q && /^(leaderboard|top traders?)$/.test(q)) return fortyTwoLeaderboardRows();
  return fortyTwoRows(query, category);
}

/** The outcome the user means: by name, else YES/NO on a two-way Yes/No market. */
export function pickOutcome<T extends { name?: string; title?: string }>(outcomes: T[], outcome: string | undefined, side: "yes" | "no" | undefined, app: string): T {
  const nm = (o: T) => String(o.name ?? o.title ?? "");
  const norm = (s: string) => s.toLowerCase().replace(/[_\s]+/g, " ").trim();
  const want = outcome?.trim() || (side ?? "");
  const n = norm(want);
  const hit = outcomes.find((o) => norm(nm(o)) === n) ?? (outcome ? outcomes.filter((o) => norm(nm(o)).includes(n) || n.includes(norm(nm(o)))) : []).at(0);
  if (hit) return hit;
  throw new Error(`Say which outcome to back on ${app}: ${outcomes.map(nm).join(", ")}. Pass it as outcome.`);
}

async function simMint(market: string, tokenId: bigint, amount: bigint) {
  const { result } = await evmClient("bnb").simulateContract({ address: FT_LENS, abi: LENS, functionName: "simulateMint", args: [getAddress(market), tokenId, amount, true, "0x", ftGuess(0n, fmtUnits(amount), 100n), 0n] });
  return { post: result[1], quote: result[2] };
}
async function simRedeem(market: string, tokenId: bigint, amount: bigint) {
  const { result } = await evmClient("bnb").simulateContract({ address: FT_LENS, abi: LENS, functionName: "simulateRedeem", args: [getAddress(market), tokenId, amount, true, "0x", "0x", 0n] });
  return result[2];
}

export type FtBetParams = { marketId: string; outcome?: string; side?: "yes" | "no"; usd: number };

export async function prepareFortyTwoBet(userId: string, p: FtBetParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await fortyTwoMarket(p.marketId);
  const o = pickOutcome(m.outcomes, p.outcome, p.side, "42");
  const dec = m.collateralDecimals ?? 18;
  const value = parseUnits(p.usd.toFixed(6), dec);
  const minsLeft = (Date.parse(m.endDate) - Date.now()) / 60_000;
  const router = await routerOk(m.address) ? routerQuote(null) : null;
  const rq = router ? routerQuote((p.usd * router.feeBps) / 10_000) : null;
  const checks: Check[] = await baseChecks(acct, p.usd);
  routerFeeCheck(checks, rq);
  checks.push({ name: "Market", ok: m.status === "live" && minsLeft > 5, detail: m.status !== "live" ? `42 says this market is ${m.status}` : minsLeft > 5 ? `Open on 42 until ${m.endDate.slice(0, 16).replace("T", " ")} UTC` : "Trading on 42 closes in a few minutes" });
  checks.push({ name: "Minimum", ok: p.usd >= MIN_FT_BET_USD, detail: `42 bets start at $${MIN_FT_BET_USD} here` });
  let sim: Awaited<ReturnType<typeof simMint>> | null = null;
  try { sim = await simMint(m.address, BigInt(o.tokenId), rq ? afterFee(value, rq.feeBps) : value); } catch (e) { checks.push({ name: "Quote", ok: false, detail: `42 could not price this: ${(e as Error).message.split("\n")[0]}` }); }
  const bal = await tokenBalance(BSC_USDT, from);
  checks.push({ name: "Balance", ok: bal >= value, detail: `${fmtUnits(bal).toFixed(2)} USDT on BNB Chain` });
  const plan = await feeCheck(userId, from, checks, 2, FT_GAS);
  const tokens = sim ? fmtUnits(sim.quote.otToUser) : null;
  const payout = sim ? fmtUnits((sim.post.payoutPerOt * sim.quote.otToUser) / 10n ** 18n) : null;
  const yesNo = /^(yes|no)$/i.test(o.name);
  const quote = {
    venue: "42", provider: "fortytwo", ...bnbChain(), marketId: getAddress(m.address), eventTitle: m.question, title: null, image: m.image ?? null, logo: "/partners/42.png",
    side: yesNo ? o.name.toLowerCase() : "yes", outcome: yesNo ? null : o.name, tokenId: o.tokenId, contractVersion: m.contractVersion,
    price: tokens ? p.usd / tokens : o.price, impliedPct: null, contracts: tokens, payoutIfWinUsd: payout, profitIfWinUsd: payout != null ? payout - p.usd : null,
    minContracts: sim ? fmtUnits((sim.quote.otToUser * (10000n - SLIPPAGE_BPS)) / 10000n) : null, minTokensRaw: sim ? ((sim.quote.otToUser * (10000n - SLIPPAGE_BPS)) / 10000n).toString() : null,
    valueRaw: value.toString(), payWith: "USDT", from, closeTime: m.endDate, url: ftUrl(m),
    payoutNote: "Winners share the whole pool, so the payout moves as others trade", router: rq, ...gasFields(plan),
    asOf: new Date().toISOString(), source: FT_SOURCE,
  };
  return insertIntent(acct, "bet", { ...p, venue: "42" }, quote, p.usd, checks, agent);
}

export async function runFortyTwoBet(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const m = await fortyTwoMarket(q.marketId);
  if (m.status !== "live" || Date.parse(m.endDate) < Date.now() + 60_000) throw new Error("This 42 market is no longer open. Nothing was sent.");
  const tokenId = BigInt(q.tokenId), value = BigInt(q.valueRaw);
  const router = routerAtRun(q);
  const net = router ? afterFee(value, router.feeBps) : value;
  const fresh = await simMint(m.address, tokenId, net);
  // the curve moved since the card: refuse rather than buy far fewer tokens than shown
  if (fresh.quote.otToUser < BigInt(q.minTokensRaw)) throw new Error("The price on 42 moved since the card was made. Nothing was sent; ask again.");
  const guess = ftGuess(fresh.quote.otToUser, fmtUnits(net));
  const calls = router
    ? await routerFtBuyCalls(router, m.collateralAddress || BSC_USDT, from, m.address, tokenId, value, BigInt(q.minTokensRaw), decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }], guess) as unknown as [bigint, bigint, bigint])
    : await ftBuyCalls(from, m.address, tokenId, value, BigInt(q.minTokensRaw), guess);
  return sendBnbCalls(userId, from, { intentId: it.id }, calls, "42", FT_GAS);
}

/** Approve USDT to the router if needed, then mint exactly `value` of USDT into the outcome token (at least minTokens). */
export async function ftBuyCalls(from: string, market: string, tokenId: bigint, value: bigint, minTokens: bigint, dataGuess: Hex): Promise<EvmCall[]> {
  const allowance = await evmClient("bnb").readContract({ address: BSC_USDT, abi: ERC20, functionName: "allowance", args: [getAddress(from), FT_ROUTER] });
  const calls: EvmCall[] = [];
  if (allowance < value) calls.push({ to: BSC_USDT, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [FT_ROUTER, value] }) });
  calls.push({ to: FT_ROUTER, data: encodeFunctionData({ abi: ROUTER, functionName: "swap", args: [getAddress(market), getAddress(from), tokenId,
    { isMint: true, amount: value, isExactIn: true, minOutOrMaxIn: minTokens }, "0x", dataGuess, zeroAddress, 0n] }) });
  return calls;
}

/** Approve the outcome token to the router if needed, then redeem `amount` of it for USDT (at least minOut). */
export async function ftSellCalls(from: string, market: string, tokenId: bigint, amount: bigint, minOut: bigint): Promise<EvmCall[]> {
  const m = getAddress(market);
  const allowance = await evmClient("bnb").readContract({ address: m, abi: OT, functionName: "allowance", args: [getAddress(from), FT_ROUTER, tokenId] });
  const calls: EvmCall[] = [];
  if (allowance < amount) calls.push({ to: m, data: encodeFunctionData({ abi: OT, functionName: "approve", args: [FT_ROUTER, tokenId, amount] }) });
  calls.push({ to: FT_ROUTER, data: encodeFunctionData({ abi: ROUTER, functionName: "swap", args: [m, getAddress(from), tokenId,
    { isMint: false, amount, isExactIn: true, minOutOrMaxIn: minOut }, "0x", "0x", zeroAddress, 0n] }) });
  return calls;
}

export { simMint as ftSimMint, simRedeem as ftSimRedeem };

export type FtSellParams = { marketId: string; outcome?: string; side?: "yes" | "no" };

export async function prepareFortyTwoSell(userId: string, p: FtSellParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await fortyTwoMarket(p.marketId);
  // trading is over: the only way out is claiming the winning tokens once the result is final
  if (m.status !== "live") return prepareFortyTwoClaim(userId, p, agent, m);
  const held = await Promise.all(m.outcomes.map(async (o) => ({ o, raw: await evmClient("bnb").readContract({ address: getAddress(m.address), abi: OT, functionName: "balanceOf", args: [getAddress(from), BigInt(o.tokenId)] }) })));
  const mine = held.filter((h) => h.raw > 0n);
  const pick = p.outcome || p.side ? held.find((h) => h.o === pickOutcome(m.outcomes, p.outcome, p.side, "42")) : mine.length === 1 ? mine[0] : null;
  if (!pick) throw new Error(mine.length ? `You hold more than one outcome here: ${mine.map((h) => h.o.name).join(", ")}. Say which to sell.` : "You hold no tokens of this 42 market.");
  const rq = await routerOk(m.address) ? routerQuote(null) : null;
  const checks: Check[] = await baseChecks(acct, 0);
  routerFeeCheck(checks, rq);
  checks.push({ name: "Holding", ok: pick.raw > 0n, detail: pick.raw > 0n ? `${fmtUnits(pick.raw).toFixed(2)} ${pick.o.name} tokens` : `No ${pick.o.name} tokens in this wallet` });
  checks.push({ name: "Market", ok: m.status === "live", detail: m.status === "live" ? "Open for selling on 42" : `42 says this market is ${m.status}; ask to claim once the result is final` });
  let out: bigint | null = null;
  if (pick.raw > 0n && m.status === "live") {
    try { out = (await simRedeem(m.address, BigInt(pick.o.tokenId), pick.raw)).collateralToUser; if (rq) out = afterFee(out, rq.feeBps); } catch (e) { checks.push({ name: "Quote", ok: false, detail: `42 could not price this: ${(e as Error).message.split("\n")[0]}` }); }
  }
  const plan = await feeCheck(userId, from, checks, 2, FT_GAS);
  const yesNo = /^(yes|no)$/i.test(pick.o.name);
  const value = out != null ? fmtUnits(out) : null;
  const quote = {
    venue: "42", provider: "fortytwo", ...bnbChain(), marketId: getAddress(m.address), eventTitle: m.question, title: null, image: m.image ?? null, logo: "/partners/42.png",
    side: yesNo ? pick.o.name.toLowerCase() : "yes", outcome: yesNo ? null : pick.o.name, tokenId: pick.o.tokenId, contracts: fmtUnits(pick.raw), amountRaw: pick.raw.toString(),
    sellPrice: value != null && pick.raw > 0n ? value / fmtUnits(pick.raw) : null, valueUsd: value, minOutRaw: out != null ? ((out * (10000n - SLIPPAGE_BPS)) / 10000n).toString() : null,
    payOut: "USDT", from, url: ftUrl(m), holdNote: "Selling before the end pays 42's redeem tax", router: rq, ...gasFields(plan), asOf: new Date().toISOString(), source: FT_SOURCE,
  };
  return insertIntent(acct, "bet_sell", { ...p, venue: "42" }, quote, 0, checks, agent);
}

export async function runFortyTwoSell(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  if (q.claim) return runFortyTwoClaim(userId, it);
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const market = getAddress(q.marketId), tokenId = BigInt(q.tokenId);
  const have = await evmClient("bnb").readContract({ address: market, abi: OT, functionName: "balanceOf", args: [getAddress(from), tokenId] });
  const amount = have < BigInt(q.amountRaw) ? have : BigInt(q.amountRaw);
  if (amount <= 0n) throw new Error("No tokens of this outcome left in the wallet.");
  const router = routerAtRun(q);
  const gross = (await simRedeem(market, tokenId, amount)).collateralToUser;
  const fresh = router ? afterFee(gross, router.feeBps) : gross;
  const floor = (BigInt(q.minOutRaw) * amount) / BigInt(q.amountRaw);
  if (fresh < floor) throw new Error("The price on 42 moved since the card was made. Nothing was sent; ask again.");
  const calls = router ? await routerFtSellCalls(router, from, market, tokenId, amount, floor) : await ftSellCalls(from, market, tokenId, amount, floor);
  return sendBnbCalls(userId, from, { intentId: it.id }, calls, "42", FT_GAS);
}
