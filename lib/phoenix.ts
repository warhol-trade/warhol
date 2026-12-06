import "server-only";
import { createPhoenixClient } from "@ellipsis-labs/rise";
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  partiallySignTransactionMessageWithSigners,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import { env } from "./env";
import { rpcUrlFor } from "./rpc";
import { rpc, sendInstructions, waitForSignature, USDC_DECIMALS } from "./solana";

type Client = ReturnType<typeof createPhoenixClient>;
let _client: Client | null = null;
export const phoenix = (): Client =>
  (_client ??= createPhoenixClient({ apiUrl: "https://perp-api.phoenix.trade", rpcUrl: rpcUrlFor(1), ws: false } as Parameters<typeof createPhoenixClient>[0]));

export const PHOENIX_SOURCE = "Phoenix (perp-api.phoenix.trade)";

export type PerpMarket = {
  symbol: string; name: string; assetClass: string | null; coinGeckoId: string | null; markPrice: number | null;
  oraclePrice: number | null; change24hPct: number | null; volume24hUsd: number | null; openInterestUsd: number | null;
  funding8hPct: number | null; fundingAnnualPct: number | null; maxLeverage: number; takerFeePct: number;
  isolatedOnly: boolean; status: string; logo: string | null; url: string;
};

let marketsCache: { at: number; v: PerpMarket[] } | null = null;

export async function perpMarkets(): Promise<{ markets: PerpMarket[]; source: string; asOf: string }> {
  if (marketsCache && Date.now() - marketsCache.at < 15_000) return { markets: marketsCache.v, source: PHOENIX_SOURCE, asOf: new Date(marketsCache.at).toISOString() };
  const c = phoenix();
  const [cfg, stats] = await Promise.all([c.api.exchange().getMarkets(), c.api.markets().getLatestMarketsStats()]);
  type S = { symbol: string; mark_price: number; oracle_price: number; prev_day_mark_price: number; open_interest: number;
    day_volume_usd: number; eight_hour_funding_rate: number; annualized_funding_rate: number };
  const bySym = new Map<string, S>(((stats as unknown as { markets: S[] }).markets ?? []).map((s) => [s.symbol, s]));
  const v: PerpMarket[] = cfg.map((m) => {
    const s = bySym.get(m.symbol);
    const md = (m as unknown as { metadata?: { name?: string; assetClass?: string; coinGeckoId?: string; logoUri?: string } }).metadata;
    const mark = s?.mark_price ?? null;
    return {
      symbol: m.symbol, name: md?.name ?? m.symbol, assetClass: md?.assetClass ?? (m.symbol === "SOL" ? "crypto" : null),
      coinGeckoId: md?.coinGeckoId ?? (m.symbol === "SOL" ? "solana" : null), markPrice: mark, oraclePrice: s?.oracle_price ?? null,
      change24hPct: s && s.prev_day_mark_price ? ((s.mark_price - s.prev_day_mark_price) / s.prev_day_mark_price) * 100 : null,
      volume24hUsd: s?.day_volume_usd ?? null, openInterestUsd: s && mark ? s.open_interest * mark : null,
      funding8hPct: s ? s.eight_hour_funding_rate : null, fundingAnnualPct: s ? s.annualized_funding_rate : null,
      maxLeverage: Math.max(...m.leverageTiers.map((t) => t.maxLeverage)), takerFeePct: m.takerFee * 100,
      isolatedOnly: Boolean((m as unknown as { isolatedOnly?: boolean }).isolatedOnly), status: m.marketStatus,
      logo: md?.logoUri ?? null, url: "https://www.phoenix.trade",
    };
  });
  marketsCache = { at: Date.now(), v };
  return { markets: v, source: PHOENIX_SOURCE, asOf: new Date().toISOString() };
}

export async function findMarket(input: string): Promise<PerpMarket | null> {
  const q = input.toUpperCase().replace(/-PERP$|\/USDC?$|-USD$/i, "").trim();
  const { markets } = await perpMarkets();
  return (
    markets.find((m) => m.symbol.toUpperCase() === q) ??
    markets.find((m) => m.symbol.toUpperCase() === `K${q}`) ?? // kBONK, kPEPE, kSHIB
    markets.find((m) => m.name.toUpperCase() === q) ??
    null
  );
}

/** Phoenix returns amounts either as decimal strings or as { value, decimals } objects. */
function amt(x: unknown): number {
  if (x == null) return 0;
  if (typeof x === "number") return x;
  if (typeof x === "string") return Number(x);
  const o = x as Record<string, unknown>;
  for (const k of ["ui", "uiAmount", "usd", "float"]) if (o[k] != null) return Number(o[k]);
  if (o.value != null && o.decimals != null) return Number(o.value) / 10 ** Number(o.decimals);
  if (o.value != null) return Number(o.value);
  return 0;
}

