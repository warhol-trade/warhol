/**
 * Every place the user's money sits outside the plain wallet, from every app Warhol connects: perps accounts, lending,
 * vaults, staking, prediction markets. One list for the dashboard (Holdings, Home, the balance) and for the AI's
 * wallet and positions tools. Adding an app = one adapter below that turns its own reader into Place rows.
 *
 * Dollar values are real or absent: dollar coins count 1:1, BNB/ETH/SOL use live prices, anything else without a
 * price shows its amount and is left out of totals (never guessed). A reader that fails or is slow is skipped, and
 * the result says which, so the dashboard never shows a wrong total as if it were complete.
 */
import { CHAINS } from "./chains/registry";
import { prices } from "./coingecko";
import { phoenixAccount } from "./phoenix";
import { worldPositions } from "./world";
import { asterPositionsFor } from "./aster";
import { aaveForkPositions, aavePositions } from "./aave";
import { venusPositions } from "./venus";
import { listaPositions } from "./lista-lend";
import { vaultPositions } from "./vaults";
import { bnbStakePositions } from "./bnb-stake";
import { kaminoPositions } from "./kamino";
import { fortyTwoPositions } from "./fortytwo-account";
import { bnbPerpPositions } from "./bnb-perps";
import type { Account } from "./users";

export type PlaceKind = "perps" | "lending" | "vault" | "staking" | "predictions";
export type PlaceItem = { label: string; usd: number | null; detail?: string };
export type Place = {
  key: string; app: string; logo: string; kind: PlaceKind; chainName: string; chainLogo: string | null;
  usd: number; sub: string; items: PlaceItem[];
};
export type Places = { places: Place[]; usd: number; skipped: string[]; asOf: string };

const STABLES = new Set(["USDT", "USDC", "USD1", "FDUSD", "DAI", "USDS", "PYUSD", "USDG", "USDE", "LISUSD", "USDAT"]);
const NATIVE_CG: Record<string, string> = { BNB: "binancecoin", WBNB: "binancecoin", ETH: "ethereum", WETH: "ethereum", SOL: "solana" };
const SOL_LOGO = CHAINS.solana.logo, BNB_LOGO = CHAINS.bnb.logo;
const fmt = (n: number) => `$${n.toFixed(2)}`;
const amt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 2 : 4 });

/** Each app's reader with a time budget: a slow app is skipped and named, never waited on. */
async function within<T>(name: string, ms: number, p: Promise<T>, skipped: string[]): Promise<T | null> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const out = await Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms); })]);
  clearTimeout(t);
  if (out == null) skipped.push(name);
  return out as T | null;
}

const cache = new Map<string, { at: number; v: Places }>();

const building = new Map<string, Promise<Places>>();
const refresh = (acct: Account) => {
  const on = building.get(acct.userId);
  if (on) return on;
  const p = build(acct).then((v) => { cache.set(acct.userId, { at: Date.now(), v }); return v; }).finally(() => building.delete(acct.userId));
  building.set(acct.userId, p);
  return p;
};

/**
 * All places for this account. Fresh for 45 s; after that the last result answers at once while a new one is built
 * in the background (up to 10 minutes old), so the dashboard never waits on every app. The first read waits.
 */
export async function placesOf(acct: Account, opts: { fresh?: boolean } = {}): Promise<Places> {
  const hit = cache.get(acct.userId);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (!opts.fresh && hit && age < 45_000) return hit.v;
  if (!opts.fresh && hit && age < 600_000) { void refresh(acct).catch(() => null); return hit.v; }
  return refresh(acct);
}

