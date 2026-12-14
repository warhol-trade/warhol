/**
 * Read-only market data from partners with public APIs: Aster perps (fapi.asterdex.com, Binance-style) and Opinion
 * prediction markets on BNB Chain (proxy.opinion.trade openapi). Trading on them needs builder keys (see the plan).
 */
const ASTER = "https://fapi.asterdex.com/fapi/v1";
const OPINION = "https://proxy.opinion.trade:8443/openapi";

// partners rate-limit hard (Opinion answers 429 after a few calls): one answer per URL per minute
const memo = new Map<string, { at: number; v: unknown }>();
const get = async <T>(url: string): Promise<T> => {
  const hit = memo.get(url);
  if (hit && Date.now() - hit.at < 60_000) return hit.v as T;
  const v = await fetchJson<T>(url);
  memo.set(url, { at: Date.now(), v });
  if (memo.size > 500) memo.delete(memo.keys().next().value!);
  return v;
};
const fetchJson = async <T>(url: string): Promise<T> => {
  const r = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  return (await r.json()) as T;
};

export type ListRow = { title: string; sub: string; right: string; rightSub?: string; tone?: "ok" | "bad"; href?: string; img?: string | null };

type Tick = { symbol: string; lastPrice: string; priceChangePercent: string; quoteVolume: string };
export async function asterMarkets(query?: string): Promise<{ rows: ListRow[]; text: string }> {
  const all = await get<Tick[]>(`${ASTER}/ticker/24hr`);
  const q = query?.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const list = (q ? all.filter((t) => t.symbol.startsWith(q)) : all).sort((a, b) => Number(b.quoteVolume) - Number(a.quoteVolume)).slice(0, q ? 4 : 8);
  if (!list.length) throw new Error(`Aster has no market for "${query}".`);
  const funding = await Promise.all(list.map((t) => get<{ lastFundingRate: string }>(`${ASTER}/premiumIndex?symbol=${t.symbol}`).then((f) => Number(f.lastFundingRate) * 100).catch(() => null)));
  const rows = list.map((t, i): ListRow => {
    const ch = Number(t.priceChangePercent);
    return {
      title: t.symbol.replace(/USDT$|USDC$|USD1$/, (m) => ` / ${m}`), sub: `$${compact(Number(t.quoteVolume))} 24h volume${funding[i] != null ? `, funding ${funding[i]!.toFixed(4)}% / 8h` : ""}`,
      right: `$${Number(t.lastPrice).toLocaleString("en-US", { maximumFractionDigits: Number(t.lastPrice) < 1 ? 6 : 2 })}`, rightSub: `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%`, tone: ch >= 0 ? "ok" : "bad",
      href: `https://www.asterdex.com/en/futures/v1/${t.symbol}`,
    };
  });
  return { rows, text: rows.map((r) => `${r.title.replace(/\s/g, "")} ${r.right} (${r.rightSub}), ${r.sub}`).join("; ") };
}

type OpMarket = { marketId: number; marketTitle: string; labels: string[]; volume24h: string; volume: string; yesLabel: string; noLabel: string; yesTokenId: string; cutoffAt: number; thumbnailUrl?: string; slug?: string };
export async function opinionMarkets(query?: string): Promise<{ rows: ListRow[]; text: string }> {
  const res = await get<{ result: { list: OpMarket[] } }>(`${OPINION}/market?page=1&limit=40&status=activated&sortBy=5`);
  const q = query?.trim().toLowerCase();
  const list = (q ? res.result.list.filter((m) => m.marketTitle.toLowerCase().includes(q) || m.labels.some((l) => l.toLowerCase().includes(q))) : res.result.list)
    .sort((a, b) => Number(b.volume24h) - Number(a.volume24h)).slice(0, 6);
  if (!list.length) throw new Error(`No open Opinion market matches "${query}".`);
  const px = await Promise.all(list.map((m) => get<{ result: { price: string } }>(`${OPINION}/token/latest-price?token_id=${m.yesTokenId}`).then((p) => Number(p.result.price)).catch(() => null)));
  const rows = list.map((m, i): ListRow => ({
    title: m.marketTitle, sub: `${m.labels.slice(0, 2).join(", ") || "Market"} · $${compact(Number(m.volume))} traded · ends ${new Date(m.cutoffAt * 1000).toISOString().slice(0, 10)}`,
    right: px[i] != null ? `${Math.round(px[i]! * 100)}%` : "n/a", rightSub: m.yesLabel || "YES", img: m.thumbnailUrl ?? null,
    href: "https://app.opinion.trade",
  }));
  return { rows, text: rows.map((r) => `"${r.title}": ${r.rightSub} ${r.right} (${r.sub})`).join("; ") };
}