export type PerpPosition = {
  /** size is in the base asset (e.g. 0.04 SOL), never Phoenix lots */
  symbol: string; side: "long" | "short"; size: number; entryPrice: number | null; markPrice: number | null;
  notionalUsd: number | null; unrealizedPnlUsd: number | null; pnlPct: number | null; liquidationPrice: number | null;
  marginUsd: number | null; leverage: number | null; fundingOwedUsd: number | null; hasTpSl: boolean; subaccount: number; logo: string | null;
};

export type PhoenixAccount = {
  registered: boolean; collateralUsd: number; withdrawableUsd: number; portfolioValueUsd: number; positions: PerpPosition[];
  /** isolated subaccounts with no open position but collateral left: margin to bring back to the main account */
  idle: { subaccount: number; usd: number }[];
  source: string; asOf: string;
};

export async function phoenixAccount(authority: string): Promise<PhoenixAccount> {
  const snap = await phoenix().api.traders().getTraderStateSnapshot(authority);
  const subs = snap.snapshot.subaccounts ?? [];
  const { markets } = await perpMarkets();
  const mark = new Map(markets.map((m) => [m.symbol, m.markPrice]));
  let collateral = 0, withdrawable = 0, portfolio = 0;
  const positions: PerpPosition[] = [];
  const idle: { subaccount: number; usd: number }[] = [];
  for (const s of subs) {
    const margin = s.margin;
    collateral += margin ? amt(margin.effectiveCollateral) : amt(s.collateral);
    // only the main (cross) account is free money; an isolated subaccount's collateral is that position's margin
    if (s.subaccountIndex === 0) withdrawable += margin ? amt(margin.withdrawableQuoteCollateral) : 0;
    portfolio += margin ? amt(margin.portfolioValue) : amt(s.collateral);
    const isolated = s.subaccountIndex > 0; // Warhol opens every trade in its own isolated subaccount
    const openHere = s.positions.some((p) => Number(p.basePositionLots ?? 0) !== 0);
    const subUsd = margin ? amt(margin.effectiveCollateral) : amt(s.collateral);
    if (isolated && !openHere && subUsd > 0.000001) idle.push({ subaccount: s.subaccountIndex, usd: subUsd });
    for (const p of s.positions) {
      const lots = Number(p.basePositionLots ?? 0);
      if (!lots) continue;
      const pm = margin?.positions?.[p.symbol];
      const m = mark.get(p.symbol) ?? null;
      const entry = p.entryPriceUsd != null ? Number(p.entryPriceUsd) : null;
      const sign = lots > 0 ? 1 : -1;
      // base size from the quote side: |virtual quote| (USDC, 6 dp) / entry price; Phoenix lots are not units
      const quoteUsd = Math.abs(Number(p.virtualQuotePositionLots ?? 0)) / 1e6;
      const size = entry && quoteUsd ? Number((quoteUsd / entry).toPrecision(8)) : Math.abs(lots);
      const notional = pm ? amt(pm.positionValue) : m != null ? size * m : null;
      const pnl = m != null && entry != null ? (m - entry) * size * sign : null;
      const marginUsd = isolated && margin ? amt(margin.effectiveCollateral) : null;
      const info = markets.find((x) => x.symbol === p.symbol);
      positions.push({
        symbol: p.symbol, side: sign > 0 ? "long" : "short", size, entryPrice: entry, markPrice: m, notionalUsd: notional,
        unrealizedPnlUsd: pnl, pnlPct: pnl != null && marginUsd ? (pnl / marginUsd) * 100 : null,
        liquidationPrice: pm ? amt(pm.liquidationPrice) || null : null, marginUsd,
        leverage: notional && marginUsd ? notional / marginUsd : null,
        fundingOwedUsd: margin ? amt(margin.unsettledFundingOwed) : null,
        hasTpSl: Boolean(p.takeProfitTriggers?.length || p.stopLossTriggers?.length || p.conditionalTakeProfitTriggers?.length || p.conditionalStopLossTriggers?.length),
        subaccount: s.subaccountIndex, logo: info?.logo ?? null,
      });
    }
  }
  return {
    registered: subs.length > 0,
    collateralUsd: collateral, withdrawableUsd: withdrawable, portfolioValueUsd: portfolio, positions, idle,
    source: PHOENIX_SOURCE, asOf: new Date().toISOString(),
  };
}

