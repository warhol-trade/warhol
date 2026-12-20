/**
 * Swaps and bridges on EVM chains through Relay (api.relay.link/quote): any token to any token on one chain
 * (BNB Chain, Base, Ethereum, Arbitrum, Optimism, Polygon, Robinhood Chain), or across chains, including into
 * Solana. The intent is a "swap" whose quote carries the origin chain's chainId: the signer signs only on that chain.
 * At confirm the route is quoted again and refused when it can no longer pay the card's "at least" amount.
 */
import { formatUnits, getAddress, parseUnits, type Hex } from "viem";
import { CHAINS, EVM_CHAINS, chainKeyOf, stableOf, type ChainKey, type EvmChainKey } from "./chains/registry";
import { erc20Info, estimateCost, evmBalanceRaw, evmHoldings, evmSend, feeFields, feeOf, isEvmAddress, type EvmCall, type EvmHolding } from "./evm";
import { ensureEvmGas, gasFromOf, planEvmGas, type GasSource } from "./evm-gas";
import type { SignScope } from "./signer";
import { evmClient } from "./evm";
import { resolveToken, SOL_MINT } from "./jupiter";
import { getBalances, jsonInstruction, sendInstructions, tokenBalance } from "./solana";
import { prices, tokenOnPlatform } from "./coingecko";
import { logoByAddress, pickByName } from "./token-names";
import { bnbStock, parseStockQuery } from "./bnb-stocks";
import { GAS } from "./gas";
import { fees } from "./config";
import { curveAmount, curveCalls, curveOf, curveQuote, type CurveInfo } from "./bnb-curve";
import { pancakeCloseEnough, pancakeQuote, pancakeRequote, routerAtRun, routerCall as call, routerDeadline, routerFeeCheck, routerOk, routerQuote, routerSwapCalls, type PancakeRoute } from "./warhol-router";
import type { WalletSigner } from "./signer";
import { ensureEvmAddress, getAccount } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, fmtUsd, gasCheck, insertIntent, SOL_KEEP } from "./intents";

const API = "https://api.relay.link";
const ZERO = "0x0000000000000000000000000000000000000000";
export const EVM_SWAP_MAX_IMPACT_PCT = 3;
export const EVM_BRIDGE_MAX_COST_PCT = 5;
export const EVM_NEW_TOKEN_MAX_USD = 25;

export type EvmSwapParams = { from: string; to: string; amount: number; amountIn: "token" | "usd"; chain: string; toChain?: string; slippageBps?: number };

type Cur = { chain: ChainKey; address: string; symbol: string; name: string; decimals: number; logo: string | null; verified: boolean; stock?: string };

