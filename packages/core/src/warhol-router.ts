/**
 * Building Warhol Router calls (contracts/router) for BNB Chain moves, behind WARHOL_ROUTER_BNB. With it unset nothing
 * here is used and every card works as before. With it set, the venue files hand their move to these builders: the
 * user approves the router for the exact amount (ERC-20s; 42 outcome tokens per id), then one router call does the
 * move, checks the user's minimum, pays Warhol's fee (the router's defaultFeeBps or WARHOL_ROUTER_FEE_BPS, shown on the card) and keeps nothing.
 * Same-chain swaps also get a PancakeSwap quote here (V2 direct or through WBNB, V3 single hop on the four fee tiers)
 * so relay-swap.ts can take it when it is within 0.3% of Relay's.
 */
import { encodeFunctionData, encodePacked, erc20Abi, formatUnits, getAddress, parseAbi, zeroAddress, type Hex } from "viem";
import { evmClient, type EvmCall } from "./evm";
import type { Check } from "./intents";
import { ROUTER_ABI, routerFeeBps, setRouterChainFee, warholRouter } from "./warhol-router-abi";

export { ROUTER_ABI, routerFeeBps, warholRouter } from "./warhol-router-abi";

const ZERO = zeroAddress;
export const WBNB = "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c" as const;
const PCS_V2 = "0x10ED43C718714eb63d5aA57B78B54704E256024E" as const;
/** PancakeSwap V3 QuoterV2 on BNB Chain (developer.pancakeswap.finance, smart-contracts/addresses), code checked on chain. */
const PCS_V3_QUOTER = "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997" as const;
const V3_FEES = [100, 500, 2500, 10000] as const;

/** What a card records about routing; run functions refuse when it no longer matches the configured router. */
export type RouterQuote = { address: string; feeBps: number; fee: string | null; feeUsd: number | null };

/** Fee taken by the router on `amount` (base units). */
export const routerFee = (amount: bigint, bps = routerFeeBps()) => (amount * BigInt(bps)) / 10_000n;
/** What is left of `amount` after the router's fee. */
export const afterFee = (amount: bigint, bps = routerFeeBps()) => amount - routerFee(amount, bps);
/** Router calls carry a deadline: 20 minutes from when they are built (built at confirm, sent within seconds). */
export const routerDeadline = () => BigInt(Math.floor(Date.now() / 1000) + 20 * 60);

/** Reads the router's fee settings from chain, at most once a minute (kept until the next good read). */
let feeReadAt = 0;
async function refreshRouterSettings(router: `0x${string}`): Promise<void> {
  if (Date.now() - feeReadAt < 60_000) return;
  feeReadAt = Date.now();
  const c = evmClient("bnb");
  const [def, max] = await Promise.all([
    c.readContract({ address: router, abi: ROUTER_ABI, functionName: "defaultFeeBps" }),
    c.readContract({ address: router, abi: ROUTER_ABI, functionName: "maxFeeBps" }),
  ]).catch(() => [null, null] as const);
  if (def != null && max != null) setRouterChainFee({ def: Number(def), max: Number(max) });
  else feeReadAt = 0;
}

/**
 * Whether a move may go through the router: routing is on, and the owner has not refused this target (a vToken, an
 * Aave asset, a 42 market, a coin, a vault) on chain. Refreshes the fee settings too. The allowlists live on chain
 * (isVault, isBlocked): the server reads them per card instead of keeping its own copy, so an owner change applies
 * to the next card. A blocked or unreadable target just goes to the venue directly, as before the router.
 */
export async function routerOk(target: string | null): Promise<boolean> {
  const r = warholRouter();
  if (!r) return false;
  await refreshRouterSettings(r);
  if (!target) return true;
  return !(await evmClient("bnb").readContract({ address: r, abi: ROUTER_ABI, functionName: "isBlocked", args: [getAddress(target)] }).catch(() => true));
}

/** The card's routing note, or null when routing is off. `feeUsd` is the fee in dollars where the card knows it. */
export function routerQuote(feeUsd: number | null): RouterQuote | null {
  const address = warholRouter();
  if (!address) return null;
  const bps = routerFeeBps();
  const fee = bps > 0 ? `${(bps / 100).toFixed(bps % 10 ? 2 : bps % 100 ? 1 : 0)}%${feeUsd != null ? ` ($${feeUsd < 0.01 ? feeUsd.toFixed(4) : feeUsd.toFixed(2)})` : ""}` : null;
  return { address, feeBps: bps, fee, feeUsd };
}

