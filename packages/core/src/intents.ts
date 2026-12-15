import type { WalletSigner } from "./signer";
import { cancelOrder, createDcaOrder, createLimitOrder, MIN_ORDER_USD, openOrders, ORDERS_SOURCE } from "./orders";
import { marketImage } from "./predict";
import { isWorldMarket, worldMarket, worldPositions, worldQuoteBuy, worldQuoteSell, placeWorldBet, sellWorldBet, WORLD_SOURCE, worldMarketUrl, CASH_MINT } from "./world";
import { sql } from "./db";
import { id, sha256, token } from "./crypto";
import { getAccount, loadSigner, savedAddresses, spentToday, type Account } from "./users";
import { saveCoinImage } from "./images";
import { BNB_PADS, padOf, prepareBnbLaunch, runBnbLaunch, type BnbPad } from "./launchpads";
import { launchCoin, pumpCoinUrl, validateLaunch, findQuoteAsset } from "./pump";
import { env } from "./env";
import { addressKind, getBalances, isAddress, sendInstructions, solscanTx, solTransferIx, tokenTransferIxs, usdcTransferIxs, SOL_FEE_RESERVE } from "./solana";
import { closePosition, depositCollateral, findMarket, openIsolated, phoenixAccount, registerTrader, sweepIdle, withdrawCollateral, type PerpMarket } from "./phoenix";
import { prices, tokenPriceByContract } from "./coingecko";
import { executeSwap, holdings, quote as jupQuote, resolveToken, routeLabels, SOL_MINT, LSTS, tokensByMint, type Quote } from "./jupiter";
import { evmDepositAddress } from "./relay";
import { CHAINS, chainKeyOf, explorerTx, type EvmChainKey } from "./chains/registry";
import { isEvmSend, prepareEvmSend, runEvmSend } from "./evm-intents";
import { isEvmSwap, planBring, prepareEvmSwap, prepareSolanaOut, runBring, runEvmSwap, runSolanaOut, type BringLeg } from "./relay-swap";
import { isAaveForkLend, isAaveLend, prepareAave, runAave } from "./aave";
import { isVenusLend, prepareVenus, runVenus } from "./venus";
import { bnbPerpVenue, prepareBnbPerpClose, prepareBnbPerpOpen, runBnbPerp } from "./bnb-perps";
import { isAsterIntent, isAsterVenue, prepareAsterClose, prepareAsterOpen, runAster } from "./aster";
import { isListaLend, prepareLista, runLista } from "./lista-lend";
import { isVaultLend, prepareVault, runVault } from "./vaults";
import { isBnbStake, prepareBnbStake, runBnbStake } from "./bnb-stake";
import { preparePredictfunBet, runPredictfunBet, type PfBetParams } from "./predictfun";
import { prepareFortyTwoBet, prepareFortyTwoSell, runFortyTwoBet, runFortyTwoSell, type FtBetParams, type FtSellParams } from "./fortytwo";
import { prepareMyriadBet, prepareMyriadSell, runMyriadBet, runMyriadSell, type MyBetParams, type MySellParams } from "./myriad";
import { prepareProbableBet, prepareProbableSell, runProbableBet, runProbableSell, type PbBetParams, type PbSellParams } from "./probable-trade";
import { isEvmAddress } from "./evm";
import { findKaminoReserve, kaminoDeposit, kaminoPositions, kaminoWithdraw } from "./kamino";
import QRCode from "qrcode";
import { GAS, USDT_MINT, gasTank, safeSol } from "./gas";
import { ensureSol, ensureUsdc, SOL_FLOOR, type Parent } from "./gas-swap";
import { USDC_MINT, tokenBalance } from "./solana";

/**
 * What the wallet can spend, as the cards count it: CASH (World's 1:1 dollar, where prediction winnings land)
 * counts as USDC, because ensureUsdc turns CASH into USDC at confirm before it touches SOL.
 */
async function funds(owner: string): Promise<{ sol: number; usdc: number; cash: number; usdcOnly: number; asOf: string }> {
  const [b, cash] = await Promise.all([getBalances(owner), tokenBalance(owner, CASH_MINT).catch(() => 0)]);
  return { ...b, usdc: b.usdc + cash, cash, usdcOnly: b.usdc };
}

/** How long a prepared trade can be confirmed. The price guard runs again at confirm time. */
export const INTENT_TTL_SECONDS = 120;
/** Block when Phoenix's mark is this far from CoinGecko's spot. */
export const PRICE_GUARD_PCT = 1.5;
/** Phoenix needs a little SOL for fees and one-time account rent. */
export const MIN_SOL_FOR_TRADING = 0.02;

export type IntentKind = "perp_open" | "perp_close" | "withdraw" | "swap" | "launch" | "lend" | "lend_withdraw" | "convert" | "bet" | "bet_sell" | "limit" | "dca" | "order_cancel" | "automate" | "combo";
export type IntentStatus = "needs_confirmation" | "needs_funding" | "blocked" | "signed" | "filling" | "done" | "failed" | "rejected" | "expired";
/** Swaps: block when Jupiter's route moves the price more than this. */
export const MAX_PRICE_IMPACT_PCT = 3;
/** Swaps: block when the route's price is this far from CoinGecko's. */
export const SWAP_GUARD_PCT = 3;
/** Funding requests stay open this long while the user sends money. */
export const FUNDING_TTL_SECONDS = 30 * 60;
/** SOL left in the wallet for fees when Warhol converts SOL to USDC. */
export const SOL_KEEP = 0.015;

export type SwapParams = { from: string; to: string; amount: number; amountIn: "token" | "usd"; purpose?: "swap" | "stake" | "unstake"; slippageBps?: number; chain?: string; toChain?: string };

export type PerpOpenParams = { symbol: string; side: "long" | "short"; marginUsd: number; leverage: number; takeProfit?: number | null; stopLoss?: number | null; venue?: string; limitPrice?: number | null; marginMode?: "isolated" | "cross" };
export type PerpCloseParams = { symbol: string; venue?: string; side?: "long" | "short" };
/** Send out: to a saved address (addressId) or to any Solana address typed in chat (to). asset is USDC, SOL or any token the wallet holds. */
export type WithdrawParams = { asset: string; amount: number; addressId?: string; to?: string; mint?: string; chain?: string; token?: string };

/** Funding checks: when only these fail, the user is asked to send money, not blocked. */
export type Check = { name: string; ok: boolean; detail: string; funding?: boolean };

export type IntentView = {
  id: string; kind: IntentKind; status: IntentStatus; reason: string | null; usd: number;
  params: Record<string, unknown>; quote: Record<string, unknown> | null; checks: Check[];
  signature: string | null; explorer: string | null; explorerName: string; error: string | null; expiresAt: string; createdAt: string;
  agent: string | null;
};
const evmKey = (q: Record<string, unknown> | null): EvmChainKey | null => (q?.chainId && typeof q.chain === "string" && q.chain in CHAINS && q.chain !== "solana" ? (q.chain as EvmChainKey) : null);

function view(r: Record<string, unknown>): IntentView {
  const quote = (r.quote as Record<string, unknown> | null) ?? null;
  const status = r.status as IntentStatus;
  const expired = (status === "needs_confirmation" || status === "needs_funding") && new Date(r.expires_at as string).getTime() < Date.now();
  return {
    id: r.id as string, kind: r.kind as IntentKind, status: expired ? "expired" : status, reason: (r.reason as string) ?? null,
    usd: Number(r.usd), params: r.params as Record<string, unknown>, quote, checks: ((quote?.checks as Check[]) ?? []),
    signature: (r.signature as string) ?? null, explorer: r.signature ? (quote?.venue === "predict.fun" || quote?.venue === "Probable" || (quote?.venue === "Aster" && !/^0x[0-9a-f]{64}$/i.test(String(r.signature))) ? String(quote.url ?? "https://predict.fun") : evmKey(quote) ? explorerTx(evmKey(quote)!, r.signature as string) : solscanTx(r.signature as string)) : null,
    explorerName: quote?.venue === "predict.fun" || quote?.venue === "Probable" || (quote?.venue === "Aster" && !/^0x[0-9a-f]{64}$/i.test(String(r.signature ?? ""))) ? String(quote.venue) : evmKey(quote) ? CHAINS[evmKey(quote)!].explorer.name : "Solscan",
    error: (r.error as string) ?? null, expiresAt: new Date(r.expires_at as string).toISOString(),
    createdAt: new Date(r.created_at as string).toISOString(), agent: (r.agent as string) ?? null,
  };
}

export async function getIntent(userId: string, intentId: string): Promise<IntentView | null> {
  const rows = await sql()`select * from intents where id = ${intentId} and user_id = ${userId}`;
  return rows[0] ? view(rows[0]) : null;
}

/** Save the recipient of a finished send under a name. The address comes from the confirmed send, never from the caller. */
export async function saveSendAddress(userId: string, intentId: string, label: string): Promise<IntentView> {
  const name = label.trim().slice(0, 40);
  if (!name) throw new Error("Give it a name you'll recognise.");
  const it = await getIntent(userId, intentId);
  const to = (it?.quote as { to?: { address?: string } } | null)?.to?.address;
  if (!it || it.kind !== "withdraw" || it.status !== "done" || !to || !(isAddress(to) || (evmKey(it.quote) && isEvmAddress(to)))) throw new Error("Only the address of a finished send can be saved.");
  const adr = id("adr");
  const row = await sql()`insert into saved_addresses (id, user_id, label, address) values (${adr}, ${userId}, ${name}, ${to})
    on conflict (user_id, address) do update set label = excluded.label returning id`;
  const rows = await sql()`update intents set quote = jsonb_set(quote, '{to}', (quote->'to') || ${JSON.stringify({ id: row[0].id, label: name, saved: true })}::jsonb)
    where id = ${intentId} and user_id = ${userId} returning *`;
  return view(rows[0]);
}

/** The card's "Add image" button: keep the picked picture and remake the launch card with it (fresh quote and token). */
export async function setLaunchImage(userId: string, intentId: string, dataUrl: string) {
  const it = await getIntent(userId, intentId);
  if (!it || it.kind !== "launch" || !["needs_confirmation", "needs_funding", "blocked"].includes(it.status)) throw new Error("The image can only be changed before the coin launches.");
  const url = await saveCoinImage(userId, { dataUrl });
  const row = await sql()`update intents set status = 'rejected', reason = 'Replaced by a new image', updated_at = now()
    where id = ${intentId} and user_id = ${userId} and status in ('needs_confirmation', 'needs_funding', 'blocked') returning params, agent`;
  if (!row[0]) throw new Error("This card changed meanwhile; ask again.");
  const p = row[0].params as LaunchParams;
  return prepareLaunch(userId, { ...p, imageUrl: url, imageSvg: undefined }, (row[0].agent as string | null) ?? null);
}

export async function listIntents(userId: string, limit = 25): Promise<IntentView[]> {
  const rows = await sql()`select * from intents where user_id = ${userId} and coalesce(reason, '') not like 'Replaced by%' and not (params ? 'comboId') order by created_at desc limit ${limit}`;
  return rows.map(view);
}

async function priceGuard(m: PerpMarket): Promise<Check> {
  if (!m.coinGeckoId || m.markPrice == null) {
    return { name: "Price check", ok: true, detail: `No CoinGecko reference for ${m.symbol}; using Phoenix mark only` };
  }
  try {
    const p = await prices([m.coinGeckoId]);
    const ref = p.prices[m.coinGeckoId]?.usd;
    if (!ref) return { name: "Price check", ok: true, detail: "CoinGecko had no price; using Phoenix mark only" };
    const dev = (Math.abs(m.markPrice - ref) / ref) * 100;
    return {
      name: "Price check",
      ok: dev <= PRICE_GUARD_PCT,
      detail: `Phoenix ${fmtUsd(m.markPrice)} vs CoinGecko ${fmtUsd(ref)} (${dev.toFixed(2)}% apart, max ${PRICE_GUARD_PCT}%)`,
    };
  } catch (e) {
    return { name: "Price check", ok: true, detail: `CoinGecko unavailable (${(e as Error).message}); using Phoenix mark only` };
  }
}

