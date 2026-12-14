/**
 * Native BNB staking: delegate BNB to a BNB Chain validator through the StakeHub system contract, undelegate (the BNB
 * unlocks after the 7-day unbonding period), then claim it. Per docs.bnbchain.org/bnb-smart-chain/staking/developer-guide/:
 * StakeHub 0x...2002 delegate(operator, false) payable, undelegate(operator, shares), claim(operator, 0 = all ready);
 * each validator has a Stake Credit contract (its shares) with getPooledBNB, pendingUnbondRequest,
 * claimableUnbondRequest and unbondRequest. Read on chain 15 Dec 2026: 56 validators, delegation minimum 1 BNB
 * (minDelegationBNBChange; undelegating has no minimum), unbondPeriod 604800 s (7 days). Each was simulated with
 * eth_call and state overrides (delegate 1 BNB ok, 0.5 BNB refused, undelegate ok), nothing sent.
 * BitLV (from the partners file) runs the validator named "BitLV": operator 0xAE72B3Bf7df939578f076Abb9518Fb522801fAc5.
 * Intents "lend" (delegate) / "lend_withdraw" (undelegate, claim) with venue "BNB staking".
 */
import { encodeFunctionData, formatEther, getAddress, isAddress, parseAbi, parseEther } from "viem";
import { CHAINS } from "./chains/registry";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import { prices } from "./coingecko";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";

export const STAKE_HUB = "0x0000000000000000000000000000000000002002" as const;
export const BITLV_OPERATOR = "0xAE72B3Bf7df939578f076Abb9518Fb522801fAc5";
const HUB = parseAbi([
  "function getValidators(uint256 offset, uint256 limit) view returns (address[] operatorAddrs, address[] creditAddrs, uint256 totalLength)",
  "struct Description { string moniker; string identity; string website; string details; }",
  "function getValidatorDescription(address) view returns (Description)",
  "function getValidatorBasicInfo(address) view returns (uint256 createdTime, bool jailed, uint256 jailUntil)",
  "function getValidatorCommission(address) view returns (uint64 rate, uint64 maxRate, uint64 maxChangeRate)",
  "function getValidatorRewardRecord(address, uint256 index) view returns (uint256)",
  "function getValidatorTotalPooledBNBRecord(address, uint256 index) view returns (uint256)",
  "function minDelegationBNBChange() view returns (uint256)", "function unbondPeriod() view returns (uint256)", "function isPaused() view returns (bool)",
  "function delegate(address operatorAddress, bool delegateVotePower) payable", "function undelegate(address operatorAddress, uint256 shares)",
  "function claim(address operatorAddress, uint256 requestNumber)",
]);
const CREDIT = parseAbi([
  "function balanceOf(address) view returns (uint256)", "function getPooledBNB(address) view returns (uint256)", "function totalPooledBNB() view returns (uint256)",
  "function getSharesByPooledBNB(uint256) view returns (uint256)", "function pendingUnbondRequest(address) view returns (uint256)",
  "function claimableUnbondRequest(address) view returns (uint256)", "function unbondRequest(address, uint256) view returns ((uint256 shares, uint256 bnbAmount, uint256 unlockTime))",
]);

export type Validator = { operator: `0x${string}`; credit: `0x${string}`; name: string; website: string; jailed: boolean; commissionPct: number; stakedBnb: number; aprPct: number | null };

