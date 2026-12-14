/**
 * Myriad Markets on BNB Chain. Two kinds of market: AMM markets (USDT) that trade straight on Myriad's
 * PredictionMarket contract, and order-book markets (USD1) that need a Myriad account and API login.
 * Warhol lists both from Myriad's public API (api-v2.myriadprotocol.com, no key) and trades the AMM ones on chain
 * from the user's own address: approve the token, then buy(marketId, outcomeId, minShares, value); selling is
 * sell(marketId, outcomeId, value, maxShares). A winning share pays 1 token when the market resolves.
 * Addresses: docs.myriad.markets/builders/myriad-api-reference (AMM contracts, BNB Smart Chain), checked on chain
 * 15 Dec 2026: calcBuyAmount matches the API's own quote and its calldata uses the same buy selector.
 */
import { encodeFunctionData, getAddress, parseAbi, parseUnits } from "viem";
import { evmClient, type EvmCall } from "./evm";
import { ensureEvmAddress, getAccount } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";
import { ERC20, bnbChain, feeCheck, fmtUnits, gasFields, getJson, sendBnbCalls, tokenBalance } from "./bnb-bets";
import { pickOutcome } from "./fortytwo";
import type { ListRow } from "./partner-markets";

const API = "https://api-v2.myriadprotocol.com";
export const MYRIAD_SOURCE = "Myriad API (api-v2.myriadprotocol.com) and Myriad's PredictionMarket contract on BNB Chain";
export const MYRIAD_PM = "0x39E66eE6b2ddaf4DEfDEd3038E0162180dbeF340" as const;
export const MIN_MYRIAD_BET_USD = 1;
const SLIPPAGE_BPS = 300n;
const PM = parseAbi([
  "function buy(uint256 marketId, uint256 outcomeId, uint256 minOutcomeSharesToBuy, uint256 value)",
  "function sell(uint256 marketId, uint256 outcomeId, uint256 value, uint256 maxOutcomeSharesToSell)",
  "function calcBuyAmount(uint256 amount, uint256 marketId, uint256 outcomeId) view returns (uint256)",
  "function calcSellAmount(uint256 amount, uint256 marketId, uint256 outcomeId) view returns (uint256)",
  "function getMarketData(uint256 marketId) view returns (uint8 state, uint256 closesAt, uint256 liquidity, uint256 balance, uint256 sharesAvailable, int256 resolvedOutcomeId)",
  "function getMarketAltData(uint256 marketId) view returns (uint256 buyFee, bytes32 questionId, uint256 questionIdUint, address token, uint256 buyTreasuryFee, address treasury, address realitio, uint256 realitioTimeout, address manager)",
  "function getUserMarketShares(uint256 marketId, address user) view returns (uint256 liquidity, uint256[] outcomes)",
]);

type MyOutcome = { id: number; title: string; price: number; bestBid?: number | null; bestAsk?: number | null };
export type MyMarket = {
  id: number; networkId: number; slug: string; title: string; state: string; expiresAt: string; tradingModel: "amm" | "ob"; imageUrl?: string | null;
  token: { address: string; symbol: string; decimals: number }; volume24h?: number; volume?: number; liquidity?: number; outcomes: MyOutcome[];
  fees?: { buy?: { fee?: number } };
};

export const myriadUrl = (m: { slug: string }) => `https://myriad.markets/markets/${m.slug}`;

/** Open BNB Chain markets, AMM ones (Warhol can bet) first, then by volume; filtered by a query on the title. */
export async function myriadMarkets(query?: string, limit = 8): Promise<MyMarket[]> {
  const r = await getJson<{ data: MyMarket[] }>(`${API}/markets?network_id=56&state=open&trading_model=all&limit=100`);
  const words = (query ?? "").toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const hit = (m: MyMarket) => !words.length || words.every((w) => `${m.title} ${m.outcomes.map((o) => o.title).join(" ")}`.toLowerCase().includes(w));
  return r.data.filter((m) => m.state === "open" && hit(m))
    .sort((a, b) => (a.tradingModel === b.tradingModel ? (b.volume ?? 0) - (a.volume ?? 0) : a.tradingModel === "amm" ? -1 : 1)).slice(0, limit);
}

