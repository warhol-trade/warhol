/**
 * ERC-4626 vaults on BNB Chain: one adapter for every vault on Warhol's checked list. A deposit is approve + deposit,
 * a withdrawal is withdraw (an amount) or redeem (everything), priced with the vault's own previewDeposit and
 * previewRedeem. Vaults with a cooldown (Unitas sUSDu) withdraw in two steps: start the cooldown, then claim.
 * Intents "lend" / "lend_withdraw" with venue "Vault" and BNB Chain's chainId.
 *
 * The list: the biggest real ERC-4626 vaults on BNB Chain (DefiLlama yields, chain BSC, plus Venus's own Liquidity
 * Hub, which DefiLlama does not track yet), each checked on chain on 15 Dec 2026: asset() is the coin below,
 * previewDeposit/previewRedeem answer, and a deposit and a withdrawal were simulated on live state (eth_call with
 * state overrides, nothing sent). Lista's vaults have their own adapter (lista-lend.ts).
 * Left out: TermMax's BNB vaults (about $780 in them, 0% now), YieldNest ynBNBx (under $50K), OpenEden cUSDO (USDO
 * minting needs KYC), Bitway Earn and Zerobase (custodial staking contracts, not ERC-4626), Euler (near-empty vaults).
 */
import { encodeFunctionData, formatUnits, getAddress, isAddress, parseAbi, parseUnits } from "viem";
import { CHAINS } from "./chains/registry";
import { estimateCost, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import { routerAtRun, routerFeeCheck, routerHasVault, routerOk, routerQuote, routerVaultDepositCalls, routerVaultRedeemCalls } from "./warhol-router";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";
import { llamaPools } from "./yields";

type Addr = `0x${string}`;
export type Vault = {
  address: Addr; name: string; project: string; aliases: string[]; symbol: string; asset: Addr; shareSymbol: string;
  /** DefiLlama yields project and symbol, for the rate (null: not tracked there) */
  llama: { project: string; symbol: string } | null;
  /** where the rate comes from when DefiLlama does not track the vault: an estimate from this DefiLlama pool */
  estimateFrom?: { project: string; symbol: string; note: string };
  /** "cooldown": withdrawals start a 7-day cooldown, then the coins are claimed */
  exit: "instant" | "cooldown"; cooldownDays?: number;
  url: string; logo: string | null; source: string; note: string;
};

const USDT: Addr = "0x55d398326f99059fF775485246999027B3197955";
const USDC: Addr = "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d";
const U: Addr = "0xcE24439F2D9C6a2289F741120FE202248B666666";
const USDU: Addr = "0xeA953eA6634d55dAC6697C436B1e81A679Db5882";
const HUB_SRC = "docs-v4.venus.io/deployed-contracts/liquidity-hub";
const FLUX_SRC = "Venus Liquidity Hub FluxSource resources() (docs-v4.venus.io/deployed-contracts/liquidity-hub) and Venus Flux's LendingResolver 0x48D32f49aFeAEC7AE66ad7B9264f446fc11a1569";
const hub = (symbol: string, address: Addr, asset: Addr): Vault => ({
  address, name: `Venus Liquidity Hub ${symbol}`, project: "Venus Liquidity Hub", aliases: ["venus hub", "liquidity hub", "venus liquidity hub", `vh${symbol.toLowerCase()}`],
  symbol, asset, shareSymbol: `vh${symbol}`, llama: null,
  estimateFrom: { project: "venus-core-pool", symbol, note: "estimate: Venus Core's rate; the Hub spreads money across Venus Core, Flux and fixed-term loans" },
  exit: "instant", url: "https://app.venus.io", logo: "/partners/venus.png", source: HUB_SRC,
  note: "Venus's ERC-4626 vault: moves your coins between Venus Core, Venus Flux and fixed-term loans for the best rate. Withdraw any time, up to a per-transaction cap.",
});
const flux = (symbol: string, address: Addr, asset: Addr): Vault => ({
  address, name: `Venus Flux ${symbol}`, project: "Venus Flux", aliases: ["venus flux", "flux", "fluid", `f${symbol.toLowerCase()}`],
  symbol, asset, shareSymbol: `f${symbol}`, llama: { project: "venus-flux", symbol }, exit: "instant",
  url: "https://flux.venus.io", logo: "/partners/venus.png", source: FLUX_SRC,
  note: "Venus Flux lending (Venus with Fluid): an ERC-4626 fToken that earns what borrowers pay. Withdraw any time.",
});

export const VAULTS: Vault[] = [
  hub("USDT", "0x18AfDACF30F8671021dec4b78297E39d2FE87226", USDT),
  hub("U", "0x0e5AA174d4F31b757a237eb1999DE151596788B0", U),
  hub("USDC", "0x9D2D9592cF8DFbf59107fAab703d08494BE14617", USDC),
  {
    address: "0x385C279445581a186a4182a5503094eBb652EC71", name: "Unitas Staked USDu", project: "Unitas", aliases: ["unitas", "susdu", "staked usdu"],
    symbol: "USDu", asset: USDU, shareSymbol: "sUSDu", llama: { project: "unitas-usdu", symbol: "SUSDU" }, exit: "cooldown", cooldownDays: 7,
    url: "https://app.unitas.so", logo: null,
    source: "DefiLlama yield-server adaptor unitas-usdu (src/adaptors/unitas-usdu) and CoinGecko's sUSDu contract on BNB Chain; Unitas's docs list Solana only",
    note: "Unitas's staked dollar: USDu earns the yield of Unitas's delta-neutral strategy. Taking it out starts a 7-day cooldown, then you claim the USDu (or sell sUSDu at once with prepare_swap).",
  },
  flux("USDT", "0xA5b8FCa32E5252B0B58EAbf1A8c79d958F8EE6A2", USDT),
  flux("USDC", "0xfE60462E93cee34319F48Cfc6AcFbc13c2882Df9", USDC),
  flux("U", "0x007df53Cda786450Cf8145a73B2748B241a0069c", U),
];

const ABI = parseAbi([
  "function asset() view returns (address)", "function decimals() view returns (uint8)", "function totalAssets() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)",
  "function previewDeposit(uint256) view returns (uint256)", "function previewRedeem(uint256) view returns (uint256)", "function previewWithdraw(uint256) view returns (uint256)",
  "function maxDeposit(address) view returns (uint256)", "function maxWithdraw(address) view returns (uint256)", "function maxRedeem(address) view returns (uint256)",
  "function deposit(uint256 assets, address receiver) returns (uint256)", "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
  // Unitas sUSDu cooldown (Ethena-style staking)
  "function cooldownShares(uint256 shares) returns (uint256)", "function unstake(address receiver)",
  "function cooldowns(address) view returns (uint104 cooldownEnd, uint152 underlyingAmount)",
]);

const low = (s: string) => s.trim().toLowerCase();
/** A vault on the list by address, name, project or share symbol; or, with only a coin, the vault for that coin (the biggest). */
export async function findVault(q: { vault?: string; symbol?: string }): Promise<Vault> {
  const v = q.vault?.trim();
  if (v && isAddress(v, { strict: false })) {
    const hit = VAULTS.find((x) => low(x.address) === low(v));
    if (!hit) throw new Error(`${v} is not on Warhol's checked list of BNB Chain vaults. Warhol deposits into: ${VAULTS.map((x) => `${x.name} (${x.address})`).join(", ")}.`);
    return hit;
  }
  const sym = low(q.symbol ?? "");
  const byName = v ? VAULTS.filter((x) => low(x.name) === low(v) || low(x.project) === low(v) || low(x.shareSymbol) === low(v) || x.aliases.includes(low(v))) : VAULTS;
  // a share symbol given as the coin (sUSDu, vhUSDT, fUSDT) names its vault
  const bySym = byName.filter((x) => low(x.shareSymbol) === sym);
  const cands = bySym.length ? bySym : byName.filter((x) => !sym || low(x.symbol) === sym);
  if (!cands.length) throw new Error(`No vault on Warhol's list matches${v ? ` "${v}"` : ""}${sym ? ` for ${q.symbol}` : ""}. Vaults: ${VAULTS.map((x) => `${x.name} (${x.symbol})`).join(", ")}.`);
  if (cands.length === 1) return cands[0];
  // several (USDT in the Hub and in Flux): the one holding the most money
  const tvl = await Promise.all(cands.map((x) => evmClient("bnb").readContract({ address: x.address, abi: ABI, functionName: "totalAssets" }).catch(() => 0n)));
  return cands[tvl.indexOf(tvl.reduce((a, b) => (b > a ? b : a)))];
}

export type VaultRate = { vault: Addr; name: string; project: string; symbol: string; shareSymbol: string; apyPct: number | null; apyNote: string | null; tvlUsd: number; exit: Vault["exit"] };

let rateCache: { at: number; list: VaultRate[] } | null = null;
/** Every listed vault with its rate (DefiLlama, or an estimate) and the money in it (on chain; all are dollar coins). */
export async function vaultRates(): Promise<VaultRate[]> {
  if (rateCache && Date.now() - rateCache.at < 5 * 60_000) return rateCache.list;
  const pools = await llamaPools().catch(() => []);
  const bsc = pools.filter((p) => p.chain === "BSC");
  const llama = (project: string, symbol: string) => bsc.filter((p) => p.project === project && p.symbol.toUpperCase() === symbol.toUpperCase()).sort((a, b) => b.tvlUsd - a.tvlUsd)[0];
  const list = await Promise.all(VAULTS.map(async (v) => {
    const ta = await evmClient("bnb").readContract({ address: v.address, abi: ABI, functionName: "totalAssets" }).catch(() => 0n);
    const p = v.llama ? llama(v.llama.project, v.llama.symbol) : v.estimateFrom ? llama(v.estimateFrom.project, v.estimateFrom.symbol) : undefined;
    return {
      vault: v.address, name: v.name, project: v.project, symbol: v.symbol, shareSymbol: v.shareSymbol,
      apyPct: p ? (p.apy ?? null) : null, apyNote: p && !v.llama ? v.estimateFrom!.note : null, tvlUsd: Number(formatUnits(ta, 18)), exit: v.exit,
    };
  }));
  rateCache = { at: Date.now(), list };
  return list;
}

/** What the owner holds in each listed vault, in the coin, plus coins cooling down (sUSDu). */
export async function vaultPositions(owner: string) {
  const c = evmClient("bnb"), who = getAddress(owner);
  const out = await Promise.all(VAULTS.map(async (v) => {
    const shares = await c.readContract({ address: v.address, abi: ABI, functionName: "balanceOf", args: [who] }).catch(() => 0n);
    const assets = shares > 0n ? await c.readContract({ address: v.address, abi: ABI, functionName: "previewRedeem", args: [shares] }).catch(() => 0n) : 0n;
    const cd = v.exit === "cooldown" ? await c.readContract({ address: v.address, abi: ABI, functionName: "cooldowns", args: [who] }).catch(() => null) : null;
    return {
      chain: "bnb" as const, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, venue: "Vault", vault: v.address, vaultName: v.name, symbol: v.symbol,
      amount: Number(formatUnits(assets, 18)), coolingDown: cd && cd[1] > 0n ? { amount: Number(formatUnits(cd[1], 18)), unlocksAt: new Date(Number(cd[0]) * 1000).toISOString() } : null,
    };
  }));
  return out.filter((x) => x.amount > 0.000001 || x.coolingDown);
}

export type VaultParams = { symbol: string; amount: number | "all"; withdraw?: boolean; chain?: string; venue?: string; vault?: string };
/** venue "vault", a vault address, or a vault/project name the other venues do not take (Venus Hub, Flux, Unitas). */
export const isVaultLend = (p: { venue?: string; vault?: string; symbol?: string }) =>
  /^(vault|erc-?4626)$/i.test(p.venue ?? "") || Boolean(p.vault) || /^(susdu|vhusdt|vhusdc|vhu|fusdt|fusdc|fu)$/i.test(p.symbol ?? "");

const fmt = (n: number) => (n >= 1 ? n.toFixed(2) : n.toPrecision(3));

/** The card's checks and quote, without the account limits (testable with any address). */
export async function buildVaultCard(from: string, p: VaultParams) {
  const v = await findVault({ vault: p.vault, symbol: p.symbol });
  const c = evmClient("bnb"), who = getAddress(from);
  const [asset, dec, shares, wallet, rates] = await Promise.all([
    c.readContract({ address: v.address, abi: ABI, functionName: "asset" }),
    c.readContract({ address: v.address, abi: ABI, functionName: "decimals" }),
    c.readContract({ address: v.address, abi: ABI, functionName: "balanceOf", args: [who] }),
    c.readContract({ address: v.asset, abi: ABI, functionName: "balanceOf", args: [who] }),
    vaultRates().catch(() => [] as VaultRate[]),
  ]);
  const checks: Check[] = [];
  checks.push({ name: "Vault", ok: low(asset) === low(v.asset), detail: low(asset) === low(v.asset) ? `${v.name}: ERC-4626, holds ${v.symbol}` : `${v.name} no longer holds ${v.symbol}; Warhol will not use it` });
  const held = shares > 0n ? await c.readContract({ address: v.address, abi: ABI, functionName: "previewRedeem", args: [shares] }) : 0n;
  const deposited = Number(formatUnits(held, 18));
  const all = p.amount === "all";
  const rate = rates.find((r) => low(r.vault) === low(v.address));
  let action: "deposit" | "withdraw" | "redeem" | "cooldown" | "unstake", units = 0n, outShares = 0n, outAssets = 0n;
  let cooldown: { amount: number; unlocksAt: string } | null = null;

  if (!p.withdraw) {
    action = "deposit";
    units = all ? wallet : parseUnits(String(p.amount), 18);
    const room = await c.readContract({ address: v.address, abi: ABI, functionName: "maxDeposit", args: [who] }).catch(() => 0n);
    outShares = units > 0n ? await c.readContract({ address: v.address, abi: ABI, functionName: "previewDeposit", args: [units] }) : 0n;
    checks.push({ name: "Balance", ok: units > 0n && wallet >= units, detail: `${fmt(Number(formatUnits(wallet, 18)))} ${v.symbol} on BNB Chain` });
    checks.push({ name: "Vault room", ok: room >= units, detail: room >= units ? `${v.name} takes it` : `${v.name} is full right now` });
  } else {
    const cd = v.exit === "cooldown" ? await c.readContract({ address: v.address, abi: ABI, functionName: "cooldowns", args: [who] }) : null;
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (cd && cd[1] > 0n) cooldown = { amount: Number(formatUnits(cd[1], 18)), unlocksAt: new Date(Number(cd[0]) * 1000).toISOString() };
    if (cd && cd[1] > 0n && cd[0] <= now) {
      // a finished cooldown: claim it (whatever amount was asked; starting a new one would restart the clock)
      action = "unstake"; outAssets = cd[1]; units = cd[1];
      checks.push({ name: "Cooldown", ok: true, detail: `${fmt(cooldown!.amount)} ${v.symbol} finished cooling down; this claims it` });
    } else if (cd && cd[1] > 0n) {
      action = "unstake"; outAssets = cd[1]; units = cd[1];
      checks.push({ name: "Cooldown", ok: false, detail: `${fmt(cooldown!.amount)} ${v.symbol} is cooling down until ${cooldown!.unlocksAt.slice(0, 16).replace("T", " ")} UTC. Claim it then; a new withdrawal now would restart the 7 days` });
    } else {
      units = all ? held : parseUnits(String(p.amount), 18);
      const sh = all ? shares : units > 0n ? await c.readContract({ address: v.address, abi: ABI, functionName: "previewWithdraw", args: [units] }) : 0n;
      outShares = sh > shares ? shares : sh;
      outAssets = outShares > 0n ? await c.readContract({ address: v.address, abi: ABI, functionName: "previewRedeem", args: [outShares] }) : 0n;
      checks.push({ name: "Deposited", ok: shares > 0n && sh <= shares && units > 0n, detail: `${fmt(deposited)} ${v.symbol} in ${v.name}` });
      if (v.exit === "cooldown") action = "cooldown";
      else {
        action = all ? "redeem" : "withdraw";
        const max = await c.readContract({ address: v.address, abi: ABI, functionName: all ? "maxRedeem" : "maxWithdraw", args: [who] }).catch(() => 0n);
        const need = all ? shares : units;
        if (shares > 0n) checks.push({ name: "Vault cash", ok: max >= need, detail: max >= need ? "Enough free in the vault to pay out now" : `Up to ${fmt(Number(formatUnits(all ? await c.readContract({ address: v.address, abi: ABI, functionName: "previewRedeem", args: [max] }) : max, 18)))} ${v.symbol} can come out right now` });
      }
    }
  }
  const amount = Number(formatUnits(p.withdraw ? (outAssets || units) : units, 18));
  const apy = rate?.apyPct ?? null;
  const t1 = action === "deposit" ? `Deposit ${v.symbol}` : action === "cooldown" ? `Start withdrawing ${v.symbol}` : action === "unstake" ? `Claim ${v.symbol}` : `Withdraw ${v.symbol}`;
  const text = action === "deposit"
    ? `Deposit ${fmt(amount)} ${v.symbol} into ${v.name} (ERC-4626 vault ${v.address}), BNB Chain, for about ${fmt(Number(formatUnits(outShares, dec)))} ${v.shareSymbol}${apy != null ? `, at about ${apy.toFixed(2)}% APY${rate?.apyNote ? ` (${rate.apyNote})` : ""}` : ""}.${v.exit === "cooldown" ? ` Taking it out later starts a ${v.cooldownDays}-day cooldown.` : ""}`
    : action === "cooldown" ? `Start withdrawing ${fmt(amount)} ${v.symbol} from ${v.name}: ${fmt(Number(formatUnits(outShares, dec)))} ${v.shareSymbol} start a ${v.cooldownDays}-day cooldown; then claim the ${v.symbol} with a second card. To get out at once instead, sell ${v.shareSymbol} with prepare_swap.`
    : action === "unstake" ? `Claim ${fmt(amount)} ${v.symbol} from ${v.name} after its cooldown.`
    : `Withdraw ${all ? "everything" : `${fmt(amount)} ${v.symbol}`} from ${v.name}, BNB Chain (about ${fmt(amount)} ${v.symbol} back).`;
  const rows: [string, string][] = [
    ...(action === "deposit" ? [["You get, about", `${fmt(Number(formatUnits(outShares, dec)))} ${v.shareSymbol}`] as [string, string]] : []),
    ...(action === "deposit" && apy != null ? [["Earns, about", `${apy.toFixed(2)}% a year${rate?.apyNote ? " (estimate)" : ""}`] as [string, string]] : []),
    ...(p.withdraw && action !== "unstake" ? [["Shares out", `${fmt(Number(formatUnits(outShares, dec)))} ${v.shareSymbol}`] as [string, string]] : []),
    ["In the vault now", deposited ? `${fmt(deposited)} ${v.symbol}` : "none"],
    ...(cooldown ? [["Cooling down", `${fmt(cooldown.amount)} ${v.symbol}, ready ${cooldown.unlocksAt.slice(0, 16).replace("T", " ")} UTC`] as [string, string]] : []),
    ["Withdraw", v.exit === "cooldown" ? `${v.cooldownDays}-day cooldown, then claim` : "any time"],
    ["Vault", `${v.address.slice(0, 6)}...${v.address.slice(-4)}`],
  ];
  const quote = {
    venue: "Vault", market: `${v.name}, BNB Chain`, vault: v.address, vaultName: v.name, project: v.project, chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo,
    symbol: v.symbol, shareSymbol: v.shareSymbol, asset: v.asset, decimals: 18, shareDecimals: dec, action, amount, units: units.toString(), shares: outShares.toString(), usd: amount, all,
    supplyApyPct: apy, apyNote: rate?.apyNote ?? null, deposited, cooldown, from, icon: v.symbol === "USDT" || v.symbol === "USDC" ? `/tokens/${v.symbol.toLowerCase()}.png` : null, logo: v.logo,
    view: { t1, t2: `${v.name}, BNB Chain`, amt: `${fmt(amount)} ${v.symbol}`, amt2: action === "deposit" && apy != null ? `${apy.toFixed(2)}% a year` : "", app: v.project, logo: v.logo, rows, text },
    asOf: new Date().toISOString(), source: `ERC-4626 vault on chain (previewDeposit/previewRedeem); rate: ${rate?.apyNote ? "estimate from DefiLlama" : "DefiLlama yields"}; address from ${v.source}`,
  };
  return { v, checks, quote, calls: vaultCalls(v, action, from, units, outShares) };
}

function vaultCalls(v: Vault, action: string, from: string, units: bigint, shares: bigint): EvmCall[] {
  const who = getAddress(from);
  if (action === "deposit") return [
    { to: v.asset, data: encodeFunctionData({ abi: ABI, functionName: "approve", args: [v.address, units] }) },
    { to: v.address, data: encodeFunctionData({ abi: ABI, functionName: "deposit", args: [units, who] }) },
  ];
  if (action === "redeem") return [{ to: v.address, data: encodeFunctionData({ abi: ABI, functionName: "redeem", args: [shares, who, who] }) }];
  if (action === "withdraw") return [{ to: v.address, data: encodeFunctionData({ abi: ABI, functionName: "withdraw", args: [units, who, who] }) }];
  if (action === "cooldown") return [{ to: v.address, data: encodeFunctionData({ abi: ABI, functionName: "cooldownShares", args: [shares] }) }];
  return [{ to: v.address, data: encodeFunctionData({ abi: ABI, functionName: "unstake", args: [who] }) }];
}

export async function prepareVault(userId: string, p: VaultParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const { checks: own, quote, calls } = await buildVaultCard(from, p);
  const checks: Check[] = [...await baseChecks(acct, p.withdraw ? 0 : quote.usd), ...own];
  // deposits and plain withdrawals go through the Warhol Router when it is on and allowlists this vault (cooldowns stay direct)
  const r0 = ["deposit", "withdraw", "redeem"].includes(quote.action) && await routerOk(null) ? routerQuote(null) : null;
  const router = r0 && await routerHasVault(r0.address, quote.vault) ? routerQuote((quote.usd * r0.feeBps) / 10_000) : null;
  routerFeeCheck(checks, router);
  const fees = await feeFields("bnb");
  const plan = checks.every((x) => x.ok) ? await planEvmGas(userId, "bnb", from, BigInt(calls.length) * 400_000n * feeOf(fees) * 13n / 10n, 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });
  const q = { ...quote, router, gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan?.detail ?? null };
  return insertIntent(acct, p.withdraw ? "lend_withdraw" : "lend", { ...p, chain: "bnb", venue: "vault", vault: quote.vault }, q, p.withdraw ? 0 : quote.usd, checks, agent);
}

