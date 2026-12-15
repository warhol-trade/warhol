/**
 * predict.fun (BNB Chain prediction markets, YZi Labs-backed): browse markets, and buy YES or NO with USDT from the
 * user's own EVM address. Orders are EIP-712 messages signed by the user's key (the signer allows only predict.fun's
 * four exchange domains on BNB Chain); the order book matches them off-chain and the exchange settles on chain.
 * Login: the user's key signs predict.fun's auth message (EIP-191) for a 24-hour JWT, kept in memory.
 * Amount math follows predict.fun's SDK (getMarketOrderAmountsByValue with isMinAmountOut).
 * Docs: dev.predict.fun (order signing, approvals, place orders, fees), read 13 Dec 2026.
 */
import { encodeFunctionData, formatUnits, getAddress, hashTypedData, parseAbi, parseUnits, type TypedDataDefinition } from "viem";
import { CHAINS } from "./chains/registry";
import { backend } from "./signer";
import { encodeTyped } from "./evm-sign";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";

const API = "https://api.predict.fun/v1";
export const PREDICTFUN_SOURCE = "predict.fun API (api.predict.fun)";
const USDT = "0x55d398326f99059fF775485246999027B3197955" as const;
const ONE = 10n ** 18n;
const SLIPPAGE_BPS = 200n;
export const MIN_PREDICTFUN_BET_USD = 1;

const EXCHANGE = (negRisk: boolean, yieldBearing: boolean): `0x${string}` =>
  negRisk ? (yieldBearing ? "0x8A289d458f5a134bA40015085A8F50Ffb681B41d" : "0x365fb81bd4A24D6303cd2F19c349dE6894D8d58A")
    : (yieldBearing ? "0x6bEb5a40C032AFc305961162d8204CDA16DECFa5" : "0x8BC070BEdAB741406F4B1Eb65A72bee27894B689");
const ABI = parseAbi(["function approve(address,uint256) returns (bool)", "function allowance(address,address) view returns (uint256)", "function balanceOf(address) view returns (uint256)"]);

