/**
 * Aave v3 on the EVM chains: supply USDC or USDT to earn the pool's rate, withdraw any time. Pools checked against
 * live getReserveData on 13 Dec 2026 (each stable's aToken resolves). Intents "lend" / "lend_withdraw" with venue
 * "Aave" and the chain's chainId, so the signer signs only on that chain.
 */
import { encodeFunctionData, formatUnits, getAddress, maxUint256, parseAbi, parseUnits } from "viem";
import { CHAINS, EVM_CHAINS, chainKeyOf, stableOf, type EvmChainKey } from "./chains/registry";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import { routerAaveCalls, routerAtRun, routerFeeCheck, routerOk, routerQuote } from "./warhol-router";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";

export const AAVE_POOLS: Partial<Record<EvmChainKey, `0x${string}`>> = {
  ethereum: "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2", base: "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5",
  arbitrum: "0x794a61358D6845594F94dc1DB02A252b5b4814aD", optimism: "0x794a61358D6845594F94dc1DB02A252b5b4814aD",
  polygon: "0x794a61358D6845594F94dc1DB02A252b5b4814aD", bnb: "0x6807dc923806fE8Fd134338EABCA509979a7e0cB",
};
/**
 * Aave v3 forks: same Pool contract (getReserveData, supply, withdraw), another team. Each pool read from its
 * PoolAddressesProvider (getPool) and checked with getReserveData on 15 Dec 2026. Whether a reserve takes deposits
 * is read live from its configuration (frozen and paused bits), so a market that reopens works without a code change.
 * Avalon's nine BNB Chain markets were checked too: all paused, so not here. Alpaca Finance wound down in 2025.
 */
