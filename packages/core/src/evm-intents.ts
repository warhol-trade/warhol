/**
 * Sends on EVM chains (BNB Chain first, then every chain in the registry): the "withdraw" intent with an EVM address.
 * Same flow as a Solana send: checks, a card with the full address, the user holds Confirm, then one signature for
 * this intent. Gas comes from the user's own gas token or Warhol's EVM gas tank (evm-gas.ts).
 */
import { formatUnits, getAddress, parseUnits } from "viem";
import { CHAINS, EVM_CHAINS, chainKeyOf, explorerTx, stableOf, type EvmChainKey } from "./chains/registry";
import { erc20Info, estimateCost, evmAddressKind, evmBalanceRaw, evmSend, feeFields, feeOf, isEvmAddress, transferCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas, type EvmGasPlan } from "./evm-gas";
import { prices, tokenPriceByContract } from "./coingecko";
import { ensureEvmAddress, getAccount, savedAddresses } from "./users";
import { sql } from "./db";
import { routerAtRun, routerFeeCheck, routerOk, routerQuote, routerSendCalls, type RouterQuote } from "./warhol-router";
import type { IntentView, WithdrawParams } from "./intents";
import { baseChecks, insertIntent } from "./intents";

/** The chain an EVM send runs on: named by the user, or implied by a gas token only one chain has (BNB, POL). */
export function evmChainFor(p: { chain?: string; asset: string }): EvmChainKey | null {
  const named = chainKeyOf(p.chain);
  if (named && named !== "solana") return named;
  const sym = p.asset.trim().toUpperCase();
  const only = EVM_CHAINS.filter((k) => CHAINS[k].gas.symbol === sym);
  return only.length === 1 ? only[0] : null;
}

export function isEvmSend(p: WithdrawParams): boolean {
  const named = chainKeyOf(p.chain);
  if (named) return named !== "solana";
  return Boolean(p.to && /^0x/i.test(p.to.trim()));
}

type Token = { symbol: string; address: string | null; decimals: number; usdPrice: number | null; logo: string | null };

async function tokenFor(k: EvmChainKey, asset: string): Promise<Token> {
  const c = CHAINS[k], sym = asset.trim().toUpperCase();
  if (sym === c.gas.symbol) {
    const px = await prices([c.gas.cgId]).then((p) => p.prices[c.gas.cgId]?.usd ?? null).catch(() => null);
    return { symbol: c.gas.symbol, address: null, decimals: c.gas.decimals, usdPrice: px, logo: c.gas.logo };
  }
  const st = stableOf(k, sym);
  if (st) return { symbol: st.symbol, address: st.address, decimals: st.decimals, usdPrice: 1, logo: `/tokens/${st.symbol.toLowerCase()}.png` };
  if (isEvmAddress(asset)) {
    const info = await erc20Info(k, asset);
    if (!info) throw new Error(`${asset} is not a token on ${c.name}.`);
    // priced so the send counts at its dollar value (limits, history, router stats); null when CoinGecko doesn't track it
    const usdPrice = await tokenPriceByContract(getAddress(asset), c.cgPlatform).catch(() => null);
    return { symbol: info.symbol, address: getAddress(asset), decimals: info.decimals, usdPrice, logo: null };
  }
  throw new Error(`On ${c.name} Warhol sends ${c.gas.symbol}, ${c.stables.map((s) => s.symbol).join(", ")} or any token by its contract address. "${asset}" is none of those.`);
}

