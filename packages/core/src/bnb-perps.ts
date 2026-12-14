/**
 * Perps on BNB Chain, next to Phoenix on Solana: markets, positions, and the open / close cards for each venue.
 * Intents are the usual "perp_open" / "perp_close" with quote.venue set to the venue and BNB Chain's chainId, so the
 * signer signs only on BNB Chain. Venues: HertzFlow (hertzflow.ts).
 *
 * Keeper model: an open or close is a request order; the venue's keeper fills it seconds later at the oracle price
 * and takes an execution fee in BNB that is sent with the request (the unused part is refunded). That fee is part of
 * the card's cost and of the gas check. Warhol fronts it within the daily gas allowance like any EVM network fee.
 */
import { formatUnits, parseUnits } from "viem";
import { CHAINS } from "./chains/registry";
import { estimateCost, evmSend, feeFields, feeOf } from "./evm";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { relaySwapInline, repayEvmGas } from "./relay-swap";
import { prices } from "./coingecko";
import { ensureEvmAddress, getAccount, type Account } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, fmtUsd, insertIntent } from "./intents";
import {
  HZ, HZ_SOURCE, HZ_URL, hzApproveCall, hzBalance, hzCloseCalls, hzExecutionFee, hzFindMarket, hzMarkets, hzMulticall, hzOpenCalls,
  hzPositions, hzSimulate, hzWaitFill, type HzMarket, type HzPosition,
} from "./hertzflow";