export const fmtUsd = (n: number) =>
  n === 0 ? "$0" : n >= 1000 ? `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : n >= 1 ? `$${n.toFixed(2)}` : `$${n.toPrecision(4)}`;

const APP_NAMES = { phoenix: "Phoenix perps", jupiter: "Jupiter swaps", staking: "Staking", pump: "pump.fun launches", kamino: "Kamino lending", predict: "Prediction markets" } as const;

/** The limits check, in order. The first failure decides the status. */
export async function baseChecks(acct: Account, usd: number, app?: keyof typeof APP_NAMES): Promise<Check[]> {
  const spent = await spentToday(acct.userId);
  return [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    ...(app ? [{ name: "App", ok: acct.limits.apps[app], detail: acct.limits.apps[app] ? `${APP_NAMES[app]} is on` : `${APP_NAMES[app]} is off in your Warhol Apps` }] : []),
    { name: "Per action", ok: usd <= acct.limits.perActionUsd, detail: `${fmtUsd(usd)} of ${fmtUsd(acct.limits.perActionUsd)} allowed per action` },
    { name: "Today", ok: spent + usd <= acct.limits.perDayUsd, detail: `${fmtUsd(spent + usd)} of ${fmtUsd(acct.limits.perDayUsd)} per 24h` },
  ];
}

export type Funding = {
  needUsd: number; needSol: number; totalUsd: number; solPriceUsd: number | null;
  solana: { address: string; send: string; qrSvg: string };
  anyChain: { address: string; chains: string[]; accepts: string; arrivesAs: string; qrSvg: string } | null;
};
const qr = (v: string) => QRCode.toString(v, { type: "svg", margin: 0, color: { dark: "#1e1e1e", light: "#ffffff" } });

async function fundingFor(acct: Account, needUsd: number, needSol: number): Promise<Funding> {
  const solPrice = await prices(["solana"]).then((p) => p.prices.solana?.usd ?? null).catch(() => null);
  const totalUsd = Math.ceil((needUsd + (solPrice ? needSol * solPrice : 0)) * 100) / 100;
  const evm = await evmDepositAddress(acct.userId, acct.wallet).catch(() => null);
  const sol3 = Math.ceil(needSol * 1000) / 1000;
  const send = needUsd > 0 && needSol > 0
    ? `${fmtUsd(needUsd)} USDC and ${sol3} SOL, or about ${fmtUsd(totalUsd)} of SOL alone`
    : needUsd > 0 ? `${fmtUsd(needUsd)} of USDC or SOL` : `${sol3} SOL${solPrice ? ` (about ${fmtUsd(totalUsd)})` : ""}`;
  return {
    needUsd, needSol, totalUsd, solPriceUsd: solPrice,
    solana: { address: acct.wallet, send, qrSvg: await qr(acct.wallet) },
    anyChain: evm ? { address: evm.address, chains: evm.chains, accepts: evm.accepts, arrivesAs: evm.arrivesAs, qrSvg: await qr(evm.address) } : null,
  };
}

export { insert as insertIntent };
async function insert(acct: Account, kind: IntentKind, params: object, quote: object, usd: number, checks: Check[], agent: string | null, funding?: () => Promise<Funding>) {
  let failed = checks.filter((c) => !c.ok);
  const onlyFunding = failed.length > 0 && failed.every((c) => c.funding);
  let status: IntentStatus = failed.length === 0 ? "needs_confirmation" : onlyFunding && funding ? "needs_funding" : "blocked";
  let fund = status === "needs_funding" ? await funding!() : null;
  // short on Solana but holding dollars on EVM chains: bring them over on confirm instead of asking for a deposit
  if (fund && fund.totalUsd > 0) {
    const legs = await planBring(acct, fund.totalUsd).catch(() => null);
    if (legs) {
      const from = legs.map((l) => `${fmtUsd(l.usd)} ${l.symbol} from ${l.chainName}`).join(" and ");
      checks = checks.map((c) => (!c.ok && c.funding ? { ...c, ok: true, detail: `${c.detail}. Warhol first moves ${from} to Solana (about a minute; the bridge fee comes out of that amount, the rest stays in the wallet)` } : c));
      quote = { ...quote, bring: legs };
      failed = [];
      status = "needs_confirmation";
      fund = null;
    }
  }
  const confirmToken = status === "needs_confirmation" ? token(24) : null;
  const ttl = status === "needs_funding" ? FUNDING_TTL_SECONDS : INTENT_TTL_SECONDS;
  const reason = status === "needs_funding" ? `Needs funding: send ${fund!.solana.send}` : failed[0] ? `${failed[0].name}: ${failed[0].detail}` : null;
  const intentId = id("int");
  const rows = await sql()`insert into intents (id, user_id, kind, params, quote, usd, status, reason, confirm_hash, agent, expires_at)
    values (${intentId}, ${acct.userId}, ${kind}, ${JSON.stringify(params)}, ${JSON.stringify({ ...quote, checks, funding: fund })}, ${usd}, ${status},
      ${reason}, ${confirmToken ? sha256(confirmToken) : null}, ${agent},
      now() + make_interval(secs => ${ttl}))
    returning *`;
  return { intent: view(rows[0]), confirmToken };
}

/**
 * Network fees without SOL: when the wallet is short of `needSol`, Warhol will turn some USDC/USDT
 * into SOL at confirm time (lib/gas-swap.ts). `spendStableUsd` is stablecoin the move itself uses.
 */
export async function gasCheck(acct: Account, bal: { sol: number; usdc: number }, rawNeedSol: number, spendStableUsd: number): Promise<{ check: Check; needUsd: number; needSol: number }> {
  const needSol = safeSol(rawNeedSol);
  if (bal.sol >= needSol) return { check: { name: "Fees", ok: true, detail: `${bal.sol.toFixed(4)} SOL covers network fees` }, needUsd: 0, needSol: 0 };
  const [tank, solPrice, usdt] = await Promise.all([
    gasTank().catch(() => null),
    prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0),
    tokenBalance(acct.wallet, USDT_MINT).catch(() => 0),
  ]);
  const shortSol = needSol - bal.sol + GAS.bufferSol;
  if (!tank || !solPrice) {
    return { check: { name: "Fees", ok: false, funding: true, detail: `${bal.sol.toFixed(4)} SOL for network fees, ${needSol.toFixed(3)} needed` }, needUsd: 0, needSol: Math.ceil((needSol - bal.sol + 0.002) * 1000) / 1000 };
  }
  const gasUsd = Math.max(0.05, Math.ceil(shortSol * solPrice * 1.03 * 100) / 100);
  const stable = bal.usdc + usdt;
  const ok = stable - spendStableUsd >= gasUsd;
  return {
    check: { name: "Fees", ok, funding: true, detail: ok ? `Warhol turns about ${fmtUsd(gasUsd)} of your USDC into SOL for network fees` : `About ${fmtUsd(gasUsd)} more USDC needed for network fees (Warhol turns it into SOL)` },
    needUsd: ok ? 0 : Math.ceil((gasUsd + spendStableUsd - stable + 0.05) * 100) / 100,
    needSol: 0,
  };
}

/** Short human title of a move, used to label automatic conversions in Activity. */
function intentTitle(it: IntentView): string {
  const q = (it.quote ?? {}) as Record<string, unknown>;
  if (it.kind === "perp_open") return `${q.side === "long" ? "Long" : "Short"} ${q.market} ${q.leverage}x`;
  if (it.kind === "perp_close") return `Close ${q.market}`;
  if (it.kind === "swap") return `${q.purpose === "stake" ? "Stake" : q.purpose === "unstake" ? "Unstake" : "Swap"} ${q.inSymbol} → ${q.outSymbol}`;
  if ((it.kind === "lend" || it.kind === "lend_withdraw") && q.view) return String((q.view as { t1?: string }).t1);
  if (it.kind === "lend") return `Lend ${q.symbol} on Kamino`;
  if (it.kind === "lend_withdraw") return `Withdraw ${q.symbol} from Kamino`;
  if (it.kind === "launch") return `Launch $${q.symbol}`;
  if (it.kind === "bet") return `Bet ${q.outcome ? String(q.outcome) : String(q.side).toUpperCase()} on ${q.title || q.eventTitle || "a market"}`;
  if (it.kind === "bet_sell") return `Sell ${q.outcome ? String(q.outcome) : String(q.side).toUpperCase()} on ${q.title || q.eventTitle || "a market"}`;
  if (it.kind === "limit") return `${q.side === "buy" ? "Buy" : "Sell"} ${q.symbol} at $${q.priceUsd}`;
  if (it.kind === "dca") return `DCA into ${q.symbol}`;
  if (it.kind === "order_cancel") return `Cancel order`;
  if (it.kind === "automate") return `Automate: ${q.label}`;
  if (it.kind === "combo") return String(q.label ?? "Two trades");
  return `Send ${q.asset ?? ""}`;
}

export async function preparePerpOpen(userId: string, p: PerpOpenParams, agent: string | null) {
  // a BNB Chain venue (HertzFlow): bnb-perps.ts
  if (bnbPerpVenue(p.venue)) return prepareBnbPerpOpen(userId, { ...p, venue: p.venue! }, agent);
  if (isAsterVenue(p.venue)) return prepareAsterOpen(userId, { ...p, venue: "aster" }, agent);
  const acct = (await getAccount(userId))!;
  const m = await findMarket(p.symbol);
  if (!m) throw new Error(`Phoenix has no ${p.symbol} perp. Call perp_markets to see what is listed.`);
  const [checks, guard, bal, px] = await Promise.all([
    baseChecks(acct, p.marginUsd, "phoenix"),
    priceGuard(m),
    funds(acct.wallet),
    phoenixAccount(acct.wallet).catch(() => null),
  ]);
  const maxLev = Math.min(acct.limits.maxLeverage, m.maxLeverage);
  const solPrice = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
  const keepSol = Math.max(SOL_FLOOR, acct.phoenixRegistered ? 0 : GAS.phoenixSetupSol);
  const convertible = Math.max(0, bal.sol - keepSol) * solPrice * 0.98; // SOL Warhol turns into USDC by itself
  const available = bal.usdc + (px?.withdrawableUsd ?? 0) + convertible;
  checks.splice(1, 0,
    { name: "Market", ok: m.status === "active" && m.markPrice != null, detail: `${m.symbol} on Phoenix is ${m.status}` },
    { name: "Leverage", ok: p.leverage <= maxLev, detail: `${p.leverage}x of ${maxLev}x max (yours ${acct.limits.maxLeverage}x, Phoenix ${m.maxLeverage}x)` },
  );
  checks.push(guard);
  checks.push({ name: "Balance", ok: available >= p.marginUsd, funding: true, detail: `${fmtUsd(available)} available (USDC${convertible > 0 ? " + SOL" : ""}), ${fmtUsd(p.marginUsd)} needed` });
  const gasNeedSol = acct.phoenixRegistered ? GAS.feeSol * 2 : GAS.phoenixSetupSol;
  const g = await gasCheck(acct, bal, gasNeedSol, Math.max(0, p.marginUsd - (px?.withdrawableUsd ?? 0)));
  checks.push(g.check);
  const needUsd = Math.max(g.needUsd, Math.ceil((p.marginUsd - available + 0.5) * 100) / 100, 0);
  const needSol = g.needSol;

  const notional = p.marginUsd * p.leverage;
  const mark = m.markPrice ?? 0;
  const size = mark ? notional / mark : 0;
  // isolated liquidation estimate: price moves ~ (1/leverage - maintenance) against you
  const liq = mark ? (p.side === "long" ? mark * (1 - 1 / p.leverage + 0.005) : mark * (1 + 1 / p.leverage - 0.005)) : null;
  const quote = {
    venue: "Phoenix", market: m.symbol, name: m.name, side: p.side, marginUsd: p.marginUsd, leverage: p.leverage,
    notionalUsd: notional, size, markPrice: mark, estLiquidationPrice: liq, takeProfit: p.takeProfit ?? null,
    stopLoss: p.stopLoss ?? null, feeUsd: notional * (m.takerFeePct / 100), fundingAnnualPct: m.fundingAnnualPct,
    logo: m.logo, coinGeckoId: m.coinGeckoId, source: "Phoenix mark price, CoinGecko reference", asOf: new Date().toISOString(), gasNeedSol,
    autoConvert: (() => { const short = p.marginUsd - bal.usdc - (px?.withdrawableUsd ?? 0); return short > 0.005 && convertible > 0 && solPrice ? `Turns about ${(short * 1.01 / solPrice).toFixed(4)} SOL into ${fmtUsd(short)} USDC first` : null; })(),
    gasNote: g.check.detail,
  };
  return insert(acct, "perp_open", { ...p, symbol: m.symbol }, quote, p.marginUsd, checks, agent, () => fundingFor(acct, needUsd, needSol));
}

export async function preparePerpClose(userId: string, p: PerpCloseParams, agent: string | null) {
  if (bnbPerpVenue(p.venue)) return prepareBnbPerpClose(userId, { ...p, venue: p.venue! }, agent);
  if (isAsterVenue(p.venue)) return prepareAsterClose(userId, { ...p, venue: "aster" }, agent);
  const acct = (await getAccount(userId))!;
  const px = await phoenixAccount(acct.wallet);
  const m = await findMarket(p.symbol);
  const sym = m?.symbol ?? p.symbol.toUpperCase();
  const pos = px.positions.find((x) => x.symbol === sym);
  const bal = await funds(acct.wallet);
  const checks: Check[] = [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    { name: "Position", ok: Boolean(pos), detail: pos ? `${pos.side} ${pos.size} ${sym}` : `No open ${sym} position` },
  ];
  const gasNeedSol = GAS.feeSol * 2;
  checks.push((await gasCheck(acct, bal, gasNeedSol, 0)).check);
  const quote = { venue: "Phoenix", market: sym, position: pos ?? null, markPrice: m?.markPrice ?? null, logo: m?.logo ?? null, asOf: new Date().toISOString(), gasNeedSol };
  // closing reduces risk, so it does not count against the spend limits
  return insert(acct, "perp_close", { symbol: sym }, quote, 0, checks, agent);
}

/** A brand-new Solana address can't hold less than this much SOL (rent-exempt minimum for 0 bytes). */
const MIN_NEW_ACCOUNT_SOL = 0.00089088;

export async function prepareWithdraw(userId: string, p: WithdrawParams, agent: string | null) {
  // an EVM address or an EVM network: BNB Chain, Base, Ethereum, Arbitrum, Optimism or Polygon (evm-intents.ts)
  if (isEvmSend(p)) return prepareEvmSend(userId, p, agent);
  const acct = (await getAccount(userId))!;
  const book = await savedAddresses(userId);
  // where it goes: a saved address by id, or any address typed in chat (matched to the book when it's already saved)
  let dest: { id: string | null; label: string; address: string; saved: boolean } | null = null;
  if (p.to) {
    const raw = p.to.trim();
    if (!isAddress(raw)) throw new Error(`"${raw}" isn't a Solana address. Solana addresses are 32 to 44 letters and numbers, like ${acct.wallet}.`);
    const s = book.find((a) => a.address === raw);
    dest = s ? { ...s, saved: true } : { id: null, label: `${raw.slice(0, 4)}...${raw.slice(-4)}`, address: raw, saved: false };
  } else if (p.addressId) {
    const s = book.find((a) => a.id === p.addressId);
    // a saved 0x address is an EVM send (the network comes from chain, or from the asset: BNB, POL)
    if (s && /^0x/i.test(s.address)) return prepareEvmSend(userId, p, agent);
    dest = s ? { ...s, saved: true } : null;
  } else throw new Error("Give the Solana address to send to.");

  // what goes: USDC, SOL or any token in the wallet
  const sym = p.asset.trim().toUpperCase();
  let asset = sym, mint: string | null = null, icon: string | null = null, px: number | null = null;
  if (sym === "USDC") px = 1;
  else if (sym === "SOL") px = await prices(["solana"]).then((r) => r.prices.solana?.usd ?? null).catch(() => null);
  else {
    // a ticker means the token the wallet already holds under that ticker, not whatever search ranks first
    const held = p.mint ? null : (await holdings(acct.wallet).catch(() => [])).find((h) => h.symbol.toUpperCase() === sym);
    const t = held ? { mint: held.mint, symbol: held.symbol, icon: held.icon, priceUsd: held.priceUsd } : await resolveToken(p.mint ?? p.asset);
    if (!t) throw new Error(`No Solana token matches "${p.asset}".`);
    if (String(t.mint) === USDC_MINT || t.mint === SOL_MINT) return prepareWithdraw(userId, { ...p, asset: String(t.mint) === USDC_MINT ? "USDC" : "SOL", mint: undefined }, agent);
    asset = t.symbol; mint = t.mint; icon = t.icon; px = t.priceUsd ?? null;
  }
  const bal = await funds(acct.wallet);
  const have = sym === "USDC" ? bal.usdcOnly : sym === "SOL" ? bal.sol - SOL_FEE_RESERVE : await tokenBalance(acct.wallet, mint!);
  // the wallet shows rounded balances (6.99 for 6.9897): asking for the shown amount means "all of it"
  const dust = sym === "USDC" ? 0.01 : sym === "SOL" ? 0.0001 : have * 0.001;
  if (have > 0 && p.amount > have && p.amount - have <= dust) p = { ...p, amount: have };
  const usd = px != null ? p.amount * px : 0;

  const checks = await baseChecks(acct, usd);
  if (!dest) {
    checks.splice(1, 0, { name: "Recipient", ok: false, detail: "No saved address with that id. Give the Solana address instead." });
  } else {
    const kind = dest.address === acct.wallet ? "self" : await addressKind(dest.address).catch(() => "wallet" as const);
    const bad: Record<string, string> = {
      self: "That's this Warhol wallet's own address",
      mint: "That's a token's mint address, not a wallet. Anything sent there is lost",
      token_account: "That's a token account, not a wallet address. Ask the person for their main Solana address",
      program: "That's a program, not a wallet. Anything sent there is lost",
    };
    const prior = dest.saved ? 1 : Number((await sql()`select count(*) as n from intents where user_id = ${userId} and kind = 'withdraw'
      and status = 'done' and quote->'to'->>'address' = ${dest.address}`)[0].n);
    checks.splice(1, 0, bad[kind]
      ? { name: "Recipient", ok: false, detail: bad[kind] }
      : {
          name: "Recipient", ok: true,
          detail: dest.saved ? `${dest.label}, saved by you on Warhol`
            : prior > 0 ? `Sent here ${prior} time${prior > 1 ? "s" : ""} before`
            : kind === "new" ? "New address with no history on Solana. Check every character: a send can't be undone"
            : "First send to this address. Check every character: a send can't be undone",
        });
    if (sym === "SOL" && kind === "new") checks.push({ name: "New account", ok: p.amount >= MIN_NEW_ACCOUNT_SOL, detail: `An empty Solana address needs at least ${MIN_NEW_ACCOUNT_SOL} SOL to open` });
  }
  checks.push({ name: "Balance", ok: have >= p.amount, detail: `${have.toFixed(sym === "USDC" ? 2 : 4)} ${asset} available` });
  // a token send pays the fee and maybe the recipient's token account; it comes out of SOL, bought from USDC if short
  const gasNeedSol = sym === "SOL" ? 0 : GAS.feeSol + GAS.ataRentSol;
  if (gasNeedSol) checks.push((await gasCheck(acct, bal, gasNeedSol, sym === "USDC" ? p.amount : 0)).check);
  const quote = { asset, mint, icon, amount: p.amount, usd, to: dest, asOf: new Date().toISOString(), gasNeedSol };
  return insert(acct, "withdraw", { ...p, asset: sym === "USDC" || sym === "SOL" ? sym : asset, mint: mint ?? undefined, to: dest?.address }, quote, usd, checks, agent);
}