/** Relay's API; RELAY_API_KEY lifts its keyless rate limit. A rate-limited call is tried once more after a pause. */
async function relay<T>(path: string, body: unknown, retry = true): Promise<T> {
  const key = process.env.RELAY_API_KEY;
  const r = await fetch(API + path, { method: "POST", headers: { "content-type": "application/json", ...(key ? { "x-api-key": key } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  if (r.status === 429 && retry) { await new Promise((ok) => setTimeout(ok, 1500)); return relay<T>(path, body, false); }
  const j = (await r.json().catch(() => ({}))) as T & { message?: string };
  if (!r.ok) throw new Error(`Relay: ${j.message ?? r.status}`);
  return j;
}

/** A token on a chain, by symbol (gas coin, stablecoin, or Relay's list) or by contract address. */
/** Partner tokens on EVM chains, by symbol: checked on chain (Lista's slisBNB StakeManager reports this token). */
export const KNOWN_TOKENS: Partial<Record<EvmChainKey, Record<string, { address: string; symbol: string; name: string; logo: string | null }>>> = {
  bnb: {
    SLISBNB: { address: "0xB0b84D294e0C75A6abe60171b70edEb2EFd14A1B", symbol: "slisBNB", name: "Lista Staked BNB", logo: "/partners/lista.png" },
    LISTA: { address: "0xFceB31A79F71AC9CBDCF853519c1b12D379EdC46", symbol: "LISTA", name: "Lista DAO", logo: "/partners/lista.png" },
    // "ETH"/"BTC" on BNB Chain = the Binance-Peg tokens with the deep PancakeSwap pools, not bridged copies such as
    // Wormhole's WETH (thin pool: a $20 round trip cost about 3% on 20 Dec 2026)
    ETH: { address: "0x2170Ed0880ac9A755fd29B2688956BD959F933F8", symbol: "ETH", name: "Binance-Peg Ethereum", logo: "/tokens/eth.png" },
    WETH: { address: "0x2170Ed0880ac9A755fd29B2688956BD959F933F8", symbol: "ETH", name: "Binance-Peg Ethereum", logo: "/tokens/eth.png" },
    BTC: { address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c", symbol: "BTCB", name: "Binance-Peg BTC", logo: null },
    CAKE: { address: "0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82", symbol: "CAKE", name: "PancakeSwap", logo: "/partners/pancakeswap.png" },
    XVS: { address: "0xcF6BB5389c92Bdda8a3747Ddb454cB7a64626C63", symbol: "XVS", name: "Venus", logo: "/partners/venus.png" },
    // liquid staking and yield tokens on BNB Chain: checked on chain, and Relay routes BNB into each (14 Dec 2026)
    ANKRBNB: { address: "0x52F24a5e03aee338Da5fd9Df68D2b6FAe1178827", symbol: "ankrBNB", name: "Ankr Staked BNB", logo: null },
    BNBX: { address: "0x1bdd3Cf7F79cfB8EdbB955f20ad99211551BA275", symbol: "BNBx", name: "Stader Staked BNB", logo: null },
    ASBNB: { address: "0x77734e70b6E88b4d82fE632a168EDf6e700912b6", symbol: "asBNB", name: "Aster Staked BNB", logo: "/partners/aster.png" },
    WBETH: { address: "0xa2E3356610840701BDf5611a53974510Ae27E2e1", symbol: "wBETH", name: "Binance Staked ETH", logo: null },
    SOLVBTC: { address: "0x4aae823a6a0b376De6A78e74eCC5b079d38cBCf7", symbol: "SolvBTC", name: "Solv BTC", logo: null },
    XSOLVBTC: { address: "0x1346b618dC92810EC74163e4c27004c921D446a5", symbol: "xSolvBTC", name: "Solv BTC, yield-bearing", logo: null },
    USDU: { address: "0xeA953eA6634d55dAC6697C436B1e81A679Db5882", symbol: "USDu", name: "Unitas USDu", logo: null },
    SUSDU: { address: "0x385c279445581a186a4182a5503094ebb652ec71", symbol: "sUSDu", name: "Unitas Staked USDu", logo: null },
    U: { address: "0xcE24439F2D9C6a2289F741120FE202248B666666", symbol: "U", name: "United Stables", logo: null },
    ASTER: { address: "0x000ae314e2a2172a039b26378814c252734f556a", symbol: "ASTER", name: "Aster", logo: "/partners/aster.png" },
    USD1: { address: "0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d", symbol: "USD1", name: "World Liberty Financial USD", logo: "/tokens/usd1.png" },
    BTCB: { address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c", symbol: "BTCB", name: "Bitcoin BEP2", logo: null },
    // the biggest yield tokens on BNB Chain by money held (DefiLlama, 15 Dec 2026): address matches CoinGecko's, Relay routes BNB in
    USDF: { address: "0xb3b02E4A9Fb2bD28CC2ff97B0aB3F6B3Ec1eE9D2", symbol: "USDf", name: "Falcon USD", logo: null },
    ASUSDF: { address: "0x917AF46B3C3c6e1Bb7286B9F59637Fb7C65851Fb", symbol: "asUSDF", name: "Aster asUSDF (Aster USDF yield)", logo: "/partners/aster.png" },
    "SUSD1+": { address: "0x4F2760B32720F013E900DC92F65480137391199b", symbol: "sUSD1+", name: "Lorenzo sUSD1+ (USD1 yield)", logo: null },
    USDD: { address: "0x45E51bc23D592EB2DBA86da3985299f7895d66Ba", symbol: "USDD", name: "Decentralized USD", logo: null },
    FDUSD: { address: "0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409", symbol: "FDUSD", name: "First Digital USD", logo: null },
    USDE: { address: "0x5d3a1Ff2b6BAb83b63cd9AD0787074081a52ef34", symbol: "USDe", name: "Ethena USDe", logo: null },
    SUSDE: { address: "0x211Cc4DD073734dA055fbF44a2b4667d5E5fE5d2", symbol: "sUSDe", name: "Ethena Staked USDe", logo: null },
    STBTC: { address: "0xf6718b2701D4a6498eF77D7c152b2137Ab28b8A3", symbol: "stBTC", name: "Lorenzo stBTC", logo: null },
    // Saturn's dollar on BNB Chain (bridged; the vault itself is on Ethereum): saturncredit.gitbook.io key-addresses, checked on chain 15 Dec 2026
    USDAT: { address: "0x0Bb150DFa86EA5d7742F07FEfCD8E8edA81D64eF", symbol: "USDat", name: "Saturn USDat", logo: null },
    SUSDAT: { address: "0x9cd57D3685E6868caCaA8BDCaAf52CBdEBf4fA25", symbol: "sUSDat", name: "Saturn Staked USDat (yield)", logo: null },
  },
};

export async function relayToken(k: ChainKey, q: string): Promise<Cur | null> {
  const c = CHAINS[k], s = q.trim();
  if (k === "solana") {
    const t = await resolveToken(s);
    return t ? { chain: k, address: t.mint, symbol: t.symbol, name: t.name, decimals: t.decimals, logo: t.icon, verified: t.verified } : null;
  }
  if (s.toUpperCase() === c.gas.symbol || (s.toUpperCase() === "ETH" && c.gas.symbol === "ETH"))
    return { chain: k, address: ZERO, symbol: c.gas.symbol, name: c.gas.name, decimals: c.gas.decimals, logo: c.gas.logo, verified: true };
  const st = stableOf(k, s);
  if (st) return { chain: k, address: st.address, symbol: st.symbol, name: st.symbol, decimals: st.decimals, logo: `/tokens/${st.symbol.toLowerCase()}.png`, verified: true };
  // partner tokens people ask for by name, resolved by contract (Relay's name search misses some, and rate-limits)
  const known = KNOWN_TOKENS[k as EvmChainKey]?.[s.toUpperCase()];
  if (known) {
    const info = await erc20Info(k as EvmChainKey, known.address).catch(() => null);
    return { chain: k, address: getAddress(known.address), symbol: info?.symbol ?? known.symbol, name: info?.name ?? known.name, decimals: info?.decimals ?? 18, logo: known.logo, verified: true };
  }
  const list = await relay<{ address: string; symbol: string; name: string; decimals: number; metadata?: { logoURI?: string; verified?: boolean } }[]>("/currencies/v2", {
    chainIds: [c.relayId], ...(isEvmAddress(s) ? { address: s } : { term: s }), limit: 10,
  }).catch(() => []);
  const exact = list.filter((x) => isEvmAddress(s) ? x.address.toLowerCase() === s.toLowerCase() : x.symbol.toLowerCase() === s.toLowerCase());
  let pick = exact.find((x) => x.metadata?.verified) ?? exact[0];
  // by name: the listed coin with the most money behind it wins over tokens that reuse its ticker (token-names.ts)
  if (!isEvmAddress(s)) {
    const best = await pickByName(s, c.cgPlatform, exact.map((x) => x.address)).catch(() => null);
    // a US stock by ticker or name on BNB Chain ("NVDA stock", "Tesla"): its tokenized version (bnb-stocks.ts)
    if (k === "bnb") {
      const sq = parseStockQuery(s);
      const stk = sq.explicit || !best || best.marketCapUsd < 5_000_000 ? await bnbStock(s).catch(() => null) : null;
      if (stk && (sq.explicit || !best || stk.marketCapUsd > best.marketCapUsd)) {
        const info = await erc20Info("bnb", stk.address).catch(() => null);
        if (info) return { chain: k, address: getAddress(stk.address), symbol: info.symbol, name: `${stk.name}, tracks the ${stk.ticker} share price`, decimals: info.decimals, logo: stk.logo, verified: stk.marketCapUsd >= 5_000_000, stock: `Tokenized ${stk.ticker} by ${stk.issuer}: tracks the share price; it is not the share itself` };
      }
    }
    if (best && (best.marketCapUsd > 0 || !pick?.metadata?.verified)) {
      const rp = exact.find((x) => x.address.toLowerCase() === best.address.toLowerCase());
      const info = await erc20Info(k as EvmChainKey, best.address).catch(() => null);
      if (info) return { chain: k, address: getAddress(best.address), symbol: info.symbol, name: info.name || best.name, decimals: info.decimals, logo: rp?.metadata?.logoURI ?? best.logo, verified: Boolean(rp?.metadata?.verified) || (best.rank != null && best.rank <= 500) };
    }
  }
  // by name, an unverified Relay match loses to the coin CoinGecko ranks (copycat tokens reuse famous tickers)
  if (pick && !pick.metadata?.verified && !isEvmAddress(s)) {
    const cgt = await tokenOnPlatform(s, c.cgPlatform).catch(() => null);
    if (cgt && isEvmAddress(cgt.address)) {
      const info = await erc20Info(k as EvmChainKey, cgt.address).catch(() => null);
      if (info) return { chain: k, address: getAddress(cgt.address), symbol: info.symbol, name: info.name || cgt.name, decimals: info.decimals, logo: cgt.logo, verified: cgt.rank != null && cgt.rank <= 500 };
    }
  }
  if (pick) return { chain: k, address: getAddress(pick.address), symbol: pick.symbol, name: pick.name, decimals: pick.decimals, logo: pick.metadata?.logoURI ?? await logoByAddress(c.cgPlatform, pick.address).catch(() => null), verified: Boolean(pick.metadata?.verified) };
  if (isEvmAddress(s)) {
    const info = await erc20Info(k as EvmChainKey, s);
    if (info) return { chain: k, address: getAddress(s), symbol: info.symbol, name: info.name, decimals: info.decimals, logo: null, verified: false };
    return null;
  }
  // any listed token by name or ticker: CoinGecko knows its address on this chain (the contract is then read on chain)
  const cgt = await tokenOnPlatform(s, c.cgPlatform).catch(() => null);
  if (cgt && isEvmAddress(cgt.address)) {
    const info = await erc20Info(k as EvmChainKey, cgt.address).catch(() => null);
    if (info) return { chain: k, address: getAddress(cgt.address), symbol: info.symbol, name: info.name || cgt.name, decimals: info.decimals, logo: cgt.logo, verified: cgt.rank != null && cgt.rank <= 500 };
  }
  return null;
}

type RelayItem = { status?: string; data: { to: string; data: Hex; value?: string; chainId: number; gas?: string } };
type RelayStep = { id: string; kind: string; requestId?: string; items: RelayItem[] };
type RelayQuote = {
  steps: RelayStep[];
  fees: { relayer?: { amountUsd?: string }; gas?: { amountUsd?: string } };
  details: {
    operation: string; timeEstimate?: number; rate?: string;
    currencyIn: { amount: string; amountUsd?: string };
    currencyOut: { amount: string; amountFormatted: string; amountUsd?: string; minimumAmount?: string };
    totalImpact?: { percent?: string; usd?: string }; swapImpact?: { percent?: string };
  };
};

/** Re-quote at Confirm so the signed route still guarantees the card's "at least" amount. A fresh quote's minimum has the
 *  slippage buffer taken off again, so a tiny price move used to fail ("Price moved past the card's limit"). If the fresh
 *  EXPECTED amount still clears the card's minimum, quote once more with just enough slippage to keep that minimum. */
async function freshWithinCard(quote: (bps: number) => ReturnType<typeof quoteRoute>, bps: number, cardMin: bigint, msg: string) {
  const f = await quote(bps);
  const min = (x: Awaited<ReturnType<typeof quoteRoute>>) => BigInt(x.details.currencyOut.minimumAmount ?? x.details.currencyOut.amount);
  if (min(f) >= cardMin) return f;
  const out = BigInt(f.details.currencyOut.amount);
  if (out <= cardMin) throw new Error(msg);
  const tight = Number((out - cardMin) * 10000n / out);
  if (tight < 1) throw new Error(msg);
  const g = await quote(Math.min(tight, bps));
  if (min(g) < cardMin) throw new Error(msg);
  return g;
}

async function quoteRoute(user: string, recipient: string, tin: Cur, tout: Cur, atoms: bigint, slippageBps: number) {
  return relay<RelayQuote>("/quote", {
    user, recipient, originChainId: CHAINS[tin.chain].relayId, originCurrency: tin.address,
    destinationChainId: CHAINS[tout.chain].relayId, destinationCurrency: tout.address,
    tradeType: "EXACT_INPUT", amount: atoms.toString(), slippageTolerance: String(slippageBps),
    ...(fees.relayBps > 0 ? { appFees: [{ recipient: fees.evmRecipient, fee: String(fees.relayBps) }] } : {}),
  });
}

const txItems = (q: RelayQuote) => q.steps.flatMap((s) => s.items.map((i) => ({ step: s, item: i })));

export function isEvmSwap(p: { chain?: string; toChain?: string }) {
  const a = chainKeyOf(p.chain);
  return Boolean(a && a !== "solana");
}

export async function prepareEvmSwap(userId: string, p: EvmSwapParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const k = chainKeyOf(p.chain);
  if (!k || k === "solana") throw new Error(`Name the chain the money is on: ${EVM_CHAINS.map((x) => CHAINS[x].name).join(", ")}.`);
  const kd = chainKeyOf(p.toChain) ?? k;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const [tin, tout] = await Promise.all([relayToken(k, p.from), relayToken(kd, p.to)]);
  if (!tin) throw new Error(`No token "${p.from}" on ${CHAINS[k].name}. Give its contract address.`);
  if (!tout) throw new Error(`No token "${p.to}" on ${CHAINS[kd].name}. Give its contract address.`);
  if (k === kd && tin.address.toLowerCase() === tout.address.toLowerCase()) throw new Error("Both sides are the same token.");
  const bridge = k !== kd;
  const recipient = kd === "solana" ? acct.wallet : from;

  // amount in the input token; a USD amount is priced with a $1 probe quote of the input (stables are $1)
  let inAmount = p.amount;
  if (p.amountIn === "usd") {
    const st = stableOf(k, tin.symbol);
    if (st) inAmount = p.amount;
    else {
      const probe = await quoteRoute(from, from, tin, { ...tin, ...(CHAINS[k].stables[0] ? { address: CHAINS[k].stables[0].address, decimals: CHAINS[k].stables[0].decimals, symbol: CHAINS[k].stables[0].symbol } : {}) }, parseUnits("1", tin.decimals), 100).catch(() => null);
      const pxIn = probe ? Number(probe.details.currencyIn.amountUsd ?? 0) : 0;
      if (!pxIn) throw new Error(`No price for ${tin.symbol}, so give the amount in ${tin.symbol}.`);
      inAmount = p.amount / pxIn;
    }
  }
  if (!Number.isFinite(inAmount) || inAmount <= 0) throw new Error("The amount must be more than 0.");
  const atoms = parseUnits(inAmount.toFixed(Math.min(tin.decimals, 18)), tin.decimals);
  // a BNB Chain memecoin still on its Four.meme or Flap bonding curve: no DEX has it yet, so trade on the curve
  if (k === "bnb" && !bridge && !(tin.verified && tout.verified)) {
    const curve = await prepareCurveSwap(userId, acct, from, tin, tout, inAmount, atoms, p, agent);
    if (curve) return curve;
  }
  const volatile = !tin.verified || !tout.verified;
  const slippageBps = Math.min(300, Math.max(10, p.slippageBps ?? (volatile ? 200 : bridge ? 50 : 100)));
  const q = await quoteRoute(from, recipient, tin, tout, atoms, slippageBps);
  if (q.steps.some((s) => s.kind !== "transaction")) throw new Error("This route needs a kind of signature Warhol does not give. Try another token or amount.");

  // Warhol Router on: PancakeSwap through the router when it pays within 0.3% of Relay's route, else Relay as before
  let pancake: PancakeRoute | null = null;
  const rq0 = k === "bnb" && !bridge && await routerOk(null) ? routerQuote(null) : null;
  if (rq0) {
    const pq = await pancakeQuote(tin.address, tout.address, atoms, rq0.feeBps).catch(() => null);
    if (pq && pancakeCloseEnough(BigInt(pq.out), BigInt(q.details.currencyOut.amount))) pancake = pq;
  }
  const outRaw = pancake ? BigInt(pancake.out) : BigInt(q.details.currencyOut.amount);
  const minRaw = pancake ? (outRaw * BigInt(10000 - slippageBps)) / 10000n : BigInt(q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount);
  const outAmount = Number(formatUnits(outRaw, tout.decimals));
  const minOut = Number(formatUnits(minRaw, tout.decimals));
  const inUsd = q.details.currencyIn.amountUsd != null ? Number(q.details.currencyIn.amountUsd) : null;
  const outUsd = q.details.currencyOut.amountUsd != null ? Number(q.details.currencyOut.amountUsd) : null;
  const impact = Math.abs(Number(q.details.totalImpact?.percent ?? 0));
  const usd = inUsd ?? outUsd ?? 0;

  const router = pancake && rq0 ? routerQuote(usd * rq0.feeBps / 10_000) : null;
  const checks: Check[] = await baseChecks(acct, usd);
  routerFeeCheck(checks, router);
  const newTok = !tout.verified;
  checks.splice(1, 0, {
    name: "Token", ok: !newTok || usd <= EVM_NEW_TOKEN_MAX_USD,
    detail: tout.verified ? `${tout.symbol} is on Relay's verified list` : usd <= EVM_NEW_TOKEN_MAX_USD ? `${tout.symbol} is not on Relay's verified list: high risk, capped at $${EVM_NEW_TOKEN_MAX_USD}` : `Unverified tokens are capped at $${EVM_NEW_TOKEN_MAX_USD} a buy`,
  });
  const maxImpact = bridge ? EVM_BRIDGE_MAX_COST_PCT : EVM_SWAP_MAX_IMPACT_PCT;
  checks.push({ name: bridge ? "Cost" : "Price impact", ok: impact <= maxImpact, detail: `${impact.toFixed(2)}% (${fmtUsd(Math.abs(Number(q.details.totalImpact?.usd ?? 0)))}) including Relay's fee (max ${maxImpact}%)` });

  const haveRaw = await evmBalanceRaw(k as EvmChainKey, from, tin.address === ZERO ? null : tin.address);
  const have = Number(formatUnits(haveRaw, tin.decimals));
  checks.push({ name: "Balance", ok: haveRaw >= atoms, detail: `${have.toPrecision(6)} ${tin.symbol} on ${CHAINS[k].name}, ${inAmount.toPrecision(6)} needed` });

  // fee: Relay's own gas figures for each transaction, at today's gas price
  const fees = await feeFields(k as EvmChainKey);
  const pancakeTxs = tin.address === ZERO ? 1 : 2;
  const costWei = (pancake ? BigInt(pancakeTxs) * 300_000n : txItems(q).reduce((a, { item }) => a + BigInt(item.data.gas ?? "350000"), 0n)) * feeOf(fees) * 13n / 10n;
  const spendNative = tin.address === ZERO ? atoms : 0n;
  const plan = haveRaw >= atoms ? await planEvmGas(userId, k as EvmChainKey, from, costWei, spendNative) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });

  const quote = {
    purpose: "swap", venue: "Relay", chain: k, chainId: CHAINS[k].chainId, chainName: CHAINS[k].name, chainLogo: CHAINS[k].logo,
    toChain: kd, toChainName: CHAINS[kd].name, toChainLogo: CHAINS[kd].logo, bridge, recipient,
    route: [pancake ? `PancakeSwap ${pancake.kind.toUpperCase()}` : bridge ? `Relay, ${CHAINS[k].name} to ${CHAINS[kd].name}` : `Relay on ${CHAINS[k].name}`],
    ...(pancake ? { pancake, router, relayOutAmount: Number(formatUnits(BigInt(q.details.currencyOut.amount), tout.decimals)) } : {}),
    inMint: tin.address, inSymbol: tin.symbol, inName: tin.name, inAmount, inIcon: tin.logo, inDecimals: tin.decimals,
    outMint: tout.address, outSymbol: tout.symbol, outName: tout.name, ...(tout.stock ? { stock: tout.stock } : {}), outAmount, minOut, outIcon: tout.logo, outDecimals: tout.decimals,
    inUsd, outUsd, priceImpactPct: impact, slippagePct: slippageBps / 100,
    rate: `1 ${tin.symbol} = ${(outAmount / inAmount).toPrecision(6)} ${tout.symbol}`,
    raw: { inAmount: atoms.toString(), outAmount: outRaw.toString(), slippageBps, otherAmountThreshold: minRaw.toString() },
    txs: pancake ? pancakeTxs : txItems(q).length, arrivesInSec: pancake ? null : q.details.timeEstimate ?? null,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan),
    gasNote: plan?.detail ?? null, asOf: new Date().toISOString(), source: pancake ? "PancakeSwap quote (on chain), compared with Relay's (api.relay.link)" : "Relay quote (api.relay.link)",
  };
  return insertIntent(acct, "swap", { ...p, chain: k, toChain: kd }, quote, usd, checks, agent);
}

/** Runs a confirmed Relay route: quote again with the card's tokens and amount, then send each transaction in order. */
export async function runEvmSwap(userId: string, it: IntentView): Promise<{ hash: string; requestId: string | null }> {
  const q = it.quote as Record<string, any>;
  if (q.curve) return runCurveSwap(userId, it);
  if (q.pancake) return runPancakeSwap(userId, it);
  const k = q.chain as EvmChainKey, scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from) throw new Error("No EVM address");
  const tin: Cur = { chain: k, address: q.inMint, symbol: q.inSymbol, name: q.inName, decimals: q.inDecimals, logo: null, verified: true };
  const tout: Cur = { chain: q.toChain, address: q.outMint, symbol: q.outSymbol, name: q.outName, decimals: q.outDecimals, logo: null, verified: true };
  const recipient = q.toChain === "solana" ? acct.wallet : from;
  if (recipient !== q.recipient) throw new Error("The receiving address changed since the card was made");
  // the fresh route's own on-chain minimum must still honour the card's "at least" amount
  const fresh = await freshWithinCard((bps) => quoteRoute(from, recipient, tin, tout, BigInt(q.raw.inAmount), bps), q.raw.slippageBps, BigInt(q.raw.otherAmountThreshold),
    `Price moved past the card's limit (at least ${Number(q.minOut).toPrecision(6)} ${q.outSymbol}). Try again for a fresh price.`);
  if (fresh.steps.some((s) => s.kind !== "transaction")) throw new Error("Route changed to one Warhol cannot sign");
  const items = txItems(fresh);
  for (const { item } of items) if (item.data.chainId !== CHAINS[k].chainId) throw new Error("Route asks for a transaction on another chain");
  const fees = await feeFields(k);
  const costWei = items.reduce((a, { item }) => a + BigInt(item.data.gas ?? "350000"), 0n) * feeOf(fees) * 13n / 10n;
  const plan = await planEvmGas(userId, k, from, costWei, q.inMint === ZERO ? BigInt(q.raw.inAmount) : 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, k, from, plan, scope);
  let last = "";
  for (const { item } of items) {
    const call: EvmCall = { to: item.data.to, data: item.data.data, value: BigInt(item.data.value ?? "0") };
    // estimate each step after the one before it is mined (a swap after its approve); Relay's gas figure as the floor
    const est = await estimateCost(k, from, call).catch(async () => ({ gas: BigInt(item.data.gas ?? "350000") * 12n / 10n, fees: await feeFields(k), costWei: 0n }));
    const g = item.data.gas && BigInt(item.data.gas) > est.gas ? BigInt(item.data.gas) : est.gas;
    last = (await evmSend(k, { userId }, from, scope, call, { gas: g, fees: est.fees })).hash;
  }
  await repayEvmGas(userId, k, from, scope);
  return { hash: last, requestId: fresh.steps.find((s) => s.requestId)?.requestId ?? null };
}


/* ---------------- Solana to EVM: Relay's Solana instruction, signed by the user's Solana wallet ---------------- */
const SOL_NATIVE_RELAY = "11111111111111111111111111111111";

/** Out of Solana into an EVM chain: USDC on Solana to USDT on BNB, SOL to ETH on Base. */
export async function prepareSolanaOut(userId: string, p: EvmSwapParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const kd = chainKeyOf(p.toChain);
  if (!kd || kd === "solana") throw new Error("Name the EVM chain to move the money to.");
  const to = await ensureEvmAddress(userId, acct.evmAddress);
  if (!to) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const [tin0, tout] = await Promise.all([relayToken("solana", p.from), relayToken(kd, p.to)]);
  if (!tin0) throw new Error(`No Solana token matches "${p.from}".`);
  if (!tout) throw new Error(`No token "${p.to}" on ${CHAINS[kd].name}. Give its contract address.`);
  const isSol = tin0.address === SOL_MINT;
  const tin: Cur = { ...tin0, address: isSol ? SOL_NATIVE_RELAY : tin0.address };
  let priceIn = 1;
  if (p.amountIn === "usd" && isSol) priceIn = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
  else if (p.amountIn === "usd" && !(tin.symbol === "USDC" || tin.symbol === "USDT")) priceIn = 0;
  const inAmount = p.amountIn === "usd" ? (priceIn ? p.amount / priceIn : NaN) : p.amount;
  if (!Number.isFinite(inAmount) || inAmount <= 0) throw new Error(`Give the amount in ${tin.symbol}.`);
  const atoms = parseUnits(inAmount.toFixed(Math.min(tin.decimals, 9)), tin.decimals);
  const slippageBps = Math.min(300, Math.max(10, p.slippageBps ?? (tout.verified ? 50 : 200)));
  const q = await quoteRoute(acct.wallet, to, tin, tout, atoms, slippageBps);
  const items = q.steps.flatMap((s) => s.items);
  if (q.steps.some((s) => s.kind !== "transaction") || items.length !== 1) throw new Error("Relay offered a route Warhol cannot sign in one go. Try another amount.");
  const data = items[0].data as unknown as { instructions?: unknown[] };
  if (!data.instructions?.length) throw new Error("Relay sent no Solana instructions");

  const outAmount = Number(formatUnits(BigInt(q.details.currencyOut.amount), tout.decimals));
  const minOut = Number(formatUnits(BigInt(q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount), tout.decimals));
  const inUsd = q.details.currencyIn.amountUsd != null ? Number(q.details.currencyIn.amountUsd) : null;
  const impact = Math.abs(Number(q.details.totalImpact?.percent ?? 0));
  const usd = inUsd ?? 0;
  const checks: Check[] = await baseChecks(acct, usd);
  checks.splice(1, 0, { name: "Token", ok: tout.verified || usd <= EVM_NEW_TOKEN_MAX_USD, detail: tout.verified ? `${tout.symbol} is on Relay's verified list` : `${tout.symbol} is not verified: capped at $${EVM_NEW_TOKEN_MAX_USD}` });
  checks.push({ name: "Cost", ok: impact <= EVM_BRIDGE_MAX_COST_PCT, detail: `${impact.toFixed(2)}% (${fmtUsd(Math.abs(Number(q.details.totalImpact?.usd ?? 0)))}) including Relay's fee (max ${EVM_BRIDGE_MAX_COST_PCT}%)` });
  const bal = await getBalances(acct.wallet);
  const have = isSol ? Math.max(0, bal.sol - SOL_KEEP) : await tokenBalance(acct.wallet, tin0.address);
  checks.push({ name: "Balance", ok: have >= inAmount, detail: `${have.toPrecision(6)} ${tin.symbol} on Solana, ${inAmount.toPrecision(6)} needed` });
  const gasNeedSol = isSol ? 0 : GAS.feeSol + GAS.ataRentSol;
  const g = isSol ? null : await gasCheck(acct, bal, gasNeedSol, tin.symbol === "USDC" || tin.symbol === "USDT" ? inAmount : 0);
  if (g) checks.push({ ...g.check, funding: false });

  const quote = {
    purpose: "swap", venue: "Relay", chain: "solana", toChain: kd, toChainName: CHAINS[kd].name, toChainLogo: CHAINS[kd].logo, chainName: "Solana", chainLogo: CHAINS.solana.logo,
    bridge: true, fromSolana: true, recipient: to, route: [`Relay, Solana to ${CHAINS[kd].name}`],
    inMint: tin.address, inSymbol: tin.symbol, inName: tin.name, inAmount, inIcon: tin.logo, inDecimals: tin.decimals,
    outMint: tout.address, outSymbol: tout.symbol, outName: tout.name, outAmount, minOut, outIcon: tout.logo, outDecimals: tout.decimals,
    inUsd, outUsd: q.details.currencyOut.amountUsd != null ? Number(q.details.currencyOut.amountUsd) : null, priceImpactPct: impact, slippagePct: slippageBps / 100,
    rate: `1 ${tin.symbol} = ${(outAmount / inAmount).toPrecision(6)} ${tout.symbol}`,
    raw: { inAmount: atoms.toString(), outAmount: q.details.currencyOut.amount, slippageBps, otherAmountThreshold: q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount },
    txs: 1, arrivesInSec: q.details.timeEstimate ?? null, gasNeedSol, gasNote: g?.check.detail ?? null,
    asOf: new Date().toISOString(), source: "Relay quote (api.relay.link)",
  };
  return insertIntent(acct, "swap", { ...p, chain: "solana", toChain: kd }, quote, usd, checks, agent);
}

/** Runs a confirmed Solana-to-EVM route: quote again, check the minimum, sign Relay's instruction with the user's wallet. */
export async function runSolanaOut(userId: string, it: IntentView, signer: WalletSigner): Promise<{ sig: string; requestId: string | null }> {
  const q = it.quote as Record<string, any>;
  const acct = (await getAccount(userId))!;
  if (!acct.evmAddress || acct.evmAddress !== q.recipient) throw new Error("The receiving address changed since the card was made");
  const tin: Cur = { chain: "solana", address: q.inMint, symbol: q.inSymbol, name: q.inName, decimals: q.inDecimals, logo: null, verified: true };
  const tout: Cur = { chain: q.toChain, address: q.outMint, symbol: q.outSymbol, name: q.outName, decimals: q.outDecimals, logo: null, verified: true };
  const fresh = await freshWithinCard((bps) => quoteRoute(acct.wallet, q.recipient, tin, tout, BigInt(q.raw.inAmount), bps), q.raw.slippageBps, BigInt(q.raw.otherAmountThreshold),
    `Price moved past the card's limit (at least ${Number(q.minOut).toPrecision(6)} ${q.outSymbol}). Try again for a fresh price.`);
  const items = fresh.steps.flatMap((s) => s.items);
  if (fresh.steps.some((s) => s.kind !== "transaction") || items.length !== 1) throw new Error("Route changed to one Warhol cannot sign");
  const data = items[0].data as unknown as { instructions: Parameters<typeof jsonInstruction>[0][]; addressLookupTableAddresses?: string[] };
  // the route may ask only the user's own wallet to sign
  for (const ix of data.instructions) for (const k of ix.keys) if (k.isSigner && k.pubkey !== acct.wallet) throw new Error("Route asks another account to sign");
  const sig = await sendInstructions(signer, data.instructions.map(jsonInstruction), { computeUnits: 400_000, lookupTables: data.addressLookupTableAddresses });
  return { sig, requestId: fresh.steps.find((s) => s.requestId)?.requestId ?? null };
}


/* ---------------- Bring: dollars on EVM chains move to USDC on Solana when a Solana action needs them ---------------- */
const BRING_STABLES = ["USDC", "USDT", "USDG", "USD1", "FDUSD"];
export type BringLeg = { chain: EvmChainKey; chainId: number; chainName: string; token: string; symbol: string; decimals: number; atoms: string; usd: number };
const SOL_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/**
 * Where to take `needUsd` from: the user's dollar coins on EVM chains, biggest first, at most two chains. Asks for a
 * little more than needed (bridge fee and rounding), and at least $2 a leg so Relay's fee stays small. Null when the
 * EVM side does not hold enough.
 */
export async function planBring(acct: { evmAddress: string | null }, needUsd: number): Promise<BringLeg[] | null> {
  if (!acct.evmAddress || needUsd <= 0) return null;
  const { holdings } = await evmHoldings(acct.evmAddress).catch(() => ({ holdings: [] as EvmHolding[] }));
  const pool = holdings.filter((h) => h.address && BRING_STABLES.includes(h.symbol.toUpperCase()) && h.amount >= 1).sort((a, b) => b.amount - a.amount);
  let want = Math.max(2, Math.ceil((needUsd * 1.03 + 0.3) * 100) / 100);
  const legs: BringLeg[] = [];
  for (const h of pool) {
    if (want <= 0 || legs.length >= 2) break;
    const take = Math.min(h.amount, want);
    if (take < 2 && legs.length) break;
    const atoms = parseUnits(take.toFixed(Math.min(h.decimals, 6)), h.decimals);
    legs.push({ chain: h.chain, chainId: CHAINS[h.chain].chainId!, chainName: CHAINS[h.chain].name, token: h.address!, symbol: h.symbol, decimals: h.decimals, atoms: atoms.toString(), usd: take });
    want = Math.round((want - take) * 100) / 100;
  }
  return want <= 0.01 && legs.length ? legs : null;
}

/** Runs the legs (each a Relay route into USDC on Solana), then waits until the USDC lands. Returns the USDC gained. */
export async function runBring(userId: string, intentId: string, legs: BringLeg[]): Promise<number> {
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from) throw new Error("No EVM address");
  const scope = { intentId };
  const before = await tokenBalance(acct.wallet, SOL_USDC).catch(() => 0);
  let expected = 0;
  for (const l of legs) {
    const tin: Cur = { chain: l.chain, address: l.token, symbol: l.symbol, name: l.symbol, decimals: l.decimals, logo: null, verified: true };
    const tout: Cur = { chain: "solana", address: SOL_USDC, symbol: "USDC", name: "USD Coin", decimals: 6, logo: null, verified: true };
    const q = await quoteRoute(from, acct.wallet, tin, tout, BigInt(l.atoms), 100);
    const cost = Math.abs(Number(q.details.totalImpact?.percent ?? 0));
    if (cost > EVM_BRIDGE_MAX_COST_PCT) throw new Error(`Moving ${l.symbol} from ${l.chainName} would cost ${cost.toFixed(1)}%. Nothing was moved.`);
    if (q.steps.some((s) => s.kind !== "transaction")) throw new Error("Relay offered a route Warhol cannot sign");
    const items = txItems(q);
    for (const { item } of items) if (item.data.chainId !== l.chainId) throw new Error("Route asks for a transaction on another chain");
    const fees = await feeFields(l.chain);
    const costWei = items.reduce((a, { item }) => a + BigInt(item.data.gas ?? "350000"), 0n) * feeOf(fees) * 13n / 10n;
    const plan = await planEvmGas(userId, l.chain, from, costWei, 0n);
    if (!plan.ok) throw new Error(plan.detail);
    await ensureEvmGas(userId, l.chain, from, plan, scope);
    for (const { item } of items) {
      const call: EvmCall = { to: item.data.to, data: item.data.data, value: BigInt(item.data.value ?? "0") };
      const est = await estimateCost(l.chain, from, call).catch(async () => ({ gas: BigInt(item.data.gas ?? "350000") * 12n / 10n, fees: await feeFields(l.chain), costWei: 0n }));
      const g = item.data.gas && BigInt(item.data.gas) > est.gas ? BigInt(item.data.gas) : est.gas;
      await evmSend(l.chain, { userId }, from, scope, call, { gas: g, fees: est.fees });
    }
    expected += Number(formatUnits(BigInt(q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount), 6));
  }
  // Relay fills on Solana within seconds to a minute; wait up to 3 minutes
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 4000));
    const now = await tokenBalance(acct.wallet, SOL_USDC).catch(() => before);
    if (now - before >= expected * 0.98) return now - before;
  }
  throw new Error("The money is on its way to Solana but has not landed yet. It will show in your wallet; ask again in a minute.");
}