export type BnbPerpVenue = "HertzFlow";
export const BNB_PERP_VENUES: BnbPerpVenue[] = ["HertzFlow"];
/** "hertzflow", "hertz", "HertzFlow" -> the venue; null for Phoenix or anything else. */
export function bnbPerpVenue(v: string | null | undefined): BnbPerpVenue | null {
  const s = String(v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (s === "hertzflow" || s === "hertz" || s === "hertzflowxyz") return "HertzFlow";
  return null;
}

/** No more than this on a BNB Chain perp, whatever the venue allows; the user's own cap (get_limits) can be lower. */
export const BNB_PERP_MAX_LEVERAGE = 25;
/** The keeper fee is about $0.30 a trade, so very small trades make no sense. */
export const BNB_PERP_MIN_MARGIN_USD = 2;
const SLIPPAGE = 0.01;
const PRICE_GUARD_PCT = 2;
const ORACLE_MAX_AGE_SEC = 120;
const CG_IDS: Record<string, string> = { BTC: "bitcoin", ETH: "ethereum", BNB: "binancecoin", SOL: "solana" };
const USDT = CHAINS.bnb.stables.find((s) => s.symbol === "USDT")!;
const LOGO = "/partners/hertzflow.png";
/** Gas units, generous: approve, a Relay swap, the order multicall (a real open used 1.68M), a close multicall. */
const GAS = { approve: 70_000n, swap: 400_000n, open: 2_200_000n, close: 1_500_000n };

export async function bnbPerpMarkets(venue: BnbPerpVenue): Promise<{ markets: HzMarket[]; source: string; asOf: string }> {
  void venue;
  return { markets: await hzMarkets(), source: HZ_SOURCE, asOf: new Date().toISOString() };
}

export async function bnbPerpPositions(owner: string): Promise<{ positions: HzPosition[]; pendingOrders: number; source: string; asOf: string }> {
  const r = await hzPositions(owner);
  return { ...r, source: HZ_SOURCE, asOf: new Date().toISOString() };
}

async function priceCheck(m: HzMarket): Promise<Check> {
  if (m.markPrice == null || m.priceAgeSec == null || m.priceAgeSec > ORACLE_MAX_AGE_SEC) return { name: "Price check", ok: false, detail: `HertzFlow's ${m.symbol} price is stale or missing` };
  const id = CG_IDS[m.symbol];
  if (!id) return { name: "Price check", ok: true, detail: `HertzFlow oracle ${fmtUsd(m.markPrice)}, ${m.priceAgeSec}s old (no CoinGecko reference for ${m.symbol})` };
  const ref = await prices([id]).then((p) => p.prices[id]?.usd ?? null).catch(() => null);
  if (!ref) return { name: "Price check", ok: true, detail: `HertzFlow oracle ${fmtUsd(m.markPrice)}; CoinGecko had no price` };
  const dev = (Math.abs(m.markPrice - ref) / ref) * 100;
  return { name: "Price check", ok: dev <= PRICE_GUARD_PCT, detail: `HertzFlow ${fmtUsd(m.markPrice)} vs CoinGecko ${fmtUsd(ref)} (${dev.toFixed(2)}% apart, max ${PRICE_GUARD_PCT}%)` };
}

const bnbUsd = () => prices(["binancecoin"]).then((p) => p.prices.binancecoin?.usd ?? null).catch(() => null);
const usdOfWei = (w: bigint, px: number | null) => (px ? Number(formatUnits(w, 18)) * px : null);

export type BnbPerpOpenParams = { venue: string; symbol: string; side: "long" | "short"; marginUsd: number; leverage: number };

/**
 * The card's checks and quote for an open, without touching the database (the e2e and the tests call this with an
 * empty address). userId is only used for the gas plan, which runs once everything else passed.
 */
export async function bnbPerpOpenQuote(acct: Pick<Account, "limits"> & { userId: string }, from: string, p: BnbPerpOpenParams) {
  const m = await hzFindMarket(p.symbol);
  if (!m) throw new Error(`HertzFlow has no ${p.symbol} perp. It lists ${(await hzMarkets()).map((x) => x.symbol).join(", ")}.`);
  const maxLev = Math.min(acct.limits.maxLeverage, m.maxLeverage, BNB_PERP_MAX_LEVERAGE);
  const [guard, usd1Raw, usdtRaw, exec, fees, bnbPx] = await Promise.all([
    priceCheck(m), hzBalance(from, HZ.usd1), hzBalance(from, USDT.address), hzExecutionFee("increase"), feeFields("bnb"), bnbUsd(),
  ]);
  const usd1 = Number(formatUnits(usd1Raw, 18)), usdt = Number(formatUnits(usdtRaw, USDT.decimals));
  const fromUsdt = Math.max(0, p.marginUsd - usd1);
  const usdtIn = fromUsdt > 0 ? Math.ceil(fromUsdt * 1.01 * 1e4) / 1e4 : 0; // Relay's price and fee on a dollar-to-dollar swap
  const notional = p.marginUsd * p.leverage;
  const mark = m.markPrice ?? 0;
  const openFee = notional * (m.takerFeePct / 100);
  const checks: Check[] = [
    { name: "Market", ok: m.status === "active" && mark > 0, detail: `${m.symbol} on HertzFlow is ${m.status}` },
    { name: "Leverage", ok: p.leverage >= 1 && p.leverage <= maxLev, detail: `${p.leverage}x of ${maxLev}x max (yours ${acct.limits.maxLeverage}x, HertzFlow ${m.maxLeverage}x, Warhol ${BNB_PERP_MAX_LEVERAGE}x on BNB Chain)` },
    { name: "Size", ok: p.marginUsd >= BNB_PERP_MIN_MARGIN_USD, detail: `${fmtUsd(p.marginUsd)} margin (at least ${fmtUsd(BNB_PERP_MIN_MARGIN_USD)}: the keeper fee is about ${fmtUsd(usdOfWei(exec.wei, bnbPx) ?? 0.3)})` },
    guard,
    { name: "Balance", ok: usd1Raw + (usdtRaw * 99n) / 100n >= parseUnits(p.marginUsd.toFixed(6), 18), detail: `${fmtUsd(usd1)} USD1 and ${fmtUsd(usdt)} USDT on BNB Chain, ${fmtUsd(p.marginUsd)} needed` },
  ];
  const gasUnits = GAS.open + GAS.approve + (usdtIn > 0 ? GAS.swap + GAS.approve : 0n);
  const costWei = (gasUnits * feeOf(fees) * 13n) / 10n + exec.wei;
  // the gas plan writes nothing, but it does read today's free-gas use: only once the rest is fine
  const plan = checks.every((c) => c.ok) ? await planEvmGas(acct.userId, "bnb", from, costWei, 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: `${plan.detail} (includes HertzFlow's keeper fee)` });
  const buffer = Math.max(0, (p.marginUsd - openFee - notional * m.liqCollateralFactor) / notional);
  const liq = mark ? (p.side === "long" ? mark * (1 - buffer) : mark * (1 + buffer)) : null;
  const quote = {
    venue: "HertzFlow", venueLogo: LOGO, url: HZ_URL, market: m.symbol, name: m.name, side: p.side, marginUsd: p.marginUsd, leverage: p.leverage,
    notionalUsd: notional, size: mark ? notional / mark : 0, markPrice: mark, estLiquidationPrice: liq, feeUsd: openFee, takerFeePct: m.takerFeePct,
    executionFeeWei: exec.wei.toString(), executionFeeBnb: Number(formatUnits(exec.wei, 18)), executionFeeUsd: usdOfWei(exec.wei, bnbPx),
    marketAddress: m.market, indexToken: m.indexToken, collateral: "USD1", payUsd1: Math.min(usd1, p.marginUsd), payUsdt: usdtIn, maxLeverage: maxLev,
    autoConvert: usdtIn > 0 ? `Turns about ${usdtIn.toFixed(2)} USDT into USD1 (HertzFlow's collateral) through Relay` : null,
    chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, from, logo: m.logo,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
    keeperNote: "HertzFlow's keeper fills the order a few seconds after it is sent, at the oracle price within 1%, or cancels it and returns the USD1",
    asOf: new Date().toISOString(), source: HZ_SOURCE,
  };
  return { checks, quote, venueParams: { ...p, venue: "HertzFlow", symbol: m.symbol } };
}

