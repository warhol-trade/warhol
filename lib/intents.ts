import type { KeyPairSigner } from "@solana/kit";
import { cancelOrder, createDcaOrder, createLimitOrder, MIN_ORDER_USD, openOrders, ORDERS_SOURCE } from "./orders";
import { predictionMarket, tradingActive, betPositions, placeBet, sellBet, MIN_BET_USD, PREDICT_SOURCE, marketImage } from "./predict";
import "server-only";
import { sql } from "./db";
import { id, sha256, token } from "./crypto";
import { getAccount, loadSecret, loadSigner, savedAddresses, spentToday, type Account } from "./users";
import { saveCoinImage } from "./images";
import { launchCoin, pumpCoinUrl, validateLaunch, findQuoteAsset } from "./pump";
import { env } from "./env";
import { addressKind, getBalances, isAddress, sendInstructions, solscanTx, solTransferIx, tokenTransferIxs, usdcTransferIxs, SOL_FEE_RESERVE } from "./solana";
import { closePosition, depositCollateral, findMarket, openIsolated, phoenixAccount, registerTrader, sweepIdle, withdrawCollateral, type PerpMarket } from "./phoenix";
import { prices, tokenPriceByContract } from "./coingecko";
import { executeSwap, holdings, quote as jupQuote, resolveToken, routeLabels, SOL_MINT, LSTS, tokensByMint, type Quote } from "./jupiter";
import { evmDepositAddress } from "./relay";
import { findKaminoReserve, kaminoDeposit, kaminoPositions, kaminoWithdraw } from "./kamino";
import QRCode from "qrcode";
import { GAS, USDT_MINT, gasTank, safeSol } from "./gas";
import { ensureSol, ensureUsdc, SOL_FLOOR, type Parent } from "./gas-swap";
import { USDC_MINT, tokenBalance } from "./solana";

/** How long a prepared trade can be confirmed. The price guard runs again at confirm time. */
export const INTENT_TTL_SECONDS = 120;
/** Block when Phoenix's mark is this far from CoinGecko's spot. */
export const PRICE_GUARD_PCT = 1.5;
/** Phoenix needs a little SOL for fees and one-time account rent. */
export const MIN_SOL_FOR_TRADING = 0.02;

export type IntentKind = "perp_open" | "perp_close" | "withdraw" | "swap" | "launch" | "lend" | "lend_withdraw" | "convert" | "bet" | "bet_sell" | "limit" | "dca" | "order_cancel" | "automate";
export type IntentStatus = "needs_confirmation" | "needs_funding" | "blocked" | "signed" | "filling" | "done" | "failed" | "rejected" | "expired";
/** Swaps: block when Jupiter's route moves the price more than this. */
export const MAX_PRICE_IMPACT_PCT = 3;
/** Swaps: block when the route's price is this far from CoinGecko's. */
export const SWAP_GUARD_PCT = 3;
/** Funding requests stay open this long while the user sends money. */
export const FUNDING_TTL_SECONDS = 30 * 60;
/** SOL left in the wallet for fees when Warhol converts SOL to USDC. */
export const SOL_KEEP = 0.015;

export type SwapParams = { from: string; to: string; amount: number; amountIn: "token" | "usd"; purpose?: "swap" | "stake" | "unstake"; slippageBps?: number };

export type PerpOpenParams = { symbol: string; side: "long" | "short"; marginUsd: number; leverage: number; takeProfit?: number | null; stopLoss?: number | null };
export type PerpCloseParams = { symbol: string };
/** Send out: to a saved address (addressId) or to any Solana address typed in chat (to). asset is USDC, SOL or any token the wallet holds. */
export type WithdrawParams = { asset: string; amount: number; addressId?: string; to?: string; mint?: string };

/** Funding checks: when only these fail, the user is asked to send money, not blocked. */
export type Check = { name: string; ok: boolean; detail: string; funding?: boolean };

export type IntentView = {
  id: string; kind: IntentKind; status: IntentStatus; reason: string | null; usd: number;
  params: Record<string, unknown>; quote: Record<string, unknown> | null; checks: Check[];
  signature: string | null; explorer: string | null; error: string | null; expiresAt: string; createdAt: string;
  agent: string | null;
};