/**
 * Pays this chain's gas with the user's own money on another chain: bridges src into the gas token, to the user's own
 * address, through Relay, then waits until the balance covers needWei. The source chain's gas is the user's own.
 */
/**
 * A dollar coin on BNB Chain into BNB through the Warhol Router (PancakeSwap, no Warhol fee), so the move is on the
 * router's public record. Null when the router is off or PancakeSwap has no fair route: the caller falls back to Relay.
 * `to` gets the BNB: the user's own wallet, or (paying the gas tank back) the tank, sent on with the router's send.
 */
async function routerToBnb(userId: string, owner: string, token: string, atoms: bigint, usdIn: number, scope: SignScope, to?: string): Promise<{ hash: string; outWei: bigint } | null> {
  if (!(await routerOk(null))) return null;
  const r = routerQuote(null);
  if (!r) return null;
  const route = await pancakeQuote(token, ZERO, atoms, 0).catch(() => null);
  if (!route) return null;
  const out = BigInt(route.out);
  const bnbUsd = (await prices(["binancecoin"]).catch(() => null))?.prices.binancecoin?.usd ?? null;
  if (bnbUsd == null || usdIn - Number(formatUnits(out, 18)) * bnbUsd > Math.max(0.1, usdIn * 0.03)) return null; // a thin pool: let Relay try
  const minOut = (out * 97n) / 100n, plain = { address: r.address, feeBps: 0 };
  const calls = await routerSwapCalls(plain, owner, route, token, ZERO, atoms, minOut);
  let hash = "";
  for (const call of calls) hash = (await evmSend("bnb", { userId }, owner, scope, call, await estimateCost("bnb", owner, call))).hash;
  if (to && getAddress(to) !== getAddress(owner)) {
    const send = call(r.address, "send", [ZERO, getAddress(to), minOut, 0, routerDeadline()], minOut);
    hash = (await evmSend("bnb", { userId }, owner, scope, send, await estimateCost("bnb", owner, send))).hash;
  }
  return { hash, outWei: to ? minOut : out };
}

