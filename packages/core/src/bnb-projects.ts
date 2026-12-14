/**
 * BNB Chain project lookup: every project on BNB Chain that DappBay (BNB Chain's own app directory) or DefiLlama
 * lists, plus new ones announced on X and the BNB Chain blog, with what each does, money locked, launch date,
 * DappBay's risk flags, and whether Warhol supports it. A snapshot (data/bnb-projects.json), loaded on first use.
 */
import { warholMap, type WarholEntry } from "./bnb-warhol";

type P = { n: string; g: string; w?: string; s: string; t?: number; v?: number; u?: string; x?: string; r?: string; d?: string; iw?: string; src: string };
type Data = { meta: { asOf: string; sources: string; count: number }; projects: P[] };
let data: Data | null = null;
async function load(): Promise<Data> {
  data ??= (await import("./data/bnb-projects.json")).default as unknown as Data;
  return data;
}
/** What Warhol can do with each project (bnb-warhol.ts; DefiLlama's BNB Chain protocols, tokens checked on Relay). */
async function acts(): Promise<Map<string, WarholEntry>> {
  const m = await warholMap().catch(() => null);
  return m?.byName ?? new Map();
}
const NOT_MAPPED = "Read only. Not in Warhol. If it has a token on BNB Chain, Warhol can buy it by its contract address.";

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

export type BnbProject = {
  name: string; group: string; whatItDoes: string; status: string; tvlOnBnbUsd: number | null; volume30dUsd: number | null;
  website: string | null; x: string | null; riskNote: string | null; launchedOrListed: string | null; inWarhol: string | null; source: string;
  /** What a user can do through Warhol today, in one line, the kinds of action, a phrase to try, and the token checked. */
  warhol: string; warholActions: string[]; warholTry: string | null; token: { symbol: string; address: string } | null;
};
const out = (p: P, w: Map<string, WarholEntry>): BnbProject => {
  const e = w.get(norm(p.n));
  return {
    name: p.n, group: p.g, whatItDoes: p.w ?? "", status: p.s, tvlOnBnbUsd: p.t ?? null, volume30dUsd: p.v ?? null,
    website: p.u ?? null, x: p.x ?? null, riskNote: p.r ?? null, launchedOrListed: p.d ?? null, inWarhol: p.iw ?? null, source: p.src,
    warhol: p.s === "Dead or rugged" ? "Read only. Dead or rugged." : e?.warhol ?? NOT_MAPPED, warholActions: p.s === "Dead or rugged" ? ["read only"] : e?.acts ?? ["read only"],
    warholTry: p.s === "Dead or rugged" ? null : e?.try ?? null, token: e?.token?.routes ? { symbol: e.token.symbol, address: e.token.address } : null,
  };
};
const canAct = (w: Map<string, WarholEntry>, p: P) => p.s !== "Dead or rugged" && Boolean(w.get(norm(p.n))?.acts.some((a) => a !== "read only"));

export async function bnbProjectGroups() {
  const d = await load();
  const c = new Map<string, number>();
  for (const p of d.projects) if (p.s !== "Dead or rugged") c.set(p.g, (c.get(p.g) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([group, live]) => ({ group, live }));
}

/**
 * Find projects by name (exact, then prefix, then contains), or by words in what they do, optionally within a group,
 * or the newest. Live projects with more money locked come first; dead or rugged ones only when asked by name.
 */
export async function findBnbProjects(o: { query?: string; group?: string; newest?: boolean; limit?: number; warholOnly?: boolean }) {
  const d = await load();
  const w = await acts();
  const lim = Math.min(25, o.limit ?? 8);
  const g = o.group ? norm(o.group) : null;
  let list = d.projects.filter((p) => (!g || norm(p.g).includes(g)) && (!o.warholOnly || canAct(w, p)));
  const q = o.query?.trim();
  const rank = (p: P) => (p.s === "Dead or rugged" ? 2 : p.s.startsWith("Live") ? 0 : 1);
  let hits: P[];
  if (q) {
    const nq = norm(q);
    const exact = list.filter((p) => norm(p.n) === nq);
    const prefix = list.filter((p) => norm(p.n).startsWith(nq) && !exact.includes(p));
    const inName = nq.length >= 3 ? list.filter((p) => norm(p.n).includes(nq) && !exact.includes(p) && !prefix.includes(p)) : [];
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    const inWhat = words.length ? list.filter((p) => p.s !== "Dead or rugged" && words.every((w) => (p.w ?? "").toLowerCase().includes(w) || p.g.toLowerCase().includes(w)) && !exact.includes(p) && !prefix.includes(p) && !inName.includes(p)) : [];
    const byMoney = (a: P, b: P) => rank(a) - rank(b) || (b.t ?? 0) - (a.t ?? 0) || (b.v ?? 0) - (a.v ?? 0);
    hits = [...exact.sort(byMoney), ...prefix.sort(byMoney), ...inName.sort(byMoney), ...inWhat.sort(byMoney)];
  } else if (o.newest) {
    const today = new Date().toISOString().slice(0, 10);
    hits = list.filter((p) => p.d && p.d <= today && p.s !== "Dead or rugged").sort((a, b) => (b.d! > a.d! ? 1 : -1));
  } else {
    hits = list.filter((p) => p.s !== "Dead or rugged").sort((a, b) => (b.t ?? 0) - (a.t ?? 0) || (b.v ?? 0) - (a.v ?? 0));
  }
  return { matched: hits.length, projects: hits.slice(0, lim).map((p) => out(p, w)), asOf: d.meta.asOf, sources: d.meta.sources, total: d.meta.count, warholMapped: w.size };
}