/** A "Warhol fee" check row (always ok, it is information the limits already count) when there is a fee. */
export function routerFeeCheck(checks: Check[], r: RouterQuote | null): void {
  if (r?.fee) checks.push({ name: "Warhol fee", ok: true, detail: `${r.fee}, paid in the same transaction` });
}

/** At confirm: the card was made for this router and fee, and the server still has the same ones. */
export function routerAtRun(q: { router?: RouterQuote | null }): { address: `0x${string}`; feeBps: number } | null {
  if (!q.router) return null;
  const now = warholRouter();
  if (!now || now.toLowerCase() !== q.router.address.toLowerCase()) throw new Error("Warhol's router changed since the card was made. Nothing was sent; ask again.");
  return { address: now, feeBps: q.router.feeBps };
}


export const routerCall = (router: string, functionName: string, args: readonly unknown[], value?: bigint): EvmCall =>
  ({ to: router, data: encodeFunctionData({ abi: ROUTER_ABI, functionName, args } as never), ...(value ? { value } : {}) });
const call = routerCall;

/** approve(router, amount) when the owner's allowance to the router is short. ERC-20 only. */
export async function approveRouter(router: string, token: string, owner: string, amount: bigint): Promise<EvmCall[]> {
  const have = await evmClient("bnb").readContract({ address: getAddress(token), abi: erc20Abi, functionName: "allowance", args: [getAddress(owner), getAddress(router)] });
  return have >= amount ? [] : [{ to: getAddress(token), data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [getAddress(router), amount] }) }];
}

// ---------------------------------------------------------------- bonding curves (bnb-curve.ts)
const FOUR_HELPER = "0xF251F83e40a78868FcfA3FA4599Dad6494E46034" as const;
const FOUR_TRY = parseAbi(["function tryBuy(address token, uint256 amount, uint256 funds) view returns (address tokenManager, address quote, uint256 estimatedAmount, uint256 estimatedCost, uint256 estimatedFee, uint256 amountMsgValue, uint256 amountApproval, uint256 amountFunds)"]);

/** Four.meme or Flap through the router. `amountIn` is what the user pays (buy) or sells; minOut is what they must get. */
export async function routerCurveCalls(r: { address: string; feeBps: number }, venue: "Four.meme" | "Flap", quoteToken: string, buy: boolean, token: string, amountIn: bigint, minOut: bigint, user: string): Promise<EvmCall[]> {
  const t = getAddress(token), d = routerDeadline(), q = getAddress(quoteToken), bnb = q === ZERO;
  if (venue === "Four.meme") {
    if (buy) {
      // what Four.meme wants for the net amount: msg.value (or approval) and the funds argument
      const tb = await evmClient("bnb").readContract({ address: FOUR_HELPER, abi: FOUR_TRY, functionName: "tryBuy", args: [t, 0n, afterFee(amountIn, r.feeBps)] });
      const need = bnb ? tb[5] : tb[6] > 0n ? tb[6] : tb[7];
      // the user pays the venue's amount plus the fee on top, never more than the card's amount
      let pay = r.feeBps ? (need * 10_000n + BigInt(9_999 - r.feeBps)) / BigInt(10_000 - r.feeBps) : need;
      if (pay > amountIn) pay = amountIn;
      return [...(bnb ? [] : await approveRouter(r.address, q, user, pay)), call(r.address, "fourBuy", [t, pay, tb[7], minOut, r.feeBps, d], bnb ? pay : 0n)];
    }
    return [...await approveRouter(r.address, t, user, amountIn), call(r.address, "fourSell", [t, amountIn, minOut, r.feeBps, d])];
  }
  if (buy) return [...(bnb ? [] : await approveRouter(r.address, q, user, amountIn)), call(r.address, "flapBuy", [t, q, amountIn, minOut, r.feeBps, d], bnb ? amountIn : 0n)];
  return [...await approveRouter(r.address, t, user, amountIn), call(r.address, "flapSell", [t, q, amountIn, minOut, r.feeBps, d])];
}

// ---------------------------------------------------------------- 42 (fortytwo.ts, fortytwo-account.ts)
const OT = parseAbi(["function allowance(address owner, address spender, uint256 id) view returns (uint256)", "function approve(address spender, uint256 id, uint256 amount) returns (bool)"]);

