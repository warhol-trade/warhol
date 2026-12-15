/**
 * Buying and selling BNB Chain memecoins that are still on their launchpad's bonding curve, where no DEX (and so no
 * Relay route) has them yet: Four.meme (TokenManager2, quoted with its TokenManagerHelper3) and Flap (its Portal).
 * Once a coin graduates to PancakeSwap the curve refuses trades, and the normal Relay route takes over.
 * The intent is a "swap" with venue "Four.meme" or "Flap" on BNB Chain; at confirm it is quoted again and refused
 * when the curve can no longer pay the card's "at least" amount.
 * Contracts and functions from four-meme-community/fourmeme-docs (abi/*.lite.json) and docs.flap.sh, checked on
 * chain on 14 Dec 2026 (the Portal's implementation carries swapExactInput, quoteExactInput and getTokenV8Safe).
 */
import { encodeFunctionData, getAddress, parseAbi, zeroAddress } from "viem";
import { evmClient } from "./evm";
import { afterFee, routerCurveCalls } from "./warhol-router";
import { fourSimBuy, fourSimSell } from "./four-probe";

export const FOUR_TM2 = "0x5c952063c7fc8610FFDB798152D69F0B9550762b" as const;
export const FOUR_HELPER = "0xF251F83e40a78868FcfA3FA4599Dad6494E46034" as const;
export const FLAP_PORTAL = "0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0" as const;

const FOUR = parseAbi([
  "function getTokenInfo(address token) view returns (uint256 version, address tokenManager, address quote, uint256 lastPrice, uint256 tradingFeeRate, uint256 minTradingFee, uint256 launchTime, uint256 offers, uint256 maxOffers, uint256 funds, uint256 maxFunds, bool liquidityAdded)",
  "function tryBuy(address token, uint256 amount, uint256 funds) view returns (address tokenManager, address quote, uint256 estimatedAmount, uint256 estimatedCost, uint256 estimatedFee, uint256 amountMsgValue, uint256 amountApproval, uint256 amountFunds)",
  "function trySell(address token, uint256 amount) view returns (address tokenManager, address quote, uint256 funds, uint256 fee)",
  "function buyTokenAMAP(address token, uint256 funds, uint256 minAmount) payable",
  "function sellToken(uint256 origin, address token, uint256 amount, uint256 minFunds)",
]);
const FLAP = parseAbi([
  "struct QuoteExactInputParams { address inputToken; address outputToken; uint256 inputAmount; }",
  "struct ExactInputParams { address inputToken; address outputToken; uint256 inputAmount; uint256 minOutputAmount; bytes permitData; }",
  "function quoteExactInput(QuoteExactInputParams params) returns (uint256 outputAmount)",
  "function swapExactInput(ExactInputParams params) payable returns (uint256 outputAmount)",
]);
const ERC20 = parseAbi(["function approve(address spender, uint256 amount) returns (bool)", "function allowance(address owner, address spender) view returns (uint256)"]);

export type CurveVenue = "Four.meme" | "Flap";
export type CurveInfo = { venue: CurveVenue; quoteToken: string; manager: string; progressPct: number | null };
type Call = { to: string; data: `0x${string}`; value?: bigint };

/** Four.meme takes coin amounts only in whole multiples of 1e9 base units (it reverts "GW" otherwise): round down. */
export const curveAmount = (ci: CurveInfo, buy: boolean, amount: bigint) => (ci.venue === "Four.meme" && !buy ? (amount / 10n ** 9n) * 10n ** 9n : amount);

/**
 * Is this coin on a bonding curve right now, and priced in what? Four.meme first (its helper knows every coin it
 * made), then Flap (a quote from the Portal works only while the coin is on its curve). Null: trade it through Relay.
 * `pair` is the other side of the trade (zero address for BNB), used to check Flap.
 */
export async function curveOf(token: string, pair: string, user: string): Promise<CurveInfo | null> {
  const c = evmClient("bnb"), t = getAddress(token);
  const four = await c.readContract({ address: FOUR_HELPER, abi: FOUR, functionName: "getTokenInfo", args: [t] }).catch(() => null);
  if (four && four[1] !== zeroAddress) {
    if (four[11]) return null; // graduated to PancakeSwap
    if (four[0] !== 2n) throw new Error("This Four.meme coin is from its first version (before Sept 2024), which Warhol does not trade on the curve.");
    return { venue: "Four.meme", quoteToken: four[2], manager: four[1], progressPct: four[10] > 0n ? Number((four[9] * 10000n) / four[10]) / 100 : null };
  }
  const probe = await c.simulateContract({ address: FLAP_PORTAL, abi: FLAP, functionName: "quoteExactInput", args: [{ inputToken: getAddress(pair), outputToken: t, inputAmount: pair === zeroAddress ? 10n ** 15n : 10n ** 18n }], account: getAddress(user) }).catch(() => null);
  if (probe && probe.result > 0n) return { venue: "Flap", quoteToken: getAddress(pair), manager: FLAP_PORTAL, progressPct: null };
  return null;
}

