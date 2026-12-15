/**
 * Gas on EVM chains without holding a gas token. One sponsor key (EVM_GAS_SPONSOR_KEY, held by the signer) has the
 * same address on every EVM chain; it is funded per chain. Before a user's transaction it tops the user's EVM address
 * up to just what that transaction needs plus a small target, sending only the difference (the Insiders "top-up"
 * pattern), and logs the cost against the user in gas_ledger (chain, wei, usd).
 *
 * The signer only lets the tank send a plain, capped transfer to the owner of an executing intent (evmPolicy).
 * Free gas per user is capped per day; past it the card asks for a little of the gas token instead.
 */
import { formatUnits, getAddress, parseUnits } from "viem";
import { CHAINS, EVM_CHAINS, type EvmChainKey } from "./chains/registry";
import { backend, type SignScope } from "./signer";
import { evmClient, evmHoldings, evmSend, feeFields, feeOf } from "./evm";
import { prices } from "./coingecko";
import { sql } from "./db";

/** USD of gas Warhol pays per user per 24 hours, across EVM chains. */
export const EVM_FREE_GAS_USD_PER_DAY = 1;

const units = (k: EvmChainKey, n: number) => parseUnits(n.toFixed(CHAINS[k].gas.decimals > 9 ? 9 : CHAINS[k].gas.decimals), CHAINS[k].gas.decimals);

export async function evmTankAddress(): Promise<`0x${string}` | null> {
  return backend().evmAddressOf({ tank: true }).catch(() => null);
}

export async function evmTankStatus() {
  const addr = await evmTankAddress();
  if (!addr) return { configured: false, address: null, chains: [] as { chain: EvmChainKey; balance: number; on: boolean }[] };
  const chains = await Promise.all(EVM_CHAINS.map(async (k) => {
    const bal = await evmClient(k).getBalance({ address: addr }).catch(() => null);
    const n = bal == null ? 0 : Number(formatUnits(bal, CHAINS[k].gas.decimals));
    return { chain: k, balance: n, on: n >= CHAINS[k].tank!.maxTopUp };
  }));
  return { configured: true, address: addr, chains };
}

async function gasUsdToday(userId: string): Promise<number> {
  const [r] = await sql()`select coalesce(sum(usd), 0) as u from gas_ledger where user_id = ${userId} and chain <> 'solana' and kind = 'evm_topup' and at > now() - interval '24 hours'`;
  return Number(r?.u ?? 0);
}

/** A little of the user's own money on another EVM chain, bridged into this chain's gas token. */
export type GasSource = { chain: EvmChainKey; chainId: number; token: string | null; symbol: string; decimals: number; atoms: string; usd: number };
type TankPlan = { ok: true; mode: "tank"; topUpWei: bigint; usd: number; detail: string };

export type EvmGasPlan =
  | { ok: true; mode: "own"; detail: string }
  | TankPlan
  | { ok: true; mode: "pull"; src: GasSource; needWei: bigint; tank: TankPlan | null; detail: string }
  | { ok: false; needWei: bigint; detail: string };

/**
 * Who pays for a transaction that costs up to costWei: the user's own gas token, or the tank (within today's free
 * allowance and when the tank holds enough on that chain). Read-only; ensureEvmGas acts on it.
 */
/** What turning USDT/USDC into the gas token on this chain costs in gas: an approve and a swap, with room. */
async function swapGasWei(k: EvmChainKey): Promise<bigint> {
  return 500_000n * feeOf(await feeFields(k)) * 13n / 10n;
}

