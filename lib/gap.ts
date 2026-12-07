import "server-only";
import { findMarket, PHOENIX_SOURCE } from "./phoenix";
import { worldEvents, worldMarket, WORLD_SOURCE, UPDOWN_COIN_LIST } from "./world";

/**
 * World vs Phoenix on the same question: "will <coin> close this window higher than it opened?"
 * - World prices it directly: the YES price of its rolling up-or-down market is the crowd's probability.
 * - Phoenix prices it implicitly: where the perp mark is now against the window's opening price, and how much it
 *   has been moving, give the chance it finishes higher (driftless random walk: P = Φ(ln(now/open) / (σ·√minutes left))).
 * Phoenix funding, premium and open interest show what perp traders are leaning towards.
 */
export type Gap = {
  coin: string; minutes: number; asOf: string; sources: string[];
  window: { opensAt: string; closesAt: string; minutesLeft: number };
  world: { marketId: string; title: string; eventTitle: string; yesAsk: number | null; noAsk: number | null; yesBid: number | null; pUp: number | null; image: string | null; volumeUsd: number | null };
  phoenix: {
    symbol: string; logo: string | null; markPrice: number; openPrice: number; movePct: number; sigmaPctPerMin: number; pUp: number;
    fundingAnnualPct: number | null; premiumPct: number | null; openInterestUsd: number | null; change24hPct: number | null; lean: "long" | "short" | "flat";
  };
  gapPts: number | null;
  pick: { side: "yes" | "no"; price: number; fair: number; edgePts: number } | null;
  verdict: string;
};