export async function rejectIntent(userId: string, intentId: string) {
  const rows = await sql()`update intents set status = 'rejected', updated_at = now()
    where id = ${intentId} and user_id = ${userId} and status in ('needs_confirmation', 'needs_funding') returning *`;
  return rows[0] ? view(rows[0]) : getIntent(userId, intentId);
}

async function setStatus(intentId: string, status: IntentStatus, extra: { signature?: string; error?: string; reason?: string } = {}) {
  const rows = await sql()`update intents set status = ${status}, signature = coalesce(${extra.signature ?? null}, signature),
    error = coalesce(${extra.error ?? null}, error), reason = coalesce(${extra.reason ?? null}, reason), updated_at = now()
    where id = ${intentId} returning *`;
  return view(rows[0]);
}

/**
 * The only path that signs. Called by the confirm card (app-only tool) or by the website,
 * never by the model. Needs the one-time token that was handed to the card, not the model.
 */
/** Confirm with timing: one log line per Confirm (kind, venue, final status, total ms) so slow paths show up in the server logs. */
export async function confirmIntent(
  userId: string,
  intentId: string,
  proof: { token: string } | { signedInOnWarhol: true } | { automation: string },
): Promise<IntentView> {
  const t0 = Date.now();
  let out: IntentView | null = null;
  try { out = await confirmIntentInner(userId, intentId, proof); return out; }
  finally {
    const q = (out?.quote ?? {}) as { venue?: string; chainName?: string };
    console.log(JSON.stringify({ evt: "confirm_ms", ms: Date.now() - t0, kind: out?.kind, venue: q.venue ?? null, chain: q.chainName ?? null, status: out?.status ?? "error", intent: intentId }));
  }
}