/** Phoenix's HTTP builders return web3.js-style instructions; turn them into kit instructions. */
type Web3Ix = { programId: string; keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: number[] | string };
function fromWeb3(ix: Web3Ix): Instruction {
  const role = (k: { isSigner: boolean; isWritable: boolean }) =>
    k.isSigner ? (k.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : k.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY;
  return {
    programAddress: address(ix.programId),
    accounts: ix.keys.map((k) => ({ address: address(k.pubkey), role: role(k) })),
    data: typeof ix.data === "string" ? new Uint8Array(Buffer.from(ix.data, "base64")) : new Uint8Array(ix.data),
  };
}

/** One-time Phoenix sign-up for a Warhol wallet, without a referral code. Phoenix co-signs and sends it. */
export async function registerTrader(signer: KeyPairSigner): Promise<string | null> {
  const c = phoenix();
  const built = await c.api.exchange().buildRegisterIxs({ traderAuthority: signer.address, txFeePayer: signer.address });
  if (!built.includeRegisterTrader || built.instructions.length === 0) return null; // already a Phoenix trader
  const { value: blockhash } = await rpc().getLatestBlockhash({ commitment: "confirmed" }).send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(built.instructions.map((i) => fromWeb3(i as unknown as Web3Ix)), m),
  );
  const partial = await partiallySignTransactionMessageWithSigners(msg);
  const sent = await c.api.exchange().sendRegisterIxs({
    transaction: getBase64EncodedWireTransaction(partial),
    traderAuthority: signer.address,
    txFeePayer: signer.address,
  });
  return waitForSignature(sent.signature);
}

const usdcAtoms = (usd: number) => BigInt(Math.floor(usd * 10 ** USDC_DECIMALS));

/** Move USDC from the wallet into Phoenix cross-margin collateral. */
export async function depositCollateral(signer: KeyPairSigner, usd: number): Promise<string> {
  const r = await phoenix().ixs.buildDepositIxs({ authority: signer.address as never, amount: usdcAtoms(usd) });
  return sendInstructions(signer, r.instructions as unknown as Instruction[]);
}

export async function withdrawCollateral(signer: KeyPairSigner, usd: number): Promise<string> {
  const r = await phoenix().ixs.buildWithdrawIxs({ authority: signer.address as never, amount: usdcAtoms(usd) });
  return sendInstructions(signer, r.instructions as unknown as Instruction[]);
}

export type OpenOrder = {
  symbol: string; side: "long" | "short"; marginUsd: number; leverage: number; markPrice: number;
  takeProfit?: number | null; stopLoss?: number | null;
};

/** Take-profit / stop-loss fill at most this far past their trigger price. */
const TRIGGER_SLIPPAGE = 0.01;

/** Isolated market order: Phoenix builds the instructions, we sign and send them. */
export async function openIsolated(signer: KeyPairSigner, o: OpenOrder): Promise<string> {
  const quantity = (o.marginUsd * o.leverage) / o.markPrice;
  const closeSide = o.side === "long" ? "sell" : "buy";
  const triggers: Record<string, unknown> = {};
  if (o.takeProfit || o.stopLoss) {
    const hi = o.side === "long" ? o.takeProfit : o.stopLoss;
    const lo = o.side === "long" ? o.stopLoss : o.takeProfit;
    // Phoenix needs a worst fill price on each trigger: 1% past the trigger, in the closing direction
    const exec = (t: number) => Number((closeSide === "sell" ? t * (1 - TRIGGER_SLIPPAGE) : t * (1 + TRIGGER_SLIPPAGE)).toPrecision(6));
    if (hi) triggers.greaterTrigger = { side: closeSide, triggerPrice: hi, executionPrice: exec(hi) };
    if (lo) triggers.lessTrigger = { side: closeSide, triggerPrice: lo, executionPrice: exec(lo) };
    triggers.sizePercent = 100;
  }
  const ixs = await phoenix().api.orders().placeIsolatedMarketOrder({
    authority: signer.address,
    symbol: o.symbol,
    side: o.side === "long" ? "buy" : "sell",
    quantity: Number(quantity.toPrecision(6)),
    transferAmount: Number(usdcAtoms(o.marginUsd)),
    targetLeverage: o.leverage,
    ...triggers,
  });
  return sendInstructions(signer, ixs as unknown as Instruction[], { computeUnits: 1_000_000 });
}

/** Bring margin left in closed isolated positions back to the main Phoenix account. */
export async function sweepIdle(signer: KeyPairSigner, idle: { subaccount: number }[]): Promise<void> {
  for (const i of idle) {
    const r = (await phoenix().ixs.buildTransferCollateralChildToParent({ authority: signer.address as never, traderPdaIndex: 0, childSubaccountIndex: i.subaccount })) as unknown;
    const ixs = (Array.isArray(r) ? r : (r as { instructions?: unknown[] }).instructions ?? [r]) as unknown as Instruction[];
    await sendInstructions(signer, ixs, { computeUnits: 400_000 });
  }
}

/** Reduce-only market order for the whole position. */
export async function closePosition(signer: KeyPairSigner, p: PerpPosition): Promise<string> {
  const ixs = await phoenix().api.orders().placeIsolatedMarketOrder({
    authority: signer.address,
    symbol: p.symbol,
    side: p.side === "long" ? "sell" : "buy",
    quantity: p.size,
    isReduceOnly: true,
  });
  return sendInstructions(signer, ixs as unknown as Instruction[], { computeUnits: 1_000_000 });
}