export async function myriadMarket(id: string | number): Promise<MyMarket> {
  if (!/^\d+$/.test(String(id).trim())) throw new Error("A Myriad market id is a number. Call partner_markets with app myriad to find one.");
  // the list is the truth for ids (order-book and AMM markets have separate id ranges in the single-market route)
  const listed = (await getJson<{ data: MyMarket[] }>(`${API}/markets?network_id=56&state=open&trading_model=all&limit=100`)).data.find((m) => String(m.id) === String(id).trim());
  if (listed?.tradingModel === "ob") return listed;
  const m = await getJson<MyMarket>(`${API}/markets/${String(id).trim()}?network_id=56`, undefined, 10_000);
  if (String(m.id) !== String(id).trim() || m.tradingModel !== "amm") throw new Error(`Myriad has no open AMM market ${id} on BNB Chain. Call partner_markets with app myriad to find one.`);
  return m;
}

export async function myriadRows(query?: string): Promise<{ rows: ListRow[]; text: string }> {
  const ms = await myriadMarkets(query, 6);
  if (!ms.length) throw new Error(`No open Myriad market on BNB Chain matches "${query ?? ""}".`);
  const rows = ms.map((m): ListRow => {
    const a = m.outcomes[0];
    return {
      title: m.title, sub: `market ${m.id} · ${m.token.symbol} · ${m.tradingModel === "amm" ? "bet from Warhol" : "order book, on myriad.markets"} · ${m.outcomes.map((o) => `${o.title} ${Math.round(o.price * 100)}¢`).join(", ")}`,
      right: a ? `${Math.round(a.price * 100)}¢` : "n/a", rightSub: a?.title.slice(0, 12) ?? "", img: m.imageUrl ?? null, href: myriadUrl(m),
    };
  });
  const text = ms.map((m) => `"${m.title}" [market_id ${m.id}, ${m.tradingModel === "amm" ? `AMM, ${m.token.symbol}, bettable` : "order book, view only"}]: ${m.outcomes.map((o) => `${o.title} ${(o.price * 100).toFixed(1)}¢`).join(", ")}`).join("\n");
  return { rows, text };
}

/** Largest value (token units) whose sale needs at most `shares`: calcSellAmount is value -> shares, so search it. */
async function sellValueFor(marketId: bigint, outcomeId: bigint, shares: bigint): Promise<bigint> {
  const c = evmClient("bnb");
  const need = (v: bigint) => c.readContract({ address: MYRIAD_PM, abi: PM, functionName: "calcSellAmount", args: [v, marketId, outcomeId] }).catch(() => shares + 1n);
  let lo = 0n, hi = shares;
  for (let i = 0; i < 40 && hi - lo > 10n ** 12n; i++) {
    const mid = (lo + hi) / 2n;
    if ((await need(mid)) <= shares) lo = mid; else hi = mid;
  }
  return lo;
}

async function onChain(marketId: bigint) {
  const c = evmClient("bnb");
  const [data, alt] = await Promise.all([
    c.readContract({ address: MYRIAD_PM, abi: PM, functionName: "getMarketData", args: [marketId] }),
    c.readContract({ address: MYRIAD_PM, abi: PM, functionName: "getMarketAltData", args: [marketId] }),
  ]);
  return { open: data[0] === 0 && Number(data[1]) * 1000 > Date.now() + 60_000, closesAt: new Date(Number(data[1]) * 1000).toISOString(), token: getAddress(alt[3]) };
}

export type MyBetParams = { marketId: string; outcome?: string; side?: "yes" | "no"; usd: number };