async function confirmIntentInner(
  userId: string,
  intentId: string,
  proof: { token: string } | { signedInOnWarhol: true } | { automation: string },
): Promise<IntentView> {
  const hash = "token" in proof ? sha256(proof.token) : null;
  const claimed = await sql()`update intents set status = 'signed', updated_at = now()
    where id = ${intentId} and user_id = ${userId} and status = 'needs_confirmation'
      and expires_at > now() and (${hash}::text is null or confirm_hash = ${hash})
    returning *`;
  if (!claimed[0]) {
    const cur = await getIntent(userId, intentId);
    if (!cur) throw new Error("Unknown intent");
    if (cur.status === "expired" || (cur.status === "needs_confirmation" && new Date(cur.expiresAt) < new Date())) {
      await sql()`update intents set status = 'expired', updated_at = now() where id = ${intentId} and status = 'needs_confirmation'`;
      return { ...cur, status: "expired", reason: `Quotes last ${INTENT_TTL_SECONDS}s. Ask again for a fresh one.` };
    }
    if (cur.status !== "needs_confirmation") return cur;
    throw new Error("This confirm button is not valid for that intent.");
  }
  const it = view(claimed[0]);
  const acct = (await getAccount(userId))!;
  if (acct.limits.paused) return setStatus(intentId, "blocked", { reason: "Agent active: you paused agent trading on Warhol" });

  try {
    // every signature below is for this intent only, while it executes (status signed/filling)
    const signer = await loadSigner(userId, { intentId });
    // no SOL for fees? turn just enough USDC/USDT into SOL first (Warhol's gas tank pays for that one swap)
    // money on EVM chains this card said it would bring to Solana first
    const bring = ((it.quote ?? {}) as { bring?: BringLeg[] }).bring;
    if (bring?.length) await runBring(userId, intentId, bring);
    const gasNeedSol = Number(((it.quote ?? {}) as Record<string, unknown>).gasNeedSol ?? 0);
    const parent: Parent = { id: it.id, title: intentTitle(it) };
    if (gasNeedSol > 0) await ensureSol(userId, signer, gasNeedSol, parent);
    // Aster (aster.ts): trade cards (with any deposit and access step they need) and the withdraw card
    if (isAsterIntent(it) && (it.kind === "perp_open" || it.kind === "perp_close" || it.kind === "lend_withdraw")) {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", await runAster(userId, it));
    }
    if ((it.kind === "perp_open" || it.kind === "perp_close") && bnbPerpVenue((it.quote as { venue?: string } | null)?.venue)) {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runBnbPerp(userId, it) });
    }
    if (it.kind === "perp_open") {
      const p = it.params as unknown as PerpOpenParams;
      const m = await findMarket(p.symbol);
      if (!m || m.markPrice == null) throw new Error(`${p.symbol} is not tradable right now`);
      const guard = await priceGuard(m);
      if (!guard.ok) return setStatus(intentId, "blocked", { reason: `Price check at confirm: ${guard.detail}` });
      await setStatus(intentId, "filling");
      const px = await phoenixAccount(acct.wallet);
      if (!acct.phoenixRegistered) {
        await registerTrader(signer);
        await sql()`update wallets set phoenix_registered = true where user_id = ${userId}`;
      }
      if (px.withdrawableUsd < p.marginUsd) {
        const toDeposit = p.marginUsd - px.withdrawableUsd + 0.01;
        const bal = await getBalances(acct.wallet); // real USDC: ensureUsdc turns CASH or SOL into the rest
        if (bal.usdc < toDeposit) await ensureUsdc(userId, signer, toDeposit, parent); // SOL → USDC, logged in Activity
        await depositCollateral(signer, toDeposit);
      }
      const sig = await openIsolated(signer, { ...p, markPrice: m.markPrice });
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "perp_close") {
      const p = it.params as unknown as PerpCloseParams;
      const px = await phoenixAccount(acct.wallet);
      const pos = px.positions.find((x) => x.symbol === p.symbol);
      if (!pos) throw new Error(`No open ${p.symbol} position`);
      await setStatus(intentId, "filling");
      const sig = await closePosition(signer, pos);
      // bring freed collateral back to the wallet; a failure here leaves it safe in Phoenix
      try {
        let after = await phoenixAccount(acct.wallet);
        if (after.idle.length) { await sweepIdle(signer, after.idle); after = await phoenixAccount(acct.wallet); }
        if (after.withdrawableUsd > 0.05) await withdrawCollateral(signer, Math.floor(after.withdrawableUsd * 100) / 100);
      } catch { /* shown in wallet as Phoenix collateral */ }
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "withdraw" && (it.quote as { chainId?: number } | null)?.chainId) {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runEvmSend(userId, it) });
    }
    if (it.kind === "withdraw") {
      const p = it.params as unknown as WithdrawParams;
      // the address the card showed is the address used: never re-resolved from anything else
      const to = (it.quote as { to?: { address?: string } } | null)?.to?.address;
      if (!to || !isAddress(to) || (p.to && p.to !== to)) throw new Error("Recipient address is missing");
      await setStatus(intentId, "filling");
      const ixs = p.asset === "USDC" ? await usdcTransferIxs(signer, to, p.amount)
        : p.asset === "SOL" ? [solTransferIx(signer, to, p.amount)]
        : await tokenTransferIxs(signer, to, p.mint!, p.amount);
      const sig = await sendInstructions(signer, ixs, { computeUnits: 60_000 });
      return setStatus(intentId, "done", { signature: sig });
    }
    if ((it.kind === "lend" || it.kind === "lend_withdraw") && (it.quote as { venue?: string } | null)?.venue === "Vault") {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runVault(userId, it) });
    }
    if ((it.kind === "lend" || it.kind === "lend_withdraw") && (it.quote as { venue?: string } | null)?.venue === "BNB staking") {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runBnbStake(userId, it) });
    }
    if ((it.kind === "lend" || it.kind === "lend_withdraw") && (it.quote as { venue?: string } | null)?.venue === "Lista") {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runLista(userId, it) });
    }
    if ((it.kind === "lend" || it.kind === "lend_withdraw") && (it.quote as { venue?: string } | null)?.venue === "Venus") {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runVenus(userId, it) });
    }
    if ((it.kind === "lend" || it.kind === "lend_withdraw") && ((it.quote as { venue?: string } | null)?.venue === "Aave" || Boolean((it.quote as { aavePool?: string } | null)?.aavePool))) {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runAave(userId, it) });
    }
    if (it.kind === "lend" || it.kind === "lend_withdraw") {
      const p = it.params as unknown as LendParams & { reserve: string };
      await setStatus(intentId, "filling");
      if (it.kind === "lend" && (it.quote as { mint?: string } | null)?.mint === USDC_MINT) await ensureUsdc(userId, signer, Number(p.amount), parent);
      const sig = it.kind === "lend" ? await kaminoDeposit(signer, p.reserve, Number(p.amount)) : await kaminoWithdraw(signer, p.reserve, p.amount === "all" ? "all" : Number(p.amount));
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "launch" && BNB_PADS.includes((it.quote as { venue?: string } | null)?.venue as BnbPad)) {
      const p = it.params as unknown as LaunchParams;
      await setStatus(intentId, "filling");
      const r = await runBnbLaunch(userId, it);
      const launchId = id("lch");
      await sql()`insert into launches (id, user_id, name, symbol, description, image, twitter, telegram, website, mint, signature)
        values (${launchId}, ${userId}, ${p.name.trim()}, ${p.symbol.trim().toUpperCase()}, ${p.description ?? null}, ${(it.quote as { image?: string }).image ?? null},
          ${p.twitter ?? null}, ${p.telegram ?? null}, ${p.website ?? null}, ${r.token || null}, ${r.hash})`;
      await sql()`update intents set quote = quote || ${JSON.stringify({ mint: r.token, coinUrl: r.coinUrl })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.hash });
    }
    if (it.kind === "launch") {
      const p = it.params as unknown as LaunchParams;
      await setStatus(intentId, "filling");
      const launchId = id("lch");
      await sql()`insert into launches (id, user_id, name, symbol, description, image, twitter, telegram, website)
        values (${launchId}, ${userId}, ${p.name.trim()}, ${p.symbol.trim().toUpperCase()}, ${p.description ?? null}, ${p.imageUrl ?? `${env.publicUrl}/icon.png`},
          ${p.twitter ?? null}, ${p.telegram ?? null}, ${p.website ?? null})`;
      {
        const pair = p.pairedWith ? await findQuoteAsset(p.pairedWith) : null;
        const r = await launchCoin({ signer, name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), uri: `${env.publicUrl}/api/token-meta/${launchId}`, devBuySol: pair ? 0 : p.devBuySol, quote: pair });
        await sql()`update launches set mint = ${r.mint}, signature = ${r.signature} where id = ${launchId}`;
        await sql()`update intents set quote = quote || ${JSON.stringify({ mint: r.mint, coinUrl: pumpCoinUrl(r.mint) })}::jsonb where id = ${intentId}`;
        return setStatus(intentId, "done", { signature: r.signature });
      }
    }
    if ((it.kind === "bet" || it.kind === "bet_sell") && (it.quote as { venue?: string } | null)?.venue === "Probable") {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await (it.kind === "bet" ? runProbableBet : runProbableSell)(userId, it) });
    }
    if ((it.kind === "bet" || it.kind === "bet_sell") && ["42", "Myriad"].includes(String((it.quote as { venue?: string } | null)?.venue))) {
      const v = (it.quote as { venue: string }).venue, buy = it.kind === "bet";
      await setStatus(intentId, "filling");
      const run = v === "42" ? (buy ? runFortyTwoBet : runFortyTwoSell) : (buy ? runMyriadBet : runMyriadSell);
      return setStatus(intentId, "done", { signature: await run(userId, it) });
    }
    if (it.kind === "bet" && (it.quote as { venue?: string } | null)?.venue === "predict.fun") {
      await setStatus(intentId, "filling");
      return setStatus(intentId, "done", { signature: await runPredictfunBet(userId, it) });
    }
    if (it.kind === "bet") {
      const p = it.params as unknown as BetParams;
      const q0 = it.quote as { outcomeMint?: string; minContracts?: number | null; contracts?: number | null };
      if (!q0.outcomeMint) throw new Error("This card has no World outcome token; ask again.");
      const inMint = (it.quote as { payWith?: string }).payWith === "CASH" ? CASH_MINT : USDC_MINT;
      if (inMint === CASH_MINT && (await tokenBalance(signer.address, CASH_MINT).catch(() => 0)) < p.usd) return setStatus(intentId, "blocked", { reason: "The CASH this card was paying with is no longer in the wallet. Ask again." });
      const leftNow = minutesLeft((it.quote as { closeTime?: string | null }).closeTime);
      if (acct.limits.worldGuard && leftNow < WORLD_MIN_MINUTES_LEFT) return setStatus(intentId, "blocked", { reason: `Time left: the market closes in ${Math.max(0, Math.round(leftNow * 60))}s, too close to settle a bet. Ask for the next window.` });
      const fresh = await worldQuoteBuy(q0.outcomeMint, p.usd, inMint).catch((e: Error) => e);
      if (fresh instanceof Error) return setStatus(intentId, "blocked", { reason: fresh.message });
      const pxNow = fresh.contracts ? p.usd / fresh.contracts : 1;
      if (acct.limits.worldGuard && (pxNow > WORLD_PRICE_RANGE[1] || pxNow < WORLD_PRICE_RANGE[0])) return setStatus(intentId, "blocked", { reason: `Price range: ${p.side.toUpperCase()} now costs ${(pxNow * 100).toFixed(1)}¢, outside ${WORLD_PRICE_RANGE[0] * 100}–${WORLD_PRICE_RANGE[1] * 100}¢. Ask again.` });
      // the card promised about N contracts; block when today's price gives 3% fewer
      if (q0.contracts && fresh.contracts < q0.contracts * 0.97) return setStatus(intentId, "blocked", { reason: `The ${p.side.toUpperCase()} price moved: $${p.usd} now buys ${fresh.contracts.toFixed(2)} contracts, not ${q0.contracts.toFixed(2)}. Ask again.` });
      await setStatus(intentId, "filling");
      if (inMint === USDC_MINT) await ensureUsdc(userId, signer, p.usd, parent);
      const r = await placeWorldBet(signer, { outcomeMint: q0.outcomeMint, usd: p.usd, inputMint: inMint });
      await sql()`update intents set quote = quote || ${JSON.stringify({ filledContracts: r.contracts })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.signature });
    }
    if (it.kind === "bet_sell") {
      const q0 = it.quote as { outcomeMint: string };
      await setStatus(intentId, "filling");
      const have = await tokenBalance(signer.address, q0.outcomeMint);
      if (!(have > 0)) throw new Error("No contracts of this outcome left in the wallet.");
      // same payout coin the card showed; if USDC has lost its route since, CASH (World's own coin) still sells
      const want = (it.quote as { payOut?: "USDC" | "CASH" }).payOut ?? "USDC";
      const r = await sellWorldBet(signer, { outcomeMint: q0.outcomeMint, contracts: have, payOut: want })
        .catch((e: Error) => (want === "USDC" && /trade with|route/i.test(e.message) ? sellWorldBet(signer, { outcomeMint: q0.outcomeMint, contracts: have, payOut: "CASH" }) : Promise.reject(e)));
      await sql()`update intents set quote = quote || ${JSON.stringify({ filledUsd: r.usd })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.signature });
    }
    if (it.kind === "limit") {
      const q = it.quote as unknown as LimitQuote;
      await setStatus(intentId, "filling");
      if (q.inMint === USDC_MINT) await ensureUsdc(userId, signer, q.inAmount, parent);
      const r = await createLimitOrder(signer, {
        inputMint: q.inMint, outputMint: q.outMint, atoms: BigInt(q.inAtoms), triggerMint: q.mint,
        condition: q.condition, priceUsd: q.priceUsd, expiresAt: Date.parse(q.expiresAt),
      });
      await sql()`update intents set quote = quote || ${JSON.stringify({ orderId: r.id })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.signature });
    }
    if (it.kind === "combo") return await runCombo(userId, it);
    if (it.kind === "automate") {
      const { startAutomation } = await import("./automations");
      const r = await startAutomation(userId, it);
      await sql()`update intents set quote = quote || ${JSON.stringify(r)}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.firstRound?.signature ?? undefined });
    }
    if (it.kind === "dca") {
      const q = it.quote as unknown as DcaQuote;
      await setStatus(intentId, "filling");
      await ensureUsdc(userId, signer, q.totalUsd, parent);
      const r = await createDcaOrder(signer, { inputMint: USDC_MINT, outputMint: q.mint, atoms: BigInt(Math.floor(q.totalUsd * 1e6)), rounds: q.rounds, intervalSeconds: q.intervalSeconds });
      await sql()`update intents set quote = quote || ${JSON.stringify({ orderId: r.id })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.signature });
    }
    if (it.kind === "order_cancel") {
      const p = it.params as unknown as { orderId: string; family: "price" | "dca" };
      await setStatus(intentId, "filling");
      const sig = await cancelOrder(signer, p.family, p.orderId);
      return setStatus(intentId, "done", { signature: sig || undefined });
    }
    if (it.kind === "swap" && (it.quote as { fromSolana?: boolean } | null)?.fromSolana) {
      await setStatus(intentId, "filling");
      const { sig, requestId } = await runSolanaOut(userId, it, signer);
      if (requestId) await sql()`update intents set quote = quote || ${JSON.stringify({ requestId })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "swap" && (it.quote as { chainId?: number } | null)?.chainId) {
      await setStatus(intentId, "filling");
      const { hash, requestId } = await runEvmSwap(userId, it);
      if (requestId) await sql()`update intents set quote = quote || ${JSON.stringify({ requestId })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: hash });
    }
    if (it.kind === "swap") {
      const q0 = it.quote as unknown as SwapQuote;
      await setStatus(intentId, "filling");
      if (q0.inMint === USDC_MINT) await ensureUsdc(userId, signer, q0.inAmount, parent);
      const fresh = await jupQuote(q0.inMint, q0.outMint, BigInt(q0.raw.inAmount), q0.raw.slippageBps);
      // the card promised "at least" minOut; block only when today's price can no longer keep that promise
      if (Number(fresh.outAmount) < Number(q0.raw.otherAmountThreshold ?? Number(q0.raw.outAmount) * 0.99)) {
        return setStatus(intentId, "blocked", { reason: `Price moved past the card's limit (at least ${q0.minOut.toPrecision(6)} ${q0.outSymbol}). Ask again.` });
      }
      const sig = await executeSwap(signer, fresh);
      return setStatus(intentId, "done", { signature: sig });
    }
    throw new Error("Unknown intent kind");
  } catch (e) {
    return setStatus(intentId, "failed", { error: (e as Error).message.slice(0, 500) });
  }
}


export type SwapQuote = {
  purpose: "swap" | "stake" | "unstake"; venue: "Jupiter"; route: string[];
  inMint: string; inSymbol: string; inName: string; inAmount: number; inIcon: string | null;
  outMint: string; outSymbol: string; outName: string; outAmount: number; minOut: number; outIcon: string | null;
  inUsd: number | null; outUsd: number | null; priceImpactPct: number; slippagePct: number;
  rate: string; stakeBy?: string; raw: { inAmount: string; outAmount: string; slippageBps: number; otherAmountThreshold?: string };
  asOf: string; source: string; gasNeedSol?: number; autoConvert?: string | null; gasNote?: string;
};