export async function planEvmGas(userId: string, k: EvmChainKey, owner: string, costWei: bigint, spendNativeWei = 0n): Promise<EvmGasPlan> {
  const c = CHAINS[k];
  const have = await evmClient(k).getBalance({ address: getAddress(owner) });
  const need = costWei + spendNativeWei;
  const fmt = (w: bigint) => `${Number(formatUnits(w, c.gas.decimals)).toPrecision(3)} ${c.gas.symbol}`;
  if (have >= need) return { ok: true, mode: "own", detail: `${fmt(costWei)} network fee, paid from your ${c.gas.symbol}` };
  const short = need - have + units(k, c.tank!.target);
  const [tank, px, usedToday] = await Promise.all([
    evmTankStatus().then((t) => t.chains.find((x) => x.chain === k)).catch(() => null),
    prices([c.gas.cgId]).then((p) => p.prices[c.gas.cgId]?.usd ?? null).catch(() => null),
    gasUsdToday(userId),
  ]);
  const usd = px ? Number(formatUnits(short, c.gas.decimals)) * px : null;
  // spending the gas token itself (sending BNB) is never topped up: that would be Warhol paying for the send
  const fits = spendNativeWei === 0n && tank && tank.on && short <= units(k, c.tank!.maxTopUp) && usd != null && usedToday + usd <= EVM_FREE_GAS_USD_PER_DAY;
  const tankPlan: TankPlan | null = fits ? { ok: true, mode: "tank", topUpWei: short, usd: usd!, detail: `No ${c.gas.symbol} needed: Warhol sends ${fmt(short)} (about $${Math.max(0.01, usd!).toFixed(2)}) for the ${fmt(costWei)} network fee, and about $${(Math.ceil((usd! * 1.05 + 0.03) * 100) / 100).toFixed(2)} of the user's USDC or USDT on ${c.name} pays it back after (once at least $0.25 is owed); the ${c.gas.symbol} the fee does not use stays in their wallet` } : null;
  // the user's own money elsewhere comes first; the tank is for users with nothing usable (a first deposit of only USDC)
  // a same-chain swap needs a little gas of its own: the user's, or the tank's within today's free allowance
  const swapGas = await swapGasWei(k).catch(() => units(k, c.tank!.target));
  const swapGasOk = have >= swapGas || Boolean(tank && tank.on && usedToday + 0.5 <= EVM_FREE_GAS_USD_PER_DAY);
  const sameChain = swapGasOk && (spendNativeWei > 0n || !tankPlan);
  const src = usd != null ? await findGasSource(owner, k, usd, { sameChain, maxUsd: spendNativeWei > 0n ? 250 : 5 }).catch(() => null) : null;
  if (src && src.chain === k) return { ok: true, mode: "pull", src, needWei: need, tank: null,
    detail: `About $${src.usd.toFixed(2)} of your ${src.symbol} on ${c.name} turns into ${c.gas.symbol} first${spendNativeWei > 0n ? ` (${fmt(spendNativeWei)} for this, plus the ${fmt(costWei)} network fee)` : ` for the ${fmt(costWei)} network fee`}; what is not used stays in your wallet as ${c.gas.symbol}` };
  if (src) return { ok: true, mode: "pull", src, needWei: need, tank: tankPlan,
    detail: `${fmt(costWei)} network fee, paid with about $${src.usd.toFixed(2)} of your ${src.symbol} from ${CHAINS[src.chain].name}; no ${c.gas.symbol} needed` };
  if (tankPlan) return tankPlan;
  return { ok: false, needWei: need - have, detail: `${fmt(need - have)} more needed on ${c.name} for the network fee${spendNativeWei ? " and the amount" : ""}` };
}

/** Keep this much of a chain's gas token (USD) for the bridge transaction itself. */
const SOURCE_RESERVE_USD: Partial<Record<EvmChainKey, number>> = { ethereum: 3 };
const reserveOf = (k: EvmChainKey) => SOURCE_RESERVE_USD[k] ?? 0.3;

/**
 * Where the user can pay this chain's gas from: their gas token on another EVM chain (one transaction), or a dollar
 * coin there when they also hold that chain's gas token. Cheapest chain first. Null when nothing fits.
 */