export async function runGasPull(userId: string, k: EvmChainKey, owner: string, src: GasSource, needWei: bigint, scope: SignScope): Promise<void> {
  const c = CHAINS[k];
  // same chain on BNB Chain: through the Warhol Router, Relay only if that cannot
  const routed = k === "bnb" && src.chain === "bnb" && src.token
    ? await routerToBnb(userId, owner, src.token, BigInt(src.atoms), src.usd, scope).catch(() => null) : null;
  if (routed) return;
  const tin: Cur = { chain: src.chain, address: src.token ?? ZERO, symbol: src.symbol, name: src.symbol, decimals: src.decimals, logo: null, verified: true };
  const tout: Cur = { chain: k, address: ZERO, symbol: c.gas.symbol, name: c.gas.name, decimals: c.gas.decimals, logo: null, verified: true };
  const q = await quoteRoute(owner, owner, tin, tout, BigInt(src.atoms), 300);
  const outUsd = q.details.currencyOut.amountUsd != null ? Number(q.details.currencyOut.amountUsd) : null;
  if (outUsd != null && src.usd - outUsd > 0.4) throw new Error(`Moving gas from ${CHAINS[src.chain].name} would cost $${(src.usd - outUsd).toFixed(2)}. Nothing was moved.`);
  if (q.steps.some((st) => st.kind !== "transaction")) throw new Error("Relay offered a route Warhol cannot sign");
  const items = txItems(q);
  for (const { item } of items) if (item.data.chainId !== src.chainId) throw new Error("Route asks for a transaction on another chain");
  for (const { item } of items) {
    const call: EvmCall = { to: item.data.to, data: item.data.data, value: BigInt(item.data.value ?? "0") };
    const est = await estimateCost(src.chain, owner, call);
    const g = item.data.gas && BigInt(item.data.gas) > est.gas ? BigInt(item.data.gas) : est.gas;
    await evmSend(src.chain, { userId }, owner, scope, call, { gas: g, fees: est.fees });
  }
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    const have = await evmClient(k).getBalance({ address: getAddress(owner) }).catch(() => 0n);
    if (have >= needWei) return;
  }
  throw new Error(`The ${c.gas.symbol} for the fee is on its way to ${c.name} but has not landed yet. Nothing else was done; try again in a minute.`);
}