let cache: { at: number; list: Validator[] } | null = null;
/** Every validator with its stake, commission and recent APR (last 7 days of StakeHub reward records), biggest first. */
export async function bnbValidators(): Promise<Validator[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.list;
  const c = evmClient("bnb");
  const [ops, credits] = await c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "getValidators", args: [0n, 200n] });
  const today = BigInt(Math.floor(Date.now() / 86_400_000));
  const list = await Promise.all(ops.map(async (op, i) => {
    const [d, b, com, pooled] = await Promise.all([
      c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "getValidatorDescription", args: [op] }),
      c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "getValidatorBasicInfo", args: [op] }).catch(() => null),
      c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "getValidatorCommission", args: [op] }).catch(() => null),
      c.readContract({ address: credits[i], abi: CREDIT, functionName: "totalPooledBNB" }).catch(() => 0n),
    ]);
    const days = await Promise.all([1n, 2n, 3n, 4n, 5n, 6n, 7n].map(async (k) => {
      const [r, p] = await Promise.all([
        c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "getValidatorRewardRecord", args: [op, today - k] }).catch(() => 0n),
        c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "getValidatorTotalPooledBNBRecord", args: [op, today - k] }).catch(() => 0n),
      ]);
      return p > 0n ? Number(r) / Number(p) : null;
    }));
    const ok = days.filter((x): x is number => x != null);
    return {
      operator: op, credit: credits[i], name: d.moniker.trim() || op, website: d.website, jailed: Boolean(b?.[1]), commissionPct: com ? Number(com[0]) / 100 : 0,
      stakedBnb: Number(formatEther(pooled)), aprPct: ok.length ? (ok.reduce((s, x) => s + x, 0) / ok.length) * 365 * 100 : null,
    };
  }));
  list.sort((a, b) => b.stakedBnb - a.stakedBnb);
  cache = { at: Date.now(), list };
  return list;
}

export async function findValidator(q?: string): Promise<Validator> {
  const list = await bnbValidators();
  const s = (q ?? "BitLV").trim().toLowerCase();
  const v = isAddress(s, { strict: false })
    ? list.find((x) => x.operator.toLowerCase() === s || x.credit.toLowerCase() === s)
    : list.find((x) => x.name.toLowerCase() === s) ?? list.find((x) => x.name.toLowerCase().includes(s));
  if (!v) throw new Error(`No BNB Chain validator matches "${q}". Call bnb_staking to see them.`);
  return v;
}

export type StakePosition = { validator: string; operator: `0x${string}`; stakedBnb: number; unbonding: { bnb: number; unlocksAt: string }[]; claimableRequests: number };
/** The owner's delegations on every validator: staked BNB, BNB unbonding (with when it unlocks), requests ready to claim. */
export async function bnbStakePositions(owner: string): Promise<StakePosition[]> {
  const c = evmClient("bnb"), who = getAddress(owner);
  const list = await bnbValidators();
  const out = await Promise.all(list.map(async (v) => {
    const [shares, pending] = await Promise.all([
      c.readContract({ address: v.credit, abi: CREDIT, functionName: "balanceOf", args: [who] }).catch(() => 0n),
      c.readContract({ address: v.credit, abi: CREDIT, functionName: "pendingUnbondRequest", args: [who] }).catch(() => 0n),
    ]);
    if (shares === 0n && pending === 0n) return null;
    const [staked, claimable, reqs] = await Promise.all([
      shares > 0n ? c.readContract({ address: v.credit, abi: CREDIT, functionName: "getPooledBNB", args: [who] }) : 0n,
      pending > 0n ? c.readContract({ address: v.credit, abi: CREDIT, functionName: "claimableUnbondRequest", args: [who] }) : 0n,
      Promise.all(Array.from({ length: Math.min(Number(pending), 10) }, (_, i) => c.readContract({ address: v.credit, abi: CREDIT, functionName: "unbondRequest", args: [who, BigInt(i)] }))),
    ]);
    return {
      validator: v.name, operator: v.operator, stakedBnb: Number(formatEther(staked)), claimableRequests: Number(claimable),
      unbonding: reqs.map((r) => ({ bnb: Number(formatEther(r.bnbAmount)), unlocksAt: new Date(Number(r.unlockTime) * 1000).toISOString() })),
    };
  }));
  return out.filter((x): x is StakePosition => x != null);
}

export type BnbStakeParams = { symbol?: string; amount: number | "all"; withdraw?: boolean; venue?: string; validator?: string; action?: "delegate" | "undelegate" | "claim"; chain?: string };
export const isBnbStake = (p: { venue?: string }) => /^(bnb[ -]?staking|stakehub|native[ -]?staking)$/i.test(p.venue ?? "");

const n4 = (x: number) => (x >= 1 ? x.toFixed(4) : x.toPrecision(3));
const actionOf = (p: BnbStakeParams) => p.action ?? (p.withdraw ? "undelegate" : "delegate");