const key = () => {
  const k = process.env.PREDICT_API_KEY;
  if (!k) throw new Error("predict.fun is not connected on this server yet");
  return k;
};
async function pf<T>(path: string, init?: RequestInit & { jwt?: string }): Promise<T> {
  const r = await fetch(API + path, {
    ...init,
    headers: { "x-api-key": key(), "content-type": "application/json", ...(init?.jwt ? { authorization: `Bearer ${init.jwt}` } : {}), ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(15_000), cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { success?: boolean; data?: T; message?: string; error?: string };
  if (!r.ok || j.success === false) throw new Error(`predict.fun: ${j.message ?? j.error ?? r.status}`);
  return j.data as T;
}

type Outcome = { name: string; indexSet: number; onChainId: string };
export type PfMarket = {
  id: number; title: string; question: string; imageUrl?: string | null; tradingStatus: string; status: string; isNegRisk: boolean; isYieldBearing: boolean;
  feeRateBps: number; decimalPrecision: number; outcomes: Outcome[]; categorySlug?: string;
};
type Book = { asks: [number, number][]; bids: [number, number][] };

/** When a market's event ends (its category's endsAt), cached an hour. */
const endsCache = new Map<string, { at: number; v: string | null }>();
async function endsAt(slug?: string | null): Promise<string | null> {
  if (!slug) return null;
  const hit = endsCache.get(slug);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.v;
  const v = await pf<{ endsAt?: string | null }>(`/categories/${encodeURIComponent(slug)}`).then((c) => c?.endsAt ?? null).catch(() => null);
  endsCache.set(slug, { at: Date.now(), v });
  return v;
}

export const pfUrl = (m: { categorySlug?: string | null }) => (m.categorySlug ? `https://predict.fun/market/${m.categorySlug}` : "https://predict.fun");

/** Open markets matching a search, or the most traded ones; each with its YES price (best ask). */
export async function predictfunMarkets(query?: string, limit = 8) {
  let markets: (PfMarket & { categoryTitle?: string })[];
  if (query?.trim()) {
    const r = await pf<{ categories: { title: string; markets: PfMarket[] }[]; markets?: PfMarket[] }>(`/search?query=${encodeURIComponent(query.trim())}&limit=${limit}`);
    markets = [...(r.categories ?? []).flatMap((c) => c.markets.map((m) => ({ ...m, categoryTitle: c.title }))), ...(r.markets ?? [])];
  } else {
    const r = await pf<{ title: string; markets: PfMarket[] }[]>(`/categories?first=${limit}&status=OPEN&sort=VOLUME_24H_DESC`);
    markets = r.flatMap((c) => c.markets.map((m) => ({ ...m, categoryTitle: c.title })));
  }
  const open = markets.filter((m) => m.tradingStatus === "OPEN").slice(0, limit * 2);
  const quotes = open.length ? await pf<Record<string, { bestAsk?: { price: number } | null; bestBid?: { price: number } | null }> | { marketId: number; bestAsk?: { price: number } | null; bestBid?: { price: number } | null }[]>(`/markets/quotes?ids=${open.map((m) => m.id).join(",")}`).catch(() => null) : null;
  const qOf = (id: number) => Array.isArray(quotes) ? quotes.find((q) => q.marketId === id) : (quotes as Record<string, { bestAsk?: { price: number } | null; bestBid?: { price: number } | null }> | null)?.[String(id)];
  const rows = open.map((m) => {
    const q = qOf(m.id);
    const yes = q?.bestAsk?.price ?? null, bid = q?.bestBid?.price ?? null;
    return { id: m.id, title: m.categoryTitle && m.categoryTitle !== m.question ? `${m.categoryTitle}: ${m.title}` : m.question, question: m.question, yes, no: bid != null ? Math.round((1 - bid) * 1000) / 1000 : null, image: m.imageUrl ?? null, url: pfUrl(m) };
  });
  // markets someone is selling into come first: an empty book (often a match about to end) cannot be bet on right now
  const sellers = (r: { yes: number | null; no: number | null }) => (r.yes != null ? 1 : 0) + (r.no != null ? 1 : 0);
  rows.sort((x, y) => sellers(y) - sellers(x));
  return {
    markets: rows,
    source: PREDICTFUN_SOURCE, asOf: new Date().toISOString(),
  };
}

export async function predictfunMarket(id: number | string): Promise<PfMarket> {
  return pf<PfMarket>(`/markets/${encodeURIComponent(String(id))}`);
}

/** The book for one outcome: YES as sent; NO is YES with sides swapped and prices replaced by 1 - p (predict.fun docs). */
export async function outcomeAsks(marketId: number, side: "yes" | "no"): Promise<[number, number][]> {
  const b = await pf<Book>(`/markets/${marketId}/orderbook`);
  if (side === "yes") return [...b.asks].sort((x, y) => x[0] - y[0]);
  return b.bids.map(([p, q]) => [Math.round((1 - p) * 1e6) / 1e6, q] as [number, number]).sort((x, y) => x[0] - y[0]);
}

const sig5 = (n: bigint) => { const s = n.toString(); const ex = s.length - 5; if (ex <= 0) return n; const d = 10n ** BigInt(ex); return (n / d) * d; };
const wei = (x: number) => parseUnits(x.toString(), 18);

/** predict.fun SDK's market buy by value with isMinAmountOut: expected cost and shares at the worst tier, less slippage. */
export function marketBuyAmounts(asks: [number, number][], valueWei: bigint, slippageBps = SLIPPAGE_BPS) {
  let shares = 0n, spent = 0n;
  for (const [p, q] of asks) {
    const remaining = valueWei - spent;
    if (remaining <= 0n) break;
    const pw = wei(p), qw = wei(q), tier = (pw * qw) / ONE;
    if (tier <= remaining) { shares += qw; spent += tier; continue; }
    const part = pw > 0n ? (remaining * ONE) / pw : 0n;
    shares += part; spent += (pw * part) / ONE;
  }
  const qty = sig5(shares);
  if (qty < 10n ** 16n) throw new Error("Not enough on predict.fun's order book for this bet right now");
  let filled = 0n, cost = 0n, last = 0n;
  for (const [p, q] of asks) {
    const left = qty - filled;
    if (left <= 0n) break;
    const pw = wei(p), qw = wei(q), take = left < qw ? left : qw;
    filled += take; cost += pw * take; last = pw;
  }
  const makerAmount = cost / ONE;
  const signedShares = last > 0n ? cost / last : 0n;
  const takerAmount = (signedShares * (10000n - slippageBps)) / 10000n;
  return { makerAmount, takerAmount, pricePerShare: filled > 0n ? cost / filled : 0n, shares: filled, lastPrice: last, slippageBps };
}

export function orderTyped(m: PfMarket, o: Record<string, string | number>): TypedDataDefinition {
  return {
    domain: { name: "predict.fun CTF Exchange", version: "1", chainId: 56, verifyingContract: EXCHANGE(m.isNegRisk, m.isYieldBearing) },
    primaryType: "Order",
    types: {
      Order: [
        { name: "salt", type: "uint256" }, { name: "maker", type: "address" }, { name: "signer", type: "address" }, { name: "taker", type: "address" },
        { name: "tokenId", type: "uint256" }, { name: "makerAmount", type: "uint256" }, { name: "takerAmount", type: "uint256" }, { name: "expiration", type: "uint256" },
        { name: "nonce", type: "uint256" }, { name: "feeRateBps", type: "uint256" }, { name: "side", type: "uint8" }, { name: "signatureType", type: "uint8" },
      ],
    },
    message: {
      salt: BigInt(o.salt), maker: o.maker as `0x${string}`, signer: o.signer as `0x${string}`, taker: o.taker as `0x${string}`, tokenId: BigInt(o.tokenId),
      makerAmount: BigInt(o.makerAmount), takerAmount: BigInt(o.takerAmount), expiration: BigInt(o.expiration), nonce: BigInt(o.nonce),
      feeRateBps: BigInt(o.feeRateBps), side: Number(o.side), signatureType: Number(o.signatureType),
    },
  };
}

const jwts = new Map<string, { jwt: string; until: number }>();
async function login(userId: string, from: string, scope: { intentId: string }): Promise<string> {
  const k = from.toLowerCase(), c = jwts.get(k);
  if (c && c.until > Date.now()) return c.jwt;
  const { message } = await pf<{ message: string }>("/auth/message");
  const [sig] = await backend().signEvm({ userId }, scope, "evm_message", [new Uint8Array(Buffer.from(message, "utf8"))]);
  const { token } = await pf<{ token: string }>("/auth", { method: "POST", body: JSON.stringify({ signer: getAddress(from), message, signature: "0x" + Buffer.from(sig).toString("hex") }) });
  jwts.set(k, { jwt: token, until: Date.now() + 23 * 3600_000 });
  return token;
}

/**
 * Why a bet cannot fill, in words a user can act on: nobody selling this side (common as a match ends), or only a
 * small amount for sale; with the other side's price when it has sellers.
 */
async function thinBookDetail(marketId: number, side: "yes" | "no", asks: [number, number][]): Promise<string> {
  const S = side.toUpperCase(), O = side === "yes" ? "NO" : "YES";
  const forSale = asks.reduce((t, [p, q]) => t + p * q, 0);
  const other = await outcomeAsks(marketId, side === "yes" ? "no" : "yes").catch(() => [] as [number, number][]);
  const alt = other.length ? ` ${O} is for sale at ${Math.round(other[0][0] * 100)}¢.` : "";
  if (forSale < 0.01) return `Nobody is selling ${S} on predict.fun for this market right now (this often happens as a match ends).${alt} Or pick another market.`;
  return `Only about $${forSale.toFixed(2)} of ${S} is for sale on predict.fun right now: bet that much or less.${alt}`;
}

export type PfBetParams = { marketId: string; side: "yes" | "no"; usd: number };

export async function preparePredictfunBet(userId: string, p: PfBetParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await predictfunMarket(p.marketId);
  const outcome = m.outcomes.find((o) => o.indexSet === (p.side === "yes" ? 1 : 2));
  if (!outcome) throw new Error("This predict.fun market has no YES/NO outcome to buy");
  const value = parseUnits(p.usd.toFixed(6), 18);
  const checks: Check[] = await baseChecks(acct, p.usd);
  checks.push({ name: "Market", ok: m.tradingStatus === "OPEN", detail: m.tradingStatus === "OPEN" ? "Open for trading on predict.fun" : `predict.fun says ${m.tradingStatus.toLowerCase()}` });
  checks.push({ name: "Minimum", ok: p.usd >= MIN_PREDICTFUN_BET_USD, detail: `predict.fun bets start at $${MIN_PREDICTFUN_BET_USD}` });
  let amt: ReturnType<typeof marketBuyAmounts> | null = null;
  const asks = await outcomeAsks(m.id, p.side).catch(() => [] as [number, number][]);
  try { amt = marketBuyAmounts(asks, value); } catch { checks.push({ name: "Order book", ok: false, detail: await thinBookDetail(m.id, p.side, asks) }); }
  const usdtRaw = await evmClient("bnb").readContract({ address: USDT, abi: ABI, functionName: "balanceOf", args: [getAddress(from)] });
  const usdt = Number(formatUnits(usdtRaw, 18));
  checks.push({ name: "Balance", ok: usdtRaw >= value, detail: `${usdt.toFixed(2)} USDT on BNB Chain` });
  const fees = await feeFields("bnb");
  const plan = checks.every((x) => x.ok) ? await planEvmGas(userId, "bnb", from, 80_000n * feeOf(fees) * 13n / 10n, 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.ok ? `${plan.detail} (for the one-time USDT approval)` : plan.detail });
  const price = amt ? Number(formatUnits(amt.pricePerShare, 18)) : null;
  const shares = amt ? Number(formatUnits(amt.shares, 18)) : null;
  // taker fee, taken in shares: rate × min(p, 1-p) × shares / p (predict.fun fees doc)
  const feeShares = price && shares ? (m.feeRateBps / 10000) * Math.min(price, 1 - price) * shares / price : 0;
  const payout = shares != null ? shares - feeShares : null;
  const closeTime = await endsAt(m.categorySlug);
  const quote = {
    venue: "predict.fun", provider: "predictfun", closeTime, chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo,
    marketId: m.id, eventTitle: m.question, title: m.title !== m.question ? m.title : null, side: p.side, image: m.imageUrl ?? null, logo: "/partners/predict.png",
    price, impliedPct: price != null ? price * 100 : null, contracts: payout, payoutIfWinUsd: payout, profitIfWinUsd: payout != null ? payout - p.usd : null,
    minContracts: amt ? Number(formatUnits(amt.takerAmount, 18)) : null, feeRateBps: m.feeRateBps, payWith: "USDT", from,
    url: pfUrl(m), gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
    asOf: new Date().toISOString(), source: PREDICTFUN_SOURCE,
  };
  return insertIntent(acct, "bet", { ...p, venue: "predict.fun" }, quote, p.usd, checks, agent);
}

/** Approve (if needed), sign the market order with the user's key, send it; returns predict.fun's order hash. */
export async function runPredictfunBet(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const p = it.params as unknown as PfBetParams;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const m = await predictfunMarket(q.marketId);
  if (m.tradingStatus !== "OPEN") throw new Error(`predict.fun says this market is ${m.tradingStatus.toLowerCase()}. Nothing was sent.`);
  const outcome = m.outcomes.find((o) => o.indexSet === (p.side === "yes" ? 1 : 2))!;
  const value = parseUnits(p.usd.toFixed(6), 18);
  const amt = marketBuyAmounts(await outcomeAsks(m.id, p.side), value);
  // the price moved too far since the card: refuse rather than buy far fewer shares than shown
  if (q.minContracts && Number(formatUnits(amt.takerAmount, 18)) < Number(q.minContracts) * 0.97) throw new Error("The price moved since the card was made. Nothing was sent; ask again.");
  const exchange = EXCHANGE(m.isNegRisk, m.isYieldBearing);
  const allowance = await evmClient("bnb").readContract({ address: USDT, abi: ABI, functionName: "allowance", args: [getAddress(from), exchange] });
  if (allowance < amt.makerAmount) {
    const call: EvmCall = { to: USDT, data: encodeFunctionData({ abi: ABI, functionName: "approve", args: [exchange, amt.makerAmount] }) };
    const est = await estimateCost("bnb", from, call);
    const plan = await planEvmGas(userId, "bnb", from, est.costWei, 0n);
    if (!plan.ok) throw new Error(plan.detail);
    await ensureEvmGas(userId, "bnb", from, plan, scope);
    const { hash } = await evmSend("bnb", { userId }, from, scope, call, est);
    await evmClient("bnb").waitForTransactionReceipt({ hash: hash as `0x${string}`, timeout: 60_000 });
  }
  const order = {
    salt: String(BigInt(Math.floor(Math.random() * 2 ** 31))), maker: getAddress(from), signer: getAddress(from), taker: "0x0000000000000000000000000000000000000000",
    tokenId: outcome.onChainId, makerAmount: amt.makerAmount.toString(), takerAmount: amt.takerAmount.toString(),
    expiration: String(Math.floor(Date.now() / 1000) + 300), nonce: "0", feeRateBps: String(m.feeRateBps), side: 0, signatureType: 0,
  };
  const typed = orderTyped(m, order);
  const [sig] = await backend().signEvm({ userId }, scope, "evm_typed", [encodeTyped(typed)]);
  const jwt = await login(userId, from, scope);
  const r = await pf<{ code?: string; orderId?: string; orderHash?: string }>("/orders", {
    method: "POST", jwt,
    body: JSON.stringify({ data: {
      order: { ...order, hash: hashTypedData(typed), signature: "0x" + Buffer.from(sig).toString("hex") },
      pricePerShare: amt.pricePerShare.toString(), strategy: "MARKET", slippageBps: amt.slippageBps.toString(), isMinAmountOut: true,
    } }),
  });
  await repayEvmGas(userId, "bnb", from, scope);
  return r.orderHash ?? r.orderId ?? "sent";
}