/** Any token to any token on Solana through Jupiter (Raydium, Orca, Meteora, Pump...). Staking = swapping SOL into an LST. */
/** Stake SOL into an LST. A wallet without the SOL but with enough USDC stakes straight from USDC in one Jupiter swap. */
export async function prepareStake(userId: string, solAmount: number, lst: string, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const bal = await funds(acct.wallet);
  if (Math.max(0, bal.sol - SOL_KEEP) < solAmount) {
    const solPx = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
    const usdc = solPx ? await tokenBalance(acct.wallet, USDC_MINT) : 0;
    const usd = Math.ceil(solAmount * solPx * 100) / 100;
    if (solPx && usdc >= usd) return prepareSwap(userId, { from: "USDC", to: lst, amount: usd, amountIn: "usd", purpose: "stake" }, agent);
  }
  return prepareSwap(userId, { from: "SOL", to: lst, amount: solAmount, amountIn: "token", purpose: "stake" }, agent);
}

export async function prepareSwap(userId: string, p: SwapParams, agent: string | null) {
  if (isEvmSwap(p)) return prepareEvmSwap(userId, { ...p, chain: p.chain ?? "solana" }, agent);
  if (chainKeyOf(p.toChain) && chainKeyOf(p.toChain) !== "solana") return prepareSolanaOut(userId, { ...p, chain: "solana" }, agent);
  const acct = (await getAccount(userId))!;
  const [tin, tout] = await Promise.all([resolveToken(p.from), resolveToken(p.to)]);
  if (!tin) throw new Error(`No Solana token matches "${p.from}".`);
  if (!tout) throw new Error(`No Solana token matches "${p.to}".`);
  if (tin.mint === tout.mint) throw new Error("Both sides are the same token.");
  const inPrice = tin.mint === USDC_MINT ? 1 : tin.priceUsd;
  const inAmount = p.amountIn === "usd" ? (inPrice ? p.amount / inPrice : NaN) : p.amount;
  if (!Number.isFinite(inAmount) || inAmount <= 0) throw new Error(`No price for ${tin.symbol}, so give the amount in ${tin.symbol}.`);
  const atoms = BigInt(Math.floor(inAmount * 10 ** tin.decimals));
  // memecoins (pump.fun mints, unverified tokens) move several % a minute: 0.5% slippage fails on chain
  const volatile = /pump$/.test(tout.mint) || /pump$/.test(tin.mint) || !tout.verified || !tin.verified;
  const slippageBps = Math.min(300, Math.max(10, p.slippageBps ?? (volatile ? 200 : 50)));
  const q = await jupQuote(tin.mint, tout.mint, atoms, slippageBps);
  const outAmount = Number(q.outAmount) / 10 ** tout.decimals;
  const minOut = Number(q.otherAmountThreshold) / 10 ** tout.decimals;
  const inUsd = inPrice != null ? inAmount * inPrice : null;
  const outUsd = tout.priceUsd != null ? outAmount * tout.priceUsd : null;
  const impact = Math.abs(Number(q.priceImpactPct) * 100);
  const usd = inUsd ?? outUsd ?? 0;

  const isStake = p.purpose === "stake" || p.purpose === "unstake";
  const checks = await baseChecks(acct, usd, isStake ? "staking" : "jupiter");
  // trust: verified token or real liquidity
  const liquid = tout.verified || (tout.liquidityUsd ?? 0) >= 50_000;
  // a brand-new coin (e.g. on a pump.fun curve) is allowed only when named by its exact address, and only small
  const byMint = p.to.trim() === tout.mint;
  const NEW_COIN_MAX_USD = 25;
  const newCoin = !liquid && byMint;
  const newCoinOk = newCoin && usd <= NEW_COIN_MAX_USD;
  checks.splice(1, 0, {
    name: "Token",
    ok: liquid || newCoinOk,
    detail: tout.verified ? `${tout.symbol} is verified on Jupiter`
      : liquid ? `${tout.symbol} is unverified with ${fmtUsd(tout.liquidityUsd ?? 0)} liquidity`
      : newCoin ? (newCoinOk ? `New coin, high risk: ${tout.symbol} is unverified with ${fmtUsd(tout.liquidityUsd ?? 0)} liquidity. Buys are capped at $${NEW_COIN_MAX_USD}.` : `New unverified coins are capped at $${NEW_COIN_MAX_USD} a buy`)
      : `${tout.symbol} is unverified with ${fmtUsd(tout.liquidityUsd ?? 0)} liquidity. To buy a new coin, use its exact address (up to $${NEW_COIN_MAX_USD}).`,
  });
  checks.push({ name: "Price impact", ok: impact <= MAX_PRICE_IMPACT_PCT, detail: `${impact.toFixed(2)}% through ${routeLabels(q).join(", ") || "Jupiter"} (max ${MAX_PRICE_IMPACT_PCT}%)` });

  // CoinGecko reference for the token received
  let guard: Check = { name: "Price check", ok: true, detail: "No CoinGecko price for this token; using Jupiter only" };
  if (inUsd != null && outAmount > 0) {
    const ref = await tokenPriceByContract(tout.mint).catch(() => null);
    if (ref) {
      const implied = inUsd / outAmount;
      const dev = (Math.abs(implied - ref) / ref) * 100;
      guard = { name: "Price check", ok: dev <= SWAP_GUARD_PCT, detail: `Route pays ${fmtUsd(implied)} per ${tout.symbol} vs CoinGecko ${fmtUsd(ref)} (${dev.toFixed(2)}% apart, max ${SWAP_GUARD_PCT}%)` };
    }
  }
  checks.push(guard);

  const bal = await funds(acct.wallet);
  const haveRaw = tin.mint === SOL_MINT ? Math.max(0, bal.sol - SOL_KEEP) : await tokenBalance(acct.wallet, tin.mint);
  // paying with USDC but holding SOL: Warhol turns just enough SOL into USDC first, no extra question
  const solPx = tin.mint === USDC_MINT && haveRaw < inAmount ? await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0) : 0;
  const fromSolUsd = solPx ? Math.max(0, bal.sol - SOL_FLOOR) * solPx * 0.98 : 0;
  const swapShortUsd = Math.max(0, inAmount - haveRaw);
  const autoConvert = swapShortUsd > 0.005 && fromSolUsd >= swapShortUsd ? `Turns about ${((swapShortUsd * 1.01) / solPx).toFixed(4)} SOL into ${fmtUsd(swapShortUsd)} USDC first` : null;
  const have = autoConvert ? inAmount : haveRaw;
  checks.push({ name: "Balance", ok: have >= inAmount, funding: tin.mint === SOL_MINT || tin.mint === USDC_MINT, detail: autoConvert ? `${haveRaw.toFixed(2)} USDC + SOL Warhol converts: ${autoConvert.toLowerCase()}` : `${haveRaw.toPrecision(6)} ${tin.symbol} available, ${inAmount.toPrecision(6)} needed` });
  const spendStable = autoConvert ? haveRaw : tin.mint === USDC_MINT || tin.mint === USDT_MINT ? inAmount : 0;
  // rent the route needs while it runs: the output token account, a temporary wrapped-SOL account when the
  // route passes through SOL, and pump.fun's per-user volume account on a pump buy (found on the fork test)
  const labels = q.routePlan.map((r) => r.swapInfo.label ?? "");
  const viaSol = q.routePlan.some((r) => r.swapInfo.outputMint === SOL_MINT || r.swapInfo.inputMint === SOL_MINT);
  const pumpRoute = labels.some((l) => /pump/i.test(l));
  const gasNeedSol = tin.mint === SOL_MINT ? 0 : GAS.feeSol + GAS.ataRentSol + (viaSol ? GAS.ataRentSol : 0) + (pumpRoute ? GAS.pumpUserRentSol : 0);
  const g = tin.mint === SOL_MINT
    ? { check: { name: "Fees", ok: bal.sol >= inAmount + 0.004, funding: true, detail: `${bal.sol.toFixed(4)} SOL covers the swap and its fee` } as Check, needUsd: 0, needSol: 0 }
    : await gasCheck(acct, bal, gasNeedSol, spendStable);
  checks.push(g.check);

  const short = Math.max(0, inAmount - have);
  // paying with SOL: ask for SOL (it covers fees too); paying with USDC: ask for USDC plus a little SOL
  const tradeShortUsd = short > 0 ? Math.ceil(short * (inPrice ?? 0) * 1.02 * 100) / 100 : 0;
  // gasCheck's figure already counts the stablecoin this swap spends, so take the larger, not the sum
  const needUsd = tin.mint === SOL_MINT ? 0 : spendStable > 0 ? Math.max(g.needUsd, tradeShortUsd) : g.needUsd;
  const needSol = tin.mint === SOL_MINT ? Math.max(0, inAmount + SOL_KEEP - bal.sol) : g.needSol;
  const lst = Object.values(LSTS).find((l) => l.mint === tout.mint || l.mint === tin.mint);
  const quote: SwapQuote = {
    purpose: p.purpose ?? "swap", venue: "Jupiter", route: routeLabels(q),
    inMint: tin.mint, inSymbol: tin.symbol, inName: tin.name, inAmount, inIcon: tin.icon,
    outMint: tout.mint, outSymbol: tout.symbol, outName: tout.name, outAmount, minOut, outIcon: tout.icon,
    inUsd, outUsd, priceImpactPct: impact, slippagePct: slippageBps / 100,
    rate: `1 ${tin.symbol} = ${(outAmount / inAmount).toPrecision(6)} ${tout.symbol}`, stakeBy: lst?.by,
    raw: { inAmount: q.inAmount, outAmount: q.outAmount, slippageBps, otherAmountThreshold: q.otherAmountThreshold }, asOf: new Date().toISOString(), gasNeedSol,
    autoConvert, gasNote: g.check.detail,
    source: "Jupiter route, CoinGecko reference",
  };
  return insert(acct, "swap", { ...p, inMint: tin.mint, outMint: tout.mint }, quote, usd, checks, agent, () => fundingFor(acct, needUsd, needSol));
}

export type LaunchParams = {
  name: string; symbol: string; description?: string; imageUrl?: string;
  /** a logo Claude drew; Warhol turns it into a PNG */
  imageSvg?: string;
  twitter?: string; telegram?: string; website?: string; devBuySol: number;
  /** pump.fun custom pair: price the coin in this asset instead of SOL (e.g. NVDAx) */
  pairedWith?: string;
  /** where: pump.fun (Solana, the default), Four.meme or Flap (BNB Chain) */
  launchpad?: string;
  /** the first buy on a BNB Chain launchpad, in BNB */
  devBuyBnb?: number;
};

/** A new coin on pump.fun, with an optional first buy by the creator. */
export async function prepareLaunch(userId: string, p: LaunchParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const bad = validateLaunch(p.name, p.symbol);
  if (bad) throw new Error(bad);
  // Warhol keeps its own 512x512 copy of the image; a link that fails falls back to the banana, said plainly on the card
  let image = `${env.publicUrl}/icon.png`;
  let imgErr: string | null = null;
  if (p.imageSvg || p.imageUrl?.trim()) {
    try { image = await saveCoinImage(acct.userId, { url: p.imageUrl?.trim(), svg: p.imageSvg }); } catch (e) { imgErr = (e as Error).message; }
  }
  const pad = padOf(p.launchpad);
  if (!pad) throw new Error(`Warhol launches on pump.fun (Solana), Four.meme or Flap (BNB Chain), not ${p.launchpad}.`);
  if (pad !== "pump.fun") return prepareBnbLaunch(userId, pad, p, image, { custom: !imgErr && !!(p.imageSvg || p.imageUrl?.trim()), err: imgErr }, agent);
  const pair = p.pairedWith?.trim() ? await findQuoteAsset(p.pairedWith) : null;
  if (p.pairedWith?.trim() && !["sol", "wsol"].includes(p.pairedWith.trim().toLowerCase()) && !pair) throw new Error(`pump.fun can't pair a coin with ${p.pairedWith}. Try a stock like NVDA, TSLA, SPY, AAPL, or USDC.`);
  if (pair && p.devBuySol > 0) throw new Error(`A coin paired with ${pair.symbol} launches without a dev buy. Launch it, then buy it with a swap.`);
  const solPrice = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
  const usd = p.devBuySol * solPrice;
  const checks = await baseChecks(acct, usd, "pump");
  if (pair) checks.splice(1, 0, { name: "Pair", ok: true, detail: `Priced in ${pair.symbol} (${pair.name}) instead of SOL` });
  const custom = !imgErr && !!(p.imageSvg || p.imageUrl?.trim());
  checks.splice(1, 0, { name: "Coin", ok: true, detail: `${p.name.trim()} ($${p.symbol.trim().toUpperCase()})${custom ? ", image saved by Warhol" : imgErr ? `, Warhol banana for now (${imgErr})` : ", Warhol banana as the image"}` });
  const bal = await funds(acct.wallet);
  // the dev buy, creation rent and fee are paid in SOL; Warhol turns USDC/USDT into the SOL that is missing
  const need = Math.round((p.devBuySol + GAS.launchRentSol + GAS.feeSol) * 1e4) / 1e4;
  const g = await gasCheck(acct, bal, need, 0);
  checks.push({ ...g.check, name: "Balance", detail: bal.sol >= need ? `${bal.sol.toFixed(4)} SOL covers the ${p.devBuySol} SOL dev buy and creation (${need.toFixed(3)} SOL)` : g.check.ok ? `Warhol turns USDC into the ${(need - bal.sol).toFixed(3)} SOL needed (${p.devBuySol} dev buy + creation)` : g.check.detail });
  const quote = {
    venue: "pump.fun", pairedWith: pair ? { symbol: pair.symbol, name: pair.name, mint: pair.mint } : null, name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), description: p.description?.trim() ?? "",
    image, imageNote: imgErr, customImage: custom, devBuySol: p.devBuySol, devBuyUsd: usd, costSol: need, gasNeedSol: need, gasNote: g.check.ok && bal.sol < need ? g.check.detail : null, twitter: p.twitter ?? null, telegram: p.telegram ?? null, website: p.website ?? null,
    asOf: new Date().toISOString(), source: "pump.fun program (official SDK)",
  };
  const needSol = g.needSol;
  const needUsdL = g.needUsd;
  return insert(acct, "launch", { ...p, imageUrl: image, imageSvg: undefined }, quote, usd, checks, agent, () => fundingFor(acct, needUsdL, needSol));
}

