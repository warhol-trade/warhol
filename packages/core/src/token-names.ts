/**
 * Tokens by name or ticker on an EVM chain, decided by money: CoinGecko's full coin list (every coin with its
 * contract on each chain, cached a day) gives every coin whose ticker, name or id matches, plus the tokens Relay
 * found with that exact ticker; the one with the largest market cap wins. This fixes three faults seen on
 * 15 Dec 2026 with 43 BNB Chain protocol tokens: short tickers that CoinGecko's search never returns (ID, LAND),
 * two verified tokens sharing a ticker (LAND: Outlanders and Landshare), and a ticker beating a well-known name
 * ("Four" is Four.meme's FORM, not a small token called FOUR). The coin's CoinGecko image fills a missing logo.
 */
import { cg } from "./coingecko";

type ListCoin = { id: string; symbol: string; name: string; platforms?: Record<string, string | null> };
type MarketRow = { id: string; image?: string; market_cap?: number | null; market_cap_rank?: number | null };

async function coinList(): Promise<ListCoin[]> {
  return cg<ListCoin[]>("/coins/list?include_platform=true", 86_400_000);
}

const lc = (s: string) => s.trim().toLowerCase();

export type NamedToken = { address: string; id: string; symbol: string; name: string; logo: string | null; rank: number | null; marketCapUsd: number };

/**
 * The coin a person most likely means by `query` on `platform` (CoinGecko platform id, e.g. "binance-smart-chain").
 * `alsoAddresses`: contracts Relay matched by exact ticker, so they compete on market cap too.
 * Returns null when no listed coin on that chain matches.
 */
export async function pickByName(query: string, platform: string, alsoAddresses: string[] = []): Promise<NamedToken | null> {
  const q = lc(query);
  if (!q) return null;
  const list = await coinList();
  const extra = new Set(alsoAddresses.map(lc));
  const cands = list.filter((c) => {
    const a = c.platforms?.[platform];
    if (!a || !/^0x[0-9a-fA-F]{40}$/.test(a)) return false;
    return lc(c.symbol) === q || lc(c.name) === q || c.id === q || extra.has(lc(a));
  }).slice(0, 60);
  if (!cands.length) return null;
  const rows = await cg<MarketRow[]>(`/coins/markets?vs_currency=usd&per_page=100&ids=${cands.map((c) => encodeURIComponent(c.id)).join(",")}`, 300_000).catch(() => [] as MarketRow[]);
  const m = new Map(rows.map((r) => [r.id, r]));
  const scored = cands.map((c) => ({ c, r: m.get(c.id) })).sort((a, b) => (b.r?.market_cap ?? 0) - (a.r?.market_cap ?? 0));
  const best = scored[0];
  // with no market data at all, only a coin whose ticker or name is exactly the query counts (not just a Relay match)
  if (!(best.r?.market_cap ?? 0) && !(lc(best.c.symbol) === q || lc(best.c.name) === q)) return null;
  return {
    address: best.c.platforms![platform]!, id: best.c.id, symbol: best.c.symbol.toUpperCase(), name: best.c.name,
    logo: best.r?.image ?? null, rank: best.r?.market_cap_rank ?? null, marketCapUsd: best.r?.market_cap ?? 0,
  };
}

/** CoinGecko's image for a contract on a chain (fills tokens Relay lists without a logo). */
export async function logoByAddress(platform: string, address: string): Promise<string | null> {
  const a = lc(address);
  const c = (await coinList().catch(() => [] as ListCoin[])).find((x) => lc(x.platforms?.[platform] ?? "") === a);
  if (!c) return null;
  const rows = await cg<MarketRow[]>(`/coins/markets?vs_currency=usd&ids=${encodeURIComponent(c.id)}`, 3_600_000).catch(() => [] as MarketRow[]);
  return rows[0]?.image ?? null;
}
