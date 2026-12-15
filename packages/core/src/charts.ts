import { cg } from "./coingecko";
import { findMarket } from "./phoenix";
import { searchCoin } from "./coingecko";

/**
 * Read-only market charts with technical indicators computed here, so the AI can show and
 * reason about a chart in the chat. Candles come from Phoenix for every Phoenix market, and from
 * CoinGecko for any other coin.
 */
export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export const INTERVALS = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
export type Interval = (typeof INTERVALS)[number];
const MS: Record<Interval, number> = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 3.6e6, "4h": 1.44e7, "1d": 8.64e7 };

export async function phoenixCandles(symbol: string, interval: Interval, bars: number): Promise<Candle[]> {
  const r = await fetch(`https://perp-api.phoenix.trade/v1/candles/${encodeURIComponent(symbol)}?timeframe=${interval}&limit=${bars}&endTime=${Date.now()}`, { signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (!r.ok) throw new Error(`Phoenix candles ${r.status}`);
  const d = (await r.json()) as { time: number; open: number; high: number; low: number; close: number; volume: number }[];
  return d.map((k) => ({ t: k.time, o: k.open, h: k.high, l: k.low, c: k.close, v: k.volume })).sort((x, y) => x.t - y.t).slice(-bars);
}

/** Fallback perp candles for coins Phoenix doesn't list. Shown to users only as "Perp market data". */
const PERP_DATA = process.env.PERP_DATA_URL || "";
let perpCoins: { at: number; v: string[] } | null = null;
async function perpCoin(q: string): Promise<string | null> {
  if (!PERP_DATA) return null;
  if (!perpCoins || Date.now() - perpCoins.at > 3_600_000) {
    const r = await fetch(PERP_DATA, { signal: AbortSignal.timeout(12_000), method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "meta" }), cache: "no-store" });
    if (!r.ok) return null;
    const m = (await r.json()) as { universe: { name: string; isDelisted?: boolean }[] };
    perpCoins = { at: Date.now(), v: m.universe.filter((u) => !u.isDelisted).map((u) => u.name) };
  }
  const u = q.trim().toUpperCase();
  return perpCoins.v.find((c) => c.toUpperCase() === u) ?? perpCoins.v.find((c) => c.toUpperCase() === `K${u}`) ?? null;
}
async function perpCandles(coin: string, interval: Interval, bars: number): Promise<Candle[]> {
  const r = await fetch(PERP_DATA, { signal: AbortSignal.timeout(12_000), method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval, startTime: Date.now() - MS[interval] * (bars + 2) } }), cache: "no-store" });
  if (!r.ok) throw new Error(`Perp market data ${r.status}`);
  const d = (await r.json()) as { t: number; o: string; h: string; l: string; c: string; v: string }[];
  return d.slice(-bars).map((k) => ({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }));
}

/** CoinGecko OHLC for coins Phoenix doesn't list. Granularity is set by the day range. */
async function coingeckoCandles(id: string, interval: Interval, bars: number): Promise<Candle[]> {
  const span = (MS[interval] * bars) / 86_400_000;
  const days = [1, 7, 14, 30, 90, 180, 365].find((d) => d >= span) ?? 365;
  // through the shared CoinGecko client: uses the paid key and a 30 s cache
  const d = await cg<[number, number, number, number, number][]>(`/coins/${encodeURIComponent(id)}/ohlc?vs_currency=usd&days=${days}`);
  return d.map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 0 })).slice(-bars);
}

/** On-chain OHLCV for any Solana token address (pump.fun curves included), newest last. */
async function onchainCandles(mint: string, interval: Interval, bars: number): Promise<{ symbol: string; candles: Candle[] }> {
  const [tf, agg] = ({ "1m": ["minute", 1], "5m": ["minute", 5], "15m": ["minute", 15], "1h": ["hour", 1], "4h": ["hour", 4], "1d": ["day", 1] } as const)[interval];
  const [o, t] = await Promise.all([
    cg<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } }; meta?: { base?: { symbol?: string } } }>(
      `/onchain/networks/solana/tokens/${mint}/ohlcv/${tf}?aggregate=${agg}&limit=${bars}&currency=usd`, 15_000),
    cg<{ data: { attributes: { symbol: string } } }>(`/onchain/networks/solana/tokens/${mint}`, 300_000).catch(() => null),
  ]);
  const candles = o.data.attributes.ohlcv_list.map(([ts, op, h, l, c, v]) => ({ t: ts * 1000, o: op, h, l, c, v })).sort((a, b) => a.t - b.t);
  return { symbol: (t?.data.attributes.symbol ?? o.meta?.base?.symbol ?? mint.slice(0, 4)).toUpperCase(), candles };
}