export type LendParams = { symbol: string; amount: number | "all"; withdraw?: boolean; chain?: string; venue?: string; vault?: string; validator?: string; action?: string };

/** Supply a token on Kamino to earn its rate, or take it back. */
export async function prepareLend(userId: string, p: LendParams, agent: string | null) {
  if (isBnbStake(p)) return prepareBnbStake(userId, p as Parameters<typeof prepareBnbStake>[1], agent);
  if (isVaultLend(p)) return prepareVault(userId, p, agent);
  if (isVenusLend(p)) return prepareVenus(userId, p, agent);
  if (isListaLend(p)) return prepareLista(userId, p, agent);
  if (isAaveForkLend(p)) return prepareAave(userId, p, agent);
  if (isAaveLend(p)) return prepareAave(userId, p, agent);
  const acct = (await getAccount(userId))!;
  const r = await findKaminoReserve(p.symbol);
  if (!r) throw new Error(`Kamino's main market has no ${p.symbol} reserve. Call lending_rates to see what is offered.`);
  const tokenUsd = r.symbol.toUpperCase().includes("USD") ? 1 : await tokenPriceByContract(r.mint).catch(() => null) ?? 0;
  let positions = await kaminoPositions(acct.wallet).catch(() => []);
  // right after a deposit the RPC can lag a few seconds; read once more before saying nothing is supplied
  if (p.withdraw && positions.length === 0) { await new Promise((r) => setTimeout(r, 2500)); positions = await kaminoPositions(acct.wallet).catch(() => []); }
  const deposited = positions.find((x) => x.reserve === r.reserve)?.amount ?? 0;
  const amt = p.amount === "all" ? deposited : p.amount;
  const usd = amt * tokenUsd;
  const checks = await baseChecks(acct, p.withdraw ? 0 : usd, "kamino");
  const bal = await funds(acct.wallet);
  let needUsd = 0, needSol = 0;
  let lendConvert: string | null = null;
  if (p.withdraw) {
    checks.push({ name: "Supplied", ok: deposited > 0 && amt <= deposited + 1e-9, detail: `${deposited.toPrecision(6)} ${r.symbol} supplied on Kamino` });
  } else {
    const haveRaw = r.mint === SOL_MINT ? Math.max(0, bal.sol - SOL_KEEP) : r.mint === USDC_MINT ? bal.usdc : await tokenBalance(acct.wallet, r.mint);
    const solPx = r.mint === USDC_MINT && haveRaw < amt ? await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0) : 0;
    const lendShort = Math.max(0, amt - haveRaw);
    lendConvert = lendShort > 0.005 && solPx && Math.max(0, bal.sol - SOL_FLOOR - GAS.kaminoFirstRentSol) * solPx * 0.98 >= lendShort ? `Turns about ${((lendShort * 1.01) / solPx).toFixed(4)} SOL into ${fmtUsd(lendShort)} USDC first` : null;
    const have = lendConvert ? amt : haveRaw;
    checks.push({ name: "Balance", ok: have >= amt, funding: r.mint === SOL_MINT || r.mint === USDC_MINT, detail: lendConvert ? `${haveRaw.toFixed(2)} USDC; ${lendConvert.toLowerCase()}` : `${haveRaw.toPrecision(6)} ${r.symbol} available, ${amt} needed` });
    if (r.mint === USDC_MINT) needUsd = Math.max(0, Math.ceil((amt - have) * 1.01 * 100) / 100);
    if (r.mint === SOL_MINT) needSol = Math.max(0, amt + SOL_KEEP - bal.sol);
  }
  const rentSol = positions.length ? GAS.ataRentSol : GAS.kaminoFirstRentSol;
  const gasNeedSol = (!p.withdraw && r.mint === SOL_MINT ? amt : 0) + rentSol + GAS.feeSol;
  const g = !p.withdraw && r.mint === SOL_MINT && bal.sol >= gasNeedSol
    ? { check: { name: "Fees", ok: true, detail: `${bal.sol.toFixed(4)} SOL covers the deposit, fee and Kamino account rent` } as Check, needUsd: 0, needSol: 0 }
    : await gasCheck(acct, bal, gasNeedSol, !p.withdraw && r.mint === USDC_MINT && !lendConvert ? amt : 0);
  checks.push(g.check);
  needUsd = Math.max(needUsd, g.needUsd);
  needSol = r.mint === SOL_MINT ? needSol : g.needSol;
  const quote = {
    venue: "Kamino", market: "Kamino Main", symbol: r.symbol, mint: r.mint, reserve: r.reserve, amount: amt, usd,
    supplyApyPct: r.supplyApyPct, deposited, asOf: new Date().toISOString(), source: "Kamino API and SDK", gasNeedSol,
    autoConvert: lendConvert, gasNote: g.check.detail,
  };
  return insert(acct, p.withdraw ? "lend_withdraw" : "lend", { ...p, reserve: r.reserve }, quote, p.withdraw ? 0 : usd, checks, agent, () => fundingFor(acct, needUsd, needSol));
}

/** "I sent it": run the same request again. Still short = the same intent is refreshed in place; funded = it is replaced by a confirmable one. */
export type BetParams = { marketId: string; side: "yes" | "no"; usd: number };

/** Buy YES or NO on a World prediction market with USDC. */
export async function prepareBet(userId: string, p: BetParams, agent: string | null) {
  if (!isWorldMarket(p.marketId)) throw new Error(`"${p.marketId}" is not a World market. Get a market id (it starts with WX) from prediction_markets.`);
  return prepareWorldBet(userId, p, agent);
}

/** World bets can start smaller than Jupiter's. */
export const MIN_WORLD_BET_USD = 1;
/** World: block a buy or sale whose own size moves the price more than this. */
export const WORLD_MAX_IMPACT_PCT = 5;
/** World: no bets on a market that closes within this many minutes; it settles almost as you buy. */
export const WORLD_MIN_MINUTES_LEFT = 2;
/** World: no bets on a side priced above or below these: 99¢ risks $1 to win 1¢, 1¢ is a near-certain loss. */
export const WORLD_PRICE_RANGE = [0.03, 0.97] as const;
const minutesLeft = (closeTime: string | null | undefined) => (closeTime ? (Date.parse(closeTime) - Date.now()) / 60_000 : Infinity);

/**
 * Buy YES or NO on a World market (world.xyz) in one World-routed transaction.
 * Pays with CASH first (World's settlement coin, where winnings land; its fastest route), else USDC,
 * else SOL that Warhol turns into USDC at confirm.
 */
async function prepareWorldBet(userId: string, p: BetParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const [m, bal] = await Promise.all([worldMarket(p.marketId), funds(acct.wallet)]);
  const cash = bal.cash;
  p = { ...p, marketId: m.marketId };
  const payWith: "CASH" | "USDC" = cash >= p.usd ? "CASH" : "USDC";
  const price = p.side === "yes" ? m.yesPrice : m.noPrice;
  const mint = p.side === "yes" ? m.yesMint : m.noMint;
  const q = mint && m.status === "open" && p.usd > 0 ? await worldQuoteBuy(mint, p.usd, payWith === "CASH" ? CASH_MINT : USDC_MINT).catch((e: Error) => e) : null;
  const good = q && !(q instanceof Error) ? q : null;
  const checks = await baseChecks(acct, p.usd, "predict");
  checks.splice(1, 0,
    { name: "Market", ok: m.status === "open" && !!mint && !!good, detail: m.status !== "open" ? `This market is ${m.status}` : q instanceof Error ? q.message : !good ? "World has no price for this side right now" : `${m.title || m.eventTitle || p.marketId} is open on World` },
    { name: "Minimum", ok: p.usd >= MIN_WORLD_BET_USD, detail: `${fmtUsd(p.usd)} of the ${fmtUsd(MIN_WORLD_BET_USD)} minimum` },
  );
  if (good) checks.push({ name: "Price impact", ok: good.impactPct <= WORLD_MAX_IMPACT_PCT, detail: `${good.impactPct.toFixed(2)}% on World (max ${WORLD_MAX_IMPACT_PCT}%)` });
  const left = minutesLeft(m.closeTime);
  const guard = acct.limits.worldGuard;
  checks.splice(2, 0, { name: "Time left", ok: !guard || left >= WORLD_MIN_MINUTES_LEFT, detail: !guard && left < WORLD_MIN_MINUTES_LEFT ? `Closes in ${Math.max(0, Math.round(left * 60))}s (prediction market guard is off in your Limits)` : left >= WORLD_MIN_MINUTES_LEFT ? (left < 120 ? `Closes in ${Math.floor(left)} min` : "Open well past now") : `Closes in ${Math.max(0, Math.round(left * 60))}s: too close to settle a bet. Ask for the next window.` });
  const avgPx = good && good.contracts ? p.usd / good.contracts : price;
  if (avgPx != null) checks.splice(3, 0, { name: "Price range", ok: !guard || (avgPx >= WORLD_PRICE_RANGE[0] && avgPx <= WORLD_PRICE_RANGE[1]), detail: !guard ? `${(avgPx * 100).toFixed(1)}¢ (prediction market guard is off in your Limits)` : avgPx > WORLD_PRICE_RANGE[1] ? `${p.side.toUpperCase()} costs ${(avgPx * 100).toFixed(1)}¢: almost decided, risking $1 to win ${((1 - avgPx) * 100).toFixed(1)}¢. Warhol stops at ${WORLD_PRICE_RANGE[1] * 100}¢.` : avgPx < WORLD_PRICE_RANGE[0] ? `${p.side.toUpperCase()} costs ${(avgPx * 100).toFixed(1)}¢: almost certainly lost. Warhol stops below ${WORLD_PRICE_RANGE[0] * 100}¢.` : `${(avgPx * 100).toFixed(1)}¢, inside ${WORLD_PRICE_RANGE[0] * 100}–${WORLD_PRICE_RANGE[1] * 100}¢` });
  const gasNeedSol = GAS.feeSol * 2 + GAS.ataRentSol;
  if (payWith === "CASH") {
    checks.push({ name: "Balance", ok: true, detail: `${fmtUsd(cash)} CASH (World winnings) pays for it` });
    const g = await gasCheck(acct, bal, gasNeedSol, 0);
    checks.push(g.check);
    return insert(acct, "bet", p, worldBetQuote(m, p, mint, good, price, { gasNeedSol, gasNote: g.check.detail, autoConvert: null, payWith }), p.usd, checks, agent, () => fundingFor(acct, g.needUsd, g.needSol));
  }
  // short of USDC but holding SOL: Warhol turns SOL into the missing USDC at confirm (ensureUsdc), keeping fees and rent
  const solPx = bal.usdc < p.usd ? await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0) : 0;
  const convertible = Math.max(0, bal.sol - SOL_FLOOR - gasNeedSol) * solPx * 0.98;
  const short = Math.max(0, p.usd - bal.usdc);
  const autoConvert = short > 0.005 && convertible >= short ? `Turns about ${((short * 1.01) / solPx).toFixed(4)} SOL into ${fmtUsd(short)} USDC first` : null;
  checks.push({ name: "Balance", ok: bal.usdc >= p.usd || !!autoConvert, funding: true, detail: autoConvert ? `${fmtUsd(bal.usdc)} USDC; ${autoConvert[0].toLowerCase() + autoConvert.slice(1)}` : `${fmtUsd(bal.usdc)} USDC available, ${fmtUsd(p.usd)} needed` });
  const g = autoConvert
    ? { check: { name: "Fees", ok: true, detail: `${bal.sol.toFixed(4)} SOL covers the conversion, network fees and the outcome token account` } as Check, needUsd: 0, needSol: 0 }
    : await gasCheck(acct, bal, gasNeedSol, p.usd);
  checks.push(g.check);
  const needUsd = autoConvert ? 0 : Math.max(g.needUsd, Math.ceil((p.usd - bal.usdc + 0.05) * 100) / 100, 0);
  const quote = worldBetQuote(m, p, mint, good, price, { gasNeedSol: autoConvert ? 0 : gasNeedSol, gasNote: g.check.detail, autoConvert, payWith });
  return insert(acct, "bet", p, quote, p.usd, checks, agent, () => fundingFor(acct, needUsd, g.needSol));
}

