import "server-only";
import {
  getBase64EncodedWireTransaction, getSignatureFromTransaction, getTransactionDecoder, signTransaction, type KeyPairSigner,
} from "@solana/kit";
import { rpc, waitForSignature, USDC_MINT } from "./solana";
import { env } from "./env";

/**
 * Prediction markets through Jupiter Prediction (Polymarket and Kalshi markets, settled on Solana).
 * Reads go straight to Jupiter. Order-building calls (buy, sell) go through Warhol's own
 * /api/internal/predict route, which runs in Frankfurt (Jupiter refuses buy orders from US IPs and
 * our main functions run in the US).
 */
export const PREDICT_API = "https://api.jup.ag/prediction/v1";
export const PREDICT_SOURCE = "Jupiter Prediction (api.jup.ag/prediction)";
const KEY = () => process.env.JUP_API_KEY || "";
export const MIN_BET_USD = 5;

async function get<T>(path: string): Promise<T> {
  const r = await fetch(PREDICT_API + path, { headers: { accept: "application/json", ...(KEY() ? { "x-api-key": KEY() } : {}) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Jupiter Prediction: ${(body as { message?: string; error?: string }).message ?? (body as { error?: string }).error ?? r.status}`);
  return body as T;
}

/** Order-building call, sent from the Frankfurt route. */
async function build<T>(method: "POST" | "DELETE", path: string, body: unknown): Promise<T> {
  // local testing from outside the US: call Jupiter directly
  const r = process.env.PREDICT_DIRECT === "1"
    ? await fetch(PREDICT_API + path, { method, cache: "no-store", headers: { "content-type": "application/json", accept: "application/json", "x-api-key": KEY() }, body: JSON.stringify(body) })
    : await fetch(`${env.publicUrl}/api/internal/predict`, {
    method: "POST", cache: "no-store",
    headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_PROXY_KEY ?? "" },
    body: JSON.stringify({ method, path, body }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = out as { message?: string; error?: string; code?: string };
    throw new Error(e.code === "unsupported_region" ? "Jupiter Prediction refused the order for this region." : `Jupiter Prediction: ${e.message ?? e.error ?? r.status}`);
  }
  return out as T;
}

type RawMarket = {
  marketId: string; title?: string | null; status: string; result: string | null; closeTime?: number | string | null; imageUrl?: string | null;
  pricing?: { buyYesPriceUsd?: number; sellYesPriceUsd?: number; buyNoPriceUsd?: number; sellNoPriceUsd?: number; volume?: number };
  rulesPrimary?: string | null; provider?: string;
};
type RawEvent = { eventId: string; category: string; metadata: { title: string; imageUrl?: string; closeTime?: string }; volumeUsd?: string; volume24hr?: string; markets: RawMarket[] };

export type Market = {
  marketId: string; title: string; status: string; result: string | null; closeTime: string | null;
  yesPrice: number | null; noPrice: number | null; yesSell: number | null; noSell: number | null; volumeUsd: number | null; provider: string | null; rules: string | null;
  image: string | null;
};
export type PredictEvent = { eventId: string; title: string; category: string; image: string | null; closeTime: string | null; volumeUsd: number | null; markets: Market[] };

const usd = (micro?: number | string | null) => (micro == null ? null : Number(micro) / 1e6);
const time = (t?: number | string | null) => (t == null || t === "" ? null : new Date(typeof t === "number" || /^\d+(\.\d+)?$/.test(String(t)) ? Number(t) * 1000 : String(t)).toISOString());

function toMarket(m: RawMarket): Market {
  return {
    marketId: m.marketId, title: m.title ?? "", status: m.status, result: m.result, closeTime: time(m.closeTime),
    // a buy price of 0 means that side cannot be bought (one-sided markets), not that it is free
    yesPrice: usd(m.pricing?.buyYesPriceUsd || null), noPrice: usd(m.pricing?.buyNoPriceUsd || null), yesSell: usd(m.pricing?.sellYesPriceUsd), noSell: usd(m.pricing?.sellNoPriceUsd),
    volumeUsd: usd(m.pricing?.volume), provider: m.provider ?? null, rules: m.rulesPrimary ?? null, image: m.imageUrl ?? null,
  };
}
function toEvent(e: RawEvent, maxMarkets: number): PredictEvent {
  const markets = e.markets.map(toMarket).filter((m) => m.status === "open")
    .sort((a, b) => (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0)).slice(0, maxMarkets);
  return { eventId: e.eventId, title: e.metadata.title, category: e.category, image: marketImage(e.metadata.imageUrl, e.metadata.title), closeTime: e.metadata.closeTime ?? null, volumeUsd: usd(e.volumeUsd), markets };
}

/** Search or browse events. `query` searches titles; otherwise trending, optionally in a category. */
export async function predictionEvents(o: { query?: string; category?: string; limit?: number; marketsPerEvent?: number }): Promise<{ events: PredictEvent[]; source: string; asOf: string }> {
  const n = Math.min(10, Math.max(1, o.limit ?? 5));
  const path = o.query?.trim()
    ? `/events/search?query=${encodeURIComponent(o.query.trim())}&limit=${n}&includeMarkets=true`
    : `/events?filter=trending&includeMarkets=true&start=0&end=${n}${o.category ? `&category=${encodeURIComponent(o.category)}` : ""}`;
  const r = await get<{ data: RawEvent[] }>(path);
  const events = (r.data ?? []).map((e) => toEvent(e, o.marketsPerEvent ?? 6)).filter((e) => e.markets.length).slice(0, n);
  return { events, source: PREDICT_SOURCE, asOf: new Date().toISOString() };
}

export async function predictionMarket(marketId: string): Promise<Market & { eventTitle: string | null }> {
  const r = await get<RawMarket & { event?: { metadata?: { title?: string } }; eventTitle?: string }>(`/markets/${encodeURIComponent(marketId)}`);
  const m = (r as unknown as { data?: RawMarket }).data ?? r;
  const ev = (r as { event?: { metadata?: { title?: string; imageUrl?: string } } }).event?.metadata;
  const mk = toMarket(m);
  return { ...mk, image: mk.image ?? ev?.imageUrl ?? null, eventTitle: ev?.title ?? null };
}

export async function tradingActive(): Promise<boolean> {
  return get<{ trading_active: boolean }>("/trading-status").then((r) => r.trading_active).catch(() => false);
}

export type BetPosition = {
  pubkey: string; marketId: string; side: "yes" | "no"; contracts: number; costUsd: number | null; valueUsd: number | null; pnlUsd: number | null;
  claimable: boolean; claimed: boolean; title: string | null; eventTitle: string | null;
};
export async function betPositions(owner: string): Promise<BetPosition[]> {
  const r = await get<{ data: Record<string, unknown>[] }>(`/positions?ownerPubkey=${owner}`);
  return (r.data ?? []).map((p) => ({
    pubkey: String(p.pubkey), marketId: String(p.marketId), side: p.isYes ? "yes" : "no",
    contracts: Number(p.contractsDecimal ?? p.contracts ?? 0),
    costUsd: usd(p.totalCostUsd as number ?? p.costBasisUsd as number ?? null), valueUsd: usd(p.valueUsd as number ?? p.markToMarketUsd as number ?? null),
    pnlUsd: usd(p.pnlUsd as number ?? p.unrealizedPnlUsd as number ?? null),
    claimable: Boolean(p.claimable), claimed: Boolean(p.claimed),
    title: ((p.marketMetadata as { title?: string })?.title ?? (p.market as { title?: string })?.title ?? null) as string | null,
    eventTitle: ((p.eventMetadata as { title?: string })?.title ?? null) as string | null,
  }));
}

/** Sign a transaction Jupiter built (the wallet is its only required signer), send it and confirm. */
async function signAndSend(signer: KeyPairSigner, b64: string): Promise<string> {
  const tx = getTransactionDecoder().decode(Buffer.from(b64, "base64"));
  const signed = await signTransaction([signer.keyPair], tx);
  const sig = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await rpc().sendTransaction(wire, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }).send();
  return waitForSignature(sig, wire);
}

type OrderResp = {
  transaction: string | null; executionModel?: string | null;
  order?: { orderPubkey?: string; positionPubkey?: string; contractsDecimal?: string; requiredSigners?: string[] };
};

/** Buy YES or NO with USDC. Returns the signature and the order account to follow. */
export async function placeBet(signer: KeyPairSigner, p: { marketId: string; side: "yes" | "no"; usd: number }) {
  const r = await build<OrderResp>("POST", "/orders", {
    ownerPubkey: signer.address, marketId: p.marketId, isYes: p.side === "yes", isBuy: true,
    depositAmount: String(Math.floor(p.usd * 1e6)), depositMint: USDC_MINT,
  });
  if (!r.transaction) throw new Error("Jupiter Prediction returned no transaction.");
  if (r.executionModel === "atomic_swap") throw new Error("This market (Jupiter Forecast) is not supported yet.");
  const extra = (r.order?.requiredSigners ?? []).filter((k) => k !== signer.address);
  if (extra.length) throw new Error("This order needs another signer; not supported.");
  const signature = await signAndSend(signer, r.transaction);
  return { signature, orderPubkey: r.order?.orderPubkey ?? null, positionPubkey: r.order?.positionPubkey ?? null, contracts: r.order?.contractsDecimal ?? null };
}

/** Sell every contract in a position. */
export async function sellBet(signer: KeyPairSigner, positionPubkey: string) {
  const r = await build<OrderResp>("DELETE", `/positions/${positionPubkey}`, { ownerPubkey: signer.address });
  if (!r.transaction) throw new Error("Jupiter Prediction returned no transaction.");
  return { signature: await signAndSend(signer, r.transaction), orderPubkey: r.order?.orderPubkey ?? null };
}

export async function orderStatus(orderPubkey: string): Promise<string | null> {
  return get<{ status?: string; data?: { status?: string } }>(`/orders/status/${orderPubkey}`).then((r) => r.status ?? r.data?.status ?? null).catch(() => null);
}

/** Many markets have no picture. For one about a big coin, use that coin's logo from CoinGecko. */
const COIN_LOGOS: [RegExp, string][] = [
  [/\b(bitcoin|btc)\b/i, "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png"],
  [/\b(ethereum|eth|ether)\b/i, "https://coin-images.coingecko.com/coins/images/279/large/ethereum.png"],
  [/\b(solana|sol)\b/i, "https://coin-images.coingecko.com/coins/images/4128/large/solana.png"],
  [/\b(xrp|ripple)\b/i, "https://coin-images.coingecko.com/coins/images/44/large/xrp-symbol-white-128.png"],
  [/\b(dogecoin|doge)\b/i, "https://coin-images.coingecko.com/coins/images/5/large/dogecoin.png"],
];
export function marketImage(image: string | null | undefined, ...titles: (string | null | undefined)[]): string | null {
  if (image) return image;
  const t = titles.filter(Boolean).join(" ");
  return COIN_LOGOS.find(([re]) => re.test(t))?.[1] ?? null;
}
