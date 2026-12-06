import "server-only";
import type { Instruction, KeyPairSigner } from "@solana/kit";
import { rpc, sendInstructions } from "./solana";

/**
 * Kamino lending (main market): supply a token to earn its supply APY, withdraw any time.
 * Rates come from Kamino's public API; transactions are built with Kamino's official SDK.
 */
export const KAMINO_MAIN = "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF";
export const KAMINO_SOURCE = "Kamino (api.kamino.finance)";

export type KaminoReserveRate = {
  symbol: string; mint: string; reserve: string; supplyApyPct: number; borrowApyPct: number; totalSupplyUsd: number; maxLtv: number;
};

let rateCache: { at: number; v: KaminoReserveRate[] } | null = null;

export async function kaminoRates(): Promise<KaminoReserveRate[]> {
  if (rateCache && Date.now() - rateCache.at < 120_000) return rateCache.v;
  const r = await fetch(`https://api.kamino.finance/kamino-market/${KAMINO_MAIN}/reserves/metrics?env=mainnet-beta`, { cache: "no-store" });
  if (!r.ok) throw new Error(`Kamino ${r.status}`);
  const d = (await r.json()) as { reserve: string; liquidityToken: string; liquidityTokenMint: string; supplyApy: string; borrowApy: string; totalSupplyUsd: string; maxLtv: string }[];
  // one reserve per token: the deepest
  const best = new Map<string, KaminoReserveRate>();
  for (const x of d) {
    const v = { symbol: x.liquidityToken, mint: x.liquidityTokenMint, reserve: x.reserve, supplyApyPct: Number(x.supplyApy) * 100, borrowApyPct: Number(x.borrowApy) * 100, totalSupplyUsd: Number(x.totalSupplyUsd), maxLtv: Number(x.maxLtv) };
    const cur = best.get(v.symbol.toUpperCase());
    if (!cur || v.totalSupplyUsd > cur.totalSupplyUsd) best.set(v.symbol.toUpperCase(), v);
  }
  const v = [...best.values()].filter((x) => x.totalSupplyUsd > 10_000).sort((a, b) => b.totalSupplyUsd - a.totalSupplyUsd);
  rateCache = { at: Date.now(), v };
  return v;
}

export async function findKaminoReserve(symbol: string): Promise<KaminoReserveRate | null> {
  const s = symbol.trim().toUpperCase();
  return (await kaminoRates()).find((r) => r.symbol.toUpperCase() === s) ?? null;
}

type Klend = typeof import("@kamino-finance/klend-sdk");
let sdk: Klend | null = null;
const klend = async () => (sdk ??= await import("@kamino-finance/klend-sdk"));

let marketCache: { at: number; v: unknown } | null = null;
type Market = NonNullable<Awaited<ReturnType<Klend["KaminoMarket"]["load"]>>>;
async function market(): Promise<Market> {
  const k = await klend();
  if (marketCache && Date.now() - marketCache.at < 60_000) return marketCache.v as Market;
  const m = await k.KaminoMarket.load(rpc() as never, KAMINO_MAIN as never, k.DEFAULT_RECENT_SLOT_DURATION_MS);
  if (!m) throw new Error("Kamino market did not load");
  marketCache = { at: Date.now(), v: m };
  return m;
}

/** The user's supplied balance on Kamino for each reserve, in token units and USD. */
export async function kaminoPositions(owner: string): Promise<{ symbol: string; reserve: string; amount: number; usd: number }[]> {
  const m = await market();
  const ob = await m.getUserVanillaObligation(owner as never).catch(() => null);
  if (!ob) return [];
  const out: { symbol: string; reserve: string; amount: number; usd: number }[] = [];
  for (const [reserve, pos] of ob.deposits) {
    const r = m.getReserveByAddress(reserve);
    const amount = pos.amount.div(pos.mintFactor).toNumber();
    out.push({ symbol: r?.symbol ?? "?", reserve: String(reserve), amount, usd: Number(pos.marketValueRefreshed) || 0 });
  }
  return out;
}

async function action(kind: "deposit" | "withdraw", signer: KeyPairSigner, reserveAddress: string, amountUi: number | "all"): Promise<Instruction[]> {
  const k = await klend();
  const m = await market();
  await m.reload();
  const reserve = m.getReserveByAddress(reserveAddress as never);
  if (!reserve) throw new Error("Kamino reserve not found");
  // a finalized slot: its block time exists; the newest "confirmed" slot often has no block yet ("Block not available")
  const slot = await rpc().getSlot({ commitment: "finalized" }).send();
  const currentLedgerInstant = await k.resolveLedgerInstantForSlot(rpc(), slot, "warhol");
  const decimals = reserve.state.liquidity.mintDecimals;
  const amount = amountUi === "all" ? "18446744073709551615" : BigInt(Math.floor(amountUi * 10 ** Number(decimals))).toString();
  const props = {
    kaminoMarket: m, amount, reserveAddress: reserveAddress as never, owner: signer,
    obligation: new k.VanillaObligation(k.PROGRAM_ID), useV2Ixs: true, scopeRefreshConfig: undefined,
    includeAtaIxs: true, currentLedgerInstant,
  };
  const a = kind === "deposit" ? await k.KaminoAction.buildDepositTxns(props as never) : await k.KaminoAction.buildWithdrawTxns(props as never);
  return [...a.setupIxs, ...a.lendingIxs, ...a.cleanupIxs] as unknown as Instruction[];
}

export async function kaminoDeposit(signer: KeyPairSigner, reserve: string, amountUi: number) {
  return sendInstructions(signer, await action("deposit", signer, reserve, amountUi), { computeUnits: 1_000_000 });
}
export async function kaminoWithdraw(signer: KeyPairSigner, reserve: string, amountUi: number | "all") {
  return sendInstructions(signer, await action("withdraw", signer, reserve, amountUi), { computeUnits: 1_000_000 });
}
