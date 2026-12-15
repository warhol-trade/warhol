/**
 * Lista Lending on BNB Chain: deposit into Lista's curated lending vaults (Moolah, standard ERC-4626 vaults) to earn
 * what borrowers pay, withdraw any time. Rates from Lista's public API (api.lista.org), balances on chain.
 * BNB goes in as WBNB: the deposit wraps it first, the withdrawal unwraps it after, so the user only ever sees BNB.
 * Intents "lend" / "lend_withdraw" with venue "Lista" and BNB Chain's chainId.
 */
import { encodeFunctionData, formatUnits, getAddress, parseAbi, parseUnits } from "viem";
import { CHAINS } from "./chains/registry";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import { prices } from "./coingecko";
import { routerAtRun, routerFeeCheck, routerHasVault, routerOk, routerQuote, routerVaultDepositCalls, routerVaultRedeemCalls } from "./warhol-router";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";

const WBNB = "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c" as const;
/** Keep this much BNB for fees when someone deposits "all" their BNB. */
const BNB_KEEP = parseUnits("0.002", 18);

type Vault = { address: `0x${string}`; name: string };
/**
 * The vaults Warhol uses, per coin, in order of preference (the first with room takes the deposit). Checked on chain
 * and against api.lista.org on 14 Dec 2026, each deposit and withdrawal simulated on live state: all are ERC-4626
 * vaults with an 18-decimal asset. Curators: Gauntlet and Lista DAO, plus Saturn (Hyperithm) for USDT when
 * Gauntlet's vault is full. Lista's lisUSD vault refuses deposits from ordinary wallets, so it is not here.
 */