/** What the curve pays for `amountIn` now. `buy`: amountIn is the quote token (BNB or e.g. USDT), out is the coin. */
export async function curveQuote(ci: CurveInfo, buy: boolean, token: string, amountIn0: bigint, user: string, routerFeeBps = 0): Promise<{ out: bigint; feeIn: bigint }> {
  // through the Warhol Router with a fee: a buy puts in what is left after the fee, a sell pays out after it
  if (routerFeeBps > 0) {
    if (buy) return curveQuote(ci, buy, token, afterFee(amountIn0, routerFeeBps), user);
    const r = await curveQuote(ci, buy, token, amountIn0, user);
    return { out: afterFee(r.out, routerFeeBps), feeIn: r.feeIn };
  }
  const c = evmClient("bnb"), t = getAddress(token), amountIn = curveAmount(ci, buy, amountIn0);
  if (ci.venue === "Four.meme") {
    // the helper's numbers, then the real trade simulated from the user's address: the simulated amount wins when
    // it runs (it counts transfer-tax coins honestly; for normal coins the two agree)
    if (buy) {
      const r = await c.readContract({ address: FOUR_HELPER, abi: FOUR, functionName: "tryBuy", args: [t, 0n, amountIn] });
      const sim = await fourSimBuy(t, ci.quoteToken, r[7], r[5], user).catch(() => null);
      return { out: sim != null && sim > 0n ? sim : r[2], feeIn: r[4] };
    }
    const r = await c.readContract({ address: FOUR_HELPER, abi: FOUR, functionName: "trySell", args: [t, amountIn] });
    const sim = await fourSimSell(t, ci.quoteToken, amountIn, user).catch(() => null);
    return { out: sim != null && sim > 0n ? sim : r[2], feeIn: r[3] };
  }
  const [inT, outT] = buy ? [ci.quoteToken, t] : [t, ci.quoteToken];
  const r = await c.simulateContract({ address: FLAP_PORTAL, abi: FLAP, functionName: "quoteExactInput", args: [{ inputToken: getAddress(inT), outputToken: getAddress(outT), inputAmount: amountIn }], account: getAddress(user) });
  return { out: r.result, feeIn: 0n };
}

/** The transactions, in order: an approve where the curve takes an ERC-20 (skipped when already approved), then the trade. */
export async function curveCalls(ci: CurveInfo, buy: boolean, token: string, amountIn0: bigint, minOut: bigint, user: string, router?: { address: string; feeBps: number } | null): Promise<Call[]> {
  const c = evmClient("bnb"), t = getAddress(token), who = getAddress(user), amountIn = curveAmount(ci, buy, amountIn0);
  if (router) return (await routerCurveCalls(router, ci.venue, ci.quoteToken, buy, t, amountIn, minOut, who)) as Call[];
  const spender = getAddress(ci.manager);
  const payToken = buy ? ci.quoteToken : t;
  const calls: Call[] = [];
  if (payToken !== zeroAddress) {
    const have = await c.readContract({ address: getAddress(payToken), abi: ERC20, functionName: "allowance", args: [who, spender] });
    if (have < amountIn) calls.push({ to: getAddress(payToken), data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [spender, amountIn] }) });
  }
  if (ci.venue === "Four.meme") {
    if (buy) {
      const r = await c.readContract({ address: FOUR_HELPER, abi: FOUR, functionName: "tryBuy", args: [t, 0n, amountIn] });
      calls.push({ to: spender, data: encodeFunctionData({ abi: FOUR, functionName: "buyTokenAMAP", args: [t, r[7], minOut] }), value: r[5] });
    } else {
      calls.push({ to: spender, data: encodeFunctionData({ abi: FOUR, functionName: "sellToken", args: [0n, t, amountIn, minOut] }) });
    }
  } else {
    const [inT, outT] = buy ? [ci.quoteToken, t] : [t, ci.quoteToken];
    calls.push({
      to: FLAP_PORTAL,
      data: encodeFunctionData({ abi: FLAP, functionName: "swapExactInput", args: [{ inputToken: getAddress(inT), outputToken: getAddress(outT), inputAmount: amountIn, minOutputAmount: minOut, permitData: "0x" }] }),
      value: inT === zeroAddress ? amountIn : 0n,
    });
  }
  return calls;
}