export async function prepareEvmSend(userId: string, p: WithdrawParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const k = evmChainFor(p);
  if (!k) throw new Error(`Which network should this go out on? Say one of: ${EVM_CHAINS.map((x) => CHAINS[x].name).join(", ")}.`);
  const c = CHAINS[k];
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");

  const book = await savedAddresses(userId);
  let dest: { id: string | null; label: string; address: string; saved: boolean } | null = null;
  if (p.to) {
    const raw = p.to.trim();
    if (!isEvmAddress(raw)) throw new Error(`"${raw}" isn't an address on ${c.name}. EVM addresses start with 0x and have 40 more letters and numbers.`);
    const addr = getAddress(raw);
    const s = book.find((a) => a.address.toLowerCase() === addr.toLowerCase());
    dest = s ? { ...s, address: addr, saved: true } : { id: null, label: `${addr.slice(0, 6)}...${addr.slice(-4)}`, address: addr, saved: false };
  } else if (p.addressId) {
    const s = book.find((a) => a.id === p.addressId && isEvmAddress(a.address));
    dest = s ? { ...s, address: getAddress(s.address), saved: true } : null;
  } else throw new Error(`Give the ${c.name} address to send to.`);

  const tok = await tokenFor(k, p.asset);
  const haveRaw = await evmBalanceRaw(k, from, tok.address);
  const have = Number(formatUnits(haveRaw, tok.decimals));
  // asking for the rounded balance the wallet shows means "all of it"
  let amount = p.amount;
  if (have > 0 && amount > have && amount - have <= Math.max(have * 0.001, tok.address ? 0.01 : 0)) amount = have;
  const usd = tok.usdPrice != null ? amount * tok.usdPrice : 0;

  // on BNB Chain the send goes through the Warhol Router when it is on (an approve first for tokens)
  const rq = k === "bnb" && await routerOk(null) ? routerQuote((usd * (routerQuote(null)?.feeBps ?? 0)) / 10_000) : null;
  const routerGas = rq ? (tok.address ? ROUTER_SEND_GAS * 2n : ROUTER_SEND_GAS) * feeOf(await feeFields(k)) : 0n;
  const checks = await baseChecks(acct, usd);
  routerFeeCheck(checks, rq);
  if (!dest) checks.splice(1, 0, { name: "Recipient", ok: false, detail: "No saved address with that id. Give the address instead." });
  else {
    const kind = dest.address.toLowerCase() === from.toLowerCase() ? "self" : await evmAddressKind(k, dest.address).catch(() => "wallet" as const);
    const prior = dest.saved ? 1 : Number((await sql()`select count(*) as n from intents where user_id = ${userId} and kind = 'withdraw'
      and status = 'done' and lower(quote->'to'->>'address') = ${dest.address.toLowerCase()}`)[0].n);
    checks.splice(1, 0,
      kind === "self" ? { name: "Recipient", ok: false, detail: "That's this Warhol wallet's own address" }
      : kind === "token" ? { name: "Recipient", ok: false, detail: "That's a token's contract address, not a wallet. Anything sent there is lost" }
      : {
          name: "Recipient", ok: true,
          detail: (kind === "contract" ? "A smart contract wallet (like a Safe). " : "")
            + (dest.saved ? `${dest.label}, saved by you on Warhol` : prior > 0 ? `Sent here ${prior} time${prior > 1 ? "s" : ""} before`
              : `First send to this address on ${c.name}. Check every character: a send can't be undone`),
        });
  }
  // "all of it" uses the exact raw balance: a float round trip can come out a few base units over it
  let units = amount === have && haveRaw > 0n ? haveRaw : parseUnits(amount.toFixed(Math.min(tok.decimals, 18)), tok.decimals);
  // all of the gas token: keep back what the send itself costs (the tank never pays for sending its own kind)
  // only when asking for no more than the balance: asking for more is never quietly cut down to "all of it"
  if (!tok.address && dest && units >= (haveRaw * 98n) / 100n && units <= haveRaw && haveRaw > 0n) {
    const est = rq ? { costWei: routerGas } : await estimateCost(k, from, transferCall(tok, dest.address, "raw", 1n)).catch(() => null);
    if (est && haveRaw > (est.costWei * 12n) / 10n) {
      units = haveRaw - (est.costWei * 12n) / 10n;
      amount = Number(formatUnits(units, tok.decimals));
    }
  }
  const haveTxt = `${have.toLocaleString("en-US", { maximumFractionDigits: tok.address ? 2 : 6 })} ${tok.symbol} on ${c.name}`;
  // short of the gas token itself: the user's USDT/USDC on this chain can turn into it first (planEvmGas, same chain)
  const nativeShort = !tok.address && haveRaw < units;
  const balIdx = checks.push({ name: "Balance", ok: haveRaw >= units, detail: haveTxt }) - 1;

  // the fee, from a real estimate (needs a balance to simulate; fall back to a plain transfer's gas)
  let gasPlan: EvmGasPlan | null = null;
  if (dest && (haveRaw >= units || nativeShort)) {
    const call = transferCall(tok, dest.address, "raw", units);
    // a send bigger than the balance can't be simulated yet: price it as a 1-wei send of the same kind
    const est = rq ? { costWei: routerGas } : await estimateCost(k, from, nativeShort ? transferCall(tok, dest.address, "raw", 1n) : call).catch(() => null);
    const costWei = est?.costWei ?? 0n;
    gasPlan = est ? await planEvmGas(userId, k, from, costWei, tok.address ? 0n : units) : null;
    checks.push(gasPlan ? { name: "Fees", ok: gasPlan.ok, detail: gasPlan.detail } : { name: "Fees", ok: false, detail: `Could not price the ${c.name} network fee right now. Try again in a moment` });
    if (nativeShort) {
      const conv = gasPlan?.ok && gasPlan.mode === "pull" && gasPlan.src.chain === k;
      checks[balIdx] = conv
        ? { name: "Balance", ok: true, detail: `${haveTxt}; the rest comes from your ${gasPlan!.ok && gasPlan!.mode === "pull" ? gasPlan!.src.symbol : "dollars"}, turned into ${tok.symbol} first` }
        : { name: "Balance", ok: false, detail: `${haveTxt}, ${amount} needed, and not enough USDT or USDC on ${c.name} to turn into ${tok.symbol}` };
      if (!conv) checks.splice(checks.findIndex((x) => x.name === "Fees"), 1);
    }
  }
  const quote = {
    chain: k, chainId: c.chainId, chainName: c.name, chainLogo: c.logo,
    asset: tok.symbol, token: tok.address, decimals: tok.decimals, icon: tok.logo, amount, usd, from,
    units: units.toString(), to: dest, router: rq, asOf: new Date().toISOString(),
    gas: gasPlan && gasPlan.ok ? (gasPlan.mode === "tank" ? { by: "warhol", usd: gasPlan.usd, topUpWei: gasPlan.topUpWei.toString() } : { by: "you" }) : null, gasFrom: gasFromOf(gasPlan),
  };
  return insertIntent(acct, "withdraw", { ...p, chain: k, amount, asset: tok.symbol, token: tok.address ?? undefined, to: dest?.address }, quote, usd, checks, agent);
}