/**
 * Pays the gas tank back: when the tank fronted this user gas on chain k (gas_ledger evm_topup, less evm_repaid), swap
 * that much of their USDC or USDT on k into the gas token, sent straight to the tank's address, through Relay. Runs at
 * the end of an action while its intent is still executing (the signer signs only then), paid with the user's own gas.
 * Never blocks the action: anything short (no dollars left, no gas, a bad quote) leaves the debt for the next action.
 */
export async function repayEvmGas(userId: string, k: EvmChainKey, owner: string, scope: SignScope): Promise<void> {
  try {
    const { sql } = await import("./db");
    const { evmTankAddress, tankRepayUsd, TANK_REPAY_MIN_OWED_USD } = await import("./evm-gas");
    const [r] = await sql()`select coalesce(sum(case when kind = 'evm_topup' then usd else -usd end), 0) as owed
      from gas_ledger where user_id = ${userId} and chain = ${k} and kind in ('evm_topup', 'evm_repaid')`;
    const owed = Math.min(3, Number(r?.owed ?? 0));
    if (owed < TANK_REPAY_MIN_OWED_USD) return;
    const tank = await evmTankAddress();
    if (!tank) return;
    const pay = tankRepayUsd(owed);
    const stables = CHAINS[k].stables.filter((s) => s.symbol === "USDC" || s.symbol === "USDT");
    let pick: (typeof stables)[number] | null = null;
    for (const s of stables) {
      const bal = Number(formatUnits(await evmBalanceRaw(k, owner, s.address).catch(() => 0n), s.decimals));
      if (bal >= pay) { pick = s; break; }
    }
    if (!pick) return;
    // on BNB Chain through the Warhol Router: the dollars become BNB and go on to the tank, both on the router's record
    if (k === "bnb") {
      const need = 450_000n * feeOf(await feeFields(k)); // approve, swap and send, with the user's own gas
      const have = await evmClient(k).getBalance({ address: getAddress(owner) }).catch(() => 0n);
      if (have >= need) {
        const done = await routerToBnb(userId, owner, pick.address, parseUnits(pay.toFixed(Math.min(pick.decimals, 6)), pick.decimals), pay, scope, tank).catch(() => null);
        if (done) {
          await sql()`insert into gas_ledger (user_id, lamports, kind, usd, signature, chain, wei) values (${userId}, 0, 'evm_repaid', ${pay}, ${done.hash}, ${k}, 0)`;
          return;
        }
      }
    }
    const tin: Cur = { chain: k, address: pick.address, symbol: pick.symbol, name: pick.symbol, decimals: pick.decimals, logo: null, verified: true };
    const tout: Cur = { chain: k, address: ZERO, symbol: CHAINS[k].gas.symbol, name: CHAINS[k].gas.name, decimals: CHAINS[k].gas.decimals, logo: null, verified: true };
    const q = await quoteRoute(owner, tank, tin, tout, parseUnits(pay.toFixed(Math.min(pick.decimals, 6)), pick.decimals), 300);
    const outUsd = q.details.currencyOut.amountUsd != null ? Number(q.details.currencyOut.amountUsd) : null;
    if (outUsd == null || pay - outUsd > 0.25) return;
    if (q.steps.some((st) => st.kind !== "transaction")) return;
    const items = txItems(q);
    if (items.some(({ item }) => item.data.chainId !== CHAINS[k].chainId)) return;
    let hash = "";
    for (const { item } of items) {
      const call: EvmCall = { to: item.data.to, data: item.data.data, value: BigInt(item.data.value ?? "0") };
      if (call.value) return; // a dollar-coin swap never sends the gas token itself
      const est = await estimateCost(k, owner, call);
      const have = await evmClient(k).getBalance({ address: getAddress(owner) });
      if (have < est.costWei) return; // only with the user's own gas; the tank is never asked to pay for its own repayment
      const g = item.data.gas && BigInt(item.data.gas) > est.gas ? BigInt(item.data.gas) : est.gas;
      hash = (await evmSend(k, { userId }, owner, scope, call, { gas: g, fees: est.fees })).hash;
    }
    await sql()`insert into gas_ledger (user_id, lamports, kind, usd, signature, chain, wei) values (${userId}, 0, 'evm_repaid', ${outUsd}, ${hash}, ${k}, 0)`;
  } catch {
    /* the debt stays for the next action */
  }
}