export async function prepareBnbPerpOpen(userId: string, p: BnbPerpOpenParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const [limits, r] = await Promise.all([baseChecks(acct, p.marginUsd), bnbPerpOpenQuote(acct, from, p)]);
  // limits first (Agent active, Per action, Today), then the venue's checks
  return insertIntent(acct, "perp_open", r.venueParams, r.quote, p.marginUsd, [...limits, ...r.checks], agent);
}

export type BnbPerpCloseParams = { venue: string; symbol: string; side?: "long" | "short" };

export async function bnbPerpCloseQuote(acct: Pick<Account, "limits"> & { userId: string }, from: string, p: BnbPerpCloseParams) {
  const m = await hzFindMarket(p.symbol);
  const sym = m?.symbol ?? p.symbol.toUpperCase();
  const { positions } = await hzPositions(from);
  const mine = positions.filter((x) => x.symbol === sym && (!p.side || x.side === p.side));
  const pos = mine[0] ?? null;
  const [exec, fees, bnbPx] = await Promise.all([hzExecutionFee("decrease"), feeFields("bnb"), bnbUsd()]);
  const checks: Check[] = [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    { name: "Position", ok: Boolean(pos) && mine.length === 1, detail: !pos ? `No open ${sym} position on HertzFlow` : mine.length > 1 ? `Both a long and a short on ${sym}: say which` : `${pos.side} ${pos.size} ${sym}, ${fmtUsd(pos.marginUsd)} margin` },
  ];
  const costWei = (GAS.close * feeOf(fees) * 13n) / 10n + exec.wei;
  const plan = checks.every((c) => c.ok) ? await planEvmGas(acct.userId, "bnb", from, costWei, 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: `${plan.detail} (includes HertzFlow's keeper fee)` });
  const quote = {
    venue: "HertzFlow", venueLogo: LOGO, url: HZ_URL, market: sym, side: pos?.side ?? p.side ?? null, position: pos, markPrice: m?.markPrice ?? null, logo: m?.logo ?? null,
    marketAddress: pos?.market ?? m?.market ?? null, indexToken: m?.indexToken ?? null,
    executionFeeWei: exec.wei.toString(), executionFeeBnb: Number(formatUnits(exec.wei, 18)), executionFeeUsd: usdOfWei(exec.wei, bnbPx), receive: "USD1",
    chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, from,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
    asOf: new Date().toISOString(), source: HZ_SOURCE,
  };
  return { checks, quote, venueParams: { venue: "HertzFlow", symbol: sym, side: pos?.side ?? p.side } };
}

export async function prepareBnbPerpClose(userId: string, p: BnbPerpCloseParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const r = await bnbPerpCloseQuote(acct, from, p);
  // closing reduces risk, so it does not count against the spend limits
  return insertIntent(acct, "perp_close", r.venueParams, r.quote, 0, r.checks, agent);
}