async function approveOt(router: string, market: string, owner: string, id: bigint, amount: bigint): Promise<EvmCall[]> {
  const have = await evmClient("bnb").readContract({ address: getAddress(market), abi: OT, functionName: "allowance", args: [getAddress(owner), getAddress(router), id] });
  return have >= amount ? [] : [{ to: getAddress(market), data: encodeFunctionData({ abi: OT, functionName: "approve", args: [getAddress(router), id, amount] }) }];
}

export async function routerFtBuyCalls(r: { address: string; feeBps: number }, collateral: string, from: string, market: string, tokenId: bigint, value: bigint, minTokens: bigint, guess: [bigint, bigint, bigint]): Promise<EvmCall[]> {
  return [...await approveRouter(r.address, collateral, from, value), call(r.address, "ftBuy", [getAddress(market), tokenId, value, minTokens, guess[0], guess[1], guess[2], r.feeBps, routerDeadline()])];
}

export async function routerFtSellCalls(r: { address: string; feeBps: number }, from: string, market: string, tokenId: bigint, amount: bigint, minOut: bigint): Promise<EvmCall[]> {
  return [...await approveOt(r.address, market, from, tokenId, amount), call(r.address, "ftSell", [getAddress(market), tokenId, amount, minOut, r.feeBps, routerDeadline()])];
}

export async function routerFtClaimCalls(r: { address: string; feeBps: number }, from: string, market: string, ids: bigint[], amounts: bigint[], minOut: bigint): Promise<EvmCall[]> {
  const approvals: EvmCall[] = [];
  for (const [i, id] of ids.entries()) approvals.push(...await approveOt(r.address, market, from, id, amounts[i]));
  return [...approvals, call(r.address, "ftClaim", [getAddress(market), ids, amounts, minOut, r.feeBps, routerDeadline()])];
}

// ---------------------------------------------------------------- lending (venus.ts, aave.ts, lista-lend.ts, vaults.ts)
const V4626 = parseAbi(["function previewDeposit(uint256) view returns (uint256)", "function previewWithdraw(uint256) view returns (uint256)", "function previewRedeem(uint256) view returns (uint256)"]);
const VTOKEN = parseAbi(["function exchangeRateCurrent() returns (uint256)", "function exchangeRateStored() view returns (uint256)"]);
const AAVE = parseAbi(["function getReserveAToken(address) view returns (address)"]);
const AAVE_BNB_POOL = "0x6807dc923806fE8Fd134338EABCA509979a7e0cB";
/** Slack on lending minimums: share prices and exchange rates move a little between building a call and its block. */
const LEND_SLACK_BPS = 50n;
const slack = (x: bigint) => (x * (10_000n - LEND_SLACK_BPS)) / 10_000n;

/** Is this ERC-4626 vault on the deployed router's allowlist? (The allowlist is fixed at deploy.) */
export async function routerHasVault(router: string, vault: string): Promise<boolean> {
  if (!(await routerOk(vault))) return false;
  return evmClient("bnb").readContract({ address: getAddress(router), abi: ROUTER_ABI, functionName: "isVault", args: [getAddress(vault)] }).catch(() => false);
}

/** Deposit `units` of the vault's asset (BNB when `native`, for a WBNB vault). Shares go straight to the user. */
export async function routerVaultDepositCalls(r: { address: string; feeBps: number }, from: string, vault: string, asset: string | null, units: bigint, native: boolean): Promise<EvmCall[]> {
  const shares = await evmClient("bnb").readContract({ address: getAddress(vault), abi: V4626, functionName: "previewDeposit", args: [afterFee(units, r.feeBps)] });
  const c = call(r.address, "vaultDeposit", [getAddress(vault), units, slack(shares), r.feeBps, routerDeadline()], native ? units : 0n);
  return native ? [c] : [...await approveRouter(r.address, asset!, from, units), c];
}