/* ---------------- BNB Chain bonding curves: Four.meme and Flap (see bnb-curve.ts) ---------------- */
export const CURVE_DEFAULT_SLIPPAGE_BPS = 500;
const curveLink = (venue: string, token: string) => venue === "Four.meme" ? `https://four.meme/token/${token}` : `https://flap.sh/bnb/${token}`;

async function prepareCurveSwap(userId: string, acct: NonNullable<Awaited<ReturnType<typeof getAccount>>>, from: string, tin: Cur, tout: Cur, inAmount: number, atoms0: bigint, p: EvmSwapParams, agent: string | null) {
  // buying: the coin is the output and the input is what it is priced in; selling: the other way round
  let ci: CurveInfo | null = null, buy = true;
  if (tout.address !== ZERO) ci = await curveOf(tout.address, tin.address, from).catch((e) => { throw e; });
  if (ci) buy = true;
  else if (tin.address !== ZERO) { ci = await curveOf(tin.address, tout.address, from); buy = false; }
  if (!ci) return null;
  const coin = buy ? tout : tin, pay = buy ? tin : tout;
  if (ci.quoteToken.toLowerCase() !== pay.address.toLowerCase()) {
    const qs = ci.quoteToken === ZERO ? "BNB" : (await erc20Info("bnb", ci.quoteToken))?.symbol ?? ci.quoteToken;
    throw new Error(`${coin.symbol} is still on ${ci.venue}'s bonding curve, where it trades only against ${qs}. ${buy ? `Buy it with ${qs}` : `Sell it for ${qs}`} (Warhol can swap ${qs} and ${pay.symbol} separately).`);
  }
  const atoms = curveAmount(ci, buy, atoms0);
  if (atoms <= 0n) throw new Error("The amount is too small.");
  const slippageBps = Math.min(1000, Math.max(50, p.slippageBps ?? CURVE_DEFAULT_SLIPPAGE_BPS));
  const rq = await routerOk(coin.address) ? routerQuote(null) : null;
  const qv = await curveQuote(ci, buy, coin.address, atoms, from, rq?.feeBps ?? 0).catch((e) => { throw new Error(`${ci!.venue} would not quote this trade: ${(e as Error).message.split("\n")[0]}`); });
  if (qv.out <= 0n) throw new Error(`${ci.venue} quotes nothing for this amount.`);
  const minOutRaw = qv.out * BigInt(10000 - slippageBps) / 10000n;
  const outAmount = Number(formatUnits(qv.out, tout.decimals));
  const minOut = Number(formatUnits(minOutRaw, tout.decimals));
  const inAmt = Number(formatUnits(atoms, tin.decimals));
  // dollars: the BNB side at CoinGecko's price, or the stablecoin side at $1
  const payAmount = buy ? inAmt : outAmount;
  const px = pay.address === ZERO ? (await prices([CHAINS.bnb.gas.cgId]).catch(() => null))?.prices?.[CHAINS.bnb.gas.cgId]?.usd ?? null : stableOf("bnb", pay.symbol) ? 1 : null;
  const usd = px != null ? payAmount * px : 0;
  const inUsd = buy ? (px != null ? inAmt * px : null) : null;
  const outUsd = buy ? null : (px != null ? outAmount * px : null);

  const router = rq ? routerQuote(usd * rq.feeBps / 10_000) : null;
  const checks: Check[] = await baseChecks(acct, usd);
  routerFeeCheck(checks, router);
  checks.splice(1, 0, buy
    ? { name: "Token", ok: usd <= EVM_NEW_TOKEN_MAX_USD, detail: usd <= EVM_NEW_TOKEN_MAX_USD ? `${coin.symbol} is a new coin on ${ci.venue}'s bonding curve: high risk, capped at $${EVM_NEW_TOKEN_MAX_USD}` : `Coins still on a bonding curve are capped at $${EVM_NEW_TOKEN_MAX_USD} a buy` }
    : { name: "Token", ok: true, detail: `${coin.symbol} sells back into ${ci.venue}'s bonding curve` });
  checks.push({ name: "Bonding curve", ok: true, detail: `${ci.venue}${ci.progressPct != null ? `, ${ci.progressPct.toFixed(1)}% filled` : ""}; it moves to PancakeSwap once full` });
  const haveRaw = await evmBalanceRaw("bnb", from, tin.address === ZERO ? null : tin.address);
  checks.push({ name: "Balance", ok: haveRaw >= atoms, detail: `${Number(formatUnits(haveRaw, tin.decimals)).toPrecision(6)} ${tin.symbol} on BNB Chain, ${inAmt.toPrecision(6)} needed` });
  const fees = await feeFields("bnb");
  const steps = tin.address === ZERO ? 1n : 2n;
  const plan = haveRaw >= atoms ? await planEvmGas(userId, "bnb", from, steps * 300_000n * feeOf(fees) * 13n / 10n, tin.address === ZERO ? atoms : 0n) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });

  // a new coin has no logo anywhere else: take its picture from Four.meme (Flap keeps it on IPFS behind the contract)
  const coinLogo = coin.logo ?? (ci.venue === "Four.meme" ? await (await import("./launchpads")).fourCoinImage(coin.address) : null);
  const quote = {
    purpose: "swap", venue: ci.venue, chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo,
    toChain: "bnb", toChainName: CHAINS.bnb.name, toChainLogo: CHAINS.bnb.logo, bridge: false, recipient: from,
    route: [`${ci.venue} bonding curve`], router, curve: { venue: ci.venue, manager: ci.manager, quoteToken: ci.quoteToken, progressPct: ci.progressPct, buy, coin: coin.address },
    coinUrl: curveLink(ci.venue, coin.address),
    inMint: tin.address, inSymbol: tin.symbol, inName: tin.name, inAmount: inAmt, inIcon: buy ? tin.logo : coinLogo, inDecimals: tin.decimals,
    outMint: tout.address, outSymbol: tout.symbol, outName: tout.name, outAmount, minOut, outIcon: buy ? coinLogo : tout.logo, outDecimals: tout.decimals,
    inUsd, outUsd, priceImpactPct: 0, slippagePct: slippageBps / 100, curveFee: Number(formatUnits(qv.feeIn, buy ? tin.decimals : tout.decimals)),
    rate: `1 ${tin.symbol} = ${(outAmount / inAmt).toPrecision(6)} ${tout.symbol}`,
    raw: { inAmount: atoms.toString(), outAmount: qv.out.toString(), slippageBps, otherAmountThreshold: minOutRaw.toString() },
    txs: Number(steps), arrivesInSec: null,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan),
    gasNote: plan?.detail ?? null, asOf: new Date().toISOString(), source: ci.venue === "Four.meme" ? "Four.meme TokenManagerHelper3 (on chain)" : "Flap Portal quote (on chain)",
  };
  return insertIntent(acct, "swap", { ...p, chain: "bnb", toChain: "bnb" }, quote, usd, checks, agent);
}