export async function findGasSource(owner: string, k: EvmChainKey, shortUsd: number, opts: { sameChain?: boolean; maxUsd?: number } = {}): Promise<GasSource | null> {
  // gas alone: a wide margin on a tiny amount; spending the gas token (a first buy): just over what is short
  const big = (opts.maxUsd ?? 5) > 5;
  const want = Math.max(0.8, Math.ceil((shortUsd * (big ? 1.06 : 1.25) + (big ? 0.15 : 0.2)) * 100) / 100);
  if (want > (opts.maxUsd ?? 5)) return null;
  const { holdings } = await evmHoldings(owner);
  const nativeUsd = (j: EvmChainKey) => holdings.find((h) => h.chain === j && !h.address)?.usd ?? 0;
  const cands = holdings.flatMap((h) => {
    const c = CHAINS[h.chain];
    // the same chain: its USDC or USDT swapped into the gas token right here (the tank fronts that swap's own fee)
    if (h.chain === k) return opts.sameChain && h.address && (h.symbol === "USDT" || h.symbol === "USDC") && h.usd != null && h.usd >= want ? [{ h, rank: -1 }] : [];
    if (!c.relayId || !c.chainId || h.usd == null || h.amount <= 0) return [];
    if (!h.address) return h.usd >= want + reserveOf(h.chain) ? [{ h, rank: reserveOf(h.chain) }] : [];
    return h.usd >= want && nativeUsd(h.chain) >= reserveOf(h.chain) ? [{ h, rank: reserveOf(h.chain) + 0.5 }] : [];
  }).sort((a, b) => a.rank - b.rank);
  const pick = cands[0]?.h;
  if (!pick) return null;
  const perUnit = pick.usd! / pick.amount;
  const atoms = parseUnits((want / perUnit).toFixed(Math.min(pick.decimals, 8)), pick.decimals);
  return { chain: pick.chain, chainId: CHAINS[pick.chain].chainId!, token: pick.address, symbol: pick.symbol, decimals: pick.decimals, atoms: atoms.toString(), usd: want };
}

/** Chain ids a plan may sign on besides the intent's own chain: the chain gas is pulled from. Stored as quote.gasFrom. */
export const gasFromOf = (plan: EvmGasPlan | null | undefined) => plan && plan.ok && plan.mode === "pull" ? [plan.src.chainId] : undefined;

/**
 * Tank sends on one chain go one at a time: each reads the tank's pending nonce, so two top-ups at once would take
 * the same nonce and one would be dropped or replaced.
 */
const tankQueue = new Map<EvmChainKey, Promise<unknown>>();
function oneAtATime<T>(k: EvmChainKey, job: () => Promise<T>): Promise<T> {
  const run = (tankQueue.get(k) ?? Promise.resolve()).catch(() => null).then(job);
  tankQueue.set(k, run.catch(() => null));
  return run;
}

/** Carry out a tank plan: send the gas, wait for it, log it. Signed under the executing intent's scope. */
export async function ensureEvmGas(userId: string, k: EvmChainKey, owner: string, plan: EvmGasPlan, scope: SignScope): Promise<string | null> {
  if (!plan.ok) throw new Error(plan.detail);
  if (plan.mode === "own") return null;
  if (plan.mode === "pull" && plan.src.chain === k) {
    const c = CHAINS[k];
    const have = await evmClient(k).getBalance({ address: getAddress(owner) });
    const floor = await swapGasWei(k).catch(() => units(k, c.tank!.target));
    if (have < floor) await ensureEvmGas(userId, k, owner, { ok: true, mode: "tank", topUpWei: floor - have, usd: 0, detail: "gas for the swap into the gas token" }, scope);
    const { runGasPull } = await import("./relay-swap");
    await runGasPull(userId, k, owner, plan.src, plan.needWei, scope);
    return null;
  }
  if (plan.mode === "pull") {
    try {
      const { runGasPull } = await import("./relay-swap");
      await runGasPull(userId, k, owner, plan.src, plan.needWei, scope);
      return null;
    } catch (e) {
      if (!plan.tank) throw e;
      return ensureEvmGas(userId, k, owner, plan.tank, scope);
    }
  }
  const tank = await evmTankAddress();
  if (!tank) throw new Error("Warhol's gas tank is not set up on this chain yet");
  const { hash, feeWei } = await oneAtATime(k, () => evmSend(k, { tank: true }, tank, scope, { to: owner, value: plan.topUpWei }));
  const px = await prices([CHAINS[k].gas.cgId]).then((p) => p.prices[CHAINS[k].gas.cgId]?.usd ?? null).catch(() => null);
  const totalWei = plan.topUpWei + feeWei;
  const usd = px ? Number(formatUnits(totalWei, CHAINS[k].gas.decimals)) * px : plan.usd;
  await sql()`insert into gas_ledger (user_id, lamports, kind, usd, signature, chain, wei) values (${userId}, 0, 'evm_topup', ${usd}, ${hash}, ${k}, ${totalWei.toString()})`;
  return hash;
}

export { feeOf };