async function build(acct: Account): Promise<Places> {
  const evm = acct.evmAddress, skipped: string[] = [], B = 9_000;
  const [px, phx, world, aster, aave, kinza, venus, lista, vaults, stakes, kamino, ft, hz] = await Promise.all([
    prices(Object.values(NATIVE_CG).filter((x, i, a) => a.indexOf(x) === i)).then((p) => p.prices).catch(() => ({} as Record<string, { usd: number }>)),
    within("Phoenix", B, phoenixAccount(acct.wallet), skipped),
    within("World", B, worldPositions(acct.wallet), skipped),
    evm ? within("Aster", B, asterPositionsFor(acct.userId, evm), skipped) : null,
    evm ? within("Aave", B, aavePositions(evm), skipped) : null,
    evm ? within("Aave forks", B, aaveForkPositions(evm), skipped) : null,
    evm ? within("Venus", B, venusPositions(evm), skipped) : null,
    evm ? within("Lista", B, listaPositions(evm), skipped) : null,
    evm ? within("Vaults", B, vaultPositions(evm), skipped) : null,
    evm ? within("BNB staking", B, bnbStakePositions(evm), skipped) : null,
    within("Kamino", B, kaminoPositions(acct.wallet), skipped),
    evm ? within("42", B, fortyTwoPositions(evm), skipped) : null,
    evm ? within("HertzFlow", B, bnbPerpPositions(evm), skipped) : null,
  ]);
  const usdOf = (symbol: string, amount: number): number | null => {
    const s = symbol.toUpperCase();
    if (STABLES.has(s)) return amount;
    const id = NATIVE_CG[s];
    return id && px[id]?.usd != null ? amount * px[id].usd : null;
  };
  const out: Place[] = [];
  const push = (p: Omit<Place, "usd" | "sub"> & { sub?: string }) => {
    if (!p.items.length) return;
    const usd = p.items.reduce((a, i) => a + (i.usd ?? 0), 0);
    out.push({ ...p, usd, sub: p.sub ?? p.items.map((i) => i.label).join(", ") });
  };

  // perps
  if (phx && (phx.portfolioValueUsd ?? 0) > 0.01) push({ key: "phoenix", app: "Phoenix", logo: "/protocols/phoenix.png", kind: "perps", chainName: "Solana", chainLogo: SOL_LOGO,
    sub: phx.positions.length ? `${phx.positions.length} open` : "Collateral",
    items: [{ label: phx.positions.length ? `${phx.positions.length} open` : "Collateral", usd: phx.portfolioValueUsd }] });
  if (aster && aster.usdt != null) {
    const pnl = aster.positions.reduce((a, p) => a + (p.unrealizedPnlUsd ?? 0), 0);
    if (aster.usdt + pnl > 0.005) push({ key: "aster", app: "Aster", logo: "/partners/aster.png", kind: "perps", chainName: "BNB Chain", chainLogo: BNB_LOGO,
      sub: aster.positions.length ? aster.positions.map((p) => `${p.side} ${p.symbol.replace(/USDT$/, "")} ${p.unrealizedPnlUsd != null ? (p.unrealizedPnlUsd >= 0 ? "+" : "-") + fmt(Math.abs(p.unrealizedPnlUsd)) : ""}`.trim()).join(", ") : "USDT in your Aster account",
      items: [{ label: "Aster account", usd: aster.usdt + pnl, detail: `${amt(aster.usdt)} USDT${aster.positions.length ? `, ${aster.positions.length} open` : ""}` }] });
  }
  if (hz?.positions.length) push({ key: "hertzflow", app: "HertzFlow", logo: "/partners/hertzflow.png", kind: "perps", chainName: "BNB Chain", chainLogo: BNB_LOGO,
    items: hz.positions.map((p) => ({ label: `${p.side} ${p.market}`, usd: p.marginUsd + (p.unrealizedPnlUsd ?? 0) })) });

  // lending and vaults
  const lend = (key: string, app: string, logo: string, rows: { symbol: string; amount: number; chainName?: string; chainLogo?: string; vaultName?: string }[] | null, kind: PlaceKind = "lending") => {
    if (!rows?.length) return;
    const byChain = new Map<string, typeof rows>();
    for (const r of rows) byChain.set(r.chainName ?? "BNB Chain", [...(byChain.get(r.chainName ?? "BNB Chain") ?? []), r]);
    for (const [chainName, rs] of byChain) push({ key: `${key}:${chainName}`, app, logo, kind, chainName, chainLogo: rs[0].chainLogo ?? BNB_LOGO,
      items: rs.map((r) => ({ label: `${amt(r.amount)} ${r.symbol}${r.vaultName ? ` (${r.vaultName})` : ""}`, usd: usdOf(r.symbol, r.amount) })) });
  };
  lend("aave", "Aave", "/protocols/aave.png", aave);
  if (kinza?.length) for (const venue of [...new Set(kinza.map((m) => m.venue ?? "Aave fork"))]) lend(`fork-${venue}`, venue, "/protocols/aave.png", kinza.filter((m) => (m.venue ?? "Aave fork") === venue));
  lend("venus", "Venus", "/partners/venus.png", venus);
  lend("lista", "Lista", "/partners/lista.png", lista);
  lend("vaults", "Vaults", "", vaults?.map((v) => ({ ...v, amount: v.amount + (v.coolingDown?.amount ?? 0) })) ?? null, "vault");
  if (kamino?.length) push({ key: "kamino", app: "Kamino", logo: "/protocols/kamino.png", kind: "lending", chainName: "Solana", chainLogo: SOL_LOGO,
    items: kamino.map((k) => ({ label: `${amt(k.amount)} ${k.symbol}`, usd: k.usd })) });

  // staking
  if (stakes?.length) {
    const p = px.binancecoin?.usd ?? null;
    push({ key: "bnb-stake", app: "BNB staking", logo: BNB_LOGO, kind: "staking", chainName: "BNB Chain", chainLogo: BNB_LOGO,
      items: stakes.map((s) => { const bnb = s.stakedBnb + s.unbonding.reduce((a, u) => a + u.bnb, 0); return { label: `${amt(bnb)} BNB with ${s.validator}`, usd: p != null ? bnb * p : null }; }) });
  }

  // prediction markets
  if (world?.length) push({ key: "world", app: "World", logo: "/protocols/world.png", kind: "predictions", chainName: "Solana", chainLogo: SOL_LOGO,
    sub: `${world.length} open`, items: world.map((b) => ({ label: b.title ?? "Bet", usd: b.valueUsd ?? null })) });
  const ftOpen = (ft?.rows ?? []).filter((r) => r.result === "open" || r.claimable);
  if (ftOpen.length) push({ key: "42", app: "42", logo: "/partners/42.png", kind: "predictions", chainName: "BNB Chain", chainLogo: BNB_LOGO,
    sub: `${ftOpen.length} open`, items: ftOpen.map((r) => ({ label: `${r.outcome}: ${r.title}`, usd: r.valueUsd })) });

  out.sort((a, b) => b.usd - a.usd);
  return { places: out, usd: out.reduce((a, p) => a + p.usd, 0), skipped, asOf: new Date().toISOString() };
}
