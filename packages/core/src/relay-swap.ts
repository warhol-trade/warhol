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
import { prices } from "./coingecko";
import { GAS } from "./gas";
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

type Cur = { chain: ChainKey; address: string; symbol: string; name: string; decimals: number; logo: string | null; verified: boolean };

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
const KNOWN_TOKENS: Partial<Record<EvmChainKey, Record<string, { address: string; symbol: string; name: string; logo: string | null }>>> = {
  bnb: {
    SLISBNB: { address: "0xB0b84D294e0C75A6abe60171b70edEb2EFd14A1B", symbol: "slisBNB", name: "Lista Staked BNB", logo: "/partners/lista.png" },
    LISTA: { address: "0xFceB31A79F71AC9CBDCF853519c1b12D379EdC46", symbol: "LISTA", name: "Lista DAO", logo: "/partners/lista.png" },
    CAKE: { address: "0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82", symbol: "CAKE", name: "PancakeSwap", logo: "/partners/pancakeswap.png" },
    XVS: { address: "0xcF6BB5389c92Bdda8a3747Ddb454cB7a64626C63", symbol: "XVS", name: "Venus", logo: "/partners/venus.png" },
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
  const pick = exact.find((x) => x.metadata?.verified) ?? exact[0];
  if (pick) return { chain: k, address: getAddress(pick.address), symbol: pick.symbol, name: pick.name, decimals: pick.decimals, logo: pick.metadata?.logoURI ?? null, verified: Boolean(pick.metadata?.verified) };
  if (isEvmAddress(s)) {
    const info = await erc20Info(k as EvmChainKey, s);
    if (info) return { chain: k, address: getAddress(s), symbol: info.symbol, name: info.name, decimals: info.decimals, logo: null, verified: false };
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

async function quoteRoute(user: string, recipient: string, tin: Cur, tout: Cur, atoms: bigint, slippageBps: number) {
  return relay<RelayQuote>("/quote", {
    user, recipient, originChainId: CHAINS[tin.chain].relayId, originCurrency: tin.address,
    destinationChainId: CHAINS[tout.chain].relayId, destinationCurrency: tout.address,
    tradeType: "EXACT_INPUT", amount: atoms.toString(), slippageTolerance: String(slippageBps),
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
  const volatile = !tin.verified || !tout.verified;
  const slippageBps = Math.min(300, Math.max(10, p.slippageBps ?? (volatile ? 200 : bridge ? 50 : 100)));
  const q = await quoteRoute(from, recipient, tin, tout, atoms, slippageBps);
  if (q.steps.some((s) => s.kind !== "transaction")) throw new Error("This route needs a kind of signature Warhol does not give. Try another token or amount.");

  const outAmount = Number(formatUnits(BigInt(q.details.currencyOut.amount), tout.decimals));
  const minOut = Number(formatUnits(BigInt(q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount), tout.decimals));
  const inUsd = q.details.currencyIn.amountUsd != null ? Number(q.details.currencyIn.amountUsd) : null;
  const outUsd = q.details.currencyOut.amountUsd != null ? Number(q.details.currencyOut.amountUsd) : null;
  const impact = Math.abs(Number(q.details.totalImpact?.percent ?? 0));
  const usd = inUsd ?? outUsd ?? 0;

  const checks: Check[] = await baseChecks(acct, usd);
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
  const costWei = txItems(q).reduce((a, { item }) => a + BigInt(item.data.gas ?? "350000"), 0n) * feeOf(fees) * 13n / 10n;
  const spendNative = tin.address === ZERO ? atoms : 0n;
  const plan = haveRaw >= atoms ? await planEvmGas(userId, k as EvmChainKey, from, costWei, spendNative) : null;
  if (plan) checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });

  const quote = {
    purpose: "swap", venue: "Relay", chain: k, chainId: CHAINS[k].chainId, chainName: CHAINS[k].name, chainLogo: CHAINS[k].logo,
    toChain: kd, toChainName: CHAINS[kd].name, toChainLogo: CHAINS[kd].logo, bridge, recipient,
    route: [bridge ? `Relay, ${CHAINS[k].name} to ${CHAINS[kd].name}` : `Relay on ${CHAINS[k].name}`],
    inMint: tin.address, inSymbol: tin.symbol, inName: tin.name, inAmount, inIcon: tin.logo, inDecimals: tin.decimals,
    outMint: tout.address, outSymbol: tout.symbol, outName: tout.name, outAmount, minOut, outIcon: tout.logo, outDecimals: tout.decimals,
    inUsd, outUsd, priceImpactPct: impact, slippagePct: slippageBps / 100,
    rate: `1 ${tin.symbol} = ${(outAmount / inAmount).toPrecision(6)} ${tout.symbol}`,
    raw: { inAmount: atoms.toString(), outAmount: q.details.currencyOut.amount, slippageBps, otherAmountThreshold: q.details.currencyOut.minimumAmount ?? q.details.currencyOut.amount },
    txs: txItems(q).length, arrivesInSec: q.details.timeEstimate ?? null,
    gas: plan && plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan),
    gasNote: plan?.detail ?? null, asOf: new Date().toISOString(), source: "Relay quote (api.relay.link)",
  };
  return insertIntent(acct, "swap", { ...p, chain: k, toChain: kd }, quote, usd, checks, agent);
}

/** Runs a confirmed Relay route: quote again with the card's tokens and amount, then send each transaction in order. */
export async function runEvmSwap(userId: string, it: IntentView): Promise<{ hash: string; requestId: string | null }> {
  const q = it.quote as Record<string, any>;
  const k = q.chain as EvmChainKey, scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from) throw new Error("No EVM address");
  const tin: Cur = { chain: k, address: q.inMint, symbol: q.inSymbol, name: q.inName, decimals: q.inDecimals, logo: null, verified: true };
  const tout: Cur = { chain: q.toChain, address: q.outMint, symbol: q.outSymbol, name: q.outName, decimals: q.outDecimals, logo: null, verified: true };
  const recipient = q.toChain === "solana" ? acct.wallet : from;
  if (recipient !== q.recipient) throw new Error("The receiving address changed since the card was made");
  const fresh = await quoteRoute(from, recipient, tin, tout, BigInt(q.raw.inAmount), q.raw.slippageBps);
  if (fresh.steps.some((s) => s.kind !== "transaction")) throw new Error("Route changed to one Warhol cannot sign");
  // the fresh route's own on-chain minimum must still honour the card's "at least" amount
  const freshMin = BigInt(fresh.details.currencyOut.minimumAmount ?? fresh.details.currencyOut.amount);
  if (freshMin < BigInt(q.raw.otherAmountThreshold)) throw new Error(`Price moved past the card's limit (at least ${Number(q.minOut).toPrecision(6)} ${q.outSymbol}). Ask again.`);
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
  const fresh = await quoteRoute(acct.wallet, q.recipient, tin, tout, BigInt(q.raw.inAmount), q.raw.slippageBps);
  if (BigInt(fresh.details.currencyOut.minimumAmount ?? fresh.details.currencyOut.amount) < BigInt(q.raw.otherAmountThreshold)) throw new Error(`Price moved past the card's limit (at least ${Number(q.minOut).toPrecision(6)} ${q.outSymbol}). Ask again.`);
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
export async function runGasPull(userId: string, k: EvmChainKey, owner: string, src: GasSource, needWei: bigint, scope: SignScope): Promise<void> {
  const c = CHAINS[k];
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
    const { evmTankAddress } = await import("./evm-gas");
    const [r] = await sql()`select coalesce(sum(case when kind = 'evm_topup' then usd else -usd end), 0) as owed
      from gas_ledger where user_id = ${userId} and chain = ${k} and kind in ('evm_topup', 'evm_repaid')`;
    const owed = Math.min(3, Number(r?.owed ?? 0));
    if (owed < 0.25) return;
    const tank = await evmTankAddress();
    if (!tank) return;
    const pay = Math.ceil((owed * 1.05 + 0.03) * 100) / 100;
    const stables = CHAINS[k].stables.filter((s) => s.symbol === "USDC" || s.symbol === "USDT");
    let pick: (typeof stables)[number] | null = null;
    for (const s of stables) {
      const bal = Number(formatUnits(await evmBalanceRaw(k, owner, s.address).catch(() => 0n), s.decimals));
      if (bal >= pay) { pick = s; break; }
    }
    if (!pick) return;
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