/** Confirm: open or close on the card's venue. Returns the transaction hash of the order request. */
export async function runBnbPerp(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const m = await hzFindMarket(q.market);
  if (!m || m.markPrice == null || m.market.toLowerCase() !== String(q.marketAddress).toLowerCase()) throw new Error(`${q.market} is not tradable on HertzFlow right now`);
  const guard = await priceCheck(m);
  if (!guard.ok) throw new Error(`Price check at confirm: ${guard.detail}`);
  const fees = await feeFields("bnb");
  const exec = await hzExecutionFee(it.kind === "perp_open" ? "increase" : "decrease");

  if (it.kind === "perp_close") {
    const { positions } = await hzPositions(from);
    const pos = positions.find((x) => x.market.toLowerCase() === m.market.toLowerCase() && (!q.side || x.side === q.side));
    if (!pos) throw new Error(`No open ${q.market} position on HertzFlow`);
    const plan = await planEvmGas(userId, "bnb", from, (GAS.close * feeOf(fees) * 13n) / 10n + exec.wei, 0n);
    if (!plan.ok) throw new Error(plan.detail);
    await ensureEvmGas(userId, "bnb", from, plan, scope);
    const call = hzCloseCalls({ owner: from, market: pos.market, side: pos.side, sizeInUsdRaw: BigInt(pos.sizeInUsdRaw), collateralRaw: BigInt(pos.collateralRaw), markPrice: m.markPrice, executionFeeWei: exec.wei, slippage: SLIPPAGE });
    const sim = await hzSimulate(from, { indexToken: m.indexToken, markPrice: m.markPrice }, call);
    if (!sim.ok) throw new Error(`HertzFlow would refuse this close (${sim.detail}). Nothing was sent.`);
    const tx = hzMulticall(call.inner, call.value);
    const est = await estimateCost("bnb", from, tx).catch(() => ({ gas: GAS.close, fees, costWei: 0n }));
    const { hash } = await evmSend("bnb", { userId }, from, scope, tx, est);
    await repayEvmGas(userId, "bnb", from, scope);
    const closed = await hzWaitFill(from, pos.market, false, 45_000);
    if (!closed) {
      const still = (await hzPositions(from)).positions.some((x) => x.market.toLowerCase() === pos.market.toLowerCase());
      if (still) throw new Error(`HertzFlow's keeper has not closed the ${q.market} position yet (request ${hash}). If the price moved more than 1% it cancels; ask again to retry.`);
    }
    return hash;
  }

  // open: USD1 is the collateral; USDT is turned into USD1 first for whatever USD1 is short
  const margin = parseUnits(Number(q.marginUsd).toFixed(6), 18);
  let usd1 = await hzBalance(from, HZ.usd1);
  const short = margin > usd1 ? margin - usd1 : 0n;
  const usdtIn = short > 0n ? (short * 101n) / 100n : 0n;
  const gasUnits = GAS.open + GAS.approve + (short > 0n ? GAS.swap + GAS.approve : 0n);
  const plan = await planEvmGas(userId, "bnb", from, (gasUnits * feeOf(fees) * 13n) / 10n + exec.wei, 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", from, plan, scope);
  if (short > 0n) {
    const usdtHave = await hzBalance(from, USDT.address);
    if (usdtHave < usdtIn) throw new Error(`Not enough USDT: ${formatUnits(usdtHave, 18)} held, ${formatUnits(usdtIn, 18)} needed for the USD1 margin`);
    await relaySwapInline(userId, "bnb", from, { address: USDT.address, symbol: "USDT", decimals: USDT.decimals }, { address: HZ.usd1, symbol: "USD1", decimals: 18 }, usdtIn, short, scope);
    usd1 = await hzBalance(from, HZ.usd1);
    if (usd1 < margin) throw new Error("The USD1 from the swap has not arrived yet; ask again in a moment");
  }
  const approve = await hzApproveCall(from, margin);
  if (approve) {
    const est = await estimateCost("bnb", from, approve).catch(() => ({ gas: GAS.approve, fees, costWei: 0n }));
    await evmSend("bnb", { userId }, from, scope, approve, est);
  }
  const call = hzOpenCalls({ owner: from, market: m.market, side: q.side, collateralAtoms: margin, sizeUsd: Number(q.marginUsd) * Number(q.leverage), markPrice: m.markPrice, executionFeeWei: exec.wei, slippage: SLIPPAGE });
  const sim = await hzSimulate(from, { indexToken: m.indexToken, markPrice: m.markPrice }, call);
  if (!sim.ok) throw new Error(`HertzFlow would refuse this order (${sim.detail}). No trade was sent; your USD1 stays in the wallet.`);
  const tx = hzMulticall(call.inner, call.value);
  const est = await estimateCost("bnb", from, tx).catch(() => ({ gas: GAS.open, fees, costWei: 0n }));
  const { hash } = await evmSend("bnb", { userId }, from, scope, tx, est);
  await repayEvmGas(userId, "bnb", from, scope);
  const filled = await hzWaitFill(from, m.market, true, 45_000);
  if (!filled) {
    const pending = await hzPositions(from).then((r) => r.pendingOrders).catch(() => 0);
    if (!pending) throw new Error(`HertzFlow's keeper cancelled the order (the price moved more than 1%); the USD1 came back to your wallet. Request ${hash}.`);
  }
  return hash;
}
