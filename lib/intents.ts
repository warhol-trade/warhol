import "server-only";
import { sql } from "./db";
import { id, sha256, token } from "./crypto";
import { getAccount, loadSecret, loadSigner, savedAddresses, spentToday, type Account } from "./users";
import { checkImage, launchCoin, LAUNCH_SOL_OVERHEAD, pumpCoinUrl, validateLaunch } from "./pump";
import { env } from "./env";
import { getBalances, sendInstructions, solscanTx, solTransferIx, usdcTransferIxs, SOL_FEE_RESERVE } from "./solana";
import { closePosition, depositCollateral, findMarket, openIsolated, phoenixAccount, registerTrader, withdrawCollateral, type PerpMarket } from "./phoenix";
import { prices, tokenPriceByContract } from "./coingecko";
import { executeSwap, quote as jupQuote, resolveToken, routeLabels, SOL_MINT, LSTS, type Quote } from "./jupiter";
import { evmDepositAddress } from "./relay";
import { findKaminoReserve, kaminoDeposit, kaminoPositions, kaminoWithdraw } from "./kamino";
import QRCode from "qrcode";
import { GAS, gasTank, noteSpend, recordTopUp, rentAllowance, takeTopUp, tankSecret, withGas } from "./gas";
import { settleGas } from "./gas-settle";
import { USDC_MINT, tokenBalance } from "./solana";

/** How long a prepared trade can be confirmed. The price guard runs again at confirm time. */
export const INTENT_TTL_SECONDS = 120;
/** Block when Phoenix's mark is this far from CoinGecko's spot. */
export const PRICE_GUARD_PCT = 1.5;
/** Phoenix needs a little SOL for fees and one-time account rent. */
export const MIN_SOL_FOR_TRADING = 0.02;

export type IntentKind = "perp_open" | "perp_close" | "withdraw" | "swap" | "launch" | "lend" | "lend_withdraw";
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
export type WithdrawParams = { asset: "USDC" | "SOL"; amount: number; addressId: string };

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

const APP_NAMES = { phoenix: "Phoenix perps", jupiter: "Jupiter swaps", staking: "Staking", pump: "pump.fun launches", kamino: "Kamino lending" } as const;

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
    solana: { address: acct.wallet, send, qrSvg: await qr(`solana:${acct.wallet}`) },
    anyChain: evm ? { address: evm.address, chains: evm.chains, accepts: evm.accepts, arrivesAs: evm.arrivesAs, qrSvg: await qr(evm.address) } : null,
  };
}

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
  const gas = Boolean(await gasTank().catch(() => null));
  const solFloor = gas ? 0.002 : SOL_KEEP + MIN_SOL_FOR_TRADING;
  const convertible = Math.max(0, bal.sol - solFloor) * solPrice * 0.98; // SOL Warhol can swap into USDC
  const available = bal.usdc + (px?.withdrawableUsd ?? 0) + convertible;
  checks.splice(1, 0,
    { name: "Market", ok: m.status === "active" && m.markPrice != null, detail: `${m.symbol} on Phoenix is ${m.status}` },
    { name: "Leverage", ok: p.leverage <= maxLev, detail: `${p.leverage}x of ${maxLev}x max (yours ${acct.limits.maxLeverage}x, Phoenix ${m.maxLeverage}x)` },
  );
  checks.push(guard);
  checks.push({ name: "Balance", ok: available >= p.marginUsd, funding: true, detail: `${fmtUsd(available)} available (USDC${convertible > 0 ? " + SOL" : ""}), ${fmtUsd(p.marginUsd)} needed` });
  checks.push(gas
    ? { name: "Fees", ok: true, detail: "Network fee paid by Warhol, taken back from your USDC (under $0.01)" }
    : { name: "Fees", ok: bal.sol >= MIN_SOL_FOR_TRADING, funding: true, detail: `${bal.sol.toFixed(4)} SOL for network fees (${MIN_SOL_FOR_TRADING} needed)` });
  const needUsd = Math.max(0, Math.ceil((p.marginUsd - available + 0.5) * 100) / 100);
  const needSol = gas ? 0 : Math.max(0, MIN_SOL_FOR_TRADING + 0.01 - bal.sol);

  const notional = p.marginUsd * p.leverage;
  const mark = m.markPrice ?? 0;
  const size = mark ? notional / mark : 0;
  // isolated liquidation estimate: price moves ~ (1/leverage - maintenance) against you
  const liq = mark ? (p.side === "long" ? mark * (1 - 1 / p.leverage + 0.005) : mark * (1 + 1 / p.leverage - 0.005)) : null;
  const quote = {
    venue: "Phoenix", market: m.symbol, name: m.name, side: p.side, marginUsd: p.marginUsd, leverage: p.leverage,
    notionalUsd: notional, size, markPrice: mark, estLiquidationPrice: liq, takeProfit: p.takeProfit ?? null,
    stopLoss: p.stopLoss ?? null, feeUsd: notional * (m.takerFeePct / 100), fundingAnnualPct: m.fundingAnnualPct,
    logo: m.logo, coinGeckoId: m.coinGeckoId, source: "Phoenix mark price, CoinGecko reference", asOf: new Date().toISOString(),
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
    { name: "Fees", ok: bal.sol >= 0.002, detail: `${bal.sol.toFixed(4)} SOL for network fees` },
  ];
  const quote = { venue: "Phoenix", market: sym, position: pos ?? null, markPrice: m?.markPrice ?? null, logo: m?.logo ?? null, asOf: new Date().toISOString() };
  // closing reduces risk, so it does not count against the spend limits
  return insert(acct, "perp_close", { symbol: sym }, quote, 0, checks, agent);
}