function compact(n: number) {
  return n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : n.toFixed(0);
}

/* ---------------- Pendle: fixed yields (PT) across chains; api-v2.pendle.finance, public ---------------- */
const PENDLE_CHAINS: { id: number; name: string; slug: string }[] = [
  { id: 1, name: "Ethereum", slug: "ethereum" }, { id: 56, name: "BNB Chain", slug: "bnbchain" },
  { id: 8453, name: "Base", slug: "base" }, { id: 42161, name: "Arbitrum", slug: "arbitrum" },
];
type PendleMarket = { name: string; address: string; expiry: string; details: { impliedApy?: number; liquidity?: number; aggregatedApy?: number } };
export async function pendleMarkets(query?: string): Promise<{ rows: ListRow[]; text: string }> {
  const all = (await Promise.all(PENDLE_CHAINS.map(async (c) => {
    const r = await get<{ markets: PendleMarket[] }>(`https://api-v2.pendle.finance/core/v1/${c.id}/markets/active`).catch(() => ({ markets: [] as PendleMarket[] }));
    return r.markets.map((m) => ({ ...m, chain: c }));
  }))).flat();
  const q = query?.trim().toLowerCase();
  const list = all
    .filter((m) => (m.details.liquidity ?? 0) >= 250_000 && (m.details.impliedApy ?? 0) > 0 && new Date(m.expiry).getTime() > Date.now() + 86_400_000)
    .filter((m) => !q || m.name.toLowerCase().includes(q) || m.chain.name.toLowerCase().includes(q))
    .sort((a, b) => (b.details.liquidity ?? 0) - (a.details.liquidity ?? 0)).slice(0, 8);
  if (!list.length) throw new Error(q ? `No Pendle market matches "${query}".` : "Pendle answered with no markets just now.");
  const rows = list.map((m): ListRow => ({
    title: m.name, sub: `${m.chain.name} · until ${m.expiry.slice(0, 10)} · $${compact(m.details.liquidity ?? 0)} liquidity`,
    right: `${((m.details.impliedApy ?? 0) * 100).toFixed(2)}%`, rightSub: "fixed APY", tone: "ok",
    href: `https://app.pendle.finance/trade/markets/${m.address}/swap?view=pt&chain=${m.chain.slug}`,
  }));
  return { rows, text: rows.map((r) => `${r.title} (${r.sub}): ${r.right} fixed`).join("; ") };
}

/* ---------------- Ethena: sUSDe staking yield; ethena.fi public endpoint ---------------- */
export async function ethenaYield(): Promise<{ rows: ListRow[]; text: string }> {
  const y = await get<Record<string, { value: number; lastUpdated: string }>>("https://ethena.fi/api/yields/protocol-and-staking-yield");
  const now = y.stakingYield?.value, avg30 = y.avg30dSusdeYield?.value, avg90 = y.avg90dSusdeYield?.value;
  if (now == null) throw new Error("Ethena answered without a yield just now.");
  const rows: ListRow[] = [
    { title: "sUSDe, staked USDe", sub: `Ethena · updated ${y.stakingYield.lastUpdated}`, right: `${now.toFixed(2)}%`, rightSub: "APY now", tone: "ok", href: "https://app.ethena.fi/earn", img: null },
    ...(avg30 != null ? [{ title: "30-day average", sub: "sUSDe", right: `${avg30.toFixed(2)}%`, rightSub: "APY", href: "https://app.ethena.fi/earn" } as ListRow] : []),
    ...(avg90 != null ? [{ title: "90-day average", sub: "sUSDe", right: `${avg90.toFixed(2)}%`, rightSub: "APY", href: "https://app.ethena.fi/earn" } as ListRow] : []),
  ];
  return { rows, text: `sUSDe pays ${now.toFixed(2)}% now (30-day ${avg30?.toFixed(2)}%, 90-day ${avg90?.toFixed(2)}%)` };
}