/** Runs a confirmed curve trade: the coin must still be on the same curve, and the curve must still pay the card's "at least". */
async function runCurveSwap(userId: string, it: IntentView): Promise<{ hash: string; requestId: string | null }> {
  const q = it.quote as Record<string, any>, scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from !== q.recipient) throw new Error("Wallet changed since the card was made");
  const buy = Boolean(q.curve.buy), coin = q.curve.coin as string;
  const ci = await curveOf(coin, buy ? q.inMint : q.outMint, from);
  if (!ci || ci.venue !== q.curve.venue || ci.manager.toLowerCase() !== String(q.curve.manager).toLowerCase())
    throw new Error(`${q.outSymbol === "BNB" ? q.inSymbol : q.outSymbol} left ${q.curve.venue}'s bonding curve since the card was made (it may be on PancakeSwap now). Ask again.`);
  const atoms = BigInt(q.raw.inAmount), minOut = BigInt(q.raw.otherAmountThreshold);
  const router = routerAtRun(q);
  const fresh = await curveQuote(ci, buy, coin, atoms, from, router?.feeBps ?? 0);
  if (fresh.out < minOut) throw new Error(`Price moved past the card's limit (at least ${Number(q.minOut).toPrecision(6)} ${q.outSymbol}). Ask again.`);
  const calls = await curveCalls(ci, buy, coin, atoms, minOut, from, router);
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", from, BigInt(calls.length) * 300_000n * feeOf(fees) * 13n / 10n, q.inMint === ZERO ? atoms : 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", from, plan, scope);
  let last = "";
  for (const call of calls) {
    const est = await estimateCost("bnb", from, call).catch((e) => { throw new Error(`${ci.venue} refused: ${(e as Error).message.split("\n")[0]}. Nothing more was sent.`); });
    last = (await evmSend("bnb", { userId }, from, scope, call, est)).hash;
  }
  await repayEvmGas(userId, "bnb", from, scope);
  return { hash: last, requestId: null };
}