export async function prepareWithdraw(userId: string, p: WithdrawParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const book = await savedAddresses(userId);
  const dest = book.find((a) => a.id === p.addressId);
  const bal = await getBalances(acct.wallet);
  let usd = p.amount;
  if (p.asset === "SOL") {
    const px = await prices(["solana"]).catch(() => null);
    usd = p.amount * (px?.prices.solana?.usd ?? 0);
  }
  const checks = await baseChecks(acct, usd);
  checks.splice(1, 0, {
    name: "Saved address",
    ok: Boolean(dest),
    detail: dest ? `${dest.label} (${dest.address.slice(0, 4)}...${dest.address.slice(-4)}), saved by you on Warhol` : "Withdrawals only go to addresses you saved yourself on Warhol",
  });
  const gas = Boolean(await gasTank().catch(() => null));
  const have = p.asset === "USDC" ? bal.usdc : bal.sol - (gas ? 0 : SOL_FEE_RESERVE);
  checks.push({ name: "Balance", ok: have >= p.amount, detail: `${have.toFixed(p.asset === "SOL" ? 4 : 2)} ${p.asset} available` });
  const quote = { asset: p.asset, amount: p.amount, usd, to: dest ?? null, asOf: new Date().toISOString() };
  return insert(acct, "withdraw", p, quote, usd, checks, agent);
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
  proof: { token: string } | { signedInOnWarhol: true },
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

  // SOL this intent's transaction takes from the user's own wallet; the gas tank tops up any shortfall (within caps)
  const gq = (it.quote ?? {}) as Record<string, unknown>;
  const needSol = it.kind === "launch" ? Number(gq.devBuySol ?? 0) + GAS.launchRentSol
    : it.kind === "lend" ? (gq.mint === SOL_MINT ? Number(gq.amount ?? 0) : 0) + Number(gq.rentSol ?? GAS.kaminoFirstRentSol)
    : it.kind === "lend_withdraw" ? Number(gq.rentSol ?? GAS.kaminoRentSol) : 0;
  return withGas({ userId, wallet: acct.wallet, needSol }, async () => {
  const result = await execute();
  // pay the gas tank back from the user's USDC for whatever it fronted (fees, rent)
  await settleGas(userId, await loadSigner(userId));
  return result;
  async function execute(): Promise<IntentView> {
  try {
    const signer = await loadSigner(userId);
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
        if (bal.usdc < toDeposit) await convertSolToUsdc(signer, toDeposit - bal.usdc);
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
        const after = await phoenixAccount(acct.wallet);
        if (after.withdrawableUsd > 0.05) await withdrawCollateral(signer, Math.floor(after.withdrawableUsd * 100) / 100);
      } catch { /* shown in wallet as Phoenix collateral */ }
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "withdraw") {
      const p = it.params as unknown as WithdrawParams;
      const dest = (await savedAddresses(userId)).find((a) => a.id === p.addressId);
      if (!dest) throw new Error("Saved address was removed");
      await setStatus(intentId, "filling");
      const tank = await gasTank();
      const ixs = p.asset === "USDC" ? await usdcTransferIxs(signer, dest.address, p.amount, tank ?? signer) : [solTransferIx(signer, dest.address, p.amount)];
      const sig = await sendInstructions(signer, ixs, { computeUnits: 60_000 });
      return setStatus(intentId, "done", { signature: sig });
    }
    if (it.kind === "lend" || it.kind === "lend_withdraw") {
      const p = it.params as unknown as LendParams & { reserve: string };
      await setStatus(intentId, "filling");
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
        const tank = (await gasTank()) ? tankSecret() : null;
        const top = tank ? await takeTopUp() : null;
        const r = await launchCoin({
          secretKey: secret, name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), uri: `${env.publicUrl}/api/token-meta/${launchId}`, devBuySol: p.devBuySol,
          tank: tank ? { secretKey: tank, topUpLamports: top?.lamports ?? 0 } : null,
        });
        if (top) await recordTopUp(top, r.signature).catch(() => {});
        if (tank) await noteSpend(r.signature).catch(() => {});
        await sql()`update launches set mint = ${r.mint}, signature = ${r.signature} where id = ${launchId}`;
        await sql()`update intents set quote = quote || ${JSON.stringify({ mint: r.mint, coinUrl: pumpCoinUrl(r.mint) })}::jsonb where id = ${intentId}`;
        return setStatus(intentId, "done", { signature: r.signature });
      } finally {
        secret.fill(0);
      }
    }
    if (it.kind === "swap") {
      const q0 = it.quote as unknown as SwapQuote;
      await setStatus(intentId, "filling");
      const fresh = await jupQuote(q0.inMint, q0.outMint, BigInt(q0.raw.inAmount), q0.raw.slippageBps);
      if (Number(fresh.outAmount) < Number(q0.raw.outAmount) * 0.99) {
        return setStatus(intentId, "blocked", { reason: `Price moved more than 1% since the quote (${q0.outAmount.toPrecision(6)} ${q0.outSymbol} expected). Ask again.` });
      }
      const sig = await executeSwap(signer, fresh);
      return setStatus(intentId, "done", { signature: sig });
    }
    throw new Error("Unknown intent kind");
  } catch (e) {
    return setStatus(intentId, "failed", { error: (e as Error).message.slice(0, 500) });
  }
  }
  });
}

