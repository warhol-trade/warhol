import { env } from "./env";

/** Every number we return carries this, so Claude can cite it. */
export type Sourced<T> = T & { source: "CoinGecko"; asOf: string; url?: string };

const cache = new Map<string, { at: number; v: unknown }>();

/** GeckoTerminal is CoinGecko's on-chain API; its public tier needs no key. */
async function gt<T>(path: string, ttlMs = 60_000): Promise<T> {
  const key = "gt:" + path;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const res = await fetch("https://api.geckoterminal.com/api/v2" + path, { signal: AbortSignal.timeout(12_000), headers: { accept: "application/json" }, cache: "no-store" });
  if (!res.ok) {
    if (hit) return hit.v as T;
    throw new Error(`GeckoTerminal ${res.status}`);
  }
  const v = (await res.json()) as T;
  cache.set(key, { at: Date.now(), v });
  return v;
}

export async function cg<T>(path: string, ttlMs = 30_000): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const pro = env.coingeckoPlan === "pro" && env.coingeckoKey;
  const base = pro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const headers: Record<string, string> = { accept: "application/json" };
  if (env.coingeckoKey) headers[pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = env.coingeckoKey;
  let res: Response;
  try { res = await fetch(base + path, { headers, cache: "no-store", signal: AbortSignal.timeout(8_000) }); }
  catch (e) { if (hit) return hit.v as T; throw new Error(`CoinGecko did not answer in time on ${path.split("?")[0]}`); }
  if (res.status === 429) {
    if (hit) return hit.v as T; // hold the last real value rather than fail
    throw new Error("CoinGecko rate limit hit. Try again in a minute.");
  }
  if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${path.split("?")[0]}`);
  const v = (await res.json()) as T;
  cache.set(path, { at: Date.now(), v });
  return v;
}

const now = () => new Date().toISOString();
const num = (s: unknown) => (s == null ? null : Number(s));

export type TrendingCoin = {
  id: string; name: string; symbol: string; rank: number | null; priceUsd: number | null;
  change24hPct: number | null; marketCapUsd: string | null; volume24hUsd: string | null; image: string;
};

export async function trendingCoins(): Promise<Sourced<{ coins: TrendingCoin[] }>> {
  type R = { coins: { item: { id: string; name: string; symbol: string; market_cap_rank: number | null; small: string;
    data?: { price?: number; price_change_percentage_24h?: { usd?: number }; market_cap?: string; total_volume?: string } } }[] };
  const r = await cg<R>("/search/trending", 60_000);
  return {
    coins: r.coins.map(({ item }) => ({
      id: item.id, name: item.name, symbol: item.symbol.toUpperCase(), rank: item.market_cap_rank,
      priceUsd: item.data?.price ?? null, change24hPct: item.data?.price_change_percentage_24h?.usd ?? null,
      marketCapUsd: item.data?.market_cap ?? null, volume24hUsd: item.data?.total_volume ?? null, image: item.small,
    })),
    source: "CoinGecko", asOf: now(), url: "https://www.coingecko.com/en/highlights/trending-crypto",
  };
}

export type TrendingPool = {
  network: string; name: string; pool: string; baseToken: string | null; priceUsd: number | null;
  change1hPct: number | null; change24hPct: number | null; volume24hUsd: number | null; fdvUsd: number | null;
  buys24h: number | null; sells24h: number | null; createdAt: string | null; url: string;
};

/** Trending DEX pools. network = "solana", "eth", "base", "bsc"... or "all" for every chain. */
export async function trendingPools(network = "all", limit = 10): Promise<Sourced<{ network: string; pools: TrendingPool[] }>> {
  type P = { id: string; attributes: { name: string; address: string; base_token_price_usd: string; fdv_usd: string;
    pool_created_at: string; price_change_percentage: Record<string, string>; volume_usd: Record<string, string>;
    transactions: Record<string, { buys: number; sells: number }> }; relationships?: { base_token?: { data?: { id: string } }; network?: { data?: { id: string } } } };
  const path = network === "all" ? "/networks/trending_pools?page=1" : `/networks/${encodeURIComponent(network)}/trending_pools?page=1`;
  // with a key, CoinGecko's /onchain mirror; without one, GeckoTerminal's public API (same data)
  const r = env.coingeckoKey
    ? await cg<{ data: P[] }>("/onchain" + path, 60_000).catch(() => gt<{ data: P[] }>(path))
    : await gt<{ data: P[] }>(path);
  const pools = r.data.slice(0, limit).map((p) => {
    const net = p.relationships?.network?.data?.id ?? (network === "all" ? p.id.split("_")[0] : network);
    return {
      network: net, name: p.attributes.name, pool: p.attributes.address,
      baseToken: p.relationships?.base_token?.data?.id?.split("_").slice(1).join("_") ?? null,
      priceUsd: num(p.attributes.base_token_price_usd), change1hPct: num(p.attributes.price_change_percentage?.h1),
      change24hPct: num(p.attributes.price_change_percentage?.h24), volume24hUsd: num(p.attributes.volume_usd?.h24),
      fdvUsd: num(p.attributes.fdv_usd), buys24h: p.attributes.transactions?.h24?.buys ?? null,
      sells24h: p.attributes.transactions?.h24?.sells ?? null, createdAt: p.attributes.pool_created_at,
      url: `https://www.geckoterminal.com/${net}/pools/${p.attributes.address}`,
    };
  });
  return { network, pools, source: "CoinGecko", asOf: now(), url: "https://www.geckoterminal.com" };
}

