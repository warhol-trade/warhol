import "server-only";
import { cg } from "./coingecko";

/**
 * Pump coins from CoinGecko's on-chain data (GeckoTerminal): what is trending on pump.fun and
 * PumpSwap right now, what launched in the last minutes, and the most traded curves today.
 * Every coin carries its mint, so it can be charted or bought by exact address.
 */
export type MemeList = "trending" | "new" | "top";
export type MemeCoin = {
  mint: string; symbol: string; name: string; image: string | null;
  priceUsd: number | null; marketCapUsd: number | null; volume24hUsd: number | null; liquidityUsd: number | null;
  change1hPct: number | null; change24hPct: number | null; buys24h: number | null; sells24h: number | null;
  createdAt: string | null; ageMinutes: number | null; venue: "pump.fun curve" | "PumpSwap"; pairedWith: string;
  graduationPct: number | null; url: string;
};

type Pool = {
  attributes: {
    address: string; name: string; pool_created_at: string | null; base_token_price_usd: string | null; fdv_usd: string | null; market_cap_usd: string | null;
    reserve_in_usd: string | null; volume_usd: { h24?: string }; price_change_percentage: { h1?: string; h24?: string };
    transactions: { h24?: { buys?: number; sells?: number } }; launchpad_details?: { graduation_percentage?: number | null } | null;
  };
  relationships: { base_token: { data: { id: string } }; quote_token: { data: { id: string } }; dex: { data: { id: string } } };
};
type Inc = { id: string; attributes: { address: string; name: string; symbol: string; image_url: string | null } };
type Resp = { data: Pool[]; included?: Inc[] };

const PUMP_DEXES = new Set(["pump-fun", "pumpswap"]);
const n = (v: unknown) => (v == null || v === "" ? null : Number(v));

function toCoin(p: Pool, inc: Map<string, Inc>): MemeCoin {
  const a = p.attributes;
  const base = inc.get(p.relationships.base_token.data.id)?.attributes;
  const quote = inc.get(p.relationships.quote_token.data.id)?.attributes;
  const mint = base?.address ?? p.relationships.base_token.data.id.replace(/^solana_/, "");
  const created = a.pool_created_at;
  return {
    mint, symbol: (base?.symbol ?? a.name.split(" / ")[0]).toUpperCase(), name: base?.name ?? a.name.split(" / ")[0], image: base?.image_url && !base.image_url.includes("missing") ? base.image_url : null,
    priceUsd: n(a.base_token_price_usd), marketCapUsd: n(a.market_cap_usd) ?? n(a.fdv_usd), volume24hUsd: n(a.volume_usd.h24), liquidityUsd: n(a.reserve_in_usd),
    change1hPct: n(a.price_change_percentage.h1), change24hPct: n(a.price_change_percentage.h24),
    buys24h: a.transactions.h24?.buys ?? null, sells24h: a.transactions.h24?.sells ?? null,
    createdAt: created, ageMinutes: created ? Math.round((Date.now() - Date.parse(created)) / 60_000) : null,
    venue: p.relationships.dex.data.id === "pump-fun" ? "pump.fun curve" : "PumpSwap",
    pairedWith: quote?.symbol ?? a.name.split(" / ")[1] ?? "SOL",
    graduationPct: a.launchpad_details?.graduation_percentage ?? null,
    url: `https://pump.fun/coin/${mint}`,
  };
}

export async function memeCoins(list: MemeList, limit = 10): Promise<{ list: MemeList; coins: MemeCoin[]; source: string; asOf: string }> {
  const path = list === "new" ? "/onchain/networks/solana/new_pools?include=base_token,quote_token&page=1"
    : list === "top" ? "/onchain/networks/solana/dexes/pump-fun/pools?sort=h24_volume_usd_desc&include=base_token,quote_token&page=1"
    : "/onchain/networks/solana/trending_pools?include=base_token,quote_token&duration=1h&page=1";
  const r = await cg<Resp>(path, list === "new" ? 10_000 : 30_000);
  const inc = new Map((r.included ?? []).map((i) => [i.id, i]));
  const seen = new Set<string>();
  const coins = r.data
    .filter((p) => PUMP_DEXES.has(p.relationships.dex.data.id))
    .map((p) => toCoin(p, inc))
    .filter((c) => (seen.has(c.mint) ? false : (seen.add(c.mint), true)))
    .slice(0, Math.min(20, Math.max(1, limit)));
  // bonding-curve progress lives on the single-pool endpoint: fetch it for curve coins (in parallel, cached)
  await Promise.all(coins.map(async (c, i) => {
    if (c.venue !== "pump.fun curve" || i >= 8) return;
    const pool = r.data.find((p) => (inc.get(p.relationships.base_token.data.id)?.attributes.address ?? "") === c.mint);
    if (!pool) return;
    const one = await cg<{ data: Pool }>(`/onchain/networks/solana/pools/${pool.attributes.address}`, 30_000).catch(() => null);
    c.graduationPct = one?.data.attributes.launchpad_details?.graduation_percentage ?? null;
  }));
  return { list, coins, source: "CoinGecko on-chain (GeckoTerminal)", asOf: new Date().toISOString() };
}