function worldBetQuote(m: Awaited<ReturnType<typeof worldMarket>>, p: BetParams, mint: string | null, good: { contracts: number; minContracts: number; impactPct: number } | null, price: number | null,
  x: { gasNeedSol: number; gasNote: string; autoConvert: string | null; payWith: "CASH" | "USDC" }) {
  const contracts = good?.contracts ?? (price ? p.usd / price : null);
  const avg = contracts ? p.usd / contracts : price;
  return {
    venue: "World", provider: "world", marketId: m.marketId, eventTicker: m.eventTicker, title: m.title, eventTitle: m.eventTitle, side: p.side,
    image: marketImage(m.image, m.eventTitle, m.title), outcomeMint: mint, price: avg, impliedPct: avg != null ? avg * 100 : null,
    contracts, minContracts: good?.minContracts ?? null, payoutIfWinUsd: contracts, profitIfWinUsd: contracts != null ? contracts - p.usd : null,
    impactPct: good?.impactPct ?? null, closeTime: m.closeTime, rules: m.rules?.slice(0, 400) ?? null, url: worldMarketUrl(m.eventTicker),
    payWith: x.payWith, gasNeedSol: x.gasNeedSol, gasNote: x.gasNote, autoConvert: x.autoConvert, source: WORLD_SOURCE, asOf: new Date().toISOString(),
  };
}

/** Sell every contract of one World position back to USDC. */
async function prepareWorldBetSell(userId: string, p: { marketId?: string; positionPubkey?: string; side?: "yes" | "no" }, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const all = await worldPositions(acct.wallet).catch(() => []);
  const want = p.marketId ? p.marketId.replace(/^world:/i, "").toUpperCase() : null;
  let pos = all.find((x) => x.pubkey === p.positionPubkey || x.mint === p.positionPubkey) ?? all.find((x) => x.marketId === want && (!p.side || x.side === p.side));
  // the positions index can lag a fresh buy by a few seconds: fall back to the wallet's own outcome tokens
  const m = await worldMarket(pos?.marketId ?? want ?? "").catch(() => null);
  if (!pos && m) {
    for (const side of (p.side ? [p.side] : ["yes", "no"]) as ("yes" | "no")[]) {
      const mint = side === "yes" ? m.yesMint : m.noMint;
      const have = mint ? await tokenBalance(acct.wallet, mint).catch(() => 0) : 0;
      if (have > 0 && mint) {
        pos = { pubkey: mint, mint, marketId: m.marketId, eventTicker: m.eventTicker, side, contracts: have, costUsd: null, valueUsd: null, pnlUsd: null, pnlPct: null, avgPrice: null, markPrice: null,
          claimable: false, claimed: false, status: "active", title: m.title, eventTitle: m.eventTitle, image: m.image, venue: "World" };
        break;
      }
    }
  }
  if (!pos || !m) throw new Error("No open World position matches. Call positions to see them.");
  const mint = pos.mint ?? (pos.side === "yes" ? m.yesMint : m.noMint);
  if (!mint) throw new Error("World did not return this outcome's token.");
  const contracts = await tokenBalance(acct.wallet, mint).catch(() => pos!.contracts);
  const q = await worldQuoteSell(mint, contracts).catch((e: Error) => e);
  const good = q instanceof Error ? null : q;
  const checks: Check[] = [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    { name: "Market", ok: m.status === "open" && !!good, detail: m.status !== "open" ? `Market is ${m.status}; winning contracts pay out in CASH by themselves when it resolves` : q instanceof Error ? q.message : "Open for selling" },
  ];
  const bal = await funds(acct.wallet);
  const g = await gasCheck(acct, bal, GAS.feeSol * 2, 0);
  checks.push(g.check);
  const value = good?.usd ?? pos.valueUsd;
  const quote = {
    venue: "World", provider: "world", marketId: m.marketId, eventTicker: m.eventTicker, positionPubkey: mint, outcomeMint: mint, title: pos.title ?? m.title, eventTitle: pos.eventTitle ?? m.eventTitle,
    image: marketImage(m.image, m.eventTitle, m.title), side: pos.side, contracts, sellPrice: good && contracts ? good.usd / contracts : (pos.side === "yes" ? m.yesSell : m.noSell),
    valueUsd: value, minUsd: good?.minUsd ?? null, payOut: good?.payOut ?? "USDC", costUsd: pos.costUsd,
    // nearly decided in the user's favour: holding pays the full $1 a contract by itself
    holdNote: good && contracts && good.usd / contracts >= 0.95 && m.closeTime ? `If it holds, it pays ${fmtUsd(contracts)} in CASH by itself when the market closes` : null, pnlUsd: value != null && pos.costUsd != null ? value - pos.costUsd : pos.pnlUsd,
    url: worldMarketUrl(m.eventTicker), gasNeedSol: GAS.feeSol * 2, source: WORLD_SOURCE, asOf: new Date().toISOString(),
  };
  return insert(acct, "bet_sell", { positionPubkey: mint, marketId: m.marketId }, quote, 0, checks, agent, () => fundingFor(acct, g.needUsd, g.needSol));
}

/** Sell every contract of one World position back to USDC. */
export async function prepareBetSell(userId: string, p: { marketId?: string; positionPubkey?: string; side?: "yes" | "no" }, agent: string | null) {
  return prepareWorldBetSell(userId, p, agent);
}

export async function recheckIntent(userId: string, intentId: string) {
  const it = await getIntent(userId, intentId);
  if (!it) throw new Error("Unknown intent");
  const retryFailed = it.status === "failed" && it.kind !== "combo" && it.kind !== "launch"; // Try again: a fresh card that still needs Confirm
  if (it.status !== "needs_funding" && it.status !== "blocked" && it.status !== "expired" && !retryFailed) return { intent: it, confirmToken: null };
  const agent = it.agent;
  const next =
    it.kind === "perp_open" ? await preparePerpOpen(userId, it.params as unknown as PerpOpenParams, agent)
    : it.kind === "swap" ? await prepareSwap(userId, it.params as unknown as SwapParams, agent)
    : it.kind === "launch" ? await prepareLaunch(userId, it.params as unknown as LaunchParams, agent)
    : it.kind === "lend" || it.kind === "lend_withdraw" ? await prepareLend(userId, it.params as unknown as LendParams, agent)
    : it.kind === "perp_close" ? await preparePerpClose(userId, it.params as unknown as PerpCloseParams, agent)
    : it.kind === "bet" && (it.params as { venue?: string }).venue === "42" ? await prepareFortyTwoBet(userId, it.params as unknown as FtBetParams, agent)
    : it.kind === "bet" && (it.params as { venue?: string }).venue === "myriad" ? await prepareMyriadBet(userId, it.params as unknown as MyBetParams, agent)
    : it.kind === "bet_sell" && (it.params as { venue?: string }).venue === "42" ? await prepareFortyTwoSell(userId, it.params as unknown as FtSellParams, agent)
    : it.kind === "bet_sell" && (it.params as { venue?: string }).venue === "myriad" ? await prepareMyriadSell(userId, it.params as unknown as MySellParams, agent)
    : it.kind === "bet" && (it.params as { venue?: string }).venue === "probable" ? await prepareProbableBet(userId, it.params as unknown as PbBetParams, agent)
    : it.kind === "bet_sell" && (it.params as { venue?: string }).venue === "probable" ? await prepareProbableSell(userId, it.params as unknown as PbSellParams, agent)
    : it.kind === "bet" && (it.params as { venue?: string }).venue === "predict.fun" ? await preparePredictfunBet(userId, it.params as unknown as PfBetParams, agent)
    : it.kind === "bet" ? await prepareBet(userId, it.params as unknown as BetParams, agent)
    : it.kind === "combo" ? await prepareCombo(userId, it.params as unknown as ComboParams, agent)
    : it.kind === "limit" ? await prepareLimitOrder(userId, it.params as unknown as LimitOrderParams, agent)
    : it.kind === "dca" ? await prepareDca(userId, it.params as unknown as DcaOrderParams, agent)
    : await prepareWithdraw(userId, it.params as unknown as WithdrawParams, agent);
  if (next.intent.status === "needs_funding") {
    // still short: keep one row, with fresh numbers, and drop the duplicate
    await sql()`delete from intents where id = ${next.intent.id}`;
    const rows = await sql()`update intents set quote = ${JSON.stringify({ ...(next.intent.quote ?? {}), checks: next.intent.checks })}, reason = ${next.intent.reason},
      status = 'needs_funding', expires_at = ${next.intent.expiresAt}, updated_at = now() where id = ${intentId} returning *`;
    return { intent: view(rows[0]), confirmToken: null };
  }
  // funded (or newly blocked): the new intent takes over and the old one leaves the activity list
  await sql()`delete from intents where id = ${intentId} and status in ('needs_funding', 'blocked', 'expired')`;
  return next;
}


// ---------- limit orders and DCA (Jupiter's order API) ----------

export type LimitOrderParams = { side: "buy" | "sell"; token: string; priceUsd: number; usd?: number; amount?: number; when?: "above" | "below"; days?: number };
export type LimitQuote = {
  venue: "Jupiter"; side: "buy" | "sell"; mint: string; symbol: string; name: string; icon: string | null;
  priceUsd: number; nowUsd: number | null; condition: "above" | "below"; stop: boolean;
  inMint: string; inSymbol: string; inAmount: number; inAtoms: string; outMint: string; usd: number;
  expiresAt: string; source: string; asOf: string; gasNeedSol: number;
};

/** A limit order (buy below, sell above) or a stop (sell below, buy above), held by Jupiter until it fills. */
export async function prepareLimitOrder(userId: string, p: LimitOrderParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const t = await resolveToken(p.token);
  if (!t) throw new Error(`No Solana token matches "${p.token}".`);
  if (t.mint === USDC_MINT) throw new Error("Pick the token to buy or sell; orders are priced in USD against USDC.");
  if (!(p.priceUsd > 0)) throw new Error("Give the trigger price in USD.");
  const now = t.priceUsd ?? null;
  const condition = p.when ?? (p.side === "buy" ? "below" : "above");
  const stop = (p.side === "sell" && condition === "below") || (p.side === "buy" && condition === "above");
  const buy = p.side === "buy";
  // what goes in: USDC for a buy, the token for a sell
  const inAmount = buy ? (p.usd ?? (p.amount != null && now ? p.amount * p.priceUsd : NaN)) : (p.amount ?? (p.usd != null ? p.usd / p.priceUsd : NaN));
  if (!Number.isFinite(inAmount) || inAmount <= 0) throw new Error(buy ? "Say how many dollars to spend." : `Say how much ${t.symbol} to sell, or its dollar value.`);
  const usd = buy ? inAmount : inAmount * (now ?? p.priceUsd);
  const days = Math.min(90, Math.max(1, p.days ?? 30));
  const checks = await baseChecks(acct, usd, "jupiter");
  checks.push({ name: "Minimum", ok: usd >= MIN_ORDER_USD - 0.2, detail: `${fmtUsd(usd)} order (Jupiter's minimum is ${fmtUsd(MIN_ORDER_USD)})` });
  if (now != null) {
    // a "buy below" already under the price would fill at once: say so rather than surprise the user
    const already = condition === "below" ? now <= p.priceUsd : now >= p.priceUsd;
    checks.push({ name: "Trigger", ok: true, detail: already ? `${t.symbol} is already ${condition} ${fmtUsd(p.priceUsd)} (now ${fmtUsd(now)}), so this fills right away` : `${t.symbol} is ${fmtUsd(now)} now; fills when it goes ${condition} ${fmtUsd(p.priceUsd)}` });
  }
  const bal = await funds(acct.wallet);
  const have = buy ? bal.usdc : await tokenBalance(acct.wallet, t.mint);
  checks.push({ name: "Balance", ok: have >= inAmount, funding: buy, detail: `${buy ? have.toFixed(2) + " USDC" : have.toPrecision(6) + " " + t.symbol} available, ${buy ? inAmount.toFixed(2) + " USDC" : inAmount.toPrecision(6) + " " + t.symbol} needed` });
  const gasNeedSol = GAS.feeSol * 2 + GAS.ataRentSol * 2;
  const g = await gasCheck(acct, bal, gasNeedSol, buy ? inAmount : 0);
  checks.push(g.check);
  const decimals = buy ? 6 : t.decimals;
  const quote: LimitQuote = {
    venue: "Jupiter", side: p.side, mint: t.mint, symbol: t.symbol, name: t.name, icon: t.icon,
    priceUsd: p.priceUsd, nowUsd: now, condition, stop,
    inMint: buy ? USDC_MINT : t.mint, inSymbol: buy ? "USDC" : t.symbol, inAmount, inAtoms: BigInt(Math.floor(inAmount * 10 ** decimals)).toString(),
    outMint: buy ? t.mint : USDC_MINT, usd,
    expiresAt: new Date(Date.now() + days * 86400_000).toISOString(), source: ORDERS_SOURCE, asOf: new Date().toISOString(), gasNeedSol,
  };
  const short = buy ? Math.max(0, inAmount - have) : 0;
  return insert(acct, "limit", p, quote, usd, checks, agent, () => fundingFor(acct, Math.max(g.needUsd, short > 0 ? Math.ceil(short * 102) / 100 : 0), g.needSol));
}

