/**
 * Builds packages/core/src/data/bnb-warhol.json: every DefiLlama protocol with over $100k locked on BNB Chain, plus
 * every protocol DefiLlama listed on BNB Chain in the last 120 days, each with what a user can do through Warhol.
 * Each protocol's token is checked: it must be a BEP-20 on BNB Chain, Relay must quote 0.02 BNB into it (impact under
 * 10%), and relayToken must find the same contract by its ticker. Rules for Warhol's own integrations: bnb-warhol.ts.
 *   node --env-file=.env.local --import tsx scripts/bnb-warhol-map.ts
 * Keyless: DefiLlama, Relay and CoinGecko (a CoinGecko key from the env lifts its rate limit). Takes several minutes.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { getAddress } from "viem";
import { CATEGORY_LINE, DEFAULT_LINE, RULES, type WarholAct, type WarholEntry } from "../packages/core/src/bnb-warhol";
import { cg } from "../packages/core/src/coingecko";
import { erc20Info } from "../packages/core/src/evm";
import { KNOWN_TOKENS } from "../packages/core/src/relay-swap";
import { pickByName } from "../packages/core/src/token-names";

type Llama = { slug: string; name: string; category: string; url?: string; symbol?: string; address?: string | null; gecko_id?: string | null; chains?: string[]; chainTvls?: Record<string, number>; parentProtocolSlug?: string; listedAt?: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lc = (s: string) => s.toLowerCase();

const all = (await fetch("https://api.llama.fi/protocols").then((r) => r.json())) as Llama[];
const cutoff = Date.now() / 1000 - 120 * 86400;
const pick = all.filter((p) => (p.chainTvls?.Binance ?? 0) > 100_000 || (p.chains?.includes("Binance") && (p.listedAt ?? 0) > cutoff));
console.log(`${pick.length} protocols (${pick.filter((p) => (p.chainTvls?.Binance ?? 0) > 100_000).length} over $100k)`);

// the protocol's token on BNB Chain: DefiLlama's bsc address, else the same coin's BNB Chain contract on CoinGecko
const list = await cg<{ id: string; symbol: string; name: string; platforms?: Record<string, string | null> }[]>("/coins/list?include_platform=true", 86_400_000);
const byId = new Map(list.map((c) => [c.id, c]));
const byPlatformAddr = new Map<string, (typeof list)[number]>();
for (const c of list) for (const [pf, a] of Object.entries(c.platforms ?? {})) if (a) byPlatformAddr.set(`${pf}:${lc(a)}`, c);
const PF: Record<string, string> = { ethereum: "ethereum", eth: "ethereum", arbitrum: "arbitrum-one", base: "base", solana: "solana", avax: "avalanche", sonic: "sonic", tron: "tron", fantom: "fantom", heco: "huobi-token" };
function bscToken(p: Llama): string | null {
  const a = p.address ?? "";
  if (/^bsc:0x[0-9a-fA-F]{40}$/.test(a)) return a.slice(4);
  if (p.gecko_id) { const b = byId.get(p.gecko_id)?.platforms?.["binance-smart-chain"]; if (b) return b; }
  const m = a.match(/^(?:([a-z]+):)?(.+)$/);
  if (m) { const c = byPlatformAddr.get(`${PF[m[1] ?? "ethereum"] ?? m[1]}:${lc(m[2])}`); const b = c?.platforms?.["binance-smart-chain"]; if (b) return b; }
  return null;
}

const DUMMY = "0x000000000000000000000000000000000000dEaD";
async function routes(token: string, tries = 6): Promise<{ ok: boolean; impact: number | null; why?: string }> {
  for (let i = 0; i < tries; i++) {
    const r = await fetch("https://api.relay.link/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      user: DUMMY, recipient: DUMMY, originChainId: 56, destinationChainId: 56, originCurrency: "0x0000000000000000000000000000000000000000", destinationCurrency: token,
      tradeType: "EXACT_INPUT", amount: "20000000000000000",
    }) });
    if (r.status === 429) { if (i < tries - 1) await sleep(15000); continue; }
    const j = (await r.json().catch(() => ({}))) as { message?: string; details?: { currencyOut?: { amount?: string }; totalImpact?: { percent?: string } } };
    if (!r.ok) return { ok: false, impact: null, why: j.message ?? String(r.status) };
    const impact = Math.abs(Number(j.details?.totalImpact?.percent ?? 0));
    return { ok: BigInt(j.details?.currencyOut?.amount ?? "0") > 0n && impact < 10, impact, why: impact >= 10 ? `price impact ${impact.toFixed(1)}%` : undefined };
  }
  return { ok: false, impact: null, why: "rate limited" };
}
/**
 * When Relay rate-limits (keyless, shared IP), PancakeSwap's keyless quote API (swap.pancakeswap.com, aggregator over
 * BNB Chain DEXs) stands in as the liquidity check: a token it can price at under 10% impact is one Relay's aggregators
 * route too (27 of 29 tokens agreed on 15 Dec 2026: Relay refuses TORN, which PancakeSwap prices, and PancakeSwap missed xSolvBTC). The entry records which source checked it.
 */