export const LISTA_VAULTS: Record<string, { asset: `0x${string}`; native?: boolean; vaults: Vault[] }> = {
  BNB: { asset: WBNB, native: true, vaults: [{ address: "0x57134a64b7cd9f9eb72f8255a671f5bf2fe3e2d0", name: "Gauntlet x Lista DAO BNB Vault" }] },
  USDT: { asset: "0x55d398326f99059fF775485246999027B3197955", vaults: [
    { address: "0x6d6783c146f2b0b2774c1725297f1845dc502525", name: "Gauntlet USDT Vault" },
    { address: "0x87e01662febb5145ff648c1fa7b73d81519d9c66", name: "Saturn USDT Vault" },
  ] },
  USDC: { asset: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", vaults: [{ address: "0x8a06ac91265dbebe6d4606f45b10993e9a571869", name: "Lista USDC Vault" }] },
  USD1: { asset: "0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d", vaults: [{ address: "0xfa27f172e0b6ebcef9c51abf817e2cb142fbe627", name: "Gauntlet x Lista DAO USD1 Vault" }] },
  U: { asset: "0xcE24439F2D9C6a2289F741120FE202248B666666", vaults: [{ address: "0x9a17fd5cb8efc25d11567e713ae795a89775a759", name: "Gauntlet x Lista DAO U Vault" }] },
};
const DEC = 18;
const show = (s: string) => s;

const ABI = parseAbi([
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
  "function maxDeposit(address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256) view returns (uint256)",
  "function previewRedeem(uint256) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);
const WBNB_ABI = parseAbi(["function deposit() payable", "function withdraw(uint256)", "function balanceOf(address) view returns (uint256)"]);

export type ListaVaultRate = { chain: "bnb"; chainName: string; chainLogo: string; symbol: string; vault: string; vaultName: string; supplyApyPct: number; rewardApyPct: number; depositsUsd: number };

let cache: { at: number; list: ListaVaultRate[] } | null = null;
/** Rates for Warhol's Lista vaults, best first: base APY (paid in the coin itself), plus LISTA rewards where the vault has them. */
export async function listaRates(): Promise<ListaVaultRate[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const r = await fetch("https://api.lista.org/api/moolah/vault/list?page=1&pageSize=100&chain=bsc", { signal: AbortSignal.timeout(10_000) })
    .then((x) => x.json()).catch(() => null) as { data?: { list?: { address: string; apy: string; emissionApy?: string; emissionEnabled?: boolean; depositsUsd: string }[] } } | null;
  const byAddr = new Map((r?.data?.list ?? []).map((v) => [v.address.toLowerCase(), v]));
  const list: ListaVaultRate[] = [];
  for (const [symbol, m] of Object.entries(LISTA_VAULTS)) for (const v of m.vaults) {
    const x = byAddr.get(v.address.toLowerCase());
    if (!x) continue;
    list.push({
      chain: "bnb", chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, symbol: show(symbol), vault: v.address, vaultName: v.name,
      supplyApyPct: Number(x.apy) * 100, rewardApyPct: x.emissionEnabled ? Number(x.emissionApy ?? 0) * 100 : 0, depositsUsd: Number(x.depositsUsd),
    });
  }
  list.sort((a, b) => b.supplyApyPct + b.rewardApyPct - (a.supplyApyPct + a.rewardApyPct));
  if (list.length) cache = { at: Date.now(), list };
  return list;
}

/** What the owner holds in one vault: shares, and their worth in the coin. */
async function heldIn(owner: string, vault: `0x${string}`): Promise<{ shares: bigint; assets: bigint }> {
  const c = evmClient("bnb");
  const shares = await c.readContract({ address: vault, abi: ABI, functionName: "balanceOf", args: [getAddress(owner)] });
  const assets = shares > 0n ? await c.readContract({ address: vault, abi: ABI, functionName: "previewRedeem", args: [shares] }) : 0n;
  return { shares, assets };
}

/** Every Lista vault position of the owner (only Warhol's vaults). */
export async function listaPositions(owner: string) {
  const out = await Promise.all(Object.entries(LISTA_VAULTS).flatMap(([symbol, m]) => m.vaults.map(async (v) => {
    const h = await heldIn(owner, v.address).catch(() => ({ shares: 0n, assets: 0n }));
    return { chain: "bnb" as const, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, symbol: show(symbol), vault: v.address, vaultName: v.name, amount: Number(formatUnits(h.assets, DEC)) };
  })));
  return out.filter((x) => x.amount > 0.000001);
}

export type ListaParams = { symbol: string; amount: number | "all"; withdraw?: boolean; chain?: string; venue?: string };
/** Lista when named, and for BNB or U with no venue named: only Lista lends those among Warhol's venues. */
export const isListaLend = (p: { venue?: string; symbol?: string; chain?: string }) =>
  /lista/i.test(p.venue ?? "") || (!p.venue && /^(BNB|WBNB|U)$/i.test(p.symbol ?? "") && (!p.chain || /^(bnb|bsc|binance)/i.test(p.chain)));

const keyOf = (s: string) => {
  const k = s.trim().toUpperCase().replace(/^WBNB$/, "BNB");
  return LISTA_VAULTS[k] ? k : null;
};

export async function prepareLista(userId: string, p: ListaParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const sym = keyOf(p.symbol);
  if (!sym) throw new Error(`Warhol lends ${Object.keys(LISTA_VAULTS).map(show).join(", ")} on Lista (BNB Chain). ${p.symbol} is not one of them.`);
  const m = LISTA_VAULTS[sym];
  const c = evmClient("bnb");
  const rates = await listaRates();
  const all = p.amount === "all";
  const checks: Check[] = [];
  let calls: EvmCall[] = [];
  let vault: Vault, amount = 0, units = 0n, deposited = 0, spendNative = 0n;

  // what the user already holds in each of this coin's vaults
  const held = await Promise.all(m.vaults.map(async (v) => ({ v, h: await heldIn(from, v.address) })));
  const heldTotal = held.reduce((s, x) => s + x.h.assets, 0n);
  deposited = Number(formatUnits(heldTotal, DEC));

  if (p.withdraw) {
    // take it out of the vault that holds the most (an "all" empties every vault of this coin)
    const best = [...held].sort((a, b) => (b.h.assets > a.h.assets ? 1 : -1))[0];
    vault = best.v;
    units = all ? heldTotal : parseUnits(String(p.amount), DEC);
    amount = Number(formatUnits(units, DEC));
    const ok = all ? heldTotal > 0n : units > 0n && units <= best.h.assets;
    checks.push(...await baseChecks(acct, 0));
    checks.push({ name: "Deposited", ok, detail: all || units <= best.h.assets ? `${deposited.toFixed(4)} ${show(sym)} in Lista` : `Up to ${Number(formatUnits(best.h.assets, DEC)).toFixed(4)} ${show(sym)} can come out in one go (it is split across vaults); withdraw that, or 'all'` });
    calls = withdrawCalls(sym, from, all ? held.filter((x) => x.h.shares > 0n).map((x) => ({ vault: x.v.address, shares: x.h.shares, assets: x.h.assets })) : [{ vault: vault.address, assets: units }]);
  } else {
    const wallet = m.native ? await c.getBalance({ address: getAddress(from) }) : await c.readContract({ address: m.asset, abi: ABI, functionName: "balanceOf", args: [getAddress(from)] });
    units = all ? (m.native ? (wallet > BNB_KEEP ? wallet - BNB_KEEP : 0n) : wallet) : parseUnits(String(p.amount), DEC);
    amount = Number(formatUnits(units, DEC));
    // the first vault with room for this deposit
    const room = await Promise.all(m.vaults.map((v) => c.readContract({ address: v.address, abi: ABI, functionName: "maxDeposit", args: [getAddress(from)] }).catch(() => 0n)));
    const i = room.findIndex((r) => r >= units && units > 0n);
    vault = m.vaults[i >= 0 ? i : 0];
    const usd = m.native ? amount * (await bnbUsd()) : amount;
    checks.push(...await baseChecks(acct, usd));
    checks.push({ name: "Balance", ok: units > 0n && wallet >= units, detail: `${Number(formatUnits(wallet, DEC)).toFixed(4)} ${show(sym)} on BNB Chain` });
    checks.push({ name: "Vault room", ok: i >= 0, detail: i >= 0 ? `${vault.name} takes it` : `Lista's ${show(sym)} vaults are full right now` });
    if (m.native) spendNative = units;
    calls = depositCalls(sym, from, vault.address, units);
  }

  // through the Warhol Router when it is on and allowlists every vault of this coin (its list is fixed at deploy)
  const r0 = await routerOk(null) ? routerQuote(null) : null;
  const routable = r0 ? (await Promise.all(m.vaults.map((v) => routerHasVault(r0.address, v.address)))).every(Boolean) : false;
  const rq = routable ? routerQuote(((m.native ? amount * (await bnbUsd()) : amount) * r0!.feeBps) / 10_000) : null;
  routerFeeCheck(checks, rq);
  const fees = await feeFields("bnb");
  const plan = checks.every((x) => x.ok) ? await planEvmGas(userId, "bnb", from, BigInt(calls.length) * 250_000n * feeOf(fees) * 13n / 10n, spendNative) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });
  const rate = rates.find((x) => x.vault.toLowerCase() === vault.address.toLowerCase());
  const usdAmount = m.native ? amount * (await bnbUsd()) : amount;
  const quote = {
    venue: "Lista", market: `${vault.name}, BNB Chain`, vault: vault.address, vaultName: vault.name, chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo,
    symbol: show(sym), asset: m.native ? null : m.asset, native: Boolean(m.native), decimals: DEC, icon: ["BNB", "USDT", "USDC", "USD1"].includes(sym) ? `/tokens/${sym.toLowerCase()}.png` : "/partners/lista.png", logo: "/partners/lista.png",
    amount, units: units.toString(), usd: usdAmount, all, router: rq, supplyApyPct: rate?.supplyApyPct ?? null, rewardApyPct: rate?.rewardApyPct ?? 0, deposited, from,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null,
    asOf: new Date().toISOString(), source: "Lista Lending vaults (api.lista.org rates, balances on chain)",
  };
  return insertIntent(acct, p.withdraw ? "lend_withdraw" : "lend", { ...p, chain: "bnb", venue: "Lista" }, quote, p.withdraw ? 0 : usdAmount, checks, agent);
}

async function bnbUsd(): Promise<number> {
  return prices([CHAINS.bnb.gas.cgId]).then((p) => p.prices[CHAINS.bnb.gas.cgId]?.usd ?? 0).catch(() => 0);
}

function depositCalls(sym: string, from: string, vault: `0x${string}`, units: bigint): EvmCall[] {
  const m = LISTA_VAULTS[sym];
  return [
    ...(m.native ? [{ to: WBNB, data: encodeFunctionData({ abi: WBNB_ABI, functionName: "deposit" }), value: units }] : []),
    { to: m.asset, data: encodeFunctionData({ abi: ABI, functionName: "approve", args: [vault, units] }) },
    { to: vault, data: encodeFunctionData({ abi: ABI, functionName: "deposit", args: [units, getAddress(from)] }) },
  ];
}

/** Withdraw calls. With shares given (an "all"), redeem every share so no dust stays behind as interest accrues. */
function withdrawCalls(sym: string, from: string, parts: { vault: `0x${string}`; assets: bigint; shares?: bigint }[]): EvmCall[] {
  const who = getAddress(from);
  return parts.map((x) => ({ to: x.vault, data: x.shares != null
    ? encodeFunctionData({ abi: ABI, functionName: "redeem", args: [x.shares, who, who] })
    : encodeFunctionData({ abi: ABI, functionName: "withdraw", args: [x.assets, who, who] }) }));
  // BNB: the unwrap is added at send time, for exactly the WBNB that came out
}

export async function runLista(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  if (!acct.evmAddress || acct.evmAddress.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const sym = keyOf(q.symbol);
  if (!sym) throw new Error("Unknown Lista vault");
  const m = LISTA_VAULTS[sym];
  if (!m.vaults.some((v) => v.address.toLowerCase() === String(q.vault).toLowerCase())) throw new Error("Unknown Lista vault");
  const c = evmClient("bnb");
  const units = BigInt(q.units);
  const withdraw = it.kind === "lend_withdraw";
  const router = routerAtRun(q);
  let calls: EvmCall[];
  if (router) {
    // one router call per vault; BNB comes back unwrapped by the router itself
    if (withdraw) {
      const parts = q.all
        ? (await Promise.all(m.vaults.map(async (v) => ({ vault: v.address, ...(await heldIn(q.from, v.address)) })))).filter((x) => x.shares > 0n)
        : [{ vault: q.vault as `0x${string}`, assets: units }];
      if (!parts.length) throw new Error("Nothing left in Lista to withdraw");
      calls = [];
      for (const x of parts) calls.push(...await routerVaultRedeemCalls(router, q.from, x.vault, x, Boolean(m.native)));
    } else {
      const room = await c.readContract({ address: q.vault, abi: ABI, functionName: "maxDeposit", args: [getAddress(q.from)] });
      if (room < units) throw new Error("That Lista vault filled up since the card was made. Make a new card.");
      calls = await routerVaultDepositCalls(router, q.from, q.vault, m.native ? null : m.asset, units, Boolean(m.native));
    }
  } else if (withdraw) {
    if (q.all) {
      const held = await Promise.all(m.vaults.map(async (v) => ({ vault: v.address, ...(await heldIn(q.from, v.address)) })));
      calls = withdrawCalls(sym, q.from, held.filter((x) => x.shares > 0n));
      if (!calls.length) throw new Error("Nothing left in Lista to withdraw");
    } else calls = withdrawCalls(sym, q.from, [{ vault: q.vault, assets: units }]);
  } else {
    const room = await c.readContract({ address: q.vault, abi: ABI, functionName: "maxDeposit", args: [getAddress(q.from)] });
    if (room < units) throw new Error("That Lista vault filled up since the card was made. Make a new card.");
    calls = depositCalls(sym, q.from, q.vault, units);
    const allowance = await c.readContract({ address: m.asset, abi: ABI, functionName: "allowance", args: [getAddress(q.from), q.vault] });
    // skip the approve when enough is already approved (WBNB: the approve follows the wrap)
    if (allowance >= units) calls = calls.filter((x) => !(x.to.toLowerCase() === m.asset.toLowerCase() && x.data?.startsWith("0x095ea7b3")));
  }
  const extra = withdraw && m.native && !router ? 1n : 0n;
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", q.from, (BigInt(calls.length) + extra) * 250_000n * feeOf(fees) * 13n / 10n, withdraw ? 0n : (m.native ? units : 0n));
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", q.from, plan, scope);
  const wbnbBefore = withdraw && m.native && !router ? await c.readContract({ address: WBNB, abi: WBNB_ABI, functionName: "balanceOf", args: [getAddress(q.from)] }) : 0n;
  let hash = "";
  for (const call of calls) {
    const est = await estimateCost("bnb", q.from, call).catch((e) => { throw new Error(`Lista refused: ${(e as Error).message.split("\n")[0]}. Nothing more was sent.`); });
    hash = (await evmSend("bnb", { userId }, q.from, scope, call, est)).hash;
  }
  if (withdraw && m.native && !router) {
    // unwrap exactly the WBNB the vault paid out, so WBNB the user held before stays as it was
    const after = await c.readContract({ address: WBNB, abi: WBNB_ABI, functionName: "balanceOf", args: [getAddress(q.from)] });
    const got = after - wbnbBefore;
    if (got > 0n) {
      const call = { to: WBNB, data: encodeFunctionData({ abi: WBNB_ABI, functionName: "withdraw", args: [got] }) };
      hash = (await evmSend("bnb", { userId }, q.from, scope, call, await estimateCost("bnb", q.from, call))).hash;
    }
  }
  await repayEvmGas(userId, "bnb", q.from, scope);
  return hash;
}