export async function searchCoin(query: string): Promise<{ id: string; name: string; symbol: string; image: string | null } | null> {
  const r = await cg<{ coins: { id: string; name: string; symbol: string; market_cap_rank: number | null; large?: string; thumb?: string }[] }>(
    `/search?query=${encodeURIComponent(query)}`, 300_000);
  const q = query.toLowerCase();
  const exact = r.coins.find((c) => c.symbol.toLowerCase() === q || c.id === q || c.name.toLowerCase() === q);
  const c = exact ?? r.coins[0];
  return c ? { id: c.id, name: c.name, symbol: c.symbol.toUpperCase(), image: c.large || c.thumb || null } : null;
}

/**
 * A token's contract on one chain, by name or ticker: CoinGecko's search, exact matches first and the biggest by
 * market cap first, then the first whose coin page lists an address on `platform`. For names Relay's list misses.
 */
export async function tokenOnPlatform(query: string, platform: string): Promise<{ address: string; symbol: string; name: string; logo: string | null; rank: number | null } | null> {
  const r = await cg<{ coins: { id: string; name: string; symbol: string; market_cap_rank: number | null; large?: string; thumb?: string }[] }>(`/search?query=${encodeURIComponent(query)}`, 300_000).catch(() => null);
  if (!r?.coins?.length) return null;
  const q = query.trim().toLowerCase();
  const exact = r.coins.filter((c) => c.symbol.toLowerCase() === q || c.name.toLowerCase() === q || c.id === q);
  const pool = (exact.length ? exact : []).sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9)).slice(0, 4);
  for (const c of pool) {
    const d = await cg<{ platforms?: Record<string, string>; detail_platforms?: Record<string, { contract_address?: string }> }>(`/coins/${c.id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, 3_600_000).catch(() => null);
    const addr = d?.platforms?.[platform] || d?.detail_platforms?.[platform]?.contract_address;
    if (addr) return { address: addr, symbol: c.symbol.toUpperCase(), name: c.name, logo: c.large ?? c.thumb ?? null, rank: c.market_cap_rank };
  }
  return null;
}

export type TokenResearch = {
  id: string; name: string; symbol: string; image: string | null; priceUsd: number | null; marketCapUsd: number | null; rank: number | null;
  volume24hUsd: number | null; change1hPct: number | null; change24hPct: number | null; change7dPct: number | null;
  change30dPct: number | null; athUsd: number | null; athChangePct: number | null; fdvUsd: number | null;
  circulatingSupply: number | null; categories: string[]; chains: Record<string, string>; homepage: string | null;
  twitter: string | null; description: string;
};

export async function tokenResearch(idOrQuery: string): Promise<Sourced<TokenResearch> | null> {
  let id = idOrQuery.toLowerCase().trim();
  type C = { id: string; name: string; symbol: string; market_cap_rank: number | null; categories: string[];
    platforms: Record<string, string>; description: { en: string }; links: { homepage: string[]; twitter_screen_name: string }; image?: { large?: string; small?: string };
    market_data: Record<string, { usd?: number } | number | null> };
  let c: C | null = await cg<C>(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false`, 60_000).catch(() => null);
  if (!c) {
    const s = await searchCoin(idOrQuery);
    if (!s) return null;
    id = s.id;
    c = await cg<C>(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false`, 60_000);
  }
  const md = c.market_data as Record<string, { usd?: number } | number | null>;
  const usd = (k: string) => { const v = md[k]; return v && typeof v === "object" ? v.usd ?? null : null; };
  const n = (k: string) => { const v = md[k]; return typeof v === "number" ? v : null; };
  const pct = (k: string) => usd(`price_change_percentage_${k}_in_currency`);
  const desc = (c.description?.en ?? "").replace(/<[^>]+>/g, "").split(/\n/)[0].slice(0, 400);
  return {
    id: c.id, name: c.name, symbol: c.symbol.toUpperCase(), image: c.image?.large ?? c.image?.small ?? null, priceUsd: usd("current_price"), marketCapUsd: usd("market_cap"),
    rank: c.market_cap_rank, volume24hUsd: usd("total_volume"), change1hPct: pct("1h"), change24hPct: pct("24h"),
    change7dPct: pct("7d"), change30dPct: pct("30d"), athUsd: usd("ath"), athChangePct: usd("ath_change_percentage"),
    fdvUsd: usd("fully_diluted_valuation"), circulatingSupply: n("circulating_supply"), categories: (c.categories ?? []).filter(Boolean).slice(0, 6),
    chains: Object.fromEntries(Object.entries(c.platforms ?? {}).filter(([k, v]) => k && v).slice(0, 8)),
    homepage: c.links?.homepage?.find(Boolean) ?? null, twitter: c.links?.twitter_screen_name || null, description: desc,
    source: "CoinGecko", asOf: now(), url: `https://www.coingecko.com/en/coins/${c.id}`,
  };
}

/** Spot USD prices by CoinGecko id. Used by the price guard and the price tool. */
export async function prices(ids: string[]): Promise<Sourced<{ prices: Record<string, { usd: number; change24hPct: number | null; updatedAt: string }> }>> {
  const uniq = [...new Set(ids.map((i) => i.toLowerCase()))].slice(0, 50);
  const r = await cg<Record<string, { usd: number; usd_24h_change?: number; last_updated_at?: number }>>(
    `/simple/price?ids=${uniq.join(",")}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`, 20_000);
  const out: Record<string, { usd: number; change24hPct: number | null; updatedAt: string }> = {};
  for (const [k, v] of Object.entries(r)) {
    out[k] = { usd: v.usd, change24hPct: v.usd_24h_change ?? null, updatedAt: v.last_updated_at ? new Date(v.last_updated_at * 1000).toISOString() : now() };
  }
  return { prices: out, source: "CoinGecko", asOf: now() };
}

/** USD price of a token by contract (Solana mint by default; pass a chain's cgPlatform for EVM), from CoinGecko's contract lookup. Null when CoinGecko doesn't track it. */
export async function tokenPriceByContract(mint: string, platform = "solana"): Promise<number | null> {
  const r = await cg<Record<string, { usd?: number }>>(`/simple/token_price/${platform}?contract_addresses=${mint}&vs_currencies=usd`, 30_000).catch(() => null);
  if (!r) return null;
  const hit = r[mint] ?? r[mint.toLowerCase()];
  return hit?.usd ?? null;
}