/** Runs a confirmed EVM send. The address and token are the ones the card showed, never re-resolved. */
export async function runEvmSend(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as { chain: EvmChainKey; token: string | null; decimals: number; amount: number; units?: string; from: string; to: { address: string }; gas: { by: string; topUpWei?: string } | null };
  const k = q.chain, scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  if (!q.to?.address || !isEvmAddress(q.to.address) || !acct.evmAddress || acct.evmAddress.toLowerCase() !== q.from.toLowerCase()) throw new Error("Recipient or sender is missing");
  // the exact units the card checked against the balance (older cards: from the amount)
  const units = q.units ? BigInt(q.units) : parseUnits(q.amount.toFixed(Math.min(q.decimals, 18)), q.decimals);
  const router = routerAtRun(q as { router?: RouterQuote | null });
  if (router) {
    const calls = await routerSendCalls(router, q.from, q.token, q.to.address, units);
    const plan = await planEvmGas(userId, k, q.from, BigInt(calls.length) * ROUTER_SEND_GAS * feeOf(await feeFields(k)) * 13n / 10n, q.token ? 0n : units);
    if (!plan.ok) throw new Error(plan.detail);
    await ensureEvmGas(userId, k, q.from, plan, scope);
    let hash = "";
    for (const c of calls) hash = (await evmSend(k, { userId }, q.from, scope, c, await estimateCost(k, q.from, c))).hash;
    await repayEvmGas(userId, k, q.from, scope);
    return hash;
  }
  const call = transferCall({ address: q.token, decimals: q.decimals }, q.to.address, "raw", units);
  // price the fee again at confirm: gas moves; the tank tops up only what is missing now
  const est = await estimateCost(k, q.from, call);
  const plan = await planEvmGas(userId, k, q.from, est.costWei, q.token ? 0n : units);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, k, q.from, plan, scope);
  const { hash } = await evmSend(k, { userId }, q.from, scope, call, est);
  await repayEvmGas(userId, k, q.from, scope);
  return hash;
}

/** Gas budget per router send step (an approve, or the router's send: about 45-75k measured on a fork). */
const ROUTER_SEND_GAS = 90_000n;

export const evmExplorerTx = (k: EvmChainKey, hash: string) => explorerTx(k, hash);
