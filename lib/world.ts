import "server-only";
import {
  getBase64EncodedWireTransaction, getSignatureFromTransaction, getTransactionDecoder, partiallySignTransaction, type KeyPairSigner,
} from "@solana/kit";
import { waitForSignature, USDC_MINT } from "./solana";
import { env } from "./env";
import type { Market, PredictEvent, BetPosition } from "./predict";

/**
 * World prediction markets (world.xyz): Solana-native YES/NO contracts settled in CASH.
 * Reads: Metadata API. Buys and sells: the Order API builds one transaction (USDC in, outcome token out,
 * or the other way round); the wallet partially signs it and Lander adds World's own signature and lands it.
 * Order-building runs through Warhol's Frankfurt route (/api/internal/world) for regional limits, unless WORLD_DIRECT=1.
 */
export const WORLD_API = "https://api.world.xyz/api/v1";
export const WORLD_ORDER_API = "https://quote-api.world.xyz";
export const WORLD_LANDER = "https://lander.world.xyz";
export const WORLD_SOURCE = "World (api.world.xyz)";
export const CASH_MINT = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH";
/** Outcome tokens and CASH both use 6 decimals. */
const DEC = 1e6;
const KEY = () => process.env.WORLD_API_KEY || "";

/** World market and event tickers all start with WX (WXBTC5M-..., WXLIG-...). An optional "world:" prefix is accepted too. */
export const isWorldMarket = (id: string | null | undefined) => !!id && /^(world:)?WX[A-Z0-9]*-/i.test(id.trim());
export const worldTicker = (id: string) => id.trim().replace(/^world:/i, "").toUpperCase();
export const worldMarketUrl = (eventTicker: string) => `https://world.xyz/event/${encodeURIComponent(eventTicker)}`;