export async function runVault(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  if (!acct.evmAddress || low(acct.evmAddress) !== low(String(q.from))) throw new Error("Wallet changed since the card was made");
  const v = VAULTS.find((x) => low(x.address) === low(String(q.vault)));
  if (!v) throw new Error("That vault is not on Warhol's list");
  const c = evmClient("bnb"), who = getAddress(q.from);
  if (low(await c.readContract({ address: v.address, abi: ABI, functionName: "asset" })) !== low(v.asset)) throw new Error(`${v.name} no longer holds ${v.symbol}. Nothing was sent.`);
  const units = BigInt(q.units);
  let shares = BigInt(q.shares);
  if (q.action === "redeem") shares = await c.readContract({ address: v.address, abi: ABI, functionName: "balanceOf", args: [who] });
  if (q.action === "cooldown") { const bal = await c.readContract({ address: v.address, abi: ABI, functionName: "balanceOf", args: [who] }); if (shares > bal) shares = bal; }
  if (q.action === "unstake") {
    const cd = await c.readContract({ address: v.address, abi: ABI, functionName: "cooldowns", args: [who] });
    if (cd[1] === 0n || cd[0] > BigInt(Math.floor(Date.now() / 1000))) throw new Error("Nothing has finished cooling down yet. Nothing was sent.");
  }
  if ((q.action === "redeem" || q.action === "cooldown") && shares === 0n) throw new Error(`Nothing left in ${v.name}`);
  const router = routerAtRun(q);
  let calls = !router ? vaultCalls(v, q.action, q.from, units, shares)
    : q.action === "deposit" ? await routerVaultDepositCalls(router, q.from, v.address, v.asset, units, false)
    : q.action === "withdraw" ? await routerVaultRedeemCalls(router, q.from, v.address, { assets: units }, false)
    : q.action === "redeem" ? await routerVaultRedeemCalls(router, q.from, v.address, { assets: 0n, shares }, false)
    : vaultCalls(v, q.action, q.from, units, shares);
  if (q.action === "deposit" && !router) {
    const allowance = await c.readContract({ address: v.asset, abi: ABI, functionName: "allowance", args: [who, v.address] });
    if (allowance >= units) calls = calls.slice(1);
  }
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", q.from, BigInt(calls.length) * 400_000n * feeOf(fees) * 13n / 10n, 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", q.from, plan, scope);
  let hash = "";
  for (const call of calls) {
    const est = await estimateCost("bnb", q.from, call).catch((e) => { throw new Error(`${v.name} refused: ${(e as Error).message.split("\n")[0]}. Nothing more was sent.`); });
    hash = (await evmSend("bnb", { userId }, q.from, scope, call, est)).hash;
  }
  await repayEvmGas(userId, "bnb", q.from, scope);
  return hash;
}
