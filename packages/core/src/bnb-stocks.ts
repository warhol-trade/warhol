/**
 * Tokenized US stocks on BNB Chain, by ticker or company name ("NVDA stock", "Nvidia shares", "TSLA"). They are
 * ordinary BEP-20 tokens that track a share price: AlloX's bStocks (NVDAB, TSLAB...), Backed's xStocks (NVDAx...)
 * and Ondo's tokenized stocks (NVDAon...). Holding one is not owning the share. CoinGecko's coin list gives every
 * such token with its BNB Chain contract; the one with the most trading in the last 24 hours wins, since that is
 * where a swap fills best (checked 15 Dec 2026: bStocks trade the most on BNB Chain, and Relay routes BNB and USDT
 * into them). StableStock's sTokens are left out: StableStock says it gives them no market to trade in.
 */
import { cg } from "./coingecko";

type ListCoin = { id: string; symbol: string; name: string; platforms?: Record<string, string | null> };
type MarketRow = { id: string; image?: string; total_volume?: number | null; market_cap?: number | null; current_price?: number | null };

const ISSUERS: [RegExp, string, (t: string) => string][] = [
  [/bstock/, "AlloX bStocks", (t) => `${t}b`],
  [/xstock/, "Backed xStocks", (t) => `${t}x`],
  [/ondo-tokenized/, "Ondo", (t) => `${t}on`],
];
const PF = "binance-smart-chain";

export type BnbStock = { address: string; symbol: string; name: string; issuer: string; ticker: string; logo: string | null; priceUsd: number | null; volume24hUsd: number; marketCapUsd: number };

/** "NVDA stock" -> { ticker: "nvda", explicit: true }; "Tesla" -> { ticker: "tesla", explicit: false }. */
export function parseStockQuery(q: string): { term: string; explicit: boolean } {
  const s = q.trim().toLowerCase().replace(/^\$/, "");
  const m = s.match(/^(.+?)\s+(stocks?|shares?|equity|tokenized stock)$/);
  return { term: (m ? m[1] : s).trim(), explicit: Boolean(m) };
}

export async function bnbStock(query: string): Promise<BnbStock | null> {
  const { term } = parseStockQuery(query);
  if (!term || term.length > 40) return null;
  const list = await cg<ListCoin[]>("/coins/list?include_platform=true", 86_400_000);
  const cands: { c: ListCoin; issuer: string }[] = [];
  for (const c of list) {
    const a = c.platforms?.[PF];
    if (!a || !/^0x[0-9a-fA-F]{40}$/.test(a)) continue;
    const iss = ISSUERS.find(([re]) => re.test(c.id));
    if (!iss) continue;
    const sym = c.symbol.toLowerCase();
    // by ticker (NVDA -> NVDAB, NVDAx, NVDAon) or by company name (Nvidia -> "NVIDIA bStocks")
    if (sym === iss[2](term) || (term.length >= 4 && c.name.toLowerCase().startsWith(term + " "))) cands.push({ c, issuer: iss[1] });
  }
  if (!cands.length) return null;
  const rows = await cg<MarketRow[]>(`/coins/markets?vs_currency=usd&per_page=100&ids=${cands.slice(0, 60).map((x) => encodeURIComponent(x.c.id)).join(",")}`, 300_000).catch(() => [] as MarketRow[]);
  const m = new Map(rows.map((r) => [r.id, r]));
  const best = cands.map((x) => ({ ...x, r: m.get(x.c.id) })).sort((a, b) => (b.r?.total_volume ?? 0) - (a.r?.total_volume ?? 0))[0];
  if (!(best.r?.total_volume ?? 0)) return null;
  const ticker = best.c.symbol.toUpperCase().replace(/(B|X|ON)$/, "");
  return {
    address: best.c.platforms![PF]!, symbol: best.c.symbol, name: best.c.name, issuer: best.issuer, ticker, logo: best.r?.image ?? null,
    priceUsd: best.r?.current_price ?? null, volume24hUsd: best.r?.total_volume ?? 0, marketCapUsd: best.r?.market_cap ?? 0,
  };
}
