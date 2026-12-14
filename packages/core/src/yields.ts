/**
 * Yield finder: the best supply, staking and pool yields on a chain, across every protocol DefiLlama tracks
 * (yields.llama.fi, free, refreshed hourly upstream). Read-only. Each row says whether Warhol can do it in one card,
 * and which tool to call, so the agent can go straight from "best USDT yield on BNB" to a prepare_* card.
 */
import { CHAINS } from "./chains/registry";
import { LISTA_VAULTS, listaRates } from "./lista-lend";
import { VENUS_MARKETS } from "./venus";
import { VAULTS, vaultRates } from "./vaults";
import { bnbValidators } from "./bnb-stake";
import { prices } from "./coingecko";

const LLAMA_CHAIN: Record<string, string> = {
  bnb: "BSC", base: "Base", ethereum: "Ethereum", arbitrum: "Arbitrum", optimism: "OP Mainnet", polygon: "Polygon", solana: "Solana", robinhood: "Robinhood Chain",
};

type Pool = {
  chain: string; project: string; symbol: string; tvlUsd: number; apyBase: number | null; apyReward: number | null; apy: number | null;
  pool: string; stablecoin: boolean; ilRisk: string; exposure: string; outlier: boolean; poolMeta: string | null; apyMean30d: number | null;
  /** set on rows Warhol adds itself (vaults DefiLlama does not track) */
  url?: string; vault?: string;
};

let cache: { at: number; pools: Pool[] } | null = null;
let inflight: Promise<Pool[]> | null = null;
/** DefiLlama's pools on Warhol's chains (cached 15 minutes): used by vaults.ts for vault rates. */
export const llamaPools = () => pools();
async function pools(): Promise<Pool[]> {
  if (cache && Date.now() - cache.at < 15 * 60_000) return cache.pools;
  inflight ??= fetch("https://yields.llama.fi/pools", { signal: AbortSignal.timeout(25_000) })
    .then((r) => { if (!r.ok) throw new Error(`DefiLlama yields answered ${r.status}`); return r.json(); })
    .then((j: { data: Pool[] }) => {
      // keep only Warhol's chains and the fields used here: the full list is about 10 MB
      const keep = new Set(Object.values(LLAMA_CHAIN));
      const list = j.data.filter((p) => keep.has(p.chain)).map((p) => ({
        chain: p.chain, project: p.project, symbol: p.symbol, tvlUsd: p.tvlUsd, apyBase: p.apyBase, apyReward: p.apyReward, apy: p.apy, pool: p.pool,
        stablecoin: p.stablecoin, ilRisk: p.ilRisk, exposure: p.exposure, outlier: p.outlier, poolMeta: p.poolMeta, apyMean30d: p.apyMean30d,
      }));
      cache = { at: Date.now(), pools: list };
      return list;
    })
    .finally(() => { inflight = null; });
  return inflight;
}