const DAY_MIN = 1440;
/** Standard normal CDF (Abramowitz-Stegun 7.1.26, error < 1.5e-7). */
function phi(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

type MarkCandle = { time: number; markOpen: number; markClose: number };
async function markCandles(symbol: string, bars: number): Promise<MarkCandle[]> {
  const r = await fetch(`https://perp-api.phoenix.trade/v1/candles/${encodeURIComponent(symbol)}?timeframe=1m&limit=${bars}&endTime=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`Phoenix candles ${r.status}`);
  return ((await r.json()) as MarkCandle[]).filter((k) => k.markOpen > 0 && k.markClose > 0).sort((a, b) => a.time - b.time);
}

export async function marketGap(coinIn: string, minutes: 5 | 15 | 60 = 60): Promise<Gap> {
  const coin = coinIn.trim().toUpperCase().replace(/^BITCOIN$/, "BTC").replace(/^SOLANA$/, "SOL").replace(/^ETHEREUM$/, "ETH");
  if (!(UPDOWN_COIN_LIST as readonly string[]).includes(coin)) throw new Error(`World runs up-or-down markets for ${UPDOWN_COIN_LIST.join(", ")}; not ${coin}.`);
  const [ev, perp] = await Promise.all([worldEvents({ upDown: { coins: [coin], minutes: [minutes] }, limit: 1 }), findMarket(coin)]);
  const wm0 = ev.events[0]?.markets[0];
  if (!wm0) throw new Error(`World has no open ${coin} ${minutes}-minute market right now.`);
  if (!perp || perp.markPrice == null) throw new Error(`Phoenix has no live ${coin} perp right now.`);
  const wm = await worldMarket(wm0.marketId); // live order book prices

  const closes = Date.parse(wm.closeTime ?? "");
  const opens = closes - minutes * 60_000;
  const left = Math.max(0, (closes - Date.now()) / 60_000);
  const candles = await markCandles(perp.symbol, Math.min(DAY_MIN, Math.ceil((Date.now() - opens) / 60_000) + 120));
  // the window's opening price: the mark at the minute it opened (World settles on Chainlink's TWAP there; Phoenix's mark tracks the same oracle)
  const atOpen = candles.find((k) => k.time >= opens - 30_000) ?? candles[0];
  const openPrice = atOpen?.markOpen ?? perp.markPrice;
  const mark = perp.markPrice;
  // how much it moves a minute: stdev of 1-minute log returns over the last two hours
  const rets = candles.slice(-120).map((k) => Math.log(k.markClose / k.markOpen)).filter((x) => Number.isFinite(x));
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const sigma = Math.max(1e-5, Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1)));
  const x = Math.log(mark / openPrice);
  const pPhx = left <= 0 ? (x >= 0 ? 1 : 0) : phi(x / (sigma * Math.sqrt(left)));

  const mid = wm.yesSell != null && wm.yesPrice != null ? (wm.yesSell + wm.yesPrice) / 2 : wm.yesPrice ?? (wm.noPrice != null ? 1 - wm.noPrice : null);
  const premium = perp.oraclePrice ? ((mark - perp.oraclePrice) / perp.oraclePrice) * 100 : null;
  const f = perp.fundingAnnualPct;
  const lean = f == null || Math.abs(f) < 1 ? "flat" : f > 0 ? "long" : "short";

  // which World side Phoenix's tape says is cheap, after paying the ask
  const edges = [
    wm.yesPrice != null ? { side: "yes" as const, price: wm.yesPrice, fair: pPhx, edgePts: (pPhx - wm.yesPrice) * 100 } : null,
    wm.noPrice != null ? { side: "no" as const, price: wm.noPrice, fair: 1 - pPhx, edgePts: (1 - pPhx - wm.noPrice) * 100 } : null,
  ].filter(Boolean) as NonNullable<Gap["pick"]>[];
  const best = edges.sort((a, b) => b.edgePts - a.edgePts)[0] ?? null;
  // same rules as a bet: not within 2 minutes of the close, not priced above 97¢ or below 3¢
  const pick = best && best.edgePts >= 3 && left >= 2 && best.price >= 0.03 && best.price <= 0.97 ? best : null;
  const gapPts = mid != null ? (pPhx - mid) * 100 : null;
  const verdict = verdictOf({ coin, mid, pUp: pPhx, pick, minutesLeft: left, yesAsk: wm.yesPrice, noAsk: wm.noPrice, movePct: (mark / openPrice - 1) * 100 });

  return {
    coin, minutes, asOf: new Date().toISOString(), sources: [WORLD_SOURCE, PHOENIX_SOURCE],
    window: { opensAt: new Date(opens).toISOString(), closesAt: new Date(closes).toISOString(), minutesLeft: Math.round(left * 10) / 10 },
    world: { marketId: wm.marketId, title: wm.title, eventTitle: wm.eventTitle ?? "", yesAsk: wm.yesPrice, noAsk: wm.noPrice, yesBid: wm.yesSell, pUp: mid, image: wm.image, volumeUsd: wm.volumeUsd },
    phoenix: {
      symbol: perp.symbol, logo: perp.logo, markPrice: mark, openPrice, movePct: (mark / openPrice - 1) * 100, sigmaPctPerMin: sigma * 100, pUp: pPhx,
      fundingAnnualPct: f, premiumPct: premium, openInterestUsd: perp.openInterestUsd, change24hPct: perp.change24hPct, lean,
    },
    gapPts, pick, verdict,
  };
}

/** One or two short lines: who says what, and whether a side is cheap. */
export function verdictOf(v: { coin: string; mid: number | null; pUp: number; pick: Gap["pick"]; minutesLeft: number; yesAsk: number | null; noAsk: number | null; movePct: number }): string {
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  const c = (p: number | null) => (p == null ? "n/a" : `${Math.round(p * 100)}¢`);
  const move = `${v.coin} ${v.movePct >= 0 ? "+" : ""}${v.movePct.toFixed(2)}% since the open`;
  if (v.mid == null) return `World has no price for this window yet; ${move}.`;
  if (v.minutesLeft < 2) return `Closes in under 2 minutes, too late to bet; ${move}. Ask for the next window.`;
  const gap = Math.round(Math.abs(v.pUp - v.mid) * 100);
  if (v.pick) return `Phoenix says ${pct(v.pUp)}, World ${pct(v.mid)}: ${v.pick.side.toUpperCase()} at ${c(v.pick.price)} looks cheap by ${v.pick.edgePts.toFixed(0)} pts.`;
  if (gap >= 5) return `They disagree by ${gap} pts, but World's spread (YES ${c(v.yesAsk)}, NO ${c(v.noAsk)}) eats it: no side is cheap.`;
  return `They agree within ${gap} pts; ${move}.`;
}
