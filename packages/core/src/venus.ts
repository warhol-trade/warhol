/**
 * Venus core pool on BNB Chain: supply USDT, USDC, FDUSD or USD1 to earn the market's rate, withdraw any time.
 * Rates from Venus's public API (api.venus.io), balances and the exchange rate read on chain. vTokens are Compound
 * forks: mint(amount) supplies, redeemUnderlying(amount) withdraws an amount, redeem(vTokens) withdraws everything.
 * Intents "lend" / "lend_withdraw" with venue "Venus" and BNB Chain's chainId.
 */
import { encodeFunctionData, formatUnits, getAddress, parseAbi, parseUnits } from "viem";
import { CHAINS } from "./chains/registry";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import { routerAtRun, routerFeeCheck, routerOk, routerQuote, routerVenusCalls } from "./warhol-router";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";

/** Core pool markets Warhol lends into (dollar coins only), checked against api.venus.io on 13 Dec 2026. */
export const VENUS_MARKETS: Record<string, { vToken: `0x${string}`; asset: `0x${string}`; decimals: number }> = {
  USDT: { vToken: "0xfD5840Cd36d94D7229439859C0112a4185BC0255", asset: "0x55d398326f99059fF775485246999027B3197955", decimals: 18 },
  USDC: { vToken: "0xecA88125a5ADbe82614ffC12D0DB554E2e2867C8", asset: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18 },
  FDUSD: { vToken: "0xC4eF4229FEc74Ccfe17B2bdeF7715fAC740BA0ba", asset: "0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409", decimals: 18 },
  USD1: { vToken: "0x0C1DA220D301155b87318B90692Da8dc43B67340", asset: "0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d", decimals: 18 },
};
const ABI = parseAbi([
  "function mint(uint256) returns (uint256)",
  "function redeem(uint256) returns (uint256)",
  "function redeemUnderlying(uint256) returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function exchangeRateStored() view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);

export type VenusMarket = { chain: "bnb"; chainName: string; chainLogo: string; symbol: string; asset: string; decimals: number; vToken: string; supplyApyPct: number };

let cache: { at: number; list: VenusMarket[] } | null = null;
/** Supply rates for Venus's dollar markets on BNB Chain, best first. */
export async function venusRates(): Promise<VenusMarket[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const r = await fetch("https://api.venus.io/markets/core-pool?chainId=56&limit=100", { signal: AbortSignal.timeout(10_000) }).then((x) => x.json()).catch(() => null) as { result?: { address: string; supplyApy: string | number }[] } | null;
  const apy = new Map((r?.result ?? []).map((m) => [m.address.toLowerCase(), Number(m.supplyApy)]));
  const list = Object.entries(VENUS_MARKETS)
    .map(([symbol, m]) => ({ chain: "bnb" as const, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, symbol, asset: m.asset, decimals: m.decimals, vToken: m.vToken, supplyApyPct: apy.get(m.vToken.toLowerCase()) ?? NaN }))
    .filter((m) => Number.isFinite(m.supplyApyPct))
    .sort((a, b) => b.supplyApyPct - a.supplyApyPct);
  if (list.length) cache = { at: Date.now(), list };
  return list;
}

/** What the owner has supplied on Venus, in the underlying coin (vToken balance times the exchange rate). */
async function suppliedRaw(owner: string, vToken: `0x${string}`): Promise<{ v: bigint; under: bigint }> {
  const c = evmClient("bnb");
  const [v, rate] = await Promise.all([
    c.readContract({ address: vToken, abi: ABI, functionName: "balanceOf", args: [getAddress(owner)] }),
    c.readContract({ address: vToken, abi: ABI, functionName: "exchangeRateStored" }),
  ]);
  return { v, under: (v * rate) / 10n ** 18n };
}

export async function venusPositions(owner: string) {
  const out = await Promise.all(Object.entries(VENUS_MARKETS).map(async ([symbol, m]) => {
    const { under } = await suppliedRaw(owner, m.vToken).catch(() => ({ under: 0n }));
    return { chain: "bnb" as const, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, symbol, amount: Number(formatUnits(under, m.decimals)) };
  }));
  return out.filter((x) => x.amount > 0.000001);
}

export type VenusParams = { symbol: string; amount: number | "all"; withdraw?: boolean; chain?: string; venue?: string };
export const isVenusLend = (p: { venue?: string }) => /venus/i.test(p.venue ?? "");

export async function prepareVenus(userId: string, p: VenusParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const sym = p.symbol.trim().toUpperCase();
  const m = VENUS_MARKETS[sym];
  if (!m) throw new Error(`Warhol lends ${Object.keys(VENUS_MARKETS).join(", ")} on Venus (BNB Chain). ${p.symbol} is not one of them.`);
  const rate = (await venusRates()).find((x) => x.symbol === sym);
  const c = evmClient("bnb");
  const [walletRaw, sup] = await Promise.all([
    c.readContract({ address: m.asset, abi: ABI, functionName: "balanceOf", args: [getAddress(from)] }),
    suppliedRaw(from, m.vToken),
  ]);
  const all = p.amount === "all";
  const units = all ? (p.withdraw ? sup.under : walletRaw) : parseUnits(String(p.amount), m.decimals);
  const amount = Number(formatUnits(units, m.decimals));
  const supplied = Number(formatUnits(sup.under, m.decimals)), inWallet = Number(formatUnits(walletRaw, m.decimals));
  const rq = await routerOk(m.vToken) ? routerQuote((amount * (routerQuote(null)?.feeBps ?? 0)) / 10_000) : null;
  const checks: Check[] = await baseChecks(acct, p.withdraw ? 0 : amount);
  routerFeeCheck(checks, rq);
  checks.push(p.withdraw
    ? { name: "Supplied", ok: sup.under > 0n && units <= sup.under, detail: `${supplied.toFixed(2)} ${sym} supplied on Venus` }
    : { name: "Balance", ok: units > 0n && walletRaw >= units, detail: `${inWallet.toFixed(2)} ${sym} on BNB Chain` });
  const calls = venusCalls(sym, units, Boolean(p.withdraw), all, sup.v);
  const fees = await feeFields("bnb");
  const plan = checks.every((x) => x.ok) ? await planEvmGas(userId, "bnb", from, BigInt(calls.length) * 300_000n * feeOf(fees) * 13n / 10n, 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });
  const quote = {
    venue: "Venus", market: "Venus core pool, BNB Chain", chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo,
    symbol: sym, asset: m.asset, decimals: m.decimals, icon: `/tokens/${sym.toLowerCase()}.png`, logo: "/partners/venus.png", amount, units: units.toString(), usd: amount, all,
    supplyApyPct: rate?.supplyApyPct ?? null, deposited: supplied, from, router: rq,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
    asOf: new Date().toISOString(), source: "Venus core pool (api.venus.io rates, balances on chain)",
  };
  return insertIntent(acct, p.withdraw ? "lend_withdraw" : "lend", { ...p, chain: "bnb", venue: "Venus" }, quote, p.withdraw ? 0 : amount, checks, agent);
}

function venusCalls(sym: string, units: bigint, withdraw: boolean, all: boolean, vBal: bigint): EvmCall[] {
  const m = VENUS_MARKETS[sym];
  if (withdraw) {
    // everything: redeem the whole vToken balance, so no dust stays behind as interest accrues between quote and send
    return [{ to: m.vToken, data: all ? encodeFunctionData({ abi: ABI, functionName: "redeem", args: [vBal] }) : encodeFunctionData({ abi: ABI, functionName: "redeemUnderlying", args: [units] }) }];
  }
  return [
    { to: m.asset, data: encodeFunctionData({ abi: ABI, functionName: "approve", args: [m.vToken, units] }) },
    { to: m.vToken, data: encodeFunctionData({ abi: ABI, functionName: "mint", args: [units] }) },
  ];
}

const SEL_APPROVE = "0x095ea7b3";
const SEL_CODE = new Set(["0xa0712d68", "0xdb006a75", "0x852a12e3"]); // mint, redeem, redeemUnderlying

/** What a simulated call to a vToken means: null when it would succeed, else the reason. Venus's mint and redeem
 *  calls answer an error code (0 = success); an ERC-20 approve answers a bool (true = success, empty = old token). */
export function venusSimFailure(data: string, ret: string | undefined): string | null {
  const sel = data.slice(0, 10).toLowerCase();
  const word = ret && ret.length >= 66 ? BigInt(ret.slice(0, 66)) : null;
  if (sel === SEL_APPROVE) return word === null || word === 1n ? null : "Venus refused the approval.";
  if (SEL_CODE.has(sel)) return word === null || word === 0n ? null : `Venus refused with error code ${word}.`;
  return null;
}

export async function runVenus(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  if (!acct.evmAddress || acct.evmAddress.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const m = VENUS_MARKETS[q.symbol];
  if (!m) throw new Error("Unknown Venus market");
  const units = BigInt(q.units);
  const withdraw = it.kind === "lend_withdraw";
  const vBal = withdraw && q.all ? (await suppliedRaw(q.from, m.vToken)).v : 0n;
  const router = routerAtRun(q);
  const vHeld = router && withdraw && !q.all ? (await suppliedRaw(q.from, m.vToken)).v : vBal;
  let calls = router ? await routerVenusCalls(router, q.from, m.vToken, m.asset, units, withdraw, Boolean(q.all), vHeld) : venusCalls(q.symbol, units, withdraw, Boolean(q.all), vBal);
  if (!withdraw && !router) {
    const allowance = await evmClient("bnb").readContract({ address: m.asset, abi: ABI, functionName: "allowance", args: [getAddress(q.from), m.vToken] });
    if (allowance >= units) calls = calls.slice(1);
  }
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", q.from, BigInt(calls.length) * 300_000n * feeOf(fees) * 13n / 10n, 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", q.from, plan, scope);
  let hash = "";
  for (const call of calls) {
    // Venus returns an error code instead of reverting on some failures: simulate every call to the vToken first.
    // mint/redeem/redeemUnderlying answer 0 on success; approve (the router path approves vTokens) answers true.
    if (call.to.toLowerCase() === m.vToken.toLowerCase()) {
      const r = await evmClient("bnb").call({ account: getAddress(q.from), to: m.vToken, data: call.data as `0x${string}` }).catch((e) => { throw new Error(`Venus refused: ${(e as Error).message.split("\n")[0]}`); });
      const bad = venusSimFailure(call.data ?? "0x", r.data);
      if (bad) throw new Error(`${bad} Nothing was sent.`);
    }
    const est = await estimateCost("bnb", q.from, call).catch(async () => ({ gas: 350_000n, fees: await feeFields("bnb"), costWei: 0n }));
    hash = (await evmSend("bnb", { userId }, q.from, scope, call, est)).hash;
  }
  await repayEvmGas(userId, "bnb", q.from, scope);
  return hash;
}