/* ---- indicators ---- */
type S = (number | null)[];
export function sma(x: number[], n: number): S {
  const out: S = [];
  let s = 0;
  x.forEach((v, i) => { s += v; if (i >= n) s -= x[i - n]; out.push(i >= n - 1 ? s / n : null); });
  return out;
}
export function ema(x: number[], n: number): S {
  const k = 2 / (n + 1);
  const out: S = [];
  let e: number | null = null;
  x.forEach((v, i) => {
    if (i < n - 1) return out.push(null);
    e = e == null ? x.slice(0, n).reduce((a, b) => a + b, 0) / n : v * k + e * (1 - k);
    out.push(e);
  });
  return out;
}
export function bollinger(x: number[], n = 20, m = 2) {
  const mid = sma(x, n);
  const up: S = [], lo: S = [];
  x.forEach((_, i) => {
    const mm = mid[i];
    if (mm == null) { up.push(null); lo.push(null); return; }
    const w = x.slice(i - n + 1, i + 1);
    const sd = Math.sqrt(w.reduce((a, v) => a + (v - mm) ** 2, 0) / n);
    up.push(mm + m * sd); lo.push(mm - m * sd);
  });
  return { mid, up, lo };
}
export function rsi(x: number[], n = 14): S {
  const out: S = [null];
  let g = 0, l = 0;
  for (let i = 1; i < x.length; i++) {
    const d = x[i] - x[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; out.push(i === n ? (l === 0 ? 100 : 100 - 100 / (1 + g / n / (l / n))) : null); if (i === n) { g /= n; l /= n; } continue; }
    g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n;
    out.push(l === 0 ? 100 : 100 - 100 / (1 + g / l));
  }
  return out;
}
export function macd(x: number[], f = 12, s = 26, sig = 9) {
  const a = ema(x, f), b = ema(x, s);
  const line = x.map((_, i) => (a[i] != null && b[i] != null ? (a[i] as number) - (b[i] as number) : null));
  const start = line.findIndex((v) => v != null);
  const sigLine: S = line.map(() => null);
  if (start >= 0) {
    const e = ema(line.slice(start) as number[], sig);
    e.forEach((v, i) => (sigLine[start + i] = v));
  }
  const hist = line.map((v, i) => (v != null && sigLine[i] != null ? v - (sigLine[i] as number) : null));
  return { line, signal: sigLine, hist };
}
export function vwap(c: Candle[]): S {
  let pv = 0, vv = 0;
  return c.map((k) => { const tp = (k.h + k.l + k.c) / 3; pv += tp * k.v; vv += k.v; return vv ? pv / vv : null; });
}

export type ChartSpec = {
  view: "chart"; coin: string; interval: Interval; candles: Candle[];
  overlays: { name: string; values: S; dashed?: boolean }[];
  panes: { name: string; series: { name: string; values: S; bars?: boolean }[]; range?: [number, number]; guides?: number[] }[];
  summary: Record<string, number | null>; source: string; asOf: string;
};

/** indicators: "sma:20", "ema:50", "bb:20", "rsi:14", "macd", "vwap" */
export async function buildChart(coinQ: string, interval: Interval, bars: number, indicators: string[]): Promise<ChartSpec> {
  const n = Math.min(300, Math.max(20, bars));
  let coin: string, cs: Candle[], source: string;
  const mint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(coinQ.trim()) ? coinQ.trim() : null;
  const m = mint ? null : await findMarket(coinQ).catch(() => null);
  if (mint) {
    // a Solana token by address, e.g. a coin launched minutes ago: CoinGecko's on-chain candles start at creation
    const r = await onchainCandles(mint, interval, n);
    coin = r.symbol; cs = r.candles; source = "CoinGecko on-chain (GeckoTerminal)";
  } else if (m) {
    coin = m.symbol; cs = await phoenixCandles(m.symbol, interval, n); source = "Phoenix (perp-api.phoenix.trade)";
  } else if (await perpCoin(coinQ).catch(() => null)) {
    coin = (await perpCoin(coinQ))!; cs = await perpCandles(coin, interval, n); source = "Perp market data";
  } else {
    const g = await searchCoin(coinQ);
    if (!g) throw new Error(`No market or coin matches ${coinQ}.`);
    coin = g.symbol; cs = await coingeckoCandles(g.id, interval, n); source = "CoinGecko OHLC";
  }
  if (cs.length < (mint ? 1 : 5)) throw new Error(`Not enough candles for ${coin} yet.`);
  const close = cs.map((k) => k.c);
  const last = <T,>(a: T[]) => a[a.length - 1] ?? null;
  const spec: ChartSpec = { view: "chart", coin, interval, candles: cs, overlays: [], panes: [], summary: { close: last(close) }, source, asOf: new Date().toISOString() };
  for (const raw of indicators.slice(0, 6)) {
    const [kind, arg] = raw.toLowerCase().split(":");
    const n = Number(arg) || undefined;
    if (kind === "sma" || kind === "ema") {
      const len = n ?? 20;
      const v = (kind === "sma" ? sma : ema)(close, len);
      spec.overlays.push({ name: `${kind.toUpperCase()} ${len}`, values: v });
      spec.summary[`${kind}${len}`] = last(v);
    } else if (kind === "bb" || kind === "bollinger") {
      const b = bollinger(close, n ?? 20);
      spec.overlays.push({ name: `BB ${n ?? 20} upper`, values: b.up, dashed: true }, { name: `BB ${n ?? 20} mid`, values: b.mid }, { name: `BB ${n ?? 20} lower`, values: b.lo, dashed: true });
      spec.summary.bbUpper = last(b.up); spec.summary.bbLower = last(b.lo);
    } else if (kind === "vwap" && cs.some((k) => k.v > 0)) {
      const v = vwap(cs);
      spec.overlays.push({ name: "VWAP", values: v });
      spec.summary.vwap = last(v);
    } else if (kind === "rsi") {
      const v = rsi(close, n ?? 14);
      spec.panes.push({ name: `RSI ${n ?? 14}`, series: [{ name: `RSI ${n ?? 14}`, values: v }], range: [0, 100], guides: [30, 70] });
      spec.summary.rsi = last(v);
    } else if (kind === "macd") {
      const m = macd(close);
      spec.panes.push({ name: "MACD 12 26 9", series: [{ name: "Histogram", values: m.hist, bars: true }, { name: "MACD", values: m.line }, { name: "Signal", values: m.signal }], guides: [0] });
      spec.summary.macd = last(m.line); spec.summary.macdSignal = last(m.signal);
    }
  }
  return spec;
}