export async function prepareMyriadBet(userId: string, p: MyBetParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await myriadMarket(p.marketId);
  if (m.networkId !== 56) throw new Error("That Myriad market is not on BNB Chain.");
  if (m.tradingModel !== "amm") throw new Error(`Myriad market ${m.id} trades on Myriad's order book, which needs a Myriad account; open it at ${myriadUrl(m)}. Warhol bets on Myriad's AMM markets (partner_markets app myriad marks them).`);
  const o = pickOutcome(m.outcomes, p.outcome, p.side, "Myriad");
  const id = BigInt(m.id), oid = BigInt(o.id);
  const chain = await onChain(id);
  if (chain.token.toLowerCase() !== m.token.address.toLowerCase()) throw new Error("Myriad's API and contract disagree on this market's token. Nothing was prepared.");
  const dec = m.token.decimals ?? 18, value = parseUnits(p.usd.toFixed(6), dec);
  const checks: Check[] = await baseChecks(acct, p.usd);
  checks.push({ name: "Market", ok: chain.open, detail: chain.open ? "Open for trading on Myriad" : "Myriad has closed this market" });
  checks.push({ name: "Minimum", ok: p.usd >= MIN_MYRIAD_BET_USD, detail: `Myriad bets start at $${MIN_MYRIAD_BET_USD} here` });
  let shares: bigint | null = null;
  try { shares = await evmClient("bnb").readContract({ address: MYRIAD_PM, abi: PM, functionName: "calcBuyAmount", args: [value, id, oid] }); } catch (e) { checks.push({ name: "Quote", ok: false, detail: `Myriad could not price this: ${(e as Error).message.split("\n")[0]}` }); }
  const bal = await tokenBalance(chain.token, from);
  checks.push({ name: "Balance", ok: bal >= value, detail: `${fmtUnits(bal, dec).toFixed(2)} ${m.token.symbol} on BNB Chain` });
  const plan = await feeCheck(userId, from, checks, 2);
  const n = shares != null ? fmtUnits(shares, dec) : null;
  const yesNo = /^(yes|no)$/i.test(o.title);
  const quote = {
    venue: "Myriad", provider: "myriad", ...bnbChain(), marketId: m.id, outcomeId: o.id, eventTitle: m.title, title: null, image: m.imageUrl ?? null, logo: "/partners/myriad.png",
    side: yesNo ? o.title.toLowerCase() : "yes", outcome: yesNo ? null : o.title, price: n ? p.usd / n : o.price, impliedPct: o.price * 100,
    contracts: n, payoutIfWinUsd: n, profitIfWinUsd: n != null ? n - p.usd : null, feePct: (m.fees?.buy?.fee ?? 0) * 100,
    minSharesRaw: shares != null ? ((shares * (10000n - SLIPPAGE_BPS)) / 10000n).toString() : null, valueRaw: value.toString(), token: chain.token, decimals: dec,
    payWith: m.token.symbol, from, closeTime: chain.closesAt.startsWith("2100") ? null : chain.closesAt, url: myriadUrl(m), ...gasFields(plan),
    asOf: new Date().toISOString(), source: MYRIAD_SOURCE,
  };
  return insertIntent(acct, "bet", { ...p, venue: "myriad" }, quote, p.usd, checks, agent);
}

export async function runMyriadBet(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const id = BigInt(q.marketId), oid = BigInt(q.outcomeId), value = BigInt(q.valueRaw);
  const chain = await onChain(id);
  if (!chain.open) throw new Error("Myriad has closed this market. Nothing was sent.");
  if (chain.token.toLowerCase() !== String(q.token).toLowerCase()) throw new Error("This Myriad market's token changed. Nothing was sent.");
  const c = evmClient("bnb");
  const shares = await c.readContract({ address: MYRIAD_PM, abi: PM, functionName: "calcBuyAmount", args: [value, id, oid] });
  if (shares < BigInt(q.minSharesRaw)) throw new Error("The price on Myriad moved since the card was made. Nothing was sent; ask again.");
  return sendBnbCalls(userId, from, { intentId: it.id }, await myriadBuyCalls(from, chain.token, id, oid, value, BigInt(q.minSharesRaw)), "Myriad");
}

/** Approve the market's token to PredictionMarket if needed, then buy `value` of the outcome (at least minShares). */
export async function myriadBuyCalls(from: string, token: `0x${string}`, id: bigint, oid: bigint, value: bigint, minShares: bigint): Promise<EvmCall[]> {
  const allowance = await evmClient("bnb").readContract({ address: token, abi: ERC20, functionName: "allowance", args: [getAddress(from), MYRIAD_PM] });
  const calls: EvmCall[] = [];
  if (allowance < value) calls.push({ to: token, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [MYRIAD_PM, value] }) });
  calls.push({ to: MYRIAD_PM, data: encodeFunctionData({ abi: PM, functionName: "buy", args: [id, oid, minShares, value] }) });
  return calls;
}