const NAMES: Record<string, string> = {
  "unitas-usdu": "Unitas", "plume-vaults": "Plume", "lista-lending": "Lista Lending", "lista-liquid-staking": "Lista staking", "venus-core-pool": "Venus",
  "aave-v3": "Aave v3", "kamino-lend": "Kamino", "uniswap-v3": "Uniswap v3", "uniswap-v4": "Uniswap v4", "pancakeswap-amm": "PancakeSwap", "pancakeswap-amm-v3": "PancakeSwap v3",
  "zerobase-cedefi": "Zerobase", "bitway-earn": "Bitway Earn", "jupiter-lend": "Jupiter Lend", "aero-slipstream": "Aerodrome Slipstream", "aerodrome-v1": "Aerodrome",
  "morpho-blue": "Morpho", "venus-flux": "Venus Flux", "venus-liquidity-hub": "Venus Liquidity Hub", "bnb-native-staking": "BNB Chain staking", "euler-v2": "Euler", "pendle-v2": "Pendle", "solv-basis-trading": "Solv", "binance-staked-eth": "Binance wBETH", "circle-usyc": "Circle USYC",
};
const nice = (slug: string) => NAMES[slug] ?? slug.split("-").map((w) => (w.length <= 3 && !/^(v\d|fi)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");

/** Whether Warhol can do this pool in one card, and how the agent asks for it. */
function inWarhol(chainKey: string, p: Pool, ours: { symbol: string; depositsUsd: number }[]): { how: string; tool: string; args: Record<string, unknown> } | null {
  const sym = p.symbol.toUpperCase();
  // ERC-4626 vaults on Warhol's checked list (vaults.ts): matched by DefiLlama project and symbol, or added by Warhol
  const vault = chainKey === "bnb" ? VAULTS.find((v) => (p.vault && v.address === p.vault) || (v.llama && v.llama.project === p.project && v.llama.symbol.toUpperCase() === sym)) : undefined;
  if (vault) return { how: vault.exit === "cooldown" ? `Deposit in ${vault.name} (${vault.cooldownDays}-day exit)` : `Deposit in ${vault.name}`, tool: "prepare_lend", args: { symbol: vault.symbol, venue: "vault", vault: vault.address } };
  if (chainKey === "bnb" && p.project === "venus-core-pool" && VENUS_MARKETS[sym]) return { how: "Lend on Venus", tool: "prepare_lend", args: { symbol: sym, venue: "venus" } };
  // Lista has several vaults per coin: only the ones Warhol deposits into (matched by the money in them)
  if (chainKey === "bnb" && p.project === "lista-lending" && LISTA_VAULTS[sym.replace(/^WBNB$/, "BNB")] && ours.some((v) => v.symbol === sym.replace(/^WBNB$/, "BNB") && Math.abs(v.depositsUsd - p.tvlUsd) <= Math.max(50_000, p.tvlUsd * 0.03))) return { how: "Lend on Lista", tool: "prepare_lend", args: { symbol: sym.replace(/^WBNB$/, "BNB"), venue: "lista" } };
  if (chainKey !== "solana" && p.project === "aave-v3" && ["USDC", "USDT"].includes(sym)) return { how: "Lend on Aave", tool: "prepare_lend", args: { symbol: sym, chain: chainKey } };
  if (chainKey === "solana" && p.project === "kamino-lend") return { how: "Lend on Kamino", tool: "prepare_lend", args: { symbol: p.symbol } };
  if (chainKey === "bnb" && p.project === "bnb-native-staking") return { how: "Stake BNB with validator BitLV", tool: "prepare_bnb_stake", args: { action: "delegate", validator: "BitLV" } };
  if (chainKey === "bnb" && p.project === "lista-liquid-staking") return { how: "Stake BNB into slisBNB", tool: "prepare_swap", args: { from: "BNB", to: "SLISBNB", chain: "bnb" } };
  if (chainKey === "solana" && ["jito-liquid-staking", "jupiter-staked-sol", "marinade-liquid-staking", "blazestake", "sanctum-infinity"].includes(p.project)) return { how: "Stake SOL", tool: "prepare_stake", args: {} };
  return null;
}

export type YieldRow = {
  project: string; projectSlug: string; symbol: string; meta: string | null; apyPct: number; apyBasePct: number | null; apyRewardPct: number | null; apy30dPct: number | null;
  tvlUsd: number; stablecoin: boolean; impermanentLoss: boolean; flags: string[]; outlier: boolean; url: string; inWarhol: { how: string; tool: string; args: Record<string, unknown> } | null;
};

export async function findYields(o: { chain?: string; token?: string; tokens?: string[]; stablecoinsOnly?: boolean; minTvlUsd?: number; limit?: number; inWarholOnly?: boolean; safe?: boolean }) {
  const chainKey = (o.chain ?? "bnb").toLowerCase().replace(/^bsc$/, "bnb");
  const lc = LLAMA_CHAIN[chainKey];
  if (!lc) throw new Error(`Yields are listed for ${Object.keys(LLAMA_CHAIN).join(", ")}. ${o.chain} is not one of them.`);
  const minTvl = o.minTvlUsd ?? 1_000_000;
  const tok = o.token?.trim().toUpperCase();
  const ours = chainKey === "bnb" ? (await listaRates().catch(() => [])).map((v) => ({ symbol: v.symbol, depositsUsd: v.depositsUsd })) : [];
  // vaults Warhol deposits into that DefiLlama does not track (Venus Liquidity Hub), with their estimated rate
  const extra: Pool[] = chainKey !== "bnb" ? [] : (await vaultRates().catch(() => [])).filter((r) => r.apyNote && r.apyPct != null).map((r) => ({
    chain: lc, project: "venus-liquidity-hub", symbol: r.symbol.toUpperCase(), tvlUsd: r.tvlUsd, apyBase: r.apyPct, apyReward: null, apy: r.apyPct, pool: "", stablecoin: true, ilRisk: "no", exposure: "single",
    outlier: false, poolMeta: `ERC-4626 vault, rate is an ${r.apyNote}`, apyMean30d: null, url: VAULTS.find((v) => v.address === r.vault)?.url, vault: r.vault,
  }));
  // native BNB staking with BitLV's validator (StakeHub reward records, last 7 days)
  if (chainKey === "bnb") {
    const [v, px] = await Promise.all([bnbValidators().then((l) => l.find((x) => x.name === "BitLV")).catch(() => undefined), prices(["binancecoin"]).then((x) => x.prices.binancecoin?.usd ?? 0).catch(() => 0)]);
    if (v && !v.jailed && v.aprPct != null) extra.push({ chain: lc, project: "bnb-native-staking", symbol: "BNB", tvlUsd: v.stakedBnb * px, apyBase: v.aprPct, apyReward: null, apy: v.aprPct, pool: "", stablecoin: false, ilRisk: "no", exposure: "single",
      outlier: false, poolMeta: `Validator BitLV, ${v.commissionPct}% commission; at least 1 BNB, 7 days to unstake`, apyMean30d: null, url: "https://www.bnbchain.org/en/bnb-staking" });
  }
  const all = [...(await pools()), ...extra].filter((p) => p.chain === lc && (p.apy ?? 0) > 0 && p.tvlUsd >= minTvl);
  const rows: YieldRow[] = all
    .filter((p) => !tok || p.symbol.toUpperCase().split("-").some((s) => s === tok || s === `W${tok}` || s.replace(/^W/, "") === tok))
    .filter((p) => !o.tokens?.length || (!p.symbol.includes("-") && o.tokens.some((t) => { const s = p.symbol.toUpperCase(); return s === t || s === `W${t}`; })))
    // safe: no pools that can lose value, no rates made mostly of reward tokens, no unusual rates, $10M+ locked
    .filter((p) => !o.safe || (p.ilRisk !== "yes" && !p.outlier && (p.apyReward ?? 0) <= (p.apyBase ?? 0) && p.tvlUsd >= 10_000_000 && (p.apy ?? 0) <= 30))
    .filter((p) => !o.stablecoinsOnly || p.stablecoin)
    .map((p) => {
      const flags: string[] = [];
      if (p.outlier) flags.push("unusual rate");
      if ((p.apy ?? 0) > 50) flags.push("very high, check the risk");
      if (p.ilRisk === "yes") flags.push("pool: price swings can cost you (impermanent loss)");
      if ((p.apyReward ?? 0) > (p.apyBase ?? 0)) flags.push("mostly paid in reward tokens");
      return {
        project: nice(p.project), projectSlug: p.project, symbol: p.symbol, meta: p.poolMeta, apyPct: p.apy ?? 0, apyBasePct: p.apyBase, apyRewardPct: p.apyReward, apy30dPct: p.apyMean30d,
        tvlUsd: p.tvlUsd, stablecoin: p.stablecoin, impermanentLoss: p.ilRisk === "yes", flags, url: p.url ?? `https://defillama.com/yields/pool/${p.pool}`, inWarhol: inWarhol(chainKey, p, ours), outlier: p.outlier || (p.apy ?? 0) > 50,
      };
    })
    .filter((r) => !o.inWarholOnly || r.inWarhol)
    // rank by a rate that is not a one-day spike: the lower of today's and the 30-day average, where there is one
    // unusual or very high rates go after the normal ones
    .sort((a, b) => Number(a.outlier) - Number(b.outlier) || Math.min(b.apyPct, b.apy30dPct ?? b.apyPct) - Math.min(a.apyPct, a.apy30dPct ?? a.apyPct));
  return { chain: chainKey, chainName: CHAINS[chainKey as keyof typeof CHAINS]?.name ?? lc, matched: rows.length, rows: rows.slice(0, Math.min(25, o.limit ?? 10)), minTvlUsd: minTvl };
}


/** What each kind of coin can earn as itself: the coin, its staked forms, and dollars. */
const SAME_KIND: Record<string, string[]> = {
  SOL: ["SOL", "JITOSOL", "MSOL", "JUPSOL", "BSOL", "INF", "BNSOL", "DSOL"],
  BNB: ["BNB", "SLISBNB", "ANKRBNB", "BNBX", "ASBNB", "WBNB"],
  ETH: ["ETH", "WETH", "WSTETH", "WEETH", "CBETH", "RETH", "EZETH"],
  POL: ["POL", "MATIC", "STMATIC", "MATICX"],
};
const DOLLARS = new Set(["USDC", "USDT", "USDG", "USD1", "FDUSD", "U", "PYUSD", "USDS", "DAI", "USDE", "SUSDE", "CASH"]);

export type Held = { chain: string; symbol: string; usd: number };
/**
 * Yields for what the user holds, on the chain it is on: each holding worth $1+ (largest first, up to 4) gets its
 * best few, honouring their preferences (chains, risk). Dollars find dollar yields; SOL, BNB and ETH also find their
 * liquid staking tokens.
 */
export async function yieldsForWallet(held: Held[], prefs: { chains?: string[]; otherChains?: string; risk?: string }, per = 3) {
  const allowed = prefs.otherChains === "no" && prefs.chains?.length ? new Set(prefs.chains) : null;
  const groups = new Map<string, { chain: string; kind: string; usd: number; symbols: Set<string> }>();
  for (const h of held) {
    if (h.usd < 1 || !LLAMA_CHAIN[h.chain] || (allowed && !allowed.has(h.chain))) continue;
    const sym = h.symbol.toUpperCase();
    const kind = DOLLARS.has(sym) ? "dollars" : Object.keys(SAME_KIND).find((k) => SAME_KIND[k].includes(sym)) ?? sym;
    const key = `${h.chain}:${kind}`;
    const g = groups.get(key) ?? { chain: h.chain, kind, usd: 0, symbols: new Set<string>() };
    g.usd += h.usd; g.symbols.add(sym);
    groups.set(key, g);
  }
  const top = [...groups.values()].sort((a, b) => b.usd - a.usd).slice(0, 4);
  const safe = prefs.risk === "safe";
  const out = await Promise.all(top.map(async (g) => {
    const y = g.kind === "dollars"
      ? await findYields({ chain: g.chain, stablecoinsOnly: true, tokens: [...DOLLARS], limit: per, safe })
      : await findYields({ chain: g.chain, tokens: SAME_KIND[g.kind] ?? [g.kind], limit: per, safe });
    return { chain: g.chain, chainName: y.chainName, holding: g.kind === "dollars" ? [...g.symbols].join(", ") : g.kind, holdingUsd: Math.round(g.usd * 100) / 100, rows: y.rows };
  }));
  return out;
}