export type DcaOrderParams = { token: string; usd: number; rounds: number; every: "hour" | "day" | "week" };
export type DcaQuote = {
  venue: "Jupiter"; mint: string; symbol: string; name: string; icon: string | null; nowUsd: number | null;
  totalUsd: number; rounds: number; perRoundUsd: number; every: string; intervalSeconds: number; endsAt: string;
  source: string; asOf: string; gasNeedSol: number;
};
const EVERY = { hour: 3600, day: 86400, week: 604800 } as const;

/** Buy a token with USDC in equal rounds on a schedule. Jupiter runs it; cancel returns what is left. */
export async function prepareDca(userId: string, p: DcaOrderParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const t = await resolveToken(p.token);
  if (!t) throw new Error(`No Solana token matches "${p.token}".`);
  if (t.mint === USDC_MINT) throw new Error("DCA buys a token with USDC; pick the token to buy.");
  const rounds = Math.round(p.rounds);
  if (rounds < 2) throw new Error("A DCA needs at least 2 rounds.");
  const per = p.usd / rounds;
  const interval = EVERY[p.every];
  const checks = await baseChecks(acct, p.usd, "jupiter");
  checks.push({ name: "Minimum", ok: per >= MIN_ORDER_USD - 0.2, detail: `${fmtUsd(per)} a round (Jupiter's minimum is ${fmtUsd(MIN_ORDER_USD)} a round)` });
  checks.push({ name: "Token", ok: t.verified || (t.liquidityUsd ?? 0) >= 50_000, detail: t.verified ? `${t.symbol} is verified on Jupiter` : `${t.symbol} is unverified with ${fmtUsd(t.liquidityUsd ?? 0)} liquidity` });
  const bal = await funds(acct.wallet);
  checks.push({ name: "Balance", ok: bal.usdc >= p.usd, funding: true, detail: `${bal.usdc.toFixed(2)} USDC available, ${p.usd.toFixed(2)} needed up front` });
  const gasNeedSol = GAS.feeSol * 2 + GAS.ataRentSol * 2;
  const g = await gasCheck(acct, bal, gasNeedSol, p.usd);
  checks.push(g.check);
  const quote: DcaQuote = {
    venue: "Jupiter", mint: t.mint, symbol: t.symbol, name: t.name, icon: t.icon, nowUsd: t.priceUsd ?? null,
    totalUsd: p.usd, rounds, perRoundUsd: per, every: p.every, intervalSeconds: interval,
    endsAt: new Date(Date.now() + (rounds - 1) * interval * 1000).toISOString(), source: ORDERS_SOURCE, asOf: new Date().toISOString(), gasNeedSol,
  };
  const short = Math.max(0, p.usd - bal.usdc);
  return insert(acct, "dca", p, quote, p.usd, checks, agent, () => fundingFor(acct, Math.max(g.needUsd, short > 0 ? Math.ceil(short * 102) / 100 : 0), g.needSol));
}

/** Cancel one open limit order or DCA by id; unfilled money returns to the wallet. */
export async function prepareCancelOrder(userId: string, orderId: string, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const signer = await loadSigner(userId, { read: true }); // Jupiter sign-in message only
  const all = await openOrders(signer);
  const o = all.find((x) => x.id === orderId);
  if (!o) throw new Error("No open order with that id. Call orders to list them.");
  const toks = await tokensByMint([o.inputMint, o.outputMint]).catch(() => ({} as Record<string, { symbol: string }>));
  const bal = await funds(acct.wallet);
  const g = await gasCheck(acct, bal, GAS.feeSol * 2, 0);
  const checks: Check[] = [{ name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" }, g.check];
  const quote = {
    venue: "Jupiter", family: o.family, orderId: o.id, state: o.state, inSymbol: toks[o.inputMint]?.symbol ?? "?", outSymbol: toks[o.outputMint]?.symbol ?? "?",
    priceUsd: o.priceUsd ?? null, condition: o.condition ?? null, rounds: o.rounds ?? null, roundsFilled: o.roundsFilled ?? null,
    gasNeedSol: GAS.feeSol * 2, source: ORDERS_SOURCE, asOf: new Date().toISOString(),
  };
  return insert(acct, "order_cancel", { orderId: o.id, family: o.family }, quote, 0, checks, agent, () => fundingFor(acct, g.needUsd, g.needSol));
}

/** Open orders with token symbols, for the orders tool and the dashboard. */
export async function listOrders(userId: string) {
  const signer = await loadSigner(userId, { read: true }); // Jupiter sign-in message only
  const all = await openOrders(signer);
  const toks = await tokensByMint([...new Set(all.flatMap((o) => [o.inputMint, o.outputMint]))]).catch(() => ({} as Record<string, { symbol: string; decimals: number; icon: string | null }>));
  return all.map((o) => {
    const ti = toks[o.inputMint];
    const amt = (a: string | null) => (a && ti ? Number(a) / 10 ** ti.decimals : null);
    return { ...o, inSymbol: ti?.symbol ?? "?", outSymbol: toks[o.outputMint]?.symbol ?? "?", outIcon: toks[o.outputMint]?.icon ?? null, inAmount: amt(o.inputAtoms), remaining: amt(o.remainingAtoms) };
  });
}


/* ---- two trades on one card: a World bet and a Phoenix perp, one Confirm ---- */

export type ComboParams = { bet: BetParams; perp: PerpOpenParams; label?: string };
const LEG_CHECKS = new Set(["Agent active", "App", "Per action", "Today", "Balance", "Fees"]);

/**
 * Prices both legs with their own prepare functions (so every venue check is the same as for a single trade),
 * then judges them together: both apps on, the sum within per-action and daily limits, money for both, fees for both.
 */
export async function prepareCombo(userId: string, p: ComboParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const total = p.bet.usd + p.perp.marginUsd;
  const [b, f] = await Promise.all([prepareBet(userId, p.bet, agent), preparePerpOpen(userId, p.perp, agent)]);
  // the previews were only for their numbers and checks
  await sql()`delete from intents where id = any(${[b.intent.id, f.intent.id]}) and user_id = ${userId}`;
  const bq = (b.intent.quote ?? {}) as Record<string, unknown>, fq = (f.intent.quote ?? {}) as Record<string, unknown>;

  const [base, bal, px] = await Promise.all([baseChecks(acct, total, "predict"), funds(acct.wallet), phoenixAccount(acct.wallet).catch(() => null)]);
  if (!acct.limits.apps.phoenix) base.splice(1, 0, { name: "App", ok: false, detail: "Phoenix perps is off in your Warhol Apps" });
  const legChecks = [
    ...b.intent.checks.filter((c) => !LEG_CHECKS.has(c.name)).map((c) => ({ ...c, name: `World: ${c.name}` })),
    ...f.intent.checks.filter((c) => !LEG_CHECKS.has(c.name)).map((c) => ({ ...c, name: `Phoenix: ${c.name}` })),
  ];
  const solPrice = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
  const gasNeedSol = Number(bq.gasNeedSol ?? GAS.feeSol * 2 + GAS.ataRentSol) + Number(fq.gasNeedSol ?? GAS.feeSol * 2);
  const convertible = Math.max(0, bal.sol - SOL_FLOOR - gasNeedSol) * solPrice * 0.98;
  const available = bal.usdc + (px?.withdrawableUsd ?? 0) + convertible;
  const g = await gasCheck(acct, bal, gasNeedSol, Math.max(0, total - convertible));
  const checks: Check[] = [
    ...base, ...legChecks,
    { name: "Balance", ok: available >= total, funding: true, detail: `${fmtUsd(available)} available (USDC${bal.cash ? ", CASH" : ""}${convertible > 0 ? ", SOL" : ""}${px?.withdrawableUsd ? ", Phoenix" : ""}), ${fmtUsd(total)} needed for both` },
    g.check,
  ];
  const needUsd = Math.max(g.needUsd, Math.ceil((total - available + 0.5) * 100) / 100, 0);
  const label = p.label ?? `${p.bet.side.toUpperCase()} on World + ${p.perp.side === "long" ? "long" : "short"} ${fq.market ?? p.perp.symbol} on Phoenix`;
  const quote = {
    venue: "World + Phoenix", label, totalUsd: total, asOf: new Date().toISOString(), source: `${bq.source}; Phoenix mark price`,
    legs: [
      { kind: "bet", venue: "World", title: bq.title, eventTitle: bq.eventTitle, side: bq.side, usd: p.bet.usd, price: bq.price, contracts: bq.contracts, payoutIfWinUsd: bq.payoutIfWinUsd, image: bq.image, closeTime: bq.closeTime },
      { kind: "perp_open", venue: "Phoenix", market: fq.market, side: fq.side, leverage: fq.leverage, marginUsd: p.perp.marginUsd, notionalUsd: fq.notionalUsd, markPrice: fq.markPrice, estLiquidationPrice: fq.estLiquidationPrice, logo: fq.logo },
    ],
    gasNeedSol: 0, gasNote: g.check.detail,
  };
  return insert(acct, "combo", { ...p, label }, quote, total, checks, agent, () => fundingFor(acct, needUsd, g.needSol));
}

/** On Confirm: each leg is priced again and confirmed through the normal path (same price checks), World first. */
async function runCombo(userId: string, it: IntentView): Promise<IntentView> {
  const p = it.params as unknown as ComboParams;
  await setStatus(it.id, "filling");
  // the legs carry the spend while they run; the combo takes it back at the end, so nothing counts twice
  await sql()`update intents set usd = 0 where id = ${it.id}`;
  const out: { kind: string; id: string | null; status: string; signature: string | null; detail: string | null }[] = [];
  for (const leg of ["bet", "perp"] as const) {
    const r = leg === "bet" ? await prepareBet(userId, p.bet, it.agent) : await preparePerpOpen(userId, p.perp, it.agent);
    await sql()`update intents set params = params || ${JSON.stringify({ comboId: it.id })}::jsonb where id = ${r.intent.id}`;
    const done = r.intent.status === "needs_confirmation" ? await confirmIntent(userId, r.intent.id, { automation: it.id }) : r.intent;
    out.push({ kind: leg === "bet" ? "bet" : "perp_open", id: done.id, status: done.status, signature: done.signature, detail: done.error ?? done.reason });
    if (done.status !== "done") break;
  }
  const doneIds = out.filter((l) => l.status === "done").map((l) => l.id!);
  const spent = out.length && doneIds.length ? (await sql()`select coalesce(sum(usd), 0) as s from intents where id = any(${doneIds})`)[0].s : 0;
  await sql()`update intents set usd = 0 where id = any(${out.map((l) => l.id!)})`;
  await sql()`update intents set usd = ${Number(spent)}, quote = quote || ${JSON.stringify({ results: out })}::jsonb where id = ${it.id}`;
  const last = out[out.length - 1];
  if (out.length === 2 && last.status === "done") return setStatus(it.id, "done", { signature: last.signature ?? undefined });
  const first = out[0];
  const msg = first.status !== "done"
    ? `World leg ${first.status}${first.detail ? `: ${first.detail}` : ""}. Nothing was traded.`
    : `The World bet went through, but the Phoenix leg ${last.status}${last.detail ? `: ${last.detail}` : ""}.`;
  return setStatus(it.id, first.status === "done" ? "failed" : "blocked", first.status === "done" ? { error: msg, signature: first.signature ?? undefined } : { reason: msg });
}