/** The card's checks, quote and calls, without the account limits (testable with any address). */
export async function buildStakeCard(from: string, p: BnbStakeParams) {
  const c = evmClient("bnb"), who = getAddress(from);
  const action = actionOf(p);
  let v: Validator;
  // undelegate or claim with no validator named: the one holding the user's stake
  if (!p.validator && action !== "delegate") {
    const pos = await bnbStakePositions(from);
    const pick = action === "claim" ? pos.find((x) => x.claimableRequests > 0) : [...pos].sort((a, b) => b.stakedBnb - a.stakedBnb)[0];
    v = await findValidator(pick?.operator ?? "BitLV");
  } else v = await findValidator(p.validator);
  const [min, unbond, paused, wallet, shares, pooled, claimable, px] = await Promise.all([
    c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "minDelegationBNBChange" }),
    c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "unbondPeriod" }),
    c.readContract({ address: STAKE_HUB, abi: HUB, functionName: "isPaused" }).catch(() => false),
    c.getBalance({ address: who }),
    c.readContract({ address: v.credit, abi: CREDIT, functionName: "balanceOf", args: [who] }),
    c.readContract({ address: v.credit, abi: CREDIT, functionName: "getPooledBNB", args: [who] }),
    c.readContract({ address: v.credit, abi: CREDIT, functionName: "claimableUnbondRequest", args: [who] }),
    prices([CHAINS.bnb.gas.cgId]).then((x) => x.prices[CHAINS.bnb.gas.cgId]?.usd ?? 0).catch(() => 0),
  ]);
  const days = Math.round(Number(unbond) / 86400);
  const staked = Number(formatEther(pooled));
  const checks: Check[] = [
    { name: "StakeHub", ok: !paused, detail: paused ? "BNB Chain staking is paused right now" : "BNB Chain's StakeHub is open" },
    { name: "Validator", ok: !v.jailed || action === "claim", detail: v.jailed ? `${v.name} is jailed right now; pick another validator` : `${v.name}, ${v.commissionPct}% commission` },
  ];
  let units = 0n, outShares = 0n, call: EvmCall;
  if (action === "delegate") {
    units = p.amount === "all" ? 0n : parseEther(String(p.amount));
    checks.push({ name: "Minimum", ok: units >= min, detail: `BNB Chain takes at least ${formatEther(min)} BNB per delegation` });
    checks.push({ name: "Balance", ok: units > 0n && wallet >= units, detail: `${n4(Number(formatEther(wallet)))} BNB on BNB Chain` });
    call = { to: STAKE_HUB, data: encodeFunctionData({ abi: HUB, functionName: "delegate", args: [v.operator, false] }), value: units };
  } else if (action === "undelegate") {
    units = p.amount === "all" ? pooled : parseEther(String(p.amount));
    const sh = p.amount === "all" ? shares : await c.readContract({ address: v.credit, abi: CREDIT, functionName: "getSharesByPooledBNB", args: [units] });
    outShares = sh > shares ? shares : sh;
    checks.push({ name: "Staked", ok: shares > 0n && units > 0n && sh <= shares + shares / 1_000_000n, detail: `${n4(staked)} BNB staked with ${v.name}` });
    call = { to: STAKE_HUB, data: encodeFunctionData({ abi: HUB, functionName: "undelegate", args: [v.operator, outShares] }) };
  } else {
    checks.push({ name: "Ready to claim", ok: claimable > 0n, detail: claimable > 0n ? `${claimable} unbonding request${claimable > 1n ? "s" : ""} with ${v.name} finished` : `Nothing with ${v.name} has finished its ${days}-day unbonding yet` });
    call = { to: STAKE_HUB, data: encodeFunctionData({ abi: HUB, functionName: "claim", args: [v.operator, 0n] }) };
  }
  const amount = Number(formatEther(units));
  const usd = amount * px;
  const text = action === "delegate"
    ? `Stake ${n4(amount)} BNB with validator ${v.name} through BNB Chain's StakeHub${v.aprPct != null ? `, earning about ${v.aprPct.toFixed(2)}% a year (its last 7 days on chain; it keeps a ${v.commissionPct}% commission)` : ""}. Taking it out later takes ${days} days (unbonding), then a claim.`
    : action === "undelegate" ? `Unstake ${p.amount === "all" ? "all" : n4(amount)} BNB from validator ${v.name}. The BNB stops earning now and unlocks after the ${days}-day unbonding period; then claim it (prepare_bnb_stake action claim).`
    : `Claim the BNB that finished unbonding from validator ${v.name}.`;
  const rows: [string, string][] = [
    ["Validator", `${v.name} (${v.operator.slice(0, 6)}...${v.operator.slice(-4)})`],
    ...(action === "delegate" && v.aprPct != null ? [["Earns, about", `${v.aprPct.toFixed(2)}% a year`] as [string, string]] : []),
    ["Commission", `${v.commissionPct}%`],
    ["Staked with it now", staked ? `${n4(staked)} BNB` : "none"],
    ["Unstaking", `takes ${days} days, then a claim`],
  ];
  const quote = {
    venue: "BNB staking", market: `Validator ${v.name}, BNB Chain`, action, validator: v.name, operator: v.operator, credit: v.credit, chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo,
    symbol: "BNB", native: true, amount, units: units.toString(), shares: outShares.toString(), usd, all: p.amount === "all", supplyApyPct: v.aprPct, unbondingDays: days, deposited: staked, from,
    icon: "/tokens/bnb.png", logo: null,
    view: { t1: action === "delegate" ? "Stake BNB" : action === "undelegate" ? "Unstake BNB" : "Claim unstaked BNB", t2: `Validator ${v.name}, BNB Chain`, amt: action === "claim" ? "BNB" : `${n4(amount)} BNB`, amt2: action === "delegate" && v.aprPct != null ? `${v.aprPct.toFixed(2)}% a year` : action === "undelegate" ? `unlocks in ${days} days` : "", app: "BNB Chain staking", logo: "/tokens/bnb.png", rows, text },
    asOf: new Date().toISOString(), source: "BNB Chain StakeHub 0x0000000000000000000000000000000000002002 (on chain)",
  };
  return { v, checks, quote, call, spendNative: action === "delegate" ? units : 0n };
}