/** Take `assets` (or, with `shares`, exactly those shares) out of a vault, paid as BNB when `toBnb`. */
export async function routerVaultRedeemCalls(r: { address: string; feeBps: number }, from: string, vault: string, part: { assets: bigint; shares?: bigint }, toBnb: boolean): Promise<EvmCall[]> {
  const c = evmClient("bnb"), v = getAddress(vault);
  const shares = part.shares ?? await c.readContract({ address: v, abi: V4626, functionName: "previewWithdraw", args: [part.assets] });
  const out = await c.readContract({ address: v, abi: V4626, functionName: "previewRedeem", args: [shares] });
  return [...await approveRouter(r.address, v, from, shares), call(r.address, "vaultRedeem", [v, shares, slack(afterFee(out, r.feeBps)), toBnb, r.feeBps, routerDeadline()])];
}

export async function routerVenusCalls(r: { address: string; feeBps: number }, from: string, vToken: string, asset: string, units: bigint, withdraw: boolean, all: boolean, vBal: bigint): Promise<EvmCall[]> {
  const c = evmClient("bnb"), v = getAddress(vToken);
  const rate = (await c.simulateContract({ address: v, abi: VTOKEN, functionName: "exchangeRateCurrent" }).then((x) => x.result).catch(() => null)) ?? await c.readContract({ address: v, abi: VTOKEN, functionName: "exchangeRateStored" });
  if (!withdraw) {
    const minV = slack((afterFee(units, r.feeBps) * 10n ** 18n) / rate);
    return [...await approveRouter(r.address, asset, from, units), call(r.address, "venusSupply", [v, units, minV, r.feeBps, routerDeadline()])];
  }
  // vTokens to redeem: all of them, or enough for `units` (rounded up, never more than the user has)
  let vAmount = all ? vBal : (units * 10n ** 18n + rate - 1n) / rate;
  if (vAmount > vBal) vAmount = vBal;
  const out = (vAmount * rate) / 10n ** 18n;
  return [...await approveRouter(r.address, v, from, vAmount), call(r.address, "venusRedeem", [v, vAmount, slack(afterFee(out, r.feeBps)), r.feeBps, routerDeadline()])];
}

/** Aave v3 on BNB Chain only (the router's pool is fixed); null for other pools so the caller keeps its direct calls. */
export async function routerAaveCalls(r: { address: string; feeBps: number }, pool: string, from: string, asset: string, units: bigint, withdraw: boolean, all: boolean): Promise<EvmCall[] | null> {
  if (getAddress(pool) !== getAddress(AAVE_BNB_POOL)) return null;
  const c = evmClient("bnb"), a = getAddress(asset);
  if (!withdraw) return [...await approveRouter(r.address, a, from, units), call(r.address, "aaveSupply", [a, units, slack(afterFee(units, r.feeBps)), r.feeBps, routerDeadline()])];
  const aToken = await c.readContract({ address: getAddress(pool), abi: AAVE, functionName: "getReserveAToken", args: [a] });
  const held = await c.readContract({ address: aToken, abi: erc20Abi, functionName: "balanceOf", args: [getAddress(from)] });
  const amount = all || units > held ? held : units;
  return [...await approveRouter(r.address, aToken, from, amount), call(r.address, "aaveWithdraw", [a, amount, slack(afterFee(amount, r.feeBps)), r.feeBps, routerDeadline()])];
}

/** A send of `units` of a token (null = BNB) to `to`, through the router. */
export async function routerSendCalls(r: { address: string; feeBps: number }, from: string, token: string | null, to: string, units: bigint): Promise<EvmCall[]> {
  if (!token) return [call(r.address, "send", [ZERO, getAddress(to), units, r.feeBps, routerDeadline()], units)];
  return [...await approveRouter(r.address, token, from, units), call(r.address, "send", [getAddress(token), getAddress(to), units, r.feeBps, routerDeadline()])];
}