async function get<T>(path: string): Promise<T> {
  const r = await fetch(WORLD_API + path, { headers: { accept: "application/json", "x-api-key": KEY() }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`World: ${(body as { message?: string; msg?: string; error?: string }).message ?? (body as { msg?: string }).msg ?? (body as { error?: string }).error ?? r.status}`);
  return body as T;
}

type RawMarket = {
  ticker: string; eventTicker: string; title?: string; subtitle?: string; status: string; result?: string | null;
  closeTime?: number | null; volume?: number | null; imageUrl?: string | null;
  yesBid?: string | null; yesAsk?: string | null; noBid?: string | null; noAsk?: string | null;
  rulesPrimary?: { template?: string; tokens?: Record<string, { value?: unknown }> } | string | null;
  accounts?: Record<string, { yesMint: string; noMint: string; isInitialized?: boolean; redemptionStatus?: string | null }>;
};
type RawEvent = {
  ticker: string; title: string; subtitle?: string; category?: string; imageUrl?: string | null; volume?: number | null; volume24h?: number | null;
  markets?: RawMarket[];
};

export type WorldMarket = Market & { eventTicker: string; yesMint: string | null; noMint: string | null; venue: "World" };

const num = (s?: string | number | null) => (s == null || s === "" ? null : Number(s));
const t = (s?: number | null) => (s ? new Date(s * 1000).toISOString() : null);

/** Fill a rules template ("Resolves Yes if {event} ...") with its tokens. */
function rules(r: RawMarket["rulesPrimary"]): string | null {
  if (!r) return null;
  if (typeof r === "string") return r;
  return (r.template ?? "").replace(/\{(\w+)\}/g, (_m, k: string) => String(r.tokens?.[k]?.value ?? k));
}

function toMarket(m: RawMarket, ev?: { title?: string; imageUrl?: string | null }): WorldMarket {
  const acc = m.accounts?.[CASH_MINT] ?? Object.values(m.accounts ?? {})[0];
  // status "active" = tradable. Warhol's shared Market type calls that "open".
  const status = m.status === "active" ? "open" : m.status;
  return {
    marketId: m.ticker, eventTicker: m.eventTicker, title: m.title ?? "", status, result: m.result || null, closeTime: t(m.closeTime),
    yesPrice: num(m.yesAsk), noPrice: num(m.noAsk), yesSell: num(m.yesBid), noSell: num(m.noBid),
    volumeUsd: m.volume != null ? m.volume / DEC : null, provider: "world", rules: rules(m.rulesPrimary),
    image: m.imageUrl ?? ev?.imageUrl ?? null, yesMint: acc?.yesMint ?? null, noMint: acc?.noMint ?? null, venue: "World",
  };
}

function toEvent(e: RawEvent, maxMarkets: number): PredictEvent & { venue: "World" } {
  const markets = (e.markets ?? []).map((m) => toMarket(m, e))
    .filter((m) => m.status === "open" && (m.yesPrice != null || m.noPrice != null))
    .sort((a, b) => (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0)).slice(0, maxMarkets);
  return { eventId: e.ticker, title: e.title, category: e.category ?? "", image: e.imageUrl ?? null, closeTime: markets[0]?.closeTime ?? null, volumeUsd: e.volume != null ? e.volume / DEC : null, markets, venue: "World" };
}

/** Search or browse World events: `query` searches; otherwise the busiest in the last 24h, optionally in a category. */
export const UPDOWN_COIN_LIST = ["BTC", "ETH", "SOL", "XRP", "HYPE"] as const;
export const UPDOWN_MINUTES = [5, 15, 60] as const;
export type UpDown = { coins?: string[]; minutes?: number[] };

/**
 * World markets, three ways in:
 * - up/down: the rolling "price up in the next N minutes?" markets, read by series (WXBTC5M...), which search does not index;
 * - query: World search (titles, series, tags), narrowed to events that name a telling word;
 * - neither: the busiest events of the last 24h, optionally in a category.
 */
export async function worldEvents(o: { query?: string; category?: string; limit?: number; marketsPerEvent?: number; upDown?: UpDown }) {
  const n = Math.min(10, Math.max(1, o.limit ?? 5));
  const cat = o.category === "tech" ? "finance" : o.category === "esports" ? undefined : o.category;
  const q = o.query?.trim() ?? "";
  let raw: RawEvent[] = [];
  const updown = o.upDown ? seriesFor(o.upDown.coins, o.upDown.minutes) : q ? upDownSeries(q) : [];
  if (updown.length) {
    // World's search does not index the rolling up-or-down markets: read their series directly
    // one retry: a blip here would read as "no market right now"
    const one = (s: string) => get<{ events: RawEvent[] }>(`/events?withNestedMarkets=true&status=active&limit=3&seriesTicker=${s}&sortBy=strikeDate&sortOrder=asc`).then((r) => r.events ?? []);
    const lists = await Promise.all(updown.map((s) => one(s).catch(() => new Promise((r) => setTimeout(r, 400)).then(() => one(s))).catch(() => [] as RawEvent[])));
    raw = lists.flatMap((l) => l.slice(0, 1));
  } else if (q) {
    const search = (s: string) => get<{ events: RawEvent[] }>(`/search?q=${encodeURIComponent(s)}&limit=${n * 2}&withNestedMarkets=true&status=active`).then((r) => r.events ?? []).catch(() => []);
    raw = await search(q);
    // a long question matches loosely ("will the lakers win" -> "WIN Jets", "Winner"): keep only events that name a telling word,
    // and when none do, search each telling word on its own
    const words = q.toLowerCase().split(/[^a-z0-9$]+/).filter((w) => w.length >= 3 && !STOP.has(w)).sort((a, b) => b.length - a.length).slice(0, 3);
    const names = (e: RawEvent) => [e.title, e.subtitle, ...(e.markets ?? []).map((m) => m.title)].join(" ").toLowerCase();
    if (words.length) raw = raw.filter((e) => words.some((w) => names(e).includes(w)));
    if (!raw.length) {
      const seen = new Set<string>();
      for (const list of await Promise.all(words.map(search))) for (const e of list) if (!seen.has(e.ticker)) { seen.add(e.ticker); raw.push(e); }
    }
  } else {
    raw = (await get<{ events: RawEvent[] }>(`/events?withNestedMarkets=true&status=active&limit=${n * 2}&sortBy=volume24h&sortOrder=desc${cat ? `&category=${encodeURIComponent(cat)}` : ""}`)).events ?? [];
  }
  const events = raw.map((e) => toEvent(e, o.marketsPerEvent ?? 6)).filter((e) => e.markets.length).slice(0, n);
  return { events, source: WORLD_SOURCE, asOf: new Date().toISOString() };
}

const STOP = new Set(["will", "the", "and", "for", "with", "what", "who", "win", "wins", "odds", "bet", "market", "markets", "prediction", "predictions", "tonight", "today", "this", "that", "game", "match", "price", "next", "above", "below", "show", "find", "any", "are", "there", "about", "world"]);
const UPDOWN_COINS: [RegExp, string][] = [[/\b(btc|bitcoin)\b/i, "BTC"], [/\b(eth|ethereum|ether)\b/i, "ETH"], [/\b(sol|solana)\b/i, "SOL"], [/\b(xrp|ripple)\b/i, "XRP"], [/\b(hype|hyperliquid)\b/i, "HYPE"]];
/** "bitcoin up or down", "BTC 5 minute", "sol next hour" -> World's rolling series (WXBTC5M, WXSOL60M, ...). */
function upDownSeries(q: string): string[] {
  const asks = /\bup\b.*\bdown\b|\bup or down\b|\b(5|15|60)\s*-?\s*m(in(ute)?s?)?\b|\bminutes?\b|\bhour(ly)?\b|\b1h\b/i.test(q);
  if (!asks) return [];
  const coins = UPDOWN_COINS.filter(([re]) => re.test(q)).map(([, c]) => c);
  // "anthropic up or down" names something else (World has up-or-down series beyond these coins): let search find it
  if (!coins.length && q.toLowerCase().split(/[^a-z0-9$]+/).some((w) => w.length >= 3 && !STOP.has(w) && !UPDOWN_WORDS.has(w))) return [];
  const iv = /\b5\s*-?\s*m(in(ute)?s?)?\b/i.test(q) ? ["5M"] : /\b15\s*-?\s*m(in(ute)?s?)?\b/i.test(q) ? ["15M"] : /\b(60\s*-?\s*m(in(ute)?s?)?|hour(ly)?|1h)\b/i.test(q) ? ["60M"] : ["5M", "15M", "60M"];
  return (coins.length ? coins : ["BTC", "ETH", "SOL"]).flatMap((c) => iv.map((i) => `WX${c}${i}`));
}
const UPDOWN_WORDS = new Set(["down", "minute", "minutes", "min", "mins", "hour", "hourly", "crypto", "coin", "coins", "5m", "15m", "60m", "1h"]);

/**
 * One market from the user's own words ("anthropic up", "bitcoin 5 minutes", "lakers"), so a bet the user already
 * named takes one tool call and one card. Picks the market whose event and title name the most of the telling words;
 * a tie between different markets is ambiguous and lists them instead of guessing.
 */
export async function findWorldMarket(text: string): Promise<string> {
  const r = await worldEvents({ query: text, limit: 6, marketsPerEvent: 12 });
  const words = text.toLowerCase().split(/[^a-z0-9$]+/).filter((w) => w.length >= 2 && !STOP.has(w) && !PICK_STOP.has(w));
  const all = r.events.flatMap((e) => e.markets.map((m) => ({ e, m, hay: `${e.title} ${m.title ?? ""}`.toLowerCase() })));
  if (!all.length) throw new Error(`No open World market matches "${text}". Call prediction_markets to search, then prepare_bet with its marketId.`);
  const score = (h: string) => words.filter((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[^a-z0-9]/g, "")}`).test(h)).length;
  const ranked = all.map((x) => ({ ...x, s: score(x.hay) })).sort((a, b) => b.s - a.s);
  const top = ranked.filter((x) => x.s === ranked[0].s);
  if (top.length === 1 || all.length === 1) return ranked[0].m.marketId;
  const opts = top.slice(0, 6).map((x) => `${x.e.title}: ${x.m.title || "Yes/No"} [${x.m.marketId}]`).join("; ");
  throw new Error(`Several World markets match "${text}": ${opts}. Ask the user which one in one short line (no card was made), then call prepare_bet with that marketId.`);
}
const PICK_STOP = new Set(["buy", "sell", "yes", "no", "of", "on", "in", "from", "usd", "dollar", "dollars", "put", "place", "or", "go", "my", "me", "it", "to", "a"]);

function seriesFor(coins?: string[], minutes?: number[]): string[] {
  const cs = (coins?.length ? coins : ["BTC", "ETH", "SOL"]).map((c) => c.toUpperCase()).filter((c) => (UPDOWN_COIN_LIST as readonly string[]).includes(c));
  const ms = (minutes?.length ? minutes : [5, 15, 60]).filter((m) => (UPDOWN_MINUTES as readonly number[]).includes(m));
  return cs.flatMap((c) => ms.map((m) => `WX${c}${m}M`));
}

export async function worldMarket(id: string): Promise<WorldMarket & { eventTitle: string | null }> {
  const m = await get<RawMarket>(`/market/${encodeURIComponent(worldTicker(id))}`);
  const ev = await get<RawEvent>(`/event/${encodeURIComponent(m.eventTicker)}`).catch(() => null);
  const mk = toMarket(m, ev ?? undefined);
  // the live book is fresher than the market row
  const ob = await get<{ yes?: { bid: number | null; ask: number | null } | null; no?: { bid: number | null; ask: number | null } | null }>(`/market/${encodeURIComponent(mk.marketId)}/orderbook`).catch(() => null);
  if (ob) {
    if (ob.yes) { mk.yesPrice = ob.yes.ask; mk.yesSell = ob.yes.bid; }
    if (ob.no) { mk.noPrice = ob.no.ask; mk.noSell = ob.no.bid; }
  }
  return { ...mk, eventTitle: ev?.title ?? null };
}

/** One row of GET /positions (docs: size and every *Usd field are raw 6-decimal units; prices are 0..1 decimals). */
type RawPosition = {
  marketTicker: string; eventTicker: string; marketTitle: string; shortTitle?: string; outcome: string; outcomeMint: string; settlementMint: string;
  size: string; avgEntryPrice: string; costBasisUsd: string; status: "active" | "inactive" | "determined"; imageUrl?: string | null;
  markPrice?: string | null; marketValueUsd?: string | null; unrealizedPnlUsd?: string | null; unrealizedPnlPercent?: string | null;
};
export type WorldPosition = BetPosition & {
  venue: "World"; mint: string; eventTicker: string; status: RawPosition["status"]; avgPrice: number | null; markPrice: number | null; pnlPct: number | null; image: string | null;
};

/** Open World positions. Winners of a determined market redeem to CASH by themselves, so those show as settling. */
export async function worldPositions(wallet: string): Promise<WorldPosition[]> {
  const r = await get<{ positions?: RawPosition[] }>(`/positions?wallet=${wallet}`);
  const n = (v?: string | null) => (v == null || v === "" ? null : Number(v));
  const atoms = (v?: string | null) => (v == null || v === "" ? null : Number(v) / DEC);
  const rows = (r.positions ?? []).map((p) => ({
    pubkey: p.outcomeMint, mint: p.outcomeMint, marketId: p.marketTicker, eventTicker: p.eventTicker,
    side: String(p.outcome).toLowerCase() === "no" ? "no" as const : "yes" as const,
    contracts: atoms(p.size) ?? 0, costUsd: atoms(p.costBasisUsd), valueUsd: atoms(p.marketValueUsd), pnlUsd: atoms(p.unrealizedPnlUsd),
    pnlPct: n(p.unrealizedPnlPercent), avgPrice: n(p.avgEntryPrice), markPrice: n(p.markPrice),
    claimable: p.status === "determined", claimed: false, status: p.status, title: p.marketTitle || p.shortTitle || null, eventTitle: null as string | null,
    image: p.imageUrl ?? null, venue: "World" as const,
  })).filter((p) => p.contracts > 0);
  // the event's own title reads better than the market's ("Sevilla vs Malaga" + "Draw")
  const titles = new Map<string, string>();
  await Promise.all([...new Set(rows.map((p) => p.eventTicker))].map((t) => get<RawEvent>(`/event/${encodeURIComponent(t)}`).then((e) => titles.set(t, e.title)).catch(() => {})));
  return rows.map((p) => ({ ...p, eventTitle: titles.get(p.eventTicker) ?? p.eventTitle }));
}

export type WorldOrder = {
  inputMint: string; inAmount: string; outputMint: string; outAmount: string; minOutAmount: string; otherAmountThreshold: string;
  slippageBps: number; priceImpactPct: string; executionMode: "sync" | "async"; transaction?: string; lastValidBlockHeight?: number;
  routePlan?: { venue: string }[];
};

/** Quote (and, with a wallet, the transaction) from World's Order API. */
async function order(q: Record<string, string>): Promise<WorldOrder> {
  const qs = new URLSearchParams({ dynamicComputeUnitLimit: "true", transactionVersion: "v0", ...q }).toString();
  const r = process.env.WORLD_DIRECT === "1" || !process.env.INTERNAL_PROXY_KEY
    ? await fetch(`${WORLD_ORDER_API}/order?${qs}`, { headers: { accept: "application/json", "x-api-key": KEY() }, cache: "no-store" })
    : await fetch(`${env.publicUrl}/api/internal/world`, {
      method: "POST", cache: "no-store",
      headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_PROXY_KEY ?? "" },
      body: JSON.stringify({ op: "order", qs }),
    });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = body as { code?: string; msg?: string; message?: string; error?: string };
    const why: Record<string, string> = {
      route_not_found: "World has no one to trade with at that size right now.",
      price_impact_too_high: "This size moves World's price too much. Try a smaller amount.",
      wallet_restricted: "World does not allow this wallet or region to trade.",
      leg_price_at_limit: "This side is priced at its limit (almost certain), so World won't fill it.",
      zero_out_amount: "This amount buys zero contracts. Try more.",
    };
    throw new Error(e.code && why[e.code] ? why[e.code] : `World: ${e.msg ?? e.message ?? e.error ?? r.status}`);
  }
  return body as WorldOrder;
}

/** Price a buy without a wallet: how many contracts `usd` of USDC (or CASH, World's fastest route) gets now. */
export async function worldQuoteBuy(outcomeMint: string, usd: number, inputMint: string = USDC_MINT) {
  const o = await order({ inputMint, outputMint: outcomeMint, amount: String(Math.floor(usd * DEC)), slippageBps: "auto" });
  return { contracts: Number(o.outAmount) / DEC, minContracts: Number(o.minOutAmount ?? o.otherAmountThreshold) / DEC, impactPct: Math.abs(Number(o.priceImpactPct) * 100), raw: o };
}
/**
 * Price a sale. World trades in CASH; the extra CASH→USDC hop sometimes has no route (seen for a near-certain NO),
 * so USDC is tried first and CASH, which always routes when there is a buyer, second.
 */
export async function worldQuoteSell(outcomeMint: string, contracts: number) {
  const amount = String(Math.floor(contracts * DEC));
  for (const out of [USDC_MINT, CASH_MINT] as const) {
    const o = await order({ inputMint: outcomeMint, outputMint: out, amount, slippageBps: "auto" }).catch((e: Error) => e);
    if (o instanceof Error) { if (out === CASH_MINT) throw o; continue; }
    return { usd: Number(o.outAmount) / DEC, minUsd: Number(o.minOutAmount ?? o.otherAmountThreshold) / DEC, impactPct: Math.abs(Number(o.priceImpactPct) * 100), payOut: out === USDC_MINT ? "USDC" as const : "CASH" as const };
  }
  throw new Error("World has no one to trade with at that size right now.");
}

/** Lander implements sendTransaction only; reads and confirmation go to our own RPC. */
async function land(wire: string): Promise<void> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [wire, { encoding: "base64", skipPreflight: true, maxRetries: 2 }] });
  const r = await fetch(WORLD_LANDER, { method: "POST", cache: "no-store", headers: { "content-type": "application/json", "x-api-key": KEY() }, body });
  const out = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!r.ok || out.error) throw new Error(`World Lander: ${out.error?.message ?? r.status}`);
}

/** Build, partially sign (World adds its own signature), land, confirm. */
async function execute(signer: KeyPairSigner, q: Record<string, string>) {
  const o = await order({ ...q, userPublicKey: signer.address, slippageBps: q.slippageBps ?? "auto" });
  if (!o.transaction) throw new Error("World returned no transaction.");
  const tx = getTransactionDecoder().decode(Buffer.from(o.transaction, "base64"));
  const signed = await partiallySignTransaction([signer.keyPair], tx);
  const sig = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await land(wire);
  await waitForSignature(sig);
  return { signature: sig, order: o };
}

/** Buy YES or NO with USDC or CASH. */
export async function placeWorldBet(signer: KeyPairSigner, p: { outcomeMint: string; usd: number; inputMint?: string; slippageBps?: number }) {
  const r = await execute(signer, { inputMint: p.inputMint ?? USDC_MINT, outputMint: p.outcomeMint, amount: String(Math.floor(p.usd * DEC)), ...(p.slippageBps ? { slippageBps: String(p.slippageBps) } : {}) });
  return { signature: r.signature, contracts: Number(r.order.outAmount) / DEC };
}

/** Sell contracts back to USDC. */
export async function sellWorldBet(signer: KeyPairSigner, p: { outcomeMint: string; contracts: number; payOut?: "USDC" | "CASH" }) {
  const r = await execute(signer, { inputMint: p.outcomeMint, outputMint: p.payOut === "CASH" ? CASH_MINT : USDC_MINT, amount: String(Math.floor(p.contracts * DEC)) });
  return { signature: r.signature, usd: Number(r.order.outAmount) / DEC };
}

/** A market's outcome once World has decided it: "yes", "no", or null while it is still open. Cached a minute. */
const results = new Map<string, { at: number; v: { status: string; result: "yes" | "no" | null } }>();
export async function worldResult(id: string): Promise<{ status: string; result: "yes" | "no" | null }> {
  const t = worldTicker(id);
  const c = results.get(t);
  if (c && Date.now() - c.at < 60_000) return c.v;
  const m = await get<RawMarket>(`/market/${encodeURIComponent(t)}`);
  const r = String(m.result ?? "").toLowerCase();
  const v = { status: m.status, result: r === "yes" || r === "no" ? (r as "yes" | "no") : null };
  results.set(t, { at: Date.now(), v });
  return v;
}