export type AaveFork = { id: string; venue: string; name: string; chain: EvmChainKey; pool: `0x${string}`; logo: string | null; url: string; assets: string[]; source: string };
export const AAVE_FORKS: AaveFork[] = [
  { id: "kinza", venue: "Kinza", name: "Kinza Finance", chain: "bnb", pool: "0xcB0620b181140e57D1C0D8b724cde623cA963c8C", logo: null, url: "https://app.kinza.finance",
    assets: ["USDT", "USDC", "FDUSD", "USD1"], source: "Kinza Pool (PoolAddressesProvider 0xCa20a50ea454Bd9F37a895182ff3309F251Fd7cE, github.com/Kinza-Finance/KZA-lending deployment/mainnet.json)" },
];
/** 18-decimal dollar coins on BNB Chain that forks list besides the chain's USDT and USDC. */
const EXTRA_ASSETS: Record<string, string> = { FDUSD: "0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409", USD1: "0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d" };
export const aaveForkOf = (venue?: string) => { const v = (venue ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""); return AAVE_FORKS.find((f) => f.id === v || f.venue.toLowerCase() === v || f.name.toLowerCase().replace(/[^a-z0-9]/g, "") === v) ?? null; };
const ABI = parseAbi([
  "function getReserveData(address) view returns ((uint256 configuration,uint128 liquidityIndex,uint128 currentLiquidityRate,uint128 variableBorrowIndex,uint128 currentVariableBorrowRate,uint128 currentStableBorrowRate,uint40 lastUpdateTimestamp,uint16 id,address aTokenAddress,address stableDebtTokenAddress,address variableDebtTokenAddress,address interestRateStrategyAddress,uint128 accruedToTreasury,uint128 unbacked,uint128 isolationModeTotalDebt))",
  "function supply(address asset,uint256 amount,address onBehalfOf,uint16 referralCode)",
  "function withdraw(address asset,uint256 amount,address to) returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);
const ZERO = "0x0000000000000000000000000000000000000000";

export type AaveMarket = { chain: EvmChainKey; chainName: string; chainLogo: string; symbol: string; asset: string; decimals: number; aToken: string; supplyApyPct: number; venue?: string; pool?: string; open?: boolean; note?: string };

let cache: { at: number; list: AaveMarket[] } | null = null;
/** Supply rates for USDC and USDT on every chain with an Aave pool, best first. */
export async function aaveRates(): Promise<AaveMarket[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const jobs = (Object.keys(AAVE_POOLS) as EvmChainKey[]).flatMap((k) => CHAINS[k].stables.map(async (st) => {
    const r = await evmClient(k).readContract({ address: AAVE_POOLS[k]!, abi: ABI, functionName: "getReserveData", args: [st.address as `0x${string}`] }).catch(() => null);
    if (!r || r.aTokenAddress === ZERO) return null;
    const apr = Number(r.currentLiquidityRate) / 1e27;
    return { chain: k, chainName: CHAINS[k].name, chainLogo: CHAINS[k].logo, symbol: st.symbol, asset: st.address, decimals: st.decimals, aToken: r.aTokenAddress, supplyApyPct: ((1 + apr / 31_536_000) ** 31_536_000 - 1) * 100 } as AaveMarket;
  }));
  const list = (await Promise.all(jobs)).filter((x): x is AaveMarket => Boolean(x)).sort((a, b) => b.supplyApyPct - a.supplyApyPct);
  if (list.length) cache = { at: Date.now(), list };
  return list;
}

const apyOf = (rate: bigint) => { const apr = Number(rate) / 1e27; return ((1 + apr / 31_536_000) ** 31_536_000 - 1) * 100; };
const forkCache = new Map<string, { at: number; list: AaveMarket[] }>();
/** A fork's dollar markets with their rate and whether they take deposits now (frozen or paused reserves do not). */
export async function aaveForkRates(f: AaveFork): Promise<AaveMarket[]> {
  const hit = forkCache.get(f.id);
  if (hit && Date.now() - hit.at < 60_000) return hit.list;
  const c = evmClient(f.chain);
  const jobs = f.assets.map(async (sym) => {
    const st = stableOf(f.chain, sym);
    const asset = st?.address ?? EXTRA_ASSETS[sym];
    if (!asset) return null;
    const r = await c.readContract({ address: f.pool, abi: ABI, functionName: "getReserveData", args: [asset as `0x${string}`] }).catch(() => null);
    if (!r || r.aTokenAddress === ZERO) return null;
    const active = (r.configuration >> 56n) & 1n, frozen = (r.configuration >> 57n) & 1n, paused = (r.configuration >> 60n) & 1n;
    const decimals = st?.decimals ?? Number(r.configuration >> 48n & 0xffn);
    const note = paused ? `${f.venue} has paused its ${sym} market` : frozen ? `${f.venue} has frozen new ${sym} deposits; withdrawals still work` : !active ? `${f.venue}'s ${sym} market is not active` : undefined;
    return { chain: f.chain, chainName: CHAINS[f.chain].name, chainLogo: CHAINS[f.chain].logo, symbol: st?.symbol ?? sym, asset, decimals, aToken: r.aTokenAddress, supplyApyPct: apyOf(r.currentLiquidityRate), venue: f.venue, pool: f.pool, open: !note, note, paused: Boolean(paused) } as AaveMarket & { paused: boolean };
  });
  const list = (await Promise.all(jobs)).filter((x): x is AaveMarket & { paused: boolean } => Boolean(x)).sort((a, b) => b.supplyApyPct - a.supplyApyPct);
  if (list.length) forkCache.set(f.id, { at: Date.now(), list });
  return list;
}
/** Every fork's markets that take deposits now (for lending_rates). */
export async function aaveForkOpenRates(): Promise<AaveMarket[]> {
  return (await Promise.all(AAVE_FORKS.map((f) => aaveForkRates(f).catch(() => [])))).flat().filter((m) => m.open);
}
/** What the owner has supplied on the forks. */
export async function aaveForkPositions(owner: string) {
  const all = (await Promise.all(AAVE_FORKS.map((f) => aaveForkRates(f).catch(() => [])))).flat();
  const out = await Promise.all(all.map(async (m) => {
    const raw = await evmClient(m.chain).readContract({ address: m.aToken as `0x${string}`, abi: ABI, functionName: "balanceOf", args: [getAddress(owner)] }).catch(() => 0n);
    return { ...m, amount: Number(formatUnits(raw, m.decimals)) };
  }));
  return out.filter((x) => x.amount > 0.000001);
}

/** What the owner has supplied on Aave (aToken balances; they grow with interest). */
export async function aavePositions(owner: string) {
  const list = await aaveRates();
  const out = await Promise.all(list.map(async (m) => {
    const raw = await evmClient(m.chain).readContract({ address: m.aToken as `0x${string}`, abi: ABI, functionName: "balanceOf", args: [getAddress(owner)] }).catch(() => 0n);
    return { ...m, amount: Number(formatUnits(raw, m.decimals)) };
  }));
  return out.filter((x) => x.amount > 0.000001);
}

export type AaveParams = { symbol: string; amount: number | "all"; withdraw?: boolean; chain?: string };
export const isAaveLend = (p: { chain?: string }) => { const k = chainKeyOf(p.chain); return Boolean(k && k !== "solana"); };
export const isAaveForkLend = (p: { venue?: string }) => Boolean(aaveForkOf(p.venue));

export async function prepareAave(userId: string, p: AaveParams & { venue?: string }, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const sym = p.symbol.trim().toUpperCase();
  const fork = aaveForkOf(p.venue);
  const k = (fork ? fork.chain : chainKeyOf(p.chain)) as EvmChainKey | null;
  if (!fork && (!k || !AAVE_POOLS[k])) throw new Error(`Aave runs on ${(Object.keys(AAVE_POOLS) as EvmChainKey[]).map((x) => CHAINS[x].name).join(", ")}. Name one.`);
  if (!k) throw new Error("Name the chain.");
  const venue = fork?.venue ?? "Aave";
  const m = fork ? (await aaveForkRates(fork)).find((x) => x.symbol.toUpperCase() === sym)
    : (await aaveRates()).find((x) => x.chain === k && x.symbol === stableOf(k, sym)?.symbol);
  if (fork && !m) throw new Error(`Warhol lends ${fork.assets.join(", ")} on ${fork.name}. ${p.symbol} is not one of them, or its market is gone.`);
  if (!fork && !stableOf(k, sym)) throw new Error(`Warhol lends USDC and USDT on Aave. ${p.symbol} is not one of them on ${CHAINS[k].name}.`);
  if (!m) throw new Error(`Aave on ${CHAINS[k].name} has no ${sym} market.`);
  const st = { symbol: m.symbol, address: m.asset, decimals: m.decimals };
  const pool = (fork?.pool ?? AAVE_POOLS[k]!) as `0x${string}`;
  const c = evmClient(k);
  const [walletRaw, suppliedRaw] = await Promise.all([
    c.readContract({ address: st.address as `0x${string}`, abi: ABI, functionName: "balanceOf", args: [getAddress(from)] }),
    c.readContract({ address: m.aToken as `0x${string}`, abi: ABI, functionName: "balanceOf", args: [getAddress(from)] }),
  ]);
  const supplied = Number(formatUnits(suppliedRaw, st.decimals)), inWallet = Number(formatUnits(walletRaw, st.decimals));
  const amount = p.amount === "all" ? (p.withdraw ? supplied : inWallet) : p.amount;
  const units = p.amount === "all" ? (p.withdraw ? suppliedRaw : walletRaw) : parseUnits(amount.toFixed(st.decimals), st.decimals);
  // Aave v3 itself on BNB Chain goes through the Warhol Router when it is on (forks such as Kinza stay direct)
  const rq = k === "bnb" && !fork && await routerOk(st.address) ? routerQuote((amount * (routerQuote(null)?.feeBps ?? 0)) / 10_000) : null;
  const checks: Check[] = await baseChecks(acct, p.withdraw ? 0 : amount);
  routerFeeCheck(checks, rq);
  checks.push(p.withdraw
    ? { name: "Supplied", ok: suppliedRaw > 0n && units <= suppliedRaw, detail: `${supplied.toFixed(2)} ${st.symbol} supplied on ${venue}, ${CHAINS[k].name}` }
    : { name: "Balance", ok: units > 0n && walletRaw >= units, detail: `${inWallet.toFixed(2)} ${st.symbol} on ${CHAINS[k].name}` });
  // a fork's market can be frozen (withdraw only) or paused (nothing): read live from the reserve's configuration
  if (fork && m.note && (!p.withdraw || (m as { paused?: boolean }).paused)) checks.unshift({ name: "Market", ok: false, detail: m.note });
  const calls = aaveCalls(pool, st.address, from, units, Boolean(p.withdraw), p.amount === "all");
  const fees = await feeFields(k);
  const costWei = BigInt(calls.length) * 260_000n * feeOf(fees) * 13n / 10n;
  const plan = checks.every((x) => x.ok) ? await planEvmGas(userId, k, from, costWei, 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });
  const quote = {
    venue, market: fork ? `${fork.name}, ${CHAINS[k].name}` : `Aave v3, ${CHAINS[k].name}`, ...(fork ? { aavePool: pool, forkId: fork.id, logo: fork.logo, url: fork.url } : {}), chain: k, chainId: CHAINS[k].chainId, chainName: CHAINS[k].name, chainLogo: CHAINS[k].logo,
    symbol: st.symbol, asset: st.address, decimals: st.decimals, icon: `/tokens/${st.symbol.toLowerCase()}.png`, amount, units: units.toString(), usd: amount, all: p.amount === "all",
    supplyApyPct: m.supplyApyPct, deposited: supplied, from, router: rq,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
    asOf: new Date().toISOString(), source: fork ? `${fork.source}, getReserveData on chain` : "Aave v3 pool (getReserveData), on chain",
  };
  return insertIntent(acct, p.withdraw ? "lend_withdraw" : "lend", { ...p, chain: k, ...(fork ? { venue: fork.id } : {}) }, quote, p.withdraw ? 0 : amount, checks, agent);
}

function aaveCalls(pool: `0x${string}`, asset: string, owner: string, units: bigint, withdraw: boolean, all: boolean): EvmCall[] {
  if (withdraw) return [{ to: pool, data: encodeFunctionData({ abi: ABI, functionName: "withdraw", args: [asset as `0x${string}`, all ? maxUint256 : units, getAddress(owner)] }) }];
  return [
    { to: asset, data: encodeFunctionData({ abi: ABI, functionName: "approve", args: [pool, units] }) },
    { to: pool, data: encodeFunctionData({ abi: ABI, functionName: "supply", args: [asset as `0x${string}`, units, getAddress(owner), 0] }) },
  ];
}

export async function runAave(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const k = q.chain as EvmChainKey, scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  if (!acct.evmAddress || acct.evmAddress.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  // the exact units the card checked ("all" is the raw balance; a float round trip can exceed it)
  const units = q.units ? BigInt(q.units) : parseUnits(Number(q.amount).toFixed(q.decimals), q.decimals);
  const withdraw = it.kind === "lend_withdraw";
  // a fork's card carries its pool; it must still be one Warhol knows, on the card's chain
  const pool = (q.aavePool ? AAVE_FORKS.find((f) => f.pool.toLowerCase() === String(q.aavePool).toLowerCase() && f.chain === k)?.pool : AAVE_POOLS[k]) as `0x${string}` | undefined;
  if (!pool) throw new Error("Unknown lending pool");
  const router = routerAtRun(q);
  const routed = router ? await routerAaveCalls(router, pool, q.from, q.asset, units, withdraw, Boolean(q.all)) : null;
  if (router && !routed) throw new Error("This pool does not go through the Warhol Router. Nothing was sent; ask again.");
  let calls = routed ?? aaveCalls(pool, q.asset, q.from, units, withdraw, Boolean(q.all));
  if (!withdraw && !routed) {
    const allowance = await evmClient(k).readContract({ address: q.asset, abi: ABI, functionName: "allowance", args: [getAddress(q.from), pool] });
    if (allowance >= units) calls = calls.slice(1);
  }
  const fees = await feeFields(k);
  const plan = await planEvmGas(userId, k, q.from, BigInt(calls.length) * 260_000n * feeOf(fees) * 13n / 10n, 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, k, q.from, plan, scope);
  let hash = "";
  for (const call of calls) {
    const est = await estimateCost(k, q.from, call).catch(async () => ({ gas: 300_000n, fees: await feeFields(k), costWei: 0n }));
    hash = (await evmSend(k, { userId }, q.from, scope, call, est)).hash;
  }
  await repayEvmGas(userId, k, q.from, scope);
  return hash;
}

export const AAVE_CHAINS = () => (Object.keys(AAVE_POOLS) as EvmChainKey[]).filter((k) => EVM_CHAINS.includes(k));