async function pancakeRoutes(token: string): Promise<{ ok: boolean; impact: number | null; why?: string }> {
  const u = `https://swap.pancakeswap.com/v1/quote?chainId=56&tokenIn=0x0000000000000000000000000000000000000000&tokenOut=${token}&amount=20000000000000000&sources=agg`;
  for (let i = 0; i < 3; i++) {
    const r = await fetch(u, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r || r.status === 429) { await sleep(2000); continue; }
    const j = (await r.json().catch(() => ({}))) as { best?: { outputAmount?: string; priceImpactBps?: number } ; message?: string; error?: string };
    if (!r.ok || !j.best) return { ok: false, impact: null, why: `no DEX route (${j.message ?? j.error ?? r.status})` };
    const impact = Number(j.best.priceImpactBps ?? 0) / 100;
    return { ok: BigInt(j.best.outputAmount ?? "0") > 0n && impact < 10, impact, why: impact >= 10 ? `price impact ${impact.toFixed(1)}%` : undefined };
  }
  return { ok: false, impact: null, why: "rate limited" };
}

// token checks are slow (Relay and CoinGecko rate limits): CACHE=<file> keeps them between runs, so a stopped run resumes
const CACHE = process.env.CACHE;
const tokenCache = new Map<string, WarholEntry["token"] & { why?: string }>((CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) as [string, WarholEntry["token"] & { why?: string }][] : []).filter(([, v]) => v?.why !== "rate limited"));
const entries: WarholEntry[] = [];
const report: string[] = [];
for (const p of pick.sort((a, b) => (b.chainTvls?.Binance ?? 0) - (a.chainTvls?.Binance ?? 0))) {
  const rule = RULES[p.slug] ?? (p.parentProtocolSlug ? RULES[p.parentProtocolSlug] : undefined);
  let addr = rule?.token ?? bscToken(p);
  // a contract found through another chain's address must carry the protocol's own ticker (CoinGecko maps some to bridged copies)
  if (addr && !rule?.token && !/^bsc:/.test(p.address ?? "") && p.symbol && p.symbol !== "-") {
    const info = await erc20Info("bnb", addr).catch(() => null);
    if (!info || info.symbol.toUpperCase() !== p.symbol.toUpperCase()) addr = null;
  }
  let token: (WarholEntry["token"] & { why?: string }) | null = null;
  if (addr) {
    const key = lc(addr);
    if (!tokenCache.has(key)) {
      const info = await erc20Info("bnb", addr).catch(() => null);
      if (!info) tokenCache.set(key, { symbol: p.symbol ?? "?", address: getAddress(addr), routes: false, byName: false, why: "no BEP-20 contract there" });
      else {
        let r = await routes(addr, 1); let by = "Relay";
        if (r.why === "rate limited") { r = await pancakeRoutes(addr); by = "PancakeSwap quote"; } else await sleep(3000);
        // by name the way relayToken decides it (largest market cap; Warhol's own list first), without spending Relay calls
        const known = KNOWN_TOKENS.bnb?.[info.symbol.toUpperCase()];
        const named = known ? { address: known.address } : await pickByName(info.symbol, "binance-smart-chain").catch(() => null);
        tokenCache.set(key, { symbol: info.symbol, address: getAddress(addr), routes: r.ok, byName: Boolean(named && lc(named.address) === key), why: r.why, checkedBy: by } as WarholEntry["token"] & { why?: string });
        if (CACHE) writeFileSync(CACHE, JSON.stringify([...tokenCache].filter(([, v]) => v?.why !== "rate limited")));
        report.push(`${info.symbol.padEnd(10)} ${addr} [${by}] route=${r.ok ? "yes" : "NO"}${r.impact != null ? ` impact=${r.impact.toFixed(2)}%` : ""}${r.why ? ` (${r.why})` : ""} byName=${named ? (lc(named.address) === key ? "same" : `OTHER ${named.address}`) : "none"}`);
      }
    }
    token = tokenCache.get(key)!;
  }
  const acts = new Set<WarholAct>(rule?.acts ?? []);
  if (token?.routes) acts.add("swap its token");
  if (!acts.size || (acts.size === 1 && acts.has("read only"))) acts.clear(), acts.add("read only");
  else acts.delete("read only");
  const swapLine = token?.routes ? `Buy or sell ${token.symbol} on BNB Chain${token.byName ? " by name" : " by its contract address"}.` : "";
  const why = token && !token.routes ? ` Its token ${token.symbol} has no swap route on BNB Chain (${token.why ?? "none"}).` : "";
  const warhol = rule ? `${rule.how}${!rule.how.includes(token?.symbol ?? "\u0000") && swapLine ? " " + swapLine : ""}`
    : token?.routes ? `${swapLine} ${CATEGORY_LINE[p.category] ?? DEFAULT_LINE}`
    : `Read only. ${CATEGORY_LINE[p.category] ?? DEFAULT_LINE}${why}`;
  entries.push({
    slug: p.slug, name: p.name, category: p.category, tvlBnbUsd: Math.round(p.chainTvls?.Binance ?? 0), url: p.url || null,
    listedAt: p.listedAt ? new Date(p.listedAt * 1000).toISOString().slice(0, 10) : null,
    token: token ? { symbol: token.symbol, address: token.address, routes: token.routes, byName: token.byName, checkedBy: (token as { checkedBy?: string }).checkedBy ?? "Relay" } : null,
    acts: [...acts], warhol: warhol.trim(),
    try: rule?.try ?? (token?.routes ? `Buy $10 of ${token.byName ? token.symbol : token.address} on BNB` : null),
  });
  process.stdout.write(".");
}
console.log();
const out = { asOf: new Date().toISOString().slice(0, 10), source: "DefiLlama (api.llama.fi/protocols, BNB Chain TVL), tokens checked with Relay quotes and CoinGecko", entries };
writeFileSync(new URL("../packages/core/src/data/bnb-warhol.json", import.meta.url), JSON.stringify(out));
writeFileSync(process.env.REPORT ?? "/dev/null", report.join("\n"));
const c = (a: WarholAct) => entries.filter((e) => e.acts.includes(a)).length;
console.log(`${entries.length} entries; swap ${c("swap its token")}, lend ${c("lend")}, stake ${c("stake")}, launch ${c("launch")}, bet ${c("bet")}, partner card ${c("partner card")}, read only ${c("read only")}`);
console.log(`tokens checked ${tokenCache.size}; route ${[...tokenCache.values()].filter((t) => t.routes).length}; by name same ${[...tokenCache.values()].filter((t) => t.byName).length}`);
process.exit(0);
