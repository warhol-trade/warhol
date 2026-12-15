/**
 * Shared pieces for prediction markets that trade straight on BNB Chain contracts (42, Myriad): a cached public
 * API read, token balances, the gas plan shown on the card, and sending a short list of calls from the user's
 * own EVM address (approve, then trade) through the signer, with Warhol covering the network fee.
 */
import { formatUnits, getAddress, parseAbi } from "viem";
import { CHAINS } from "./chains/registry";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { ensureEvmGas, gasFromOf, planEvmGas, type EvmGasPlan } from "./evm-gas";
import { repayEvmGas } from "./relay-swap";
import type { Check } from "./intents";

export const BSC_USDT = "0x55d398326f99059fF775485246999027B3197955" as const;
export const ERC20 = parseAbi([
  "function approve(address,uint256) returns (bool)", "function allowance(address,address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

// public APIs rate-limit: one answer per URL for 30 seconds
const memo = new Map<string, { at: number; v: unknown }>();
export async function getJson<T>(url: string, init?: RequestInit, ttlMs = 30_000): Promise<T> {
  const k = init?.body ? `${url}#${String(init.body)}` : url;
  const hit = memo.get(k);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const r = await fetch(url, { ...init, headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  const v = (await r.json()) as T;
  memo.set(k, { at: Date.now(), v });
  if (memo.size > 300) memo.delete(memo.keys().next().value!);
  return v;
}

export async function tokenBalance(token: `0x${string}`, owner: string): Promise<bigint> {
  return evmClient("bnb").readContract({ address: token, abi: ERC20, functionName: "balanceOf", args: [getAddress(owner)] });
}

/** The fee check for a card: room for `steps` contract calls at today's gas price; only asked when the rest passes. */
export async function feeCheck(userId: string, from: string, checks: Check[], steps: number, gasPerCall = 300_000n): Promise<EvmGasPlan | null> {
  if (!checks.every((x) => x.ok)) return null;
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", from, BigInt(steps) * gasPerCall * feeOf(fees) * 13n / 10n, 0n);
  checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });
  return plan;
}

export const gasFields = (plan: EvmGasPlan | null) => ({
  gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
});

export const bnbChain = () => ({ chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo });

export const fmtUnits = (x: bigint, d = 18) => Number(formatUnits(x, d));

/**
 * Send calls in order from the user's address. Each call is estimated just before it goes (so a trade estimated after
 * its approve sees the allowance); a refusal stops the run and says what already went through. Returns the last hash.
 * `gasPerCall` budgets the fee plan, and is also the gas limit floor for the calls (curve math, e.g. 42's, can use more
 * than eth_estimateGas reports); only the gas used is paid.
 */
export async function sendBnbCalls(userId: string, from: string, scope: { intentId: string }, calls: EvmCall[], app: string, gasPerCall?: bigint): Promise<string> {
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", from, BigInt(calls.length) * (gasPerCall ?? 300_000n) * feeOf(fees) * 13n / 10n, 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", from, plan, scope);
  let hash = "";
  for (const [i, call] of calls.entries()) {
    const est = await estimateCost("bnb", from, call).catch((e) => {
      throw new Error(`${app} refused the ${i === calls.length - 1 ? "trade" : "approval"}: ${(e as Error).message.split("\n")[0]}.${i ? " The approval went through; nothing else was sent." : " Nothing was sent."}`);
    });
    hash = (await evmSend("bnb", { userId }, from, scope, call, gasPerCall && est.gas < gasPerCall ? { ...est, gas: gasPerCall } : est)).hash;
  }
  await repayEvmGas(userId, "bnb", from, scope);
  return hash;
}