/** Swap just enough SOL into USDC (Jupiter, exact output), keeping SOL for fees. */
async function convertSolToUsdc(signer: Awaited<ReturnType<typeof loadSigner>>, usd: number) {
  const atoms = BigInt(Math.ceil(usd * 1.005 * 1e6));
  const r = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MINT}&amount=${atoms}&slippageBps=50&swapMode=ExactOut`, { cache: "no-store" });
  if (!r.ok) throw new Error("Could not convert SOL to USDC right now");
  await executeSwap(signer, (await r.json()) as Quote);
}

export type SwapQuote = {
  purpose: "swap" | "stake" | "unstake"; venue: "Jupiter"; route: string[];
  inMint: string; inSymbol: string; inName: string; inAmount: number; inIcon: string | null;
  outMint: string; outSymbol: string; outName: string; outAmount: number; minOut: number; outIcon: string | null;
  inUsd: number | null; outUsd: number | null; priceImpactPct: number; slippagePct: number;
  rate: string; stakeBy?: string; raw: { inAmount: string; outAmount: string; slippageBps: number };
  asOf: string; source: string;
};

/** Any token to any token on Solana through Jupiter (Raydium, Orca, Meteora, Pump...). Staking = swapping SOL into an LST. */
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
  const slippageBps = Math.min(300, Math.max(10, p.slippageBps ?? 50));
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
  checks.splice(1, 0, { name: "Token", ok: liquid, detail: tout.verified ? `${tout.symbol} is verified on Jupiter` : `${tout.symbol} is unverified with ${fmtUsd(tout.liquidityUsd ?? 0)} liquidity (min $50,000)` });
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
  const gas = Boolean(await gasTank().catch(() => null));
  const keep = gas ? 0 : SOL_KEEP;
  const have = tin.mint === SOL_MINT ? Math.max(0, bal.sol - keep) : await tokenBalance(acct.wallet, tin.mint);
  checks.push({ name: "Balance", ok: have >= inAmount, funding: tin.mint === SOL_MINT || tin.mint === USDC_MINT, detail: `${have.toPrecision(6)} ${tin.symbol} available, ${inAmount.toPrecision(6)} needed` });
  checks.push(gas
    ? { name: "Fees", ok: true, detail: "Network fee and any new token account paid by Warhol, taken back from your USDC" }
    : { name: "Fees", ok: bal.sol >= 0.005 || (tin.mint === SOL_MINT && bal.sol >= inAmount + 0.005), funding: true, detail: `${bal.sol.toFixed(4)} SOL for network fees` });

  const short = Math.max(0, inAmount - have);
  // paying with SOL: ask for SOL (it covers fees too); paying with USDC: ask for USDC plus a little SOL
  const needUsd = tin.mint === SOL_MINT ? 0 : short > 0 ? Math.ceil(short * (inPrice ?? 0) * 1.02 * 100) / 100 : 0;
  const needSol = tin.mint === SOL_MINT ? Math.max(0, inAmount + keep - bal.sol) : gas ? 0 : Math.max(0, 0.01 - bal.sol);
  const lst = Object.values(LSTS).find((l) => l.mint === tout.mint || l.mint === tin.mint);
  const quote: SwapQuote = {
    purpose: p.purpose ?? "swap", venue: "Jupiter", route: routeLabels(q),
    inMint: tin.mint, inSymbol: tin.symbol, inName: tin.name, inAmount, inIcon: tin.icon,
    outMint: tout.mint, outSymbol: tout.symbol, outName: tout.name, outAmount, minOut, outIcon: tout.icon,
    inUsd, outUsd, priceImpactPct: impact, slippagePct: slippageBps / 100,
    rate: `1 ${tin.symbol} = ${(outAmount / inAmount).toPrecision(6)} ${tout.symbol}`, stakeBy: lst?.by,
    raw: { inAmount: q.inAmount, outAmount: q.outAmount, slippageBps }, asOf: new Date().toISOString(),
    source: "Jupiter route, CoinGecko reference",
  };
  return insert(acct, "swap", { ...p, inMint: tin.mint, outMint: tout.mint }, quote, usd, checks, agent, () => fundingFor(acct, needUsd, needSol));
}

export type LaunchParams = {
  name: string; symbol: string; description?: string; imageUrl?: string; twitter?: string; telegram?: string; website?: string; devBuySol: number;
};

/** A new coin on pump.fun, with an optional first buy by the creator. */
export async function prepareLaunch(userId: string, p: LaunchParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const bad = validateLaunch(p.name, p.symbol);
  if (bad) throw new Error(bad);
  const image = p.imageUrl?.trim() || `${env.publicUrl}/icon.png`;
  const imgErr = p.imageUrl ? await checkImage(image) : null;
  const solPrice = await prices(["solana"]).then((x) => x.prices.solana?.usd ?? 0).catch(() => 0);
  const usd = p.devBuySol * solPrice;
  const checks = await baseChecks(acct, usd, "pump");
  checks.splice(1, 0, { name: "Coin", ok: !imgErr, detail: imgErr ?? `${p.name.trim()} ($${p.symbol.trim().toUpperCase()})${p.imageUrl ? "" : ", Warhol banana as the image"}` });
  const bal = await getBalances(acct.wallet);
  const gas = Boolean(await gasTank().catch(() => null));
  const covered = gas ? Math.min(GAS.launchRentSol, await rentAllowance(userId)) : 0;
  const creation = gas ? Math.max(0, GAS.launchRentSol - covered) : LAUNCH_SOL_OVERHEAD;
  const need = Math.round((p.devBuySol + creation) * 1e4) / 1e4;
  checks.push({
    name: "Balance", ok: bal.sol >= need, funding: true,
    detail: gas
      ? `${bal.sol.toFixed(4)} SOL available, ${need.toFixed(3)} needed (${p.devBuySol} dev buy${creation > 0 ? ` + ${creation.toFixed(3)} creation rent` : ""}). Warhol fronts the fee${covered > 0 ? " and creation rent" : ""}, taken back from your USDC`
      : `${bal.sol.toFixed(4)} SOL available, ${need.toFixed(3)} needed (${p.devBuySol} dev buy + ~${LAUNCH_SOL_OVERHEAD} for creation)`,
  });
  const quote = {
    venue: "pump.fun", name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), description: p.description?.trim() ?? "",
    image, devBuySol: p.devBuySol, devBuyUsd: usd, costSol: need, twitter: p.twitter ?? null, telegram: p.telegram ?? null, website: p.website ?? null,
    asOf: new Date().toISOString(), source: "pump.fun program (official SDK)",
  };
  const needSol = Math.max(0, need + (gas ? 0.001 : 0.005) - bal.sol);
  return insert(acct, "launch", { ...p, imageUrl: image }, quote, usd, checks, agent, () => fundingFor(acct, 0, needSol));
}

export type LendParams = { symbol: string; amount: number | "all"; withdraw?: boolean };

/** Supply a token on Kamino to earn its rate, or take it back. */
export async function prepareLend(userId: string, p: LendParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const r = await findKaminoReserve(p.symbol);
  if (!r) throw new Error(`Kamino's main market has no ${p.symbol} reserve. Call lending_rates to see what is offered.`);
  const tokenUsd = r.symbol.toUpperCase().includes("USD") ? 1 : await tokenPriceByContract(r.mint).catch(() => null) ?? 0;
  const positions = await kaminoPositions(acct.wallet).catch(() => []);
  const deposited = positions.find((x) => x.reserve === r.reserve)?.amount ?? 0;
  const amt = p.amount === "all" ? deposited : p.amount;
  const usd = amt * tokenUsd;
  const checks = await baseChecks(acct, p.withdraw ? 0 : usd, "kamino");
  const bal = await getBalances(acct.wallet);
  const gas = Boolean(await gasTank().catch(() => null));
  const rentSol = positions.length ? GAS.kaminoRentSol : GAS.kaminoFirstRentSol;
  const allow = gas ? await rentAllowance(userId) : 0;
  const keep = gas ? 0 : SOL_KEEP;
  const feeSol = gas ? Math.max(0, rentSol - allow) : 0.01;
  let needUsd = 0, needSol = Math.max(0, feeSol - bal.sol);
  if (p.withdraw) {
    checks.push({ name: "Supplied", ok: deposited > 0 && amt <= deposited + 1e-9, detail: `${deposited.toPrecision(6)} ${r.symbol} supplied on Kamino` });
  } else {
    const have = r.mint === SOL_MINT ? Math.max(0, bal.sol - keep) : await tokenBalance(acct.wallet, r.mint);
    checks.push({ name: "Balance", ok: have >= amt, funding: r.mint === SOL_MINT || r.mint === USDC_MINT, detail: `${have.toPrecision(6)} ${r.symbol} available, ${amt} needed` });
    if (r.mint === USDC_MINT) needUsd = Math.max(0, Math.ceil((amt - have) * 1.01 * 100) / 100);
    if (r.mint === SOL_MINT) needSol = Math.max(0, amt + keep + feeSol - bal.sol);
  }
  const solIn = !p.withdraw && r.mint === SOL_MINT ? amt : 0;
  checks.push(gas
    ? { name: "Fees", ok: bal.sol >= solIn + feeSol, funding: true, detail: feeSol > 0 ? `Warhol pays the fee; ${feeSol.toFixed(3)} SOL of Kamino account rent needed` : "Network fee and Kamino account rent fronted by Warhol, taken back from your USDC" }
    : { name: "Fees", ok: bal.sol >= 0.01, funding: true, detail: `${bal.sol.toFixed(4)} SOL for fees and Kamino account rent` });
  const quote = {
    venue: "Kamino", market: "Kamino Main", symbol: r.symbol, mint: r.mint, reserve: r.reserve, amount: amt, usd,
    supplyApyPct: r.supplyApyPct, deposited, rentSol, asOf: new Date().toISOString(), source: "Kamino API and SDK",
  };
  return insert(acct, p.withdraw ? "lend_withdraw" : "lend", { ...p, reserve: r.reserve }, quote, p.withdraw ? 0 : usd, checks, agent, () => fundingFor(acct, needUsd, needSol));
}

/** "I sent it": run the same request again. Still short = the same intent is refreshed in place; funded = it is replaced by a confirmable one. */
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