export const myriadSellCall = (id: bigint, oid: bigint, value: bigint, shares: bigint): EvmCall => ({ to: MYRIAD_PM, data: encodeFunctionData({ abi: PM, functionName: "sell", args: [id, oid, value, shares] }) });
export { sellValueFor as myriadSellValueFor };

export type MySellParams = { marketId: string; outcome?: string; side?: "yes" | "no" };

export async function prepareMyriadSell(userId: string, p: MySellParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await myriadMarket(p.marketId);
  if (m.tradingModel !== "amm") throw new Error(`Myriad market ${m.id} trades on Myriad's order book; sell it at ${myriadUrl(m)}.`);
  const id = BigInt(m.id);
  const [, held] = await evmClient("bnb").readContract({ address: MYRIAD_PM, abi: PM, functionName: "getUserMarketShares", args: [id, getAddress(from)] });
  const mine = m.outcomes.filter((o) => (held[o.id] ?? 0n) > 0n);
  const o = p.outcome || p.side ? pickOutcome(m.outcomes, p.outcome, p.side, "Myriad") : mine.length === 1 ? mine[0] : null;
  if (!o) throw new Error(mine.length ? `You hold more than one outcome here: ${mine.map((x) => x.title).join(", ")}. Say which to sell.` : "You hold no shares in this Myriad market.");
  const shares = held[o.id] ?? 0n, dec = m.token.decimals ?? 18;
  const chain = await onChain(id);
  const checks: Check[] = await baseChecks(acct, 0);
  checks.push({ name: "Holding", ok: shares > 0n, detail: shares > 0n ? `${fmtUnits(shares, dec).toFixed(2)} ${o.title} shares` : `No ${o.title} shares in this wallet` });
  checks.push({ name: "Market", ok: chain.open, detail: chain.open ? "Open for selling on Myriad" : "Myriad has closed this market; claim any winnings on myriad.markets" });
  const value = shares > 0n && chain.open ? await sellValueFor(id, BigInt(o.id), shares) : 0n;
  if (shares > 0n && chain.open && value <= 0n) checks.push({ name: "Quote", ok: false, detail: "Myriad could not price this sale" });
  const plan = await feeCheck(userId, from, checks, 1);
  const yesNo = /^(yes|no)$/i.test(o.title);
  const v = fmtUnits(value, dec);
  const quote = {
    venue: "Myriad", provider: "myriad", ...bnbChain(), marketId: m.id, outcomeId: o.id, eventTitle: m.title, title: null, image: m.imageUrl ?? null, logo: "/partners/myriad.png",
    side: yesNo ? o.title.toLowerCase() : "yes", outcome: yesNo ? null : o.title, contracts: fmtUnits(shares, dec), sharesRaw: shares.toString(),
    valueRaw: value.toString(), valueUsd: v, sellPrice: shares > 0n ? v / fmtUnits(shares, dec) : null, payOut: m.token.symbol, from, url: myriadUrl(m), ...gasFields(plan),
    asOf: new Date().toISOString(), source: MYRIAD_SOURCE,
  };
  return insertIntent(acct, "bet_sell", { ...p, venue: "myriad" }, quote, 0, checks, agent);
}

export async function runMyriadSell(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const id = BigInt(q.marketId), oid = BigInt(q.outcomeId);
  if (!(await onChain(id)).open) throw new Error("Myriad has closed this market. Nothing was sent.");
  const [, held] = await evmClient("bnb").readContract({ address: MYRIAD_PM, abi: PM, functionName: "getUserMarketShares", args: [id, getAddress(from)] });
  const shares = held[Number(oid)] ?? 0n;
  if (shares <= 0n) throw new Error("No shares of this outcome left in the wallet.");
  const value = await sellValueFor(id, oid, shares);
  // refuse a fill far below the card (3%)
  if (value * 10000n < BigInt(q.valueRaw) * (10000n - SLIPPAGE_BPS) * shares / BigInt(q.sharesRaw)) throw new Error("The price on Myriad moved since the card was made. Nothing was sent; ask again.");
  return sendBnbCalls(userId, from, { intentId: it.id }, [myriadSellCall(id, oid, value, shares)], "Myriad");
}