// ---------------------------------------------------------------- PancakeSwap (relay-swap.ts)
const V2 = parseAbi(["function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)"]);
const QUOTER = parseAbi([
  "struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

export type PancakeRoute = { kind: "v2"; path: string[]; out: string } | { kind: "v3"; path: Hex; fee: number; out: string };

/** The best PancakeSwap route for `amountIn` (after the router's fee) of tin into tout. Token address(0) = BNB. */
export async function pancakeQuote(tin: string, tout: string, amountIn: bigint, feeBps = routerFeeBps()): Promise<PancakeRoute | null> {
  const c = evmClient("bnb");
  const a = tin === ZERO ? WBNB : getAddress(tin), b = tout === ZERO ? WBNB : getAddress(tout);
  if (a === b) return null;
  const net = afterFee(amountIn, feeBps);
  const v2paths = [[a, b], ...(a !== WBNB && b !== WBNB ? [[a, WBNB, b]] : [])];
  const tries: Promise<PancakeRoute | null>[] = [
    ...v2paths.map((path) => c.readContract({ address: PCS_V2, abi: V2, functionName: "getAmountsOut", args: [net, path as `0x${string}`[]] })
      .then((x): PancakeRoute => ({ kind: "v2", path, out: x[x.length - 1].toString() })).catch(() => null)),
    ...V3_FEES.map((fee) => c.simulateContract({ address: PCS_V3_QUOTER, abi: QUOTER, functionName: "quoteExactInputSingle", args: [{ tokenIn: a, tokenOut: b, amountIn: net, fee, sqrtPriceLimitX96: 0n }] })
      .then((x): PancakeRoute => ({ kind: "v3", fee, path: encodePacked(["address", "uint24", "address"], [a, fee, b]), out: x.result[0].toString() })).catch(() => null)),
  ];
  const all = (await Promise.all(tries)).filter((x): x is PancakeRoute => x != null && BigInt(x.out) > 0n);
  if (!all.length) return null;
  return all.reduce((best, x) => (BigInt(x.out) > BigInt(best.out) ? x : best));
}

/** Fresh output of the same route (at confirm). */
export async function pancakeRequote(route: PancakeRoute, tin: string, tout: string, amountIn: bigint, feeBps: number): Promise<bigint> {
  const c = evmClient("bnb"), net = afterFee(amountIn, feeBps);
  if (route.kind === "v2") {
    const x = await c.readContract({ address: PCS_V2, abi: V2, functionName: "getAmountsOut", args: [net, route.path as `0x${string}`[]] });
    return x[x.length - 1];
  }
  const a = tin === ZERO ? WBNB : getAddress(tin), b = tout === ZERO ? WBNB : getAddress(tout);
  const x = await c.simulateContract({ address: PCS_V3_QUOTER, abi: QUOTER, functionName: "quoteExactInputSingle", args: [{ tokenIn: a, tokenOut: b, amountIn: net, fee: route.fee, sqrtPriceLimitX96: 0n }] });
  return x.result[0];
}

export async function routerSwapCalls(r: { address: string; feeBps: number }, from: string, route: PancakeRoute, tin: string, tout: string, amountIn: bigint, minOut: bigint): Promise<EvmCall[]> {
  const i = tin === ZERO ? ZERO : getAddress(tin), o = tout === ZERO ? ZERO : getAddress(tout), d = routerDeadline();
  const c = route.kind === "v2"
    ? call(r.address, "swapV2", [i, o, amountIn, minOut, route.path.map((x) => getAddress(x)), r.feeBps, d], i === ZERO ? amountIn : 0n)
    : call(r.address, "swapV3", [i, o, amountIn, minOut, route.path, r.feeBps, d], i === ZERO ? amountIn : 0n);
  return [...(i === ZERO ? [] : await approveRouter(r.address, i, from, amountIn)), c];
}

/** Pancake within 0.3% of Relay's output (both in base units of the output token)? */
export const pancakeCloseEnough = (pancakeOut: bigint, relayOut: bigint) => pancakeOut * 10_000n >= relayOut * 9_970n;

export const fmtRaw = (x: bigint, decimals: number) => Number(formatUnits(x, decimals));

let versionAt = 0, versionV = 0;
/** The router's code version (2 adds asterDeposit), read from chain and kept 10 minutes. 0 when off or unreadable. */
export async function routerVersion(): Promise<number> {
  const r = warholRouter();
  if (!r) return 0;
  if (Date.now() - versionAt < 600_000) return versionV;
  const v = await evmClient("bnb").readContract({ address: r, abi: ROUTER_ABI, functionName: "version" }).catch(() => null);
  if (v != null) { versionV = Number(v); versionAt = Date.now(); }
  return v != null ? versionV : 0;
}

/** USDT into the caller's own Aster account through the router (version 2+): approve the router, then asterDeposit. */
export async function routerAsterDepositCalls(r: { address: string; feeBps: number }, from: string, usdt: string, units: bigint): Promise<EvmCall[]> {
  return [...await approveRouter(r.address, usdt, from, units), call(r.address, "asterDeposit", [units, r.feeBps, routerDeadline()])];
}