function view(r: Record<string, unknown>): IntentView {
  const quote = (r.quote as Record<string, unknown> | null) ?? null;
  const status = r.status as IntentStatus;
  const expired = (status === "needs_confirmation" || status === "needs_funding") && new Date(r.expires_at as string).getTime() < Date.now();
  return {
    id: r.id as string, kind: r.kind as IntentKind, status: expired ? "expired" : status, reason: (r.reason as string) ?? null,
    usd: Number(r.usd), params: r.params as Record<string, unknown>, quote, checks: ((quote?.checks as Check[]) ?? []),
    signature: (r.signature as string) ?? null, explorer: r.signature ? solscanTx(r.signature as string) : null,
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
  if (!it || it.kind !== "withdraw" || it.status !== "done" || !to || !isAddress(to)) throw new Error("Only the address of a finished send can be saved.");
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
  const rows = await sql()`select * from intents where user_id = ${userId} and coalesce(reason, '') not like 'Replaced by%' order by created_at desc limit ${limit}`;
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
async function baseChecks(acct: Account, usd: number, app?: keyof typeof APP_NAMES): Promise<Check[]> {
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
  const failed = checks.filter((c) => !c.ok);
  const onlyFunding = failed.length > 0 && failed.every((c) => c.funding);
  const status: IntentStatus = failed.length === 0 ? "needs_confirmation" : onlyFunding && funding ? "needs_funding" : "blocked";
  const fund = status === "needs_funding" ? await funding!() : null;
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
async function gasCheck(acct: Account, bal: { sol: number; usdc: number }, rawNeedSol: number, spendStableUsd: number): Promise<{ check: Check; needUsd: number; needSol: number }> {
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
  if (it.kind === "lend") return `Lend ${q.symbol} on Kamino`;
  if (it.kind === "lend_withdraw") return `Withdraw ${q.symbol} from Kamino`;
  if (it.kind === "launch") return `Launch $${q.symbol}`;
  if (it.kind === "bet") return `Bet ${String(q.side).toUpperCase()} on ${q.title || q.eventTitle || "a market"}`;
  if (it.kind === "bet_sell") return `Sell ${String(q.side).toUpperCase()} on ${q.title || q.eventTitle || "a market"}`;
  if (it.kind === "limit") return `${q.side === "buy" ? "Buy" : "Sell"} ${q.symbol} at $${q.priceUsd}`;
  if (it.kind === "dca") return `DCA into ${q.symbol}`;
  if (it.kind === "order_cancel") return `Cancel order`;
  if (it.kind === "automate") return `Automate: ${q.label}`;
  return `Send ${q.asset ?? ""}`;
}

export async function preparePerpOpen(userId: string, p: PerpOpenParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const m = await findMarket(p.symbol);
  if (!m) throw new Error(`Phoenix has no ${p.symbol} perp. Call perp_markets to see what is listed.`);
  const [checks, guard, bal, px] = await Promise.all([
    baseChecks(acct, p.marginUsd, "phoenix"),
    priceGuard(m),
    getBalances(acct.wallet),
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
  const acct = (await getAccount(userId))!;
  const px = await phoenixAccount(acct.wallet);
  const m = await findMarket(p.symbol);
  const sym = m?.symbol ?? p.symbol.toUpperCase();
  const pos = px.positions.find((x) => x.symbol === sym);
  const bal = await getBalances(acct.wallet);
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
  const bal = await getBalances(acct.wallet);
  const have = sym === "USDC" ? bal.usdc : sym === "SOL" ? bal.sol - SOL_FEE_RESERVE : await tokenBalance(acct.wallet, mint!);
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
export async function confirmIntent(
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
    const signer = await loadSigner(userId);
    // no SOL for fees? turn just enough USDC/USDT into SOL first (Warhol's gas tank pays for that one swap)
    const gasNeedSol = Number(((it.quote ?? {}) as Record<string, unknown>).gasNeedSol ?? 0);
    const parent: Parent = { id: it.id, title: intentTitle(it) };
    if (gasNeedSol > 0) await ensureSol(userId, signer, gasNeedSol, parent);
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
        const bal = await getBalances(acct.wallet);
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
    if (it.kind === "lend" || it.kind === "lend_withdraw") {
      const p = it.params as unknown as LendParams & { reserve: string };
      await setStatus(intentId, "filling");
      if (it.kind === "lend" && (it.quote as { mint?: string } | null)?.mint === USDC_MINT) await ensureUsdc(userId, signer, Number(p.amount), parent);
      const sig = it.kind === "lend" ? await kaminoDeposit(signer, p.reserve, Number(p.amount)) : await kaminoWithdraw(signer, p.reserve, p.amount === "all" ? "all" : Number(p.amount));
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "launch") {
      const p = it.params as unknown as LaunchParams;
      await setStatus(intentId, "filling");
      const launchId = id("lch");
      await sql()`insert into launches (id, user_id, name, symbol, description, image, twitter, telegram, website)
        values (${launchId}, ${userId}, ${p.name.trim()}, ${p.symbol.trim().toUpperCase()}, ${p.description ?? null}, ${p.imageUrl ?? `${env.publicUrl}/icon.png`},
          ${p.twitter ?? null}, ${p.telegram ?? null}, ${p.website ?? null})`;
      const secret = await loadSecret(userId);
      try {
        const pair = p.pairedWith ? await findQuoteAsset(p.pairedWith) : null;
        const r = await launchCoin({ secretKey: secret, name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), uri: `${env.publicUrl}/api/token-meta/${launchId}`, devBuySol: pair ? 0 : p.devBuySol, quote: pair });
        await sql()`update launches set mint = ${r.mint}, signature = ${r.signature} where id = ${launchId}`;
        await sql()`update intents set quote = quote || ${JSON.stringify({ mint: r.mint, coinUrl: pumpCoinUrl(r.mint) })}::jsonb where id = ${intentId}`;
        return setStatus(intentId, "done", { signature: r.signature });
      } finally {
        secret.fill(0);
      }
    }
    if (it.kind === "bet") {
      const p = it.params as unknown as BetParams;
      const m = await predictionMarket(p.marketId);
      const q0 = it.quote as { price?: number | null };
      const now = p.side === "yes" ? m.yesPrice : m.noPrice;
      if (m.status !== "open" || now == null) return setStatus(intentId, "blocked", { reason: `This market is ${m.status} now.` });
      if (q0.price != null && now > q0.price * 1.03 + 0.005) return setStatus(intentId, "blocked", { reason: `The ${p.side.toUpperCase()} price moved from ${(q0.price * 100).toFixed(1)}¢ to ${(now * 100).toFixed(1)}¢ since the card was made. Ask again.` });
      await setStatus(intentId, "filling");
      await ensureUsdc(userId, signer, p.usd, parent);
      const r = await placeBet(signer, p);
      await sql()`update intents set quote = quote || ${JSON.stringify({ orderPubkey: r.orderPubkey, positionPubkey: r.positionPubkey })}::jsonb where id = ${intentId}`;
      return setStatus(intentId, "done", { signature: r.signature });
    }
    if (it.kind === "bet_sell") {
      const p = it.params as unknown as { positionPubkey: string };
      await setStatus(intentId, "filling");
      const before = await tokenBalance(signer.address, JUPUSD_MINT).catch(() => 0);
      const r = await sellBet(signer, p.positionPubkey);
      // Jupiter pays sales out in JupUSD; turn it back into USDC so the wallet keeps one cash balance
      await jupusdToUsdc(signer, before).catch(() => null);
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
const JUPUSD_MINT = "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD";
/** Wait for a prediction sale to fill (up to ~40 s), then swap the JupUSD it paid into USDC. */
async function jupusdToUsdc(signer: KeyPairSigner, before: number) {
  let bal = before;
  for (let i = 0; i < 20 && bal <= before + 0.01; i++) { await new Promise((r) => setTimeout(r, 2000)); bal = await tokenBalance(signer.address, JUPUSD_MINT).catch(() => bal); }
  if (bal < 0.05) return null;
  const q = await jupQuote(JUPUSD_MINT, USDC_MINT, BigInt(Math.floor(bal * 1e6)), 30);
  return executeSwap(signer, q);
}

export async function prepareStake(userId: string, solAmount: number, lst: string, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const bal = await getBalances(acct.wallet);
  if (Math.max(0, bal.sol - SOL_KEEP) < solAmount) {
    const solPx = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
    const usdc = solPx ? await tokenBalance(acct.wallet, USDC_MINT) : 0;
    const usd = Math.ceil(solAmount * solPx * 100) / 100;
    if (solPx && usdc >= usd) return prepareSwap(userId, { from: "USDC", to: lst, amount: usd, amountIn: "usd", purpose: "stake" }, agent);
  }
  return prepareSwap(userId, { from: "SOL", to: lst, amount: solAmount, amountIn: "token", purpose: "stake" }, agent);
}

export async function prepareSwap(userId: string, p: SwapParams, agent: string | null) {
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

  const bal = await getBalances(acct.wallet);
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
  const pair = p.pairedWith?.trim() ? await findQuoteAsset(p.pairedWith) : null;
  if (p.pairedWith?.trim() && !["sol", "wsol"].includes(p.pairedWith.trim().toLowerCase()) && !pair) throw new Error(`pump.fun can't pair a coin with ${p.pairedWith}. Try a stock like NVDA, TSLA, SPY, AAPL, or USDC.`);
  if (pair && p.devBuySol > 0) throw new Error(`A coin paired with ${pair.symbol} launches without a dev buy. Launch it, then buy it with a swap.`);
  const solPrice = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
  const usd = p.devBuySol * solPrice;
  const checks = await baseChecks(acct, usd, "pump");
  if (pair) checks.splice(1, 0, { name: "Pair", ok: true, detail: `Priced in ${pair.symbol} (${pair.name}) instead of SOL` });
  const custom = !imgErr && !!(p.imageSvg || p.imageUrl?.trim());
  checks.splice(1, 0, { name: "Coin", ok: true, detail: `${p.name.trim()} ($${p.symbol.trim().toUpperCase()})${custom ? ", image saved by Warhol" : imgErr ? `, Warhol banana for now (${imgErr})` : ", Warhol banana as the image"}` });
  const bal = await getBalances(acct.wallet);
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

export type LendParams = { symbol: string; amount: number | "all"; withdraw?: boolean };

/** Supply a token on Kamino to earn its rate, or take it back. */
export async function prepareLend(userId: string, p: LendParams, agent: string | null) {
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
  const bal = await getBalances(acct.wallet);
  let needUsd = 0, needSol = 0;
  let lendConvert: string | null = null;
  if (p.withdraw) {
    checks.push({ name: "Supplied", ok: deposited > 0 && amt <= deposited + 1e-9, detail: `${deposited.toPrecision(6)} ${r.symbol} supplied on Kamino` });
  } else {
    const haveRaw = r.mint === SOL_MINT ? Math.max(0, bal.sol - SOL_KEEP) : await tokenBalance(acct.wallet, r.mint);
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

/** Buy YES or NO on a prediction market (Jupiter Prediction: Polymarket and Kalshi markets) with USDC. */
export async function prepareBet(userId: string, p: BetParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const [m, open, bal] = await Promise.all([predictionMarket(p.marketId), tradingActive(), getBalances(acct.wallet)]);
  const price = p.side === "yes" ? m.yesPrice : m.noPrice;
  const checks = await baseChecks(acct, p.usd, "predict");
  checks.splice(1, 0,
    { name: "Market", ok: m.status === "open" && open && price != null, detail: m.status !== "open" ? `This market is ${m.status}` : !open ? "Prediction trading is paused right now" : `${m.title || m.eventTitle || p.marketId} is open` },
    { name: "Minimum", ok: p.usd >= MIN_BET_USD, detail: `${fmtUsd(p.usd)} of the ${fmtUsd(MIN_BET_USD)} minimum` },
  );
  checks.push({ name: "Balance", ok: bal.usdc >= p.usd, funding: true, detail: `${fmtUsd(bal.usdc)} USDC available, ${fmtUsd(p.usd)} needed` });
  const g = await gasCheck(acct, bal, GAS.feeSol * 2 + GAS.ataRentSol, p.usd);
  checks.push(g.check);
  const needUsd = Math.max(g.needUsd, Math.ceil((p.usd - bal.usdc + 0.05) * 100) / 100, 0);
  const contracts = price ? p.usd / price : null;
  const quote = {
    venue: "Jupiter Prediction", provider: m.provider, marketId: m.marketId, title: m.title, eventTitle: m.eventTitle, side: p.side, image: marketImage(m.image, m.eventTitle, m.title),
    price, impliedPct: price != null ? price * 100 : null, contracts, payoutIfWinUsd: contracts, profitIfWinUsd: contracts != null ? contracts - p.usd : null,
    closeTime: m.closeTime, rules: m.rules?.slice(0, 400) ?? null, gasNeedSol: GAS.feeSol * 2 + GAS.ataRentSol,
    gasNote: g.check.detail, source: PREDICT_SOURCE, asOf: new Date().toISOString(),
  };
  return insert(acct, "bet", p, quote, p.usd, checks, agent, () => fundingFor(acct, needUsd, g.needSol));
}

/** Sell every contract of one prediction position back to the market. */
export async function prepareBetSell(userId: string, p: { marketId?: string; positionPubkey?: string }, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const all = await betPositions(acct.wallet);
  const pos = all.find((x) => x.pubkey === p.positionPubkey) ?? all.find((x) => x.marketId === p.marketId && !x.claimed);
  if (!pos) throw new Error("No open prediction position matches. Call positions to see them.");
  const m = await predictionMarket(pos.marketId).catch(() => null);
  const sellPrice = pos.side === "yes" ? m?.yesSell : m?.noSell;
  const value = sellPrice != null ? sellPrice * pos.contracts : pos.valueUsd;
  const checks: Check[] = [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    { name: "Market", ok: !m || m.status === "open", detail: m && m.status !== "open" ? `Market is ${m.status}${pos.claimable ? "; the position can be claimed instead" : ""}` : "Open for selling" },
  ];
  const bal = await getBalances(acct.wallet);
  const g = await gasCheck(acct, bal, GAS.feeSol * 2, 0);
  checks.push(g.check);
  const quote = {
    venue: "Jupiter Prediction", marketId: pos.marketId, positionPubkey: pos.pubkey, title: pos.title ?? m?.title, eventTitle: pos.eventTitle ?? m?.eventTitle ?? null,
    side: pos.side, contracts: pos.contracts, sellPrice, valueUsd: value, costUsd: pos.costUsd, pnlUsd: value != null && pos.costUsd != null ? value - pos.costUsd : pos.pnlUsd,
    gasNeedSol: GAS.feeSol * 2, source: PREDICT_SOURCE, asOf: new Date().toISOString(),
  };
  return insert(acct, "bet_sell", { positionPubkey: pos.pubkey, marketId: pos.marketId }, quote, 0, checks, agent, () => fundingFor(acct, g.needUsd, g.needSol));
}

export async function recheckIntent(userId: string, intentId: string) {
  const it = await getIntent(userId, intentId);
  if (!it) throw new Error("Unknown intent");
  if (it.status !== "needs_funding" && it.status !== "blocked" && it.status !== "expired") return { intent: it, confirmToken: null };
  const agent = it.agent;
  const next =
    it.kind === "perp_open" ? await preparePerpOpen(userId, it.params as unknown as PerpOpenParams, agent)
    : it.kind === "swap" ? await prepareSwap(userId, it.params as unknown as SwapParams, agent)
    : it.kind === "launch" ? await prepareLaunch(userId, it.params as unknown as LaunchParams, agent)
    : it.kind === "lend" || it.kind === "lend_withdraw" ? await prepareLend(userId, it.params as unknown as LendParams, agent)
    : it.kind === "perp_close" ? await preparePerpClose(userId, it.params as unknown as PerpCloseParams, agent)
    : it.kind === "bet" ? await prepareBet(userId, it.params as unknown as BetParams, agent)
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
  const bal = await getBalances(acct.wallet);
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
  const bal = await getBalances(acct.wallet);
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
  const signer = await loadSigner(userId);
  const all = await openOrders(signer);
  const o = all.find((x) => x.id === orderId);
  if (!o) throw new Error("No open order with that id. Call orders to list them.");
  const toks = await tokensByMint([o.inputMint, o.outputMint]).catch(() => ({} as Record<string, { symbol: string }>));
  const bal = await getBalances(acct.wallet);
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
  const signer = await loadSigner(userId);
  const all = await openOrders(signer);
  const toks = await tokensByMint([...new Set(all.flatMap((o) => [o.inputMint, o.outputMint]))]).catch(() => ({} as Record<string, { symbol: string; decimals: number; icon: string | null }>));
  return all.map((o) => {
    const ti = toks[o.inputMint];
    const amt = (a: string | null) => (a && ti ? Number(a) / 10 ** ti.decimals : null);
    return { ...o, inSymbol: ti?.symbol ?? "?", outSymbol: toks[o.outputMint]?.symbol ?? "?", outIcon: toks[o.outputMint]?.icon ?? null, inAmount: amt(o.inputAtoms), remaining: amt(o.remainingAtoms) };
  });
}