export async function prepareBnbStake(userId: string, p: BnbStakeParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const { checks: own, quote, spendNative } = await buildStakeCard(from, p);
  const checks: Check[] = [...await baseChecks(acct, quote.action === "delegate" ? quote.usd : 0), ...own];
  const fees = await feeFields("bnb");
  const plan = checks.every((x) => x.ok) ? await planEvmGas(userId, "bnb", from, 400_000n * feeOf(fees) * 13n / 10n, spendNative) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });
  const q = { ...quote, gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null };
  const kind = quote.action === "delegate" ? "lend" : "lend_withdraw";
  return insertIntent(acct, kind, { ...p, symbol: "BNB", chain: "bnb", venue: "bnb-staking", validator: quote.operator, action: quote.action, withdraw: kind === "lend_withdraw" }, q, quote.action === "delegate" ? quote.usd : 0, checks, agent);
}

export async function runBnbStake(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  if (!acct.evmAddress || acct.evmAddress.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const v = await findValidator(q.operator);
  if (v.operator.toLowerCase() !== String(q.operator).toLowerCase()) throw new Error("Unknown validator");
  const c = evmClient("bnb"), who = getAddress(q.from);
  let call: EvmCall;
  if (q.action === "delegate") call = { to: STAKE_HUB, data: encodeFunctionData({ abi: HUB, functionName: "delegate", args: [v.operator, false] }), value: BigInt(q.units) };
  else if (q.action === "undelegate") {
    const bal = await c.readContract({ address: v.credit, abi: CREDIT, functionName: "balanceOf", args: [who] });
    const shares = q.all ? bal : BigInt(q.shares) > bal ? bal : BigInt(q.shares);
    if (shares === 0n) throw new Error(`Nothing staked with ${v.name}. Nothing was sent.`);
    call = { to: STAKE_HUB, data: encodeFunctionData({ abi: HUB, functionName: "undelegate", args: [v.operator, shares] }) };
  } else call = { to: STAKE_HUB, data: encodeFunctionData({ abi: HUB, functionName: "claim", args: [v.operator, 0n] }) };
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", q.from, 400_000n * feeOf(fees) * 13n / 10n, q.action === "delegate" ? BigInt(q.units) : 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", q.from, plan, scope);
  const est = await estimateCost("bnb", q.from, call).catch((e) => { throw new Error(`StakeHub refused: ${(e as Error).message.split("\n")[0]}. Nothing was sent.`); });
  const { hash } = await evmSend("bnb", { userId }, q.from, scope, call, est);
  await repayEvmGas(userId, "bnb", q.from, scope);
  return hash;
}