/** Runs a confirmed PancakeSwap trade through the Warhol Router: same route quoted again, it must still pay the card's minimum. */
async function runPancakeSwap(userId: string, it: IntentView): Promise<{ hash: string; requestId: string | null }> {
  const q = it.quote as Record<string, any>, scope = { intentId: it.id };
  const router = routerAtRun(q);
  if (!router) throw new Error("This card is out of date. Nothing was sent; ask again.");
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from !== q.recipient) throw new Error("Wallet changed since the card was made");
  const atoms = BigInt(q.raw.inAmount), minOut = BigInt(q.raw.otherAmountThreshold);
  const fresh = await pancakeRequote(q.pancake as PancakeRoute, q.inMint, q.outMint, atoms, router.feeBps);
  if (fresh < minOut) throw new Error(`Price moved past the card's limit (at least ${Number(q.minOut).toPrecision(6)} ${q.outSymbol}). Try again for a fresh price.`);
  const calls = await routerSwapCalls(router, from, q.pancake as PancakeRoute, q.inMint, q.outMint, atoms, minOut);
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", from, BigInt(calls.length) * 300_000n * feeOf(fees) * 13n / 10n, q.inMint === ZERO ? atoms : 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", from, plan, scope);
  let last = "";
  for (const call of calls) {
    const est = await estimateCost("bnb", from, call).catch((e) => { throw new Error(`PancakeSwap refused: ${(e as Error).message.split("\n")[0]}. Nothing more was sent.`); });
    last = (await evmSend("bnb", { userId }, from, scope, call, est)).hash;
  }
  await repayEvmGas(userId, "bnb", from, scope);
  return { hash: last, requestId: null };
}

/**
 * One same-chain swap inside another action (USDT into USD1 before a HertzFlow trade): quote through Relay, refuse a
 * route that pays less than minOut, send its transactions with the user's own gas (the caller made sure there is some).
 */
export async function relaySwapInline(userId: string, k: EvmChainKey, owner: string, tin: { address: string; symbol: string; decimals: number }, tout: { address: string; symbol: string; decimals: number }, atoms: bigint, minOut: bigint, scope: SignScope): Promise<string> {
  const a: Cur = { chain: k, address: tin.address, symbol: tin.symbol, name: tin.symbol, decimals: tin.decimals, logo: null, verified: true };
  const b: Cur = { chain: k, address: tout.address, symbol: tout.symbol, name: tout.symbol, decimals: tout.decimals, logo: null, verified: true };
  const q = await quoteRoute(owner, owner, a, b, atoms, 50);
  if (q.steps.some((s) => s.kind !== "transaction")) throw new Error(`Relay's ${tin.symbol} to ${tout.symbol} route needs a signature Warhol does not give`);
  const got = BigInt(q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount);
  if (got < minOut) throw new Error(`Relay pays only ${formatUnits(got, tout.decimals)} ${tout.symbol} for ${formatUnits(atoms, tin.decimals)} ${tin.symbol}; not enough`);
  let hash = "";
  for (const { item } of txItems(q)) {
    if (item.data.chainId !== CHAINS[k].chainId) throw new Error("Route asks for a transaction on another chain");
    const call: EvmCall = { to: item.data.to, data: item.data.data, value: BigInt(item.data.value ?? "0") };
    if (call.value) throw new Error("A dollar-coin swap must not send the gas token");
    const est = await estimateCost(k, owner, call).catch(async () => ({ gas: BigInt(item.data.gas ?? "350000") * 12n / 10n, fees: await feeFields(k), costWei: 0n }));
    const g = item.data.gas && BigInt(item.data.gas) > est.gas ? BigInt(item.data.gas) : est.gas;
    hash = (await evmSend(k, { userId }, owner, scope, call, { gas: g, fees: est.fees })).hash;
  }
  return hash;
}
