"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppState } from "@warhol/core/appstate";
import { clearBoot } from "./boot-cache";
import type { IntentView } from "@warhol/core/intents";
import { ago, compact, pct, shortAddr, usd } from "@warhol/core/format";
import { protocols } from "@warhol/core/config";
import { PARTNERS } from "@warhol/core/partners";
import dynamic from "next/dynamic";
import type { PrivyLogin } from "@warhol/core/privy";
import { Glyph } from "./Glyph";
import { BalanceChart } from "./BalanceChart";
import { ConnectButtons } from "@/components/site/ConnectButtons";
import { CopyRow, DepositByChain, DepositFromExchange, type DepositBoot } from "./Deposit";

/**
 * The Warhol app, laid out as Ryan's demo: a sidebar of seven sections, the cash card and
 * account at its foot, and each section a calm page of real numbers.
 */
import { SECTIONS, type Section } from "@warhol/core/sections";
import { TYPE_PICS } from "@warhol/core/pov/type-pics";
export type { Section };
type Deposit = DepositBoot;
type Toast = { id: number; text: string; bad?: boolean };

const NAV: { id: Section; label: string; group: "money" | "ai" }[] = [
  { id: "home", label: "Home", group: "money" },
  { id: "wallet", label: "Wallet", group: "money" },
  { id: "activity", label: "Activity", group: "money" },
  { id: "agents", label: "Agents", group: "ai" },
  { id: "approvals", label: "Approvals", group: "ai" },
  { id: "apps", label: "Apps", group: "ai" },
  { id: "limits", label: "Limits", group: "ai" },
  { id: "cards", label: "Cards", group: "ai" },
  { id: "points", label: "Points", group: "money" },
];
const TITLES: Record<Section, string> = { home: "Home", wallet: "Wallet", activity: "Activity", agents: "Agents", approvals: "Approvals", apps: "Apps", limits: "Limits", cards: "Cards", points: "Points" };

export function AppShell({ section, initial, connectorUrl, deposit, focusIntent, privy }: { section: Section; initial: AppState; connectorUrl: string; deposit: Deposit; focusIntent: string | null; privy: PrivyLogin & { fiat: boolean } }) {
  const [s, setS] = useState(initial);
  const [stale, setStale] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [menu, setMenu] = useState<null | "top" | "side">(null);
  const fails = useRef(0);

  const toast = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/app/state", { cache: "no-store" });
      if (r.status === 401) return window.location.assign("/login");
      if (!r.ok) throw new Error();
      const n = (await r.json()) as AppState;
      setS((p) => ({ ...n, balances: n.balances ?? p.balances, phoenix: n.phoenix ?? p.phoenix, totalUsd: n.totalUsd ?? p.totalUsd, tokens: n.tokens.length ? n.tokens : p.tokens }));
      setStale(!n.balances);
      fails.current = 0;
    } catch {
      fails.current++;
      setStale(true);
    }
  }, []);

  useEffect(() => { setS(initial); }, [initial]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    // live: every 4s while the tab is on screen (slower after errors), straight away when it comes back
    const loop = () => { t = setTimeout(async () => { if (document.visibilityState === "visible") await refresh(); loop(); }, Math.min(60_000, 4_000 * 2 ** fails.current)); };
    const back = () => { if (document.visibilityState === "visible") void refresh(); };
    loop();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [refresh]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as HTMLElement).closest(".ap-menu, .ap-me")) setMenu(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  const pending = s.intents.filter((i) => i.status === "needs_confirmation" || i.status === "needs_funding");
  // spendable: everything except money inside apps (perps accounts, lending, vaults, staking, bets)
  const walletUsd = s.totalUsd != null ? s.totalUsd - (s.places ?? []).reduce((a, p) => a + p.usd, 0) : null;
  const props = { s, stale, refresh, toast, connectorUrl, deposit, focusIntent, privy };

  return (
    <div className="ap-root">
      <aside className="ap-side">
        <Link href="/" className="ap-brand" aria-label="Warhol home">
          <span className="ap-brand-m"><img src="/brand/mark-light.svg" alt="" /></span>
          <b>Warhol</b>
          <span className="beta-tag">Beta</span>
        </Link>
        <nav className="ap-nav" aria-label="Wallet">
          {(["money", "ai"] as const).map((g) => (
            <div key={g} className="ap-grp">
              <span className="ap-grp-t">{g === "money" ? "Money" : "Your AI"}</span>
              {NAV.filter((n) => n.group === g).map((n) => (
                <Link key={n.id} href={n.id === "home" ? "/app" : `/app/${n.id}`} className={`ap-navi ${section === n.id ? "on" : ""}`} aria-current={section === n.id ? "page" : undefined}>
                  <Glyph name={n.id === "cards" ? "card" : n.id === "points" ? "star" : n.id} size={17} />
                  <span>{n.label}</span>
                  {n.id === "approvals" && pending.length > 0 && <em className="ap-badge">{pending.length}</em>}
                  {n.id === "agents" && s.agents.length > 0 && <em className="ap-count">{s.agents.length}</em>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="ap-foot">
          <div className="ap-cash">
            <span>Available</span>
            <b className="num">{walletUsd != null ? usd(walletUsd) : "Loading"}</b>
            <Link href="/app/wallet#add" className="ap-cash-add" aria-label="Add money"><Glyph name="plus" size={15} /></Link>
          </div>
          <button className="ap-me wide" onClick={() => setMenu(menu === "side" ? null : "side")} aria-haspopup="menu" aria-expanded={menu === "side"}>
            <img className="ap-av" src={s.me.avatar} alt="" />
            <span className="ap-me-t"><b className="ap-trunc">{s.me.name}</b><small>{s.me.via}</small></span>
            <Glyph name="dots" size={16} />
          </button>
          {menu === "side" && <AccountMenu s={s} where="side" toast={toast} refresh={refresh} />}
        </div>
      </aside>

      <div className="ap-col">
        <header className="ap-top">
          <div className="ap-crumb"><span>Warhol</span><i>/</i><b>{TITLES[section]}</b></div>
          <div className="ap-top-r">
            <Link href="/app/limits" className={`ap-state ${s.limits.paused ? "off" : "on"}`}>
              <i />{s.limits.paused ? "Agents paused" : `${s.agents.length} agent${s.agents.length === 1 ? "" : "s"} live`}
            </Link>
            <button className="ap-me" onClick={() => setMenu(menu === "top" ? null : "top")} aria-haspopup="menu" aria-expanded={menu === "top"}>
              <img className="ap-av sm" src={s.me.avatar} alt="" />
              <span className="ap-me-n ap-trunc">{s.me.name}</span>
              <span className="ap-role">Owner</span>
            </button>
            {menu === "top" && <AccountMenu s={s} where="top" toast={toast} refresh={refresh} />}
          </div>
        </header>
        <main className="ap-main">
          {section === "home" && <Home {...props} />}
          {section === "wallet" && <WalletPage {...props} />}
          {section === "agents" && <Agents {...props} />}
          {section === "approvals" && <Approvals {...props} items={pending} />}
          {section === "apps" && <Apps {...props} />}
          {section === "limits" && <Limits {...props} />}
          {section === "activity" && <ActivityPage {...props} />}
          {section === "cards" && <Cards {...props} />}
          {section === "points" && <PointsPage {...props} />}
        </main>
      </div>

      <div className="ap-toasts">
        {toasts.map((t) => (
          <button key={t.id} className={`ap-toast ${t.bad ? "bad" : ""}`} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>{t.text}</button>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- Account menu */

function AccountMenu({ s, where, toast, refresh }: { s: AppState; where: "top" | "side"; toast: (t: string, bad?: boolean) => void; refresh: () => Promise<void> }) {
  const [dark, setDark] = useState(false);
  const [pick, setPick] = useState(false);
  const choose = async (avatar: string) => {
    const r = await fetch("/api/app/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ avatar }) });
    if (!r.ok) return toast("Could not save your picture", true);
    toast("Picture updated.");
    setPick(false);
    void refresh();
  };
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const theme = (next: boolean) => {
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("warhol-theme", next ? "dark" : "light"); } catch {}
  };
  return (
    <div className={`ap-menu ${where}`} role="menu">
      <div className="ap-menu-h">
        <button className="ap-av-edit" onClick={() => setPick((v) => !v)} aria-label="Change picture" title="Change picture">
          <img className="ap-av lg" src={s.me.avatar} alt="" />
          <span><Glyph name="pen" size={11} /></span>
        </button>
        <span className="ap-me-t">
          <b className="ap-trunc">{s.me.name}</b>
          <small className="ap-trunc">{s.login.includes("@") ? s.login : `Signed in with ${s.me.via}`}</small>
        </span>
      </div>
      {pick && (
        <div className="ap-pick">
          <span className="ap-pick-t">Pick your character{s.cards.length ? " · yours first" : ""}</span>
          <div className="ap-pick-g ap-pick-scroll">
            {[...new Set([...s.cards.map((c) => c.img), ...TYPE_PICS.map(([, img]) => `/pov/types/${img}.webp`)])].map((a) => (
              <button key={a} className={s.me.avatar === a ? "on" : ""} onClick={() => choose(a)} aria-label="Use this character"><img src={a} alt="" loading="lazy" /></button>
            ))}
          </div>
        </div>
      )}
      <Link href="/app/wallet#add" className="ap-btn ap-menu-add" role="menuitem"><Glyph name="plus" size={15} />Add money</Link>
      <div className="ap-menu-sep" />
      <Link href="/app/wallet" className="ap-menu-i" role="menuitem"><Glyph name="wallet" size={16} />Wallet and deposits</Link>
      <Link href="/app/limits" className="ap-menu-i" role="menuitem"><Glyph name="limits" size={16} />Limits and address book</Link>
      <a href="https://github.com/warhol-trade/warhol#readme" target="_blank" rel="noreferrer" className="ap-menu-i" role="menuitem"><Glyph name="book" size={16} />How Warhol works<Glyph name="ext" size={13} className="ap-menu-ext" /></a>
      <div className="ap-menu-i static">
        <img className="ap-theme-ic" src={dark ? "/theme/moon.png" : "/theme/sun.png"} alt="" />Theme
        <span className="ap-mini-seg">
          <button className={!dark ? "on" : ""} onClick={() => theme(false)}><img src="/theme/sun.png" alt="" />Light</button>
          <button className={dark ? "on" : ""} onClick={() => theme(true)}><img src="/theme/moon.png" alt="" />Dark</button>
        </span>
      </div>
      <div className="ap-menu-sep" />
      <button className="ap-menu-i danger" role="menuitem" onClick={async () => { const res = await fetch("/api/auth/logout", { method: "POST" }); if (!res.ok) return; clearBoot(); window.location.assign("/"); }}>
        <Glyph name="logout" size={16} />Sign out
      </button>
    </div>
  );
}

type P = { s: AppState; stale: boolean; refresh: () => Promise<void>; toast: (t: string, bad?: boolean) => void; connectorUrl: string; deposit: Deposit; focusIntent: string | null; privy: PrivyLogin & { fiat: boolean } };

function PageHead({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="ap-ph">
      <div className="ap-ph-t">
        <h1 className="ap-h1">{title}</h1>
        {sub && <p className="ap-sub">{sub}</p>}
      </div>
      {children && <div className="ap-ph-a">{children}</div>}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/* ------------------------------------------------------------------ Home */
function Home({ s, stale, refresh, toast }: P) {
  const [range, setRange] = useState<"1W" | "1M" | "3M">("1M");
  const [hide, setHide] = useState(false);
  const [send, setSend] = useState(false);
  const [more, setMore] = useState(false);
  const series = useMemo(() => {
    const days = range === "1W" ? 7 : range === "1M" ? 30 : 90;
    const from = Date.now() - days * 86400_000;
    return s.series.filter((p) => new Date(p.at).getTime() >= from);
  }, [s.series, range]);
  const change = useMemo(() => {
    // measure from the first snapshot that had money in it, so a first deposit is not shown as "profit"
    const start = series.find((p) => p.usd > 0.01);
    if (s.totalUsd == null || !start || start === series[series.length - 1] || series.indexOf(start) > 0) return null;
    return s.totalUsd - start.usd;
  }, [series, s.totalUsd]);
  const pending = s.intents.filter((i) => i.status === "needs_confirmation" || i.status === "needs_funding");
  const week7 = s.spend7d.reduce((a, d) => a + d.usd, 0);
  const used = s.limits.perDayUsd ? s.spentToday / s.limits.perDayUsd : 0;
  const recent = s.intents.slice(0, more ? 12 : 4);
  const appsOn = APPS.filter((a) => s.limits.apps[a.key]);

  return (
    <>
      <div className="hm-hero">
        <div className="hm-bal">
          <div className="ap-lab">
            Total balance
            <button className="ap-eye" aria-label={hide ? "Show balance" : "Hide balance"} onClick={() => setHide((v) => !v)}><Glyph name={hide ? "eyeOff" : "eye"} size={14} /></button>
            {stale && <span className="ap-tag">stale</span>}
          </div>
          <div className={`hm-total num ${hide ? "blur" : ""}`}>{s.totalUsd != null ? usd(s.totalUsd) : "—"}</div>
          <div className="hm-chg">
            {change != null ? <span className={change >= 0 ? "up" : "down"}>{change >= 0 ? "+" : "-"}{usd(Math.abs(change))} · {range}</span> : <span className="mute">Wallet and Phoenix, live</span>}
          </div>
          <div className="ap-acts">
            <Link href="/app/wallet#add" className="ap-btn pri"><Glyph name="plus" size={15} />Add money</Link>
            <button className="ap-btn" onClick={() => setSend(true)}><Glyph name="out" size={15} />Withdraw</button>
            <Link href="/app/agents" className="ap-btn"><img className="ap-btn-mark" src="/brand/mark-light.svg" alt="" />Connect your AI</Link>
          </div>
        </div>
        <div className="hm-chart">
          <div className="ap-seg sm hm-range">
            {(["1W", "1M", "3M"] as const).map((r) => <button key={r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r}</button>)}
          </div>
          <BalanceChart points={series} height={160} />
        </div>
      </div>

      {pending.length > 0 && (
        <Link href="/app/approvals" className="hm-alert">
          <span className="hm-dot" />
          <b>{pending.length} {pending.length === 1 ? "move needs" : "moves need"} your decision</b>
          <span className="mute ap-trunc">{title(pending[0])}{pending.length > 1 ? ` and ${pending.length - 1} more` : ""}</span>
          <span className="hm-go">Review<Glyph name="chev" size={14} /></span>
        </Link>
      )}

      <div className="hm-two">
        <Allocation s={s} />
        <section className="ap-card">
          <h3 className="ap-h3">Today</h3>
          <div className="hm-row" style={{ marginTop: 14 }}>
            <span>One-tap budget used</span>
            <b className="num">{usd(s.spentToday)} <span className="mute">of {usd(s.limits.perDayUsd)}</span></b>
          </div>
          <div className="ap-meter"><i style={{ width: `${Math.min(100, Math.max(used > 0 ? 2 : 0, used * 100))}%` }} /></div>
          <div className="hm-row"><span>Per trade</span><b className="num">{usd(s.limits.perActionUsd)}</b></div>
          <div className="hm-row"><span>Agent spend, last 7 days</span><b className="num">{usd(week7)}</b></div>
          <Bars days={s.spend7d} />
        </section>
      </div>

      <div className="hm-conn">
        <Link href="/app/agents" className="hm-ci">
          <AiStack names={s.agents.map((a) => a.name)} onlyConnected />
          <span><b>{s.agents.length} {s.agents.length === 1 ? "agent" : "agents"} connected</b><small>{s.agents.length ? s.agents.map((a) => a.name).join(", ") : "Connect Claude or ChatGPT"}</small></span>
        </Link>
        <Link href="/app/apps" className="hm-ci">
          <span className="ap-logos">{appsOn.slice(0, 5).map((a) => <img key={a.key} src={a.logo} alt="" />)}</span>
          <span><b>{appsOn.length} of {APPS.length} apps on</b><small>{appsOn.map((a) => a.name).join(", ") || "All off"}</small></span>
        </Link>
        <Link href="/app/limits" className="hm-ci">
          <span className="hm-shield"><Glyph name="limits" size={16} /></span>
          <span><b>{s.limits.paused ? "Agents paused" : `${usd(s.limits.perActionUsd)} a trade`}</b><small>{usd(s.limits.perDayUsd)} a day · {s.limits.maxLeverage}x max</small></span>
        </Link>
      </div>

      <div className="ap-sech"><h2>Recent activity</h2><Link href="/app/activity">See all</Link></div>
      <ActivityList items={recent} empty="Nothing yet. Ask your AI to buy, stake or trade and it shows up here." />
      {s.intents.length > 4 && (
        <button className="hm-more" onClick={() => setMore((v) => !v)}>{more ? "Show less" : `Show more (${Math.min(12, s.intents.length) - 4})`}<Glyph name="chevDown" size={14} className={more ? "flip" : ""} /></button>
      )}

      {send && <SendSheet s={s} onClose={() => setSend(false)} refresh={refresh} toast={toast} />}
    </>
  );
}

function Chart({ points }: { points: { at: string; usd: number }[] }) {
  if (points.length < 2) {
    return <div className="ap-chart-empty">Your chart fills in as Warhol records your balance each hour.</div>;
  }
  const W = 500, H = 130, pad = 6;
  const xs = points.map((p) => new Date(p.at).getTime());
  const ys = points.map((p) => p.usd);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = (x: number) => pad + ((x - x0) / Math.max(1, x1 - x0)) * (W - pad * 2);
  const sy = (y: number) => H - pad - ((y - y0) / Math.max(1e-9, y1 - y0 || 1)) * (H - pad * 2);
  const line = points.map((p, i) => `${i ? "L" : "M"}${sx(xs[i]).toFixed(1)},${sy(p.usd).toFixed(1)}`).join("");
  const area = `${line}L${sx(x1).toFixed(1)},${H}L${sx(x0).toFixed(1)},${H}Z`;
  const last = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ap-chart" preserveAspectRatio="none" role="img" aria-label={`Balance from ${usd(points[0].usd)} to ${usd(last.usd)}`}>
      <defs>
        <linearGradient id="apg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--ap-accent)" stopOpacity="0.28" />
          <stop offset="1" stopColor="var(--ap-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#apg)" />
      <path d={line} fill="none" stroke="var(--ap-ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <circle cx={sx(x1)} cy={sy(last.usd)} r="3.5" fill="var(--ap-ink)" />
    </svg>
  );
}

const PALETTE = ["#ffc800", "#e2683c", "#2a9d8f", "#7a6ff0", "#9aa0a6", "#c9a227"];

function Allocation({ s }: { s: AppState }) {
  const [by, setBy] = useState<"asset" | "place">("asset");
  const solUsd = s.balances && s.solPriceUsd ? s.balances.sol * s.solPriceUsd : 0;
  const pxTotal = s.phoenix?.portfolioValueUsd ?? 0;
  const positions = s.phoenix?.positions ?? [];
  // each open position is its own slice, valued at what it is worth to you (margin + unrealized PnL)
  const posParts = positions.map((p) => ({ label: `${p.side === "long" ? "Long" : "Short"} ${p.symbol}${p.leverage ? ` ${p.leverage.toFixed(1)}x` : ""}`, usd: Math.max(0, (p.marginUsd ?? 0) + (p.unrealizedPnlUsd ?? 0)) }));
  const posUsd = posParts.reduce((a, x) => a + x.usd, 0);
  const CASHLIKE = ["USDC", "USDT", "CASH"];
  // each stablecoin by its own name: USDC, USDT, and CASH (World's settlement coin, where prediction winnings land)
  const STABLE_LABEL: Record<string, string> = { USDC: "USDC", USDT: "USDT", CASH: "CASH (World)" };
  const stableParts = s.tokens.filter((t) => CASHLIKE.includes(t.symbol)).map((t) => ({ label: STABLE_LABEL[t.symbol], usd: t.valueUsd ?? t.amount }));
  if (!stableParts.length && s.balances?.usdc) stableParts.push({ label: "USDC", usd: s.balances.usdc });
  // EVM chains (BNB Chain, Base, ...): one slice per coin, the same coin on several chains merged, USDT on BNB joins Solana USDT
  const evmParts: { label: string; usd: number }[] = [];
  for (const h of s.evm?.holdings ?? []) {
    const usdv = h.usd ?? (CASHLIKE.includes(h.symbol) ? h.amount : 0);
    if (usdv <= 0) continue;
    const into = CASHLIKE.includes(h.symbol) ? stableParts : evmParts;
    const hit = into.find((x) => x.label === h.symbol);
    if (hit) hit.usd += usdv; else into.push({ label: h.symbol, usd: usdv });
  }
  const tokens = s.tokens.filter((t) => !CASHLIKE.includes(t.symbol) && (t.valueUsd ?? 0) > 0.009);
  void posParts; void posUsd; void pxTotal;
  // money inside apps (places.ts): one slice per app and chain, named like "Aster" or "Venus, BNB Chain"
  const places = s.places ?? [];
  const placeParts = places.map((p) => ({ label: places.filter((x) => x.app === p.app).length > 1 ? `${p.app}, ${p.chainName}` : p.app, usd: p.usd }));
  let parts: { label: string; usd: number }[];
  if (by === "asset") {
    const base = [...stableParts, { label: "SOL", usd: solUsd }, ...evmParts, ...placeParts, ...tokens.map((t) => ({ label: t.symbol, usd: t.valueUsd ?? 0 }))];
    base.sort((a, b) => b.usd - a.usd);
    parts = base.length > 6 ? [...base.slice(0, 5), { label: "Other", usd: base.slice(5).reduce((a, b) => a + b.usd, 0) }] : base;
  } else {
    // the wallet itself by chain, then every app
    const byChain = new Map<string, number>();
    const solWallet = (s.tokens.length ? s.tokens.reduce((a, t) => a + (t.valueUsd ?? 0), 0) : s.balances?.usdc ?? 0) + solUsd;
    if (solWallet > 0) byChain.set("Solana wallet", solWallet);
    for (const h of s.evm?.holdings ?? []) byChain.set(`${h.chainName} wallet`, (byChain.get(`${h.chainName} wallet`) ?? 0) + (h.usd ?? 0));
    const base = [...[...byChain].map(([label, usd]) => ({ label, usd })), ...placeParts].sort((a, b) => b.usd - a.usd);
    parts = base.length > 6 ? [...base.slice(0, 5), { label: "Other", usd: base.slice(5).reduce((a, b) => a + b.usd, 0) }] : base;
  }
  parts = parts.filter((p) => p.usd > 0.009);
  const total = parts.reduce((a, p) => a + p.usd, 0);
  // the headline matches Total balance; slices under a cent are hidden, not subtracted
  const shown = s.totalUsd ?? total;
  let acc = 0;
  const C = 2 * Math.PI * 42;
  return (
    <section className="ap-card">
      <div className="hm-cardh">
        <h3 className="ap-h3">Allocation</h3>
        <div className="ap-seg sm">
          <button className={by === "asset" ? "on" : ""} onClick={() => setBy("asset")}>By asset</button>
          <button className={by === "place" ? "on" : ""} onClick={() => setBy("place")}>By place</button>
        </div>
      </div>
      {total <= 0 ? (
        <div className="ap-alloc">
          <Ring ratio={0} label="$0" sub="total" size={112} />
          <ul className="ap-legend">
            {[["USDC", PALETTE[0]], ["SOL", PALETTE[1]], ["Positions", PALETTE[2]]].map(([l, c]) => (
              <li key={l}><i style={{ background: c, opacity: 0.35 }} /><span className="ap-trunc">{l}</span><b className="num">$0.00</b><em className="num">0%</em></li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="ap-alloc">
          <svg viewBox="0 0 100 100" className="ap-donut" aria-hidden>
            <circle cx="50" cy="50" r="42" fill="none" stroke="var(--ap-soft)" strokeWidth="12" />
            {parts.map((p, i) => {
              const len = (p.usd / total) * C;
              const el = <circle key={p.label} cx="50" cy="50" r="42" fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="12" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} transform="rotate(-90 50 50)" />;
              acc += len;
              return el;
            })}
            <text x="50" y="47" textAnchor="middle" className="ap-donut-l">Total</text>
            <text x="50" y="60" textAnchor="middle" className="ap-donut-v">{shown >= 1000 ? "$" + compact(shown) : usd(shown)}</text>
          </svg>
          <ul className="ap-legend">
            {parts.map((p, i) => (
              <li key={p.label}>
                <i style={{ background: PALETTE[i % PALETTE.length] }} />
                <span className="ap-trunc">{p.label}</span>
                <b className="num">${p.usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
                <em className="num">{((p.usd / total) * 100).toFixed(1)}%</em>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** A progress ring: used share of a budget, the label in the middle. */
function Ring({ ratio, label, sub, size = 112 }: { ratio: number; label: string; sub: string; size?: number }) {
  const r = 42, C = 2 * Math.PI * r, f = Math.max(0, Math.min(1, ratio));
  const color = f >= 0.9 ? "var(--ap-down)" : "var(--ap-accent)";
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className="ap-ring" role="img" aria-label={`${label} ${sub}`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--ap-soft)" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--ap-rule)" strokeWidth="9" strokeDasharray="1 3.4" />
      {f > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${Math.max(2, f * C)} ${C}`} transform="rotate(-90 50 50)" className="ap-ring-arc" />}
      <text x="50" y="50" textAnchor="middle" className="ap-ring-v">{label}</text>
      <text x="50" y="63" textAnchor="middle" className="ap-ring-s">{sub}</text>
    </svg>
  );
}

/** A glowing arrow: green up for a long, red down for a short. */
function SideArrow({ side, size = 34 }: { side: "long" | "short"; size?: number }) {
  const up = side === "long";
  return (
    <span className={`ap-arrow ${up ? "up" : "dn"}`} style={{ width: size, height: size }} aria-label={up ? "Long" : "Short"}>
      <svg viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {up ? <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /> : <path d="M12 5v14M5.5 12.5 12 19l6.5-6.5" />}
      </svg>
    </span>
  );
}

const pnlUsd = (n: number | null | undefined) => {
  if (n == null) return "—";
  const a = Math.abs(n);
  if (a < 0.00005) return "$0.00";
  return `${n >= 0 ? "+" : "-"}$${a >= 1 ? a.toFixed(2) : a >= 0.01 ? a.toFixed(3) : a.toFixed(4)}`;
};
const sizeFmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 2 : n >= 1 ? 4 : 6 });

/** Open Phoenix positions: side, PnL in $ and %, size in the asset and in $, prices, liquidation distance, and a Close button. */
/** World prediction positions: side, market, contracts, what they are worth now and what they pay if right. */
function Bets({ s }: { s: AppState }) {
  return (
    <div className="ap-pos">
      {(s.bets ?? []).map((b) => {
        const up = (b.pnlUsd ?? 0) >= 0;
        return (
          <div key={b.mint} className="ap-posi">
            <a className="ap-pos-h" href={`https://world.xyz/event/${encodeURIComponent(b.eventTicker)}`} target="_blank" rel="noreferrer">
              <span className="ap-km"><img src="/protocols/world.png" alt="" /></span>
              <span className="ap-t">
                <b>{b.side.toUpperCase()} · {b.eventTitle ?? b.title}</b>
                <small>{b.contracts.toLocaleString("en-US", { maximumFractionDigits: 2 })} contracts{b.title && b.eventTitle ? ` · ${b.title}` : ""} · pays {usd(b.contracts)} if right{b.status === "determined" ? " · decided, pays out by itself" : ""}</small>
              </span>
              <span className="ap-pos-pnl">
                <b>{b.valueUsd != null ? usd(b.valueUsd) : "—"}</b>
                <small className={up ? "up" : "down"}>{b.pnlUsd != null ? pnlUsd(b.pnlUsd) : ""}</small>
              </span>
            </a>
          </div>
        );
      })}
    </div>
  );
}

function Positions({ s, refresh, toast, flush = false }: { s: AppState; refresh: () => Promise<void>; toast: (t: string, bad?: boolean) => void; flush?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = s.phoenix?.positions ?? [];
  const close = async (sym: string) => {
    setBusy(sym);
    try {
      const r = await fetch("/api/app/intent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "close", symbol: sym }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      const it = b.intent as IntentView;
      toast(it.status === "done" ? `${sym} closed. USDC is back in your wallet.` : it.reason ?? it.error ?? `Status: ${it.status}`, it.status !== "done");
    } catch (e) { toast((e as Error).message || "Could not close", true); }
    setBusy(null); setAsk(null);
    void refresh();
  };
  return (
    <div className={`ap-pos ${flush ? "flush" : ""}`}>
      {list.map((p) => {
        const key = p.symbol + p.subaccount;
        const up = (p.unrealizedPnlUsd ?? 0) >= 0;
        const move = p.entryPrice && p.markPrice ? ((p.markPrice - p.entryPrice) / p.entryPrice) * 100 : null;
        const away = p.liquidationPrice && p.markPrice ? Math.abs((p.markPrice - p.liquidationPrice) / p.markPrice) * 100 : null;
        const isOpen = open === key || list.length === 1;
        return (
          <div key={key} className={`ap-posi ${isOpen ? "open" : ""}`}>
            <button className="ap-pos-h" onClick={() => setOpen(open === key ? null : key)} aria-expanded={isOpen}>
              <SideArrow side={p.side} />
              <span className="ap-t">
                <b>{p.side === "long" ? "Long" : "Short"} {p.symbol}{p.leverage ? <em className="ap-lev">{p.leverage.toFixed(1)}x</em> : null}</b>
                <small>{sizeFmt(p.size)} {p.symbol}{p.notionalUsd != null ? ` · ${usd(p.notionalUsd)}` : ""}</small>
              </span>
              <span className="ap-pos-pnl">
                <b className={up ? "up" : "down"}>{pnlUsd(p.unrealizedPnlUsd)}</b>
                <small className={up ? "up" : "down"}>{p.pnlPct != null ? `${p.pnlPct >= 0 ? "+" : ""}${p.pnlPct.toFixed(2)}%` : ""}</small>
              </span>
            </button>
            {isOpen && (
              <div className="ap-pos-b">
                <div className="ap-pos-grid">
                  <div><span>Entry</span><b className="num">{usd(p.entryPrice)}</b></div>
                  <div><span>Mark</span><b className="num">{usd(p.markPrice)}{move != null && <small className={move >= 0 ? "up" : "down"}> {move >= 0 ? "+" : ""}{move.toFixed(2)}%</small>}</b></div>
                  <div><span>Liquidation</span><b className="num">{p.liquidationPrice ? usd(p.liquidationPrice) : "—"}{away != null && <small> {away.toFixed(0)}% away</small>}</b></div>
                  <div><span>Margin</span><b className="num">{p.marginUsd != null ? usd(p.marginUsd) : "—"}</b></div>
                  <div><span>Size</span><b className="num">{sizeFmt(p.size)} {p.symbol}</b></div>
                  <div><span>Funding owed</span><b className="num">{pnlUsd(p.fundingOwedUsd ?? 0)}</b></div>
                </div>
                {away != null && (
                  <div className="ap-liq" title="How far the price can move before liquidation">
                    <i style={{ width: `${Math.max(4, Math.min(100, away))}%` }} />
                  </div>
                )}
                <div className="ap-pos-a">
                  {ask === key ? (
                    <>
                      <span className="ap-pos-q">Close {p.side === "long" ? "long" : "short"} {p.symbol} at market?</span>
                      <button className="ap-btn" onClick={() => setAsk(null)} disabled={busy === p.symbol}>Keep it</button>
                      <button className="ap-btn danger-fill" onClick={() => close(p.symbol)} disabled={busy === p.symbol}>{busy === p.symbol ? "Closing…" : "Close position"}</button>
                    </>
                  ) : (
                    <>
                      <button className="ap-btn" onClick={() => setAsk(key)}>Close position</button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Meter({ label, value, ratio, hideBar = false }: { label: string; value: string; ratio: number; hideBar?: boolean }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div className="ap-row-sb"><span>{label}</span><b className="num">{value}</b></div>
      {!hideBar && <div className="ap-bar"><i style={{ width: `${Math.min(100, Math.max(ratio > 0 ? 3 : 0, ratio * 100))}%` }} /></div>}
    </div>
  );
}

function Bars({ days }: { days: { day: string; usd: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.usd));
  return (
    <div className="ap-bars">
      {days.map((d, i) => (
        <div key={d.day} className="ap-barcol" title={`${d.day}: ${usd(d.usd)}`}>
          <div className="ap-barwrap"><i className={i === days.length - 1 ? "today" : ""} style={{ height: `${d.usd > 0 ? Math.max(6, (d.usd / max) * 100) : 3}%` }} /></div>
          <span>{"SMTWTFS"[new Date(d.day + "T12:00:00Z").getUTCDay()]}</span>
        </div>
      ))}
    </div>
  );
}

const AI_LOGOS: [RegExp, string][] = [[/claude/i, "claude"], [/chatgpt|openai|gpt/i, "chatgpt"], [/gemini/i, "gemini"], [/cursor|grok/i, "grok"], [/perplexity/i, "perplexity"]];
function aiLogo(name: string) {
  return AI_LOGOS.find(([r]) => r.test(name))?.[1] ?? null;
}
function AiStack({ names, onlyConnected = false }: { names: string[]; onlyConnected?: boolean }) {
  const own = [...new Set(names.map(aiLogo).filter(Boolean))] as string[];
  // with onlyConnected, show just the AIs that are connected (all three, faded, when none are)
  const show = onlyConnected && own.length ? own.slice(0, 4) : own.concat(["claude", "chatgpt", "gemini"].filter((x) => !own.includes(x))).slice(0, 3);
  return (
    <span className={`ap-ais ${onlyConnected && !own.length ? "faded" : ""}`} aria-hidden>
      {show.map((k) => <i key={k}><img src={`/ai/${k}.svg`} alt="" /></i>)}
    </span>
  );
}
function AiBadge({ name }: { name: string }) {
  const k = aiLogo(name);
  return <span className="ap-gi ap-ai1">{k ? <img src={`/ai/${k}.svg`} alt="" /> : <img src="/brand/mark-light.svg" alt="" />}</span>;
}

function Row({ href, icon, title, sub, right, wide = false }: { href: string; icon: React.ReactNode; title: string; sub: string; right: string; wide?: boolean }) {
  return (
    <Link href={href} className="ap-rowi">
      <span className={wide ? "ap-gi-wide" : "ap-gi"}>{icon}</span>
      <span className="ap-t"><b>{title}</b><small className="ap-trunc">{sub}</small></span>
      <span className="ap-r">{right}</span>
      <Glyph name="chev" size={14} className="ap-chev" />
    </Link>
  );
}

/* ---------------------------------------------------------------- Wallet */
/** One line of the wallet: a coin (merged across chains) or a position. */
type Row = { key: string; name: string; sub: string; logo: string | null; chains: string[]; usd: number; amount?: number };
const STABLE = new Set(["USDC", "USDT", "USDG", "CASH", "USDS", "DAI"]);

function walletRows(s: AppState): { cash: Row; coins: Row[]; positions: Row[] } {
  const solLogo = "/chains/solana.png";
  const chainsOf = new Map<string, Set<string>>();
  let cashUsd = 0;
  const coins = new Map<string, Row>();
  const add = (sym: string, name: string, logo: string | null, chainLogo: string, amount: number, usd: number) => {
    if (STABLE.has(sym.toUpperCase())) {
      cashUsd += usd;
      (chainsOf.get("cash") ?? chainsOf.set("cash", new Set()).get("cash")!).add(chainLogo);
      return;
    }
    const r = coins.get(sym) ?? { key: sym, name, sub: "", logo, chains: [], usd: 0, amount: 0 };
    r.usd += usd; r.amount! += amount;
    if (!r.chains.includes(chainLogo)) r.chains.push(chainLogo);
    coins.set(sym, r);
  };
  const solTokens = s.tokens.length ? s.tokens : [{ symbol: "USDC", name: "USD Coin", icon: "/tokens/usdc.png", amount: s.balances?.usdc ?? 0, valueUsd: s.balances?.usdc ?? 0, mint: "usdc" }];
  for (const t of solTokens) add(t.symbol, t.name, t.icon, solLogo, t.amount, t.valueUsd ?? 0);
  if (s.balances && s.solPriceUsd) add("SOL", "Solana", "/protocols/solana.png", solLogo, s.balances.sol, s.balances.sol * s.solPriceUsd);
  for (const h of s.evm?.holdings ?? []) add(h.symbol, h.name, h.logo, h.chainLogo, h.amount, h.usd ?? 0);
  const list = [...coins.values()].map((r) => ({ ...r, sub: `${r.amount!.toLocaleString("en-US", { maximumFractionDigits: r.amount! >= 100 ? 0 : 4 })} ${r.key}` })).sort((a, b) => b.usd - a.usd);
  const cashChains = [...(chainsOf.get("cash") ?? [])];
  const positions: Row[] = [];
  // every app the money sits in, from places.ts: "Perps on Aster", "Lending on Venus", "Predictions on 42", ...
  const KIND: Record<string, string> = { perps: "Perps", lending: "Lending", vault: "Vault", staking: "Staking", predictions: "Predictions" };
  for (const p of s.places ?? []) positions.push({ key: p.key, name: `${KIND[p.kind] ?? ""} on ${p.app}`.trim(), sub: p.sub, logo: p.logo || null, chains: p.chainLogo ? [p.chainLogo] : [], usd: p.usd });
  return { cash: { key: "cash", name: "Cash", sub: "Dollars, ready to spend", logo: null, chains: cashChains, usd: cashUsd }, coins: list, positions };
}

const money = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }));
function Coin({ r }: { r: Row }) {
  return (
    <div className="wl-row">
      <span className="wl-ic">
        {r.logo ? <img src={r.logo} alt="" /> : <b>{r.key.slice(0, 2)}</b>}
        {r.chains.length > 0 && <span className="wl-chs">{r.chains.slice(0, 3).map((c) => <img key={c} src={c} alt="" />)}</span>}
      </span>
      <span className="wl-t"><b>{r.name}</b><small>{r.sub}</small></span>
      <span className="wl-v num">{money(r.usd)}</span>
    </div>
  );
}

export function WalletPage({ s, deposit, privy, toast, refresh }: P) {
  const [send, setSend] = useState(false);
  const [hide, setHide] = useState(false);
  const [add, setAdd] = useState<null | "crypto" | "exchange" | "card">(null);
  useEffect(() => {
    const h = location.hash.slice(1);
    if (h === "add") setAdd("crypto");
    if (h === "key") setTimeout(() => document.getElementById(h)?.scrollIntoView({ block: "start" }), 50);
  }, []);
  useEffect(() => {
    if (!add) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target as HTMLElement).closest?.(".csel")) setAdd(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [add]);
  const onReceived = useCallback(() => { toast("Money in. Nice."); void refresh(); }, [toast, refresh]);
  const total = s.totalUsd ?? 0;
  const [whole, cents] = money(total).replace("<$0.01", "$0.00").split(".");
  const empty = total < 0.01;
  const goAdd = (t: "crypto" | "exchange" | "card") => setAdd(t);
  return (
    <div className="wp">
      <section className="wp-bal">
        <div className="wp-bal-l">
          <div className="wl-lab">
            Balance
            <button className="ap-eye" aria-label={hide ? "Show balance" : "Hide balance"} onClick={() => setHide((v) => !v)}><Glyph name={hide ? "eyeOff" : "eye"} size={14} /></button>
          </div>
          <div className={`wl-total num ${hide ? "blur" : ""}`}>{whole}<span>.{cents ?? "00"}</span></div>
          <p className="wp-sub">{empty ? "Add a few dollars, then tell your AI what to do with them." : "One balance on every chain. No gas coin needed: fees come out of your dollars."}</p>
        </div>
        <div className="wp-acts">
          <button className="wp-act pri" onClick={() => goAdd("crypto")}><Glyph name="plus" size={17} />Add money</button>
          <button className="wp-act" onClick={() => setSend(true)}><Glyph name="out" size={17} />Send</button>
          <button className="wp-act" onClick={() => goAdd("card")}><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={APPLE} /></svg>Buy</button>
        </div>
      </section>

      <Holdings s={s} hide={hide} />

      <div className="wp-grid two">
        <MyAddresses deposit={deposit} toast={toast} />
        <Security hasEvm={Boolean(deposit.evm)} toast={toast} />
      </div>

      {((s.phoenix?.positions.length ?? 0) > 0 || (s.bets?.length ?? 0) > 0) && (
        <section className="wp-card">
          <div className="wp-h"><h2>Open positions</h2></div>
          {(s.phoenix?.positions.length ?? 0) > 0 && <Positions s={s} refresh={refresh} toast={toast} />}
          {(s.bets?.length ?? 0) > 0 && <Bets s={s} />}
        </section>
      )}

      {send && <SendSheet s={s} onClose={() => setSend(false)} refresh={refresh} toast={toast} />}
      {add && (
        <div className="ap-sheet" role="dialog" aria-modal="true" aria-label="Add money" onClick={(e) => e.target === e.currentTarget && setAdd(null)}>
          <div className="ap-sheet-in wp-modal">
            <div className="wp-modal-h">
              <h3>Add money</h3>
              <div className="ap-seg" role="tablist" aria-label="How">
                <button role="tab" aria-selected={add === "crypto"} className={add === "crypto" ? "on" : ""} onClick={() => setAdd("crypto")}>Crypto</button>
                <button role="tab" aria-selected={add === "card"} className={add === "card" ? "on" : ""} onClick={() => setAdd("card")}>Card</button>
              </div>
              <button className="ap-x" aria-label="Close" onClick={() => setAdd(null)}><I d="M6 6l12 12M18 6L6 18" /></button>
            </div>
            {add === "crypto" && <DepositByChain deposit={deposit} onReceived={onReceived} />}
            {add === "card" && (privy.appId ? <BuyCard appId={privy.appId} address={deposit.solana.address} toast={toast} /> : <p className="ap-empty">Card and Apple Pay are being switched on. For now, send crypto from an exchange or another wallet.</p>)}
          </div>
        </div>
      )}
    </div>
  );
}

/** What the user holds: cash (every dollar coin on every chain as one line), then each coin, then open positions. */
function Holdings({ s, hide }: { s: AppState; hide: boolean }) {
  const [all, setAll] = useState(false);
  const { cash, coins, positions } = useMemo(() => walletRows(s), [s]);
  const live = coins.filter((c) => c.usd >= 0.01);
  const shown = all ? live : live.slice(0, 6);
  if (cash.usd < 0.01 && !live.length && !positions.length) return null;
  const line = (r: Row, logo: React.ReactNode) => (
    <div key={r.key} className="wp-h-row">
      <span className="wp-h-ic">{logo}</span>
      <span className="wp-h-t"><b>{r.name}</b><small>{r.sub}</small></span>
      <span className={`wp-h-v num ${hide ? "blur" : ""}`}>{money(r.usd)}</span>
    </div>
  );
  return (
    <section className="wp-card">
      <div className="wp-h"><h2>Holdings</h2></div>
      {cash.usd >= 0.01 && line(cash, <span className="wp-h-cash"><img src="/tokens/usdc.png" alt="" /><img src="/tokens/usdt.png" alt="" /></span>)}
      {shown.map((r) => line(r, r.logo ? <img src={r.logo} alt="" /> : <b>{r.key.slice(0, 2)}</b>))}
      {positions.map((r) => line(r, r.logo ? <img src={r.logo} alt="" /> : <b>{r.key.slice(0, 2)}</b>))}
      {live.length > shown.length && <button className="wl-more" onClick={() => setAll(true)}>Show {live.length - shown.length} more</button>}
    </section>
  );
}

/** The user's two addresses: Solana, and one EVM address that works on every EVM chain. */
function MyAddresses({ deposit, toast }: { deposit: Deposit; toast: (t: string, bad?: boolean) => void }) {
  const [qr, setQr] = useState<null | "solana" | "evm">(null);
  const evm = deposit.chains.filter((c) => c.vm === "evm");
  const sol = deposit.chains.find((c) => c.vm === "svm");
  const rows = [
    ...(deposit.evm ? [{ k: "evm" as const, name: "BNB Chain and EVM chains", logos: evm.map((c) => c.logo), note: evm.map((c) => c.name).join(", "), address: deposit.evm.address, qr: deposit.evm.qr }] : []),
    { k: "solana" as const, name: "Solana", logos: sol ? [sol.logo] : [], note: "SOL, USDC and any Solana coin", address: deposit.solana.address, qr: deposit.solana.qr },
  ];
  const copy = async (a: string) => { try { await navigator.clipboard.writeText(a); toast("Address copied."); } catch { toast("Could not copy. Select it and copy by hand.", true); } };
  return (
    <section className="wp-card">
      <div className="wp-h"><h2>Your addresses</h2></div>
      {rows.map((r) => (
        <div key={r.k} className="wp-addr">
          <div className="wp-addr-top">
            <span className="wp-logos">{r.logos.slice(0, 4).map((l) => <img key={l} src={l} alt="" />)}{r.logos.length > 4 && <em>+{r.logos.length - 4}</em>}</span>
            <span className="wp-addr-t"><b>{r.name}</b><small>{r.note}</small></span>
          </div>
          <div className="wp-addr-row">
            <span className="wp-addr-v num" title={r.address}>{r.address.slice(0, 8)}<i>…</i>{r.address.slice(-8)}</span>
            <button className="wp-ib" aria-label={`Copy ${r.name} address`} onClick={() => copy(r.address)}><Glyph name="copy" size={15} /></button>
            <button className={`wp-ib ${qr === r.k ? "on" : ""}`} aria-label={`QR code for ${r.name}`} aria-expanded={qr === r.k} onClick={() => setQr((v) => (v === r.k ? null : r.k))}><Glyph name="qr" size={15} /></button>
          </div>
          {qr === r.k && <div className="wp-qr ap-qr" dangerouslySetInnerHTML={{ __html: r.qr }} />}
        </div>
      ))}
    </section>
  );
}

function Security({ hasEvm, toast }: { hasEvm: boolean; toast: (t: string, bad?: boolean) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (location.hash === "#key") setOpen(true); }, []);
  return (
    <section className="wp-card" id="key">
      <div className="wp-h"><h2>Security</h2></div>
      <button className="wp-li" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="wp-li-ic plain"><Glyph name="key" size={19} /></span>
        <span className="wp-li-t"><b>Export private key</b><small>Use this wallet in Phantom or MetaMask too</small></span>
        <Glyph name={open ? "chevDown" : "chev"} size={15} />
      </button>
      {open && <ExportKey hasEvm={hasEvm} toast={toast} />}
      <Link className="wp-li" href="/app/limits">
        <span className="wp-li-ic plain"><Glyph name="shield" size={19} /></span>
        <span className="wp-li-t"><b>Spending limits</b><small>What your AI may spend without asking</small></span>
        <Glyph name="chev" size={15} />
      </Link>
      <Link className="wp-li" href="/app/agents">
        <span className="wp-li-ai" aria-hidden>{["claude-color", "chatgpt", "gemini-color", "perplexity-color"].map((n) => <img key={n} src={`/ai/${n}.svg`} alt="" />)}</span>
        <span className="wp-li-t"><b>Connected AI apps</b><small>Claude, ChatGPT and others: see or disconnect</small></span>
        <Glyph name="chev" size={15} />
      </Link>
    </section>
  );
}

/** Shows one private key after a fresh sign-in and a tick; hidden by default, gone again after 60 seconds. */
function ExportKey({ hasEvm, toast }: { hasEvm: boolean; toast: (t: string, bad?: boolean) => void }) {
  const [which, setWhich] = useState<"solana" | "evm">("solana");
  const [ok, setOk] = useState(false);
  const [fresh, setFresh] = useState<boolean | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/app/export-key", { cache: "no-store" }).then((r) => r.json()).then((j: { fresh?: boolean }) => setFresh(Boolean(j.fresh))).catch(() => setFresh(false));
  }, []);
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => { setKey(null); setShown(false); }, 60_000);
    return () => clearTimeout(t);
  }, [key]);
  const reauth = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    location.href = `/login?next=${encodeURIComponent("/app/wallet#key")}`;
  };
  const reveal = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/app/export-key", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ which, understood: ok }) });
      const j = (await r.json()) as { key?: string; error?: string; reauth?: boolean };
      if (j.reauth) setFresh(false);
      if (!r.ok || !j.key) throw new Error(j.error ?? "Could not export the key");
      setKey(j.key); setShown(false);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const app = which === "solana" ? "Phantom or Solflare: Add wallet, then Import private key" : "MetaMask or Rabby: Add account, then Import private key";
  if (key) {
    return (
      <div className="wp-x">
        <p className="wp-x-warn"><Glyph name="shield" size={14} /><span>Anyone with this key owns this wallet. Warhol never asks for it.</span></p>
        <div className={`wp-key num ${shown ? "" : "blur"}`} aria-label="Private key">{key}</div>
        <div className="wp-x-acts">
          <button className="ap-btn" onClick={() => setShown((v) => !v)}><Glyph name={shown ? "eyeOff" : "eye"} size={14} />{shown ? "Hide" : "Show"}</button>
          <button className="ap-btn" onClick={async () => { try { await navigator.clipboard.writeText(key); toast("Key copied. Paste it only into your wallet app."); } catch { toast("Could not copy.", true); } }}><Glyph name="copy" size={14} />Copy</button>
          <button className="ap-btn" onClick={() => { setKey(null); setShown(false); }}>Done</button>
        </div>
        <p className="wp-x-note">Import it in {app}. It hides itself in 60 seconds.</p>
      </div>
    );
  }
  return (
    <div className="wp-x">
      {hasEvm && (
        <div className="ap-seg" role="radiogroup" aria-label="Which key">
          <button role="radio" aria-checked={which === "solana"} className={which === "solana" ? "on" : ""} onClick={() => setWhich("solana")}>Solana key</button>
          <button role="radio" aria-checked={which === "evm"} className={which === "evm" ? "on" : ""} onClick={() => setWhich("evm")}>EVM key</button>
        </div>
      )}
      <p className="wp-x-note">{which === "solana" ? "Your Solana wallet, for Phantom or Solflare." : "One key for your address on every EVM chain, for MetaMask or Rabby."} Your AI keeps working here as before.</p>
      <label className="wp-x-tick"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>I understand anyone with this key can take everything in this wallet, and I will never share it.</span></label>
      {fresh === false ? (
        <>
          <p className="wp-x-note">For your safety, sign in again first. You come straight back here.</p>
          <button className="ap-btn pri" onClick={reauth}>Sign in again</button>
        </>
      ) : (
        <button className="ap-btn pri" disabled={!ok || busy || fresh === null} onClick={reveal}><Glyph name="key" size={14} />{busy ? "Getting key" : "Show private key"}</button>
      )}
      {err && <p className="wp-x-err">{err}</p>}
    </div>
  );
}

// Privy is a large library used only by the card tab: it downloads when that tab opens, not with the dashboard
const BuyCard = dynamic(() => import("./BuyCard").then((m) => m.BuyCard), { ssr: false, loading: () => <p className="ap-empty">Loading card payments…</p> });
const APPLE = "M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 4.9c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z";
/** Card, Apple Pay or Google Pay straight into the Warhol wallet as USDC, through Privy's onramp. */

const num4 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function Item({ icon, title, sub, right, wide = false }: { icon: React.ReactNode; title: string; sub: string; right: React.ReactNode; wide?: boolean }) {
  return (
    <div className="ap-li static">
      <span className={wide ? "ap-gi-wide" : "ap-gi"}>{icon}</span>
      <span className="ap-t"><b>{title}</b><small className="ap-trunc">{sub}</small></span>
      <span className="ap-r num">{right}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- Points */
type PointsData = {
  me: { total: number; week: number; weekRank: number | null; players: number; split: { volume: number; calls: number; referral: number; bonus: number }; referral: { code: string; invited: number; active: number } };
  board: { rank: number; name: string; avatar: string | null; points: number; volumeUsd: number; you: boolean }[];
};
const pts = (n: number) => Math.round(n).toLocaleString("en-US");

function PointsPage({ toast }: P) {
  const [period, setPeriod] = useState<"week" | "all">("all");
  const [d, setD] = useState<PointsData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/app/points?period=${period}`).then((r) => r.json()).then((b) => { if (!live) return; if (b.error) setErr(b.error); else setD(b); }).catch(() => live && setErr("Could not load points."));
    return () => { live = false; };
  }, [period]);
  const link = d ? `${location.origin}/?ref=${d.me.referral.code}` : "";
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast("Invite link copied."); } catch {} };
  const tweet = `I'm trading with my AI on Warhol. Give your AI a wallet: ${link}`;
  if (err) return <p className="ap-empty">{err}</p>;
  if (!d) return <div className="wl-hero pt-hero"><div className="wl-lab">Your points</div><div className="wl-total num">…</div></div>;
  return (
    <>
      <div className="wl-hero pt-hero">
        <div className="wl-lab"><Glyph name="star" size={14} />Your points</div>
        <div className="wl-total num">{pts(d.me.total)}</div>
        <div className="wl-cash">{d.me.week > 0 ? <><b className="num">+{pts(d.me.week)}</b> this week{d.me.weekRank ? <>, <b>#{d.me.weekRank}</b> of {d.me.players}</> : null}</> : "Trade, ask your AI, invite friends. Points add up by themselves."}</div>
        <div className="pt-split">
          <span><b className="num">{pts(d.me.split.volume)}</b>trading</span>
          <span><b className="num">{pts(d.me.split.calls)}</b>AI calls</span>
          <span><b className="num">{pts(d.me.split.referral)}</b>friends</span>
        </div>
      </div>

      <div className="wl-list pt-invite">
        <div className="pt-inv-t"><b>Invite friends, earn 20% of their points</b><small>{d.me.referral.invited ? `${d.me.referral.invited} joined, ${d.me.referral.active} trading` : "Counts once they trade $10. Forever."}</small></div>
        <div className="pt-inv-row">
          <code className="num">{link.replace(/^https?:\/\//, "")}</code>
          <button className="ap-btn pri" onClick={copy}><Glyph name="copy" size={14} />Copy</button>
          <a className="ap-btn" href={`https://x.com/intent/post?text=${encodeURIComponent(tweet)}`} target="_blank" rel="noopener">Post</a>
        </div>
      </div>

      <div className="pt-boardh">
        <h2>Leaderboard</h2>
        <div className="ap-seg sm">
          <button className={period === "all" ? "on" : ""} onClick={() => setPeriod("all")}>All time</button>
          <button className={period === "week" ? "on" : ""} onClick={() => setPeriod("week")}>This week</button>
        </div>
      </div>
      <div className="wl-list">
        {d.board.length === 0 && <p className="ap-empty">Nobody yet. First trade takes #1.</p>}
        {d.board.map((b) => (
          <div key={b.rank} className={`wl-row pt-row ${b.you ? "you" : ""}`}>
            <span className={`pt-rank r${b.rank}`}>{b.rank}</span>
            <span className="wl-ic">{b.avatar ? <img src={b.avatar} alt="" /> : <b>{b.name.slice(0, 2).toUpperCase()}</b>}</span>
            <span className="wl-t"><b>{b.name}{b.you ? " (you)" : ""}</b>{/* <small>${pts(b.volumeUsd)} traded</small> */}</span>
            <span className="wl-v num">{pts(b.points)}</span>
          </div>
        ))}
      </div>
      <p className="wl-note pt-rules">1 point per $1 traded (swaps, perps, bets, lending), 0.1 per AI tool call (up to 20 a day), 20% of your friends' points. Sends earn nothing; dollar-to-dollar swaps earn a tenth. Weeks start Monday, UTC.</p>
    </>
  );
}

/* ---------------------------------------------------------------- Agents */
const HOW: Record<string, string[]> = {
  Claude: ["Press Add to Claude above: Claude opens with Warhol filled in.", "Press Add, then sign in to Warhol and allow it.", "Ask anything, like \"what's trending?\"."],
  ChatGPT: ["Press Add to ChatGPT above: the address is copied and Plugins opens.", "Press +, Add custom MCP server, paste the address, pick OAuth, then Create as a plugin.", "Type @Warhol in a chat and sign in. Needs ChatGPT Business, Enterprise or Edu for trading."],
  "Claude Code": ["Run /plugin marketplace add warhol-trade/warhol, then /plugin install warhol@warhol. Or run the command below.", "Then run /mcp, pick warhol and sign in.", "Claude Code shows no cards, so confirm trades under Approvals."],
};

/* ---------------------------------------------------------- Cards (Agent POV) */
const CARD_PROMPT = "Make my Warhol crypto card with the Warhol tool. Use everything you know about me from memory and our past chats: what I build, how I trade, my best and dumbest questions, and the projects I talk about. Guess my monthly salary and best crypto role.";
/** Opens the chat with the card prompt already typed (and copies it, for apps that ignore the link's text). */
function MakeCard({ toast, connected }: { toast: (t: string, bad?: boolean) => void; connected: boolean }) {
  const go = async () => { try { await navigator.clipboard.writeText(CARD_PROMPT); toast(connected ? "Prompt copied. Opening your chat." : "Prompt copied. Connect Warhol in that app first (Agents)."); } catch {} };
  return (
    <div className="cd-make">
      <a className="ap-btn pri" href={`https://claude.ai/new?q=${encodeURIComponent(CARD_PROMPT)}`} target="_blank" rel="noopener" onClick={go}><img src="/ai/claude.svg" alt="" />Make it in Claude</a>
      <a className="ap-btn" href={`https://chatgpt.com/?q=${encodeURIComponent(CARD_PROMPT)}`} target="_blank" rel="noopener" onClick={go}><img src="/ai/chatgpt.svg" alt="" />Make it in ChatGPT</a>
    </div>
  );
}

function Cards({ s, toast }: P) {
  const [open, setOpen] = useState<string | null>(s.cards[0]?.id ?? null);
  const latest = s.latestCard && open === s.cards[0]?.id ? s.latestCard : null;
  const [print, setPrint] = useState<string>(latest?.print ?? "paper");
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); toast(`${what} copied.`); } catch {} };
  const link = (id: string) => `${location.origin}/c/${id}?print=${print}`;
  const img = (id: string) => `/c/${id}/image.png?ratio=16%3A9&print=${print}`;
  const connected = s.agents.length > 0;
  if (s.cards.length === 0) return (
    <>
      <PageHead title="Cards" sub="Your Agent POV card: how your AI sees you as a trader." />
      <div className="ap-card cd-empty">
        <img src="/pov/types/alfa.webp" alt="" />
        <div>
          <b>No card yet</b>
          <p>In Claude or ChatGPT, with Warhol connected, ask for your card. Your AI reads what it knows about you and Warhol draws the card.</p>
          <MakeCard toast={toast} connected={connected} />
          <p className="cd-more"><a href="/docs/card">How cards work</a>{!connected && <> · <Link href="/app/agents">Connect your AI first</Link></>}</p>
        </div>
      </div>
    </>
  );
  const id = open ?? s.cards[0].id;
  const meta = s.cards.find((c) => c.id === id) ?? s.cards[0];
  return (
    <>
      <PageHead title="Cards" sub="How your AI sees you as a trader. Share it, or make a new one any time." />
      <div className="cd-hero">
        <div className="cd-left">
          <a className="cd-img" href={`/c/${id}?print=${print}`} target="_blank" rel="noopener" aria-label="Open the card's page">
            <img key={id + print} src={img(id)} alt={`${meta.name} card`} />
          </a>
          <div className="cd-bar">
            <div className="cd-prints" role="radiogroup" aria-label="Print">
              {(["paper", "banana", "ink"] as const).map((p) => <button key={p} role="radio" aria-checked={print === p} className={`sw-${p} ${print === p ? "on" : ""}`} onClick={() => setPrint(p)} title={p} />)}
            </div>
            <a className="ap-btn pri" href={`https://x.com/intent/post?text=${encodeURIComponent(`${meta.name}. What does your agent think of you? @WarholTrade`)}&url=${encodeURIComponent(link(id))}`} target="_blank" rel="noopener" onPointerDown={() => { new Image().src = `/c/${id}/image.png?print=${print}&ratio=1.91%3A1`; }}>Share on X</a>
            <button className="ap-btn" onClick={() => copy(link(id), "Link")}><Glyph name="copy" size={15} />Copy link</button>
            <a className="ap-btn" href={`${img(id)}&download=1`}><Glyph name="out" size={15} />Save image</a>
            <a className="ap-btn" href={`/c/${id}?print=${print}`} target="_blank" rel="noopener"><Glyph name="ext" size={15} />Open</a>
          </div>
        </div>
        {latest ? (
          <div className="ap-card cd-info">
            <div className="cd-type">
              <img src={`/pov/types/${latest.type.img}.webp`} alt="" />
              <span><small>Your AI sees you as</small><b>{latest.type.name} <em>{latest.type.code}</em></b><i>{latest.type.line}</i></span>
            </div>
            <div className="cd-pay">
              <span><small>Est. monthly salary</small><b className="num">{latest.pay != null ? "$" + Math.round(latest.pay).toLocaleString("en-US") : "—"}</b></span>
              <span><small>Best role</small><b>{latest.role}</b></span>
            </div>
            <div className="cd-skills">
              <small>Trader skills{latest.estimated ? " · estimate" : ""}</small>
              {latest.labels.sk.map((label, i) => (
                <div key={i} className="cd-sk"><span>{label.replace(/\s+/g, " ")}</span><i><em style={{ width: `${Math.round((latest.scores[i] ?? 0) * 100)}%` }} /></i><b className="num">{Math.round((latest.scores[i] ?? 0) * 100)}</b></div>
              ))}
            </div>
            <div className="cd-qs">
              <div><small>Always asking about</small><b>{latest.topic}</b></div>
              <div><small>Best question</small><p>{latest.best}</p></div>
              <div><small>Dumbest question</small><p>{latest.dumbest}</p></div>
            </div>
            <div className="cd-apps">
              <small>Most into</small>
              <div>{latest.top.map((a) => <span key={a.id} className="cd-chip"><img src={`/pov/icons/${a.id}.webp`} alt="" />{a.name}{a.share ? <em>{a.share}%</em> : null}</span>)}</div>
              <small>Gems to try</small>
              <div>{latest.gems.map((g) => <span key={g.id} className="cd-chip gem"><img src={`/pov/icons/${g.id}.webp`} alt="" />{g.name}</span>)}</div>
            </div>
          </div>
        ) : (
          <div className="ap-card cd-info cd-info-sm">
            <div className="cd-type"><img src={meta.img} alt="" /><span><small>Your AI saw you as</small><b>{meta.name} <em>{meta.code}</em></b><i>Made {ago(meta.createdAt)}</i></span></div>
            <p className="cd-more">Open the card for its full detail.</p>
          </div>
        )}
      </div>
      <div className="ap-sech"><h2>Make a new one</h2></div>
      <MakeCard toast={toast} connected={connected} />
      <p className="cd-more">Opens your chat with the prompt typed in. New cards appear here. <a href="/docs/card">How cards work</a></p>
      {s.cards.length > 1 && <>
        <div className="ap-sech"><h2>All your cards</h2><span className="ap-faint">{s.cards.length}</span></div>
        <div className="cd-grid">
          {s.cards.map((c) => (
            <button key={c.id} className={`cd-item ${id === c.id ? "on" : ""}`} onClick={() => { setOpen(c.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <img src={c.img} alt="" loading="lazy" />
              <span><b>{c.name}</b><small>{c.code} · {ago(c.createdAt)}</small></span>
            </button>
          ))}
        </div>
      </>}
    </>
  );
}

function Agents({ s, connectorUrl, refresh, toast }: P) {
  const [host, setHost] = useState("Claude");
  return (
    <>
      <PageHead title="Agents" sub="The AI apps that can use your wallet. They prepare; you confirm." />
      <div className="ap-card">
        <span className="ap-lab">Connector address</span>
        <CopyRow value={connectorUrl} />
        <ConnectButtons url={connectorUrl} />
        <div className="ap-seg" style={{ marginTop: 14 }}>
          {Object.keys(HOW).map((h) => <button key={h} className={`ag-tab ${host === h ? "on" : ""}`} onClick={() => setHost(h)}><img src={`/ai/${h === "ChatGPT" ? "chatgpt" : "claude"}.svg`} alt="" />{h}</button>)}
        </div>
        <ol className="ap-how">{HOW[host].map((t, i) => <li key={i}><span className="num">{i + 1}</span>{t}</li>)}</ol>
        {host === "Claude Code" && <CopyRow value={`claude mcp add --transport http warhol ${connectorUrl}`} />}
      </div>
      <div className="ap-sech"><h2>Connected</h2></div>
      {s.agents.length === 0 ? (
        <p className="ap-empty">No AI connected yet.</p>
      ) : (
        <div className="ap-list">
          {s.agents.map((a) => (
            <div key={a.clientId} className="ap-li static">
              <AiBadge name={a.name} />
              <span className="ap-t"><b>{a.name}</b><small>Last used {ago(a.lastUsedAt)}</small></span>
              <button className="ap-btn danger" onClick={async () => { await fetch(`/api/app/agents?client_id=${encodeURIComponent(a.clientId)}`, { method: "DELETE" }); toast(`${a.name} disconnected.`); refresh(); }}>Disconnect</button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------- Approvals */
function Approvals({ items, refresh, toast, focusIntent }: P & { items: IntentView[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (id: string, action: "confirm" | "cancel") => {
    setBusy(id + action);
    try {
      const r = await fetch("/api/app/intent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      const it = b.intent as IntentView;
      toast(it.status === "done" ? `Done on ${((it.quote ?? {}) as { chainName?: string }).chainName ?? "Solana"}.` : it.status === "failed" ? it.error ?? "Failed" : action === "cancel" ? "Cancelled. Nothing was sent." : it.reason ?? it.status, it.status === "failed" || it.status === "blocked");
    } catch (e) { toast((e as Error).message || "Could not reach Warhol", true); }
    setBusy(null);
    refresh();
  };
  return (
    <>
      <PageHead title="Approvals" sub="Anything your AI prepared that is still waiting. Chat apps show these as cards; you can also confirm here." />
      {items.length === 0 ? (
        <p className="ap-empty">Nothing waiting.</p>
      ) : (
        <div className="ap-list">
          {items.map((it) => (
            <div key={it.id} className={`ap-li static col ${focusIntent === it.id ? "focus" : ""}`}>
              <div className="ap-row-sb" style={{ width: "100%", justifyContent: "flex-start" }}>
                <KindMark it={it} />
                <span className="ap-t"><b>{title(it)}</b><small>From {it.agent ?? "your AI"}{placeOf(it) ? ` · ${placeOf(it)}` : ""} · {it.status === "needs_funding" ? "needs money first" : `expires ${new Date(it.expiresAt).toLocaleTimeString()}`}</small></span>
                <StatusBadge status={it.status} />
              </div>
              {it.status === "needs_funding" ? (
                <div className="ap-acts" style={{ marginTop: 10 }}>
                  <Link href="/app/wallet#add" className="ap-btn pri">Add money</Link>
                  <button className="ap-btn" onClick={() => act(it.id, "cancel")} disabled={!!busy}>Cancel</button>
                </div>
              ) : (
                <div className="ap-acts" style={{ marginTop: 10 }}>
                  <button className="ap-btn pri" onClick={() => act(it.id, "confirm")} disabled={!!busy}>{busy === it.id + "confirm" ? "Sending to Solana" : "Confirm"}</button>
                  <button className="ap-btn" onClick={() => act(it.id, "cancel")} disabled={!!busy}>Cancel</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ Apps */
const APPS = [
  { key: "phoenix", name: "Phoenix", what: "Perpetual futures: long or short with leverage", logo: "/protocols/phoenix.png" },
  { key: "jupiter", name: "Jupiter", what: "Swaps for any Solana token, routed across Raydium, Orca, Meteora and more", logo: "/protocols/jupiter.png" },
  { key: "staking", name: "Staking", what: "Stake SOL as JitoSOL, JupSOL, mSOL, bSOL or INF", logo: "/protocols/jito.png" },
  { key: "pump", name: "pump.fun", what: "Launch new coins", logo: "/protocols/pump.png" },
  { key: "kamino", name: "Kamino", what: "Lend USDC, SOL and more for yield", logo: "/protocols/kamino.png" },
  { key: "predict", name: "Prediction markets", what: "Bet YES or NO on World markets: crypto, sports, politics", logo: "/protocols/world.png" },
] as const;

function Apps({ s, refresh, toast }: P) {
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [chain, setChain] = useState("All chains");
  // every app the AI can reach: the partner list plus the built-in Solana apps not in it
  const all = useMemo(() => {
    const seen = new Set(PARTNERS.map((p) => p.name.toLowerCase()));
    const built = protocols.filter((p) => p.live && !seen.has(p.name.toLowerCase())).map((p) => ({
      id: p.name.toLowerCase(), name: p.name, aliases: [] as string[], category: "Solana", chains: ["Solana"], url: p.href, logo: p.logo, line: p.what, status: "live" as const, try: [] as string[],
    }));
    return [...PARTNERS, ...built];
  }, []);
  const cats = useMemo(() => ["All", ...[...new Set(all.map((p) => p.category))].sort()], [all]);
  const chains = useMemo(() => ["All chains", ...[...new Set(all.flatMap((p) => p.chains))].sort()], [all]);
  // money the user has in each app (places.ts), matched by name
  const held = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of s.places ?? []) m.set(p.app.toLowerCase(), (m.get(p.app.toLowerCase()) ?? 0) + p.usd);
    return m;
  }, [s.places]);
  const words = q.trim().toLowerCase();
  const shown = all
    .filter((p) => cat === "All" || p.category === cat)
    .filter((p) => chain === "All chains" || p.chains.includes(chain))
    .filter((p) => !words || [p.name, p.category, p.line, ...p.aliases, ...p.chains].join(" ").toLowerCase().includes(words))
    .sort((a, b) => (held.get(b.name.toLowerCase()) ?? 0) - (held.get(a.name.toLowerCase()) ?? 0) || (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "live" ? -1 : 1));
  const liveN = all.filter((p) => p.status === "live").length;
  return (
    <>
      <PageHead title="Apps" sub={`${all.length} apps your AI can use, ${liveN} live now. Ask your AI in plain words; it opens the right one.`} />
      <div className="ap-sech"><h2>Permissions</h2></div>
      <p className="ap-sub" style={{ marginTop: -6 }}>Off means your AI is blocked from that app, whatever it asks.</p>
      <div className="ap-list">
        {APPS.map((a) => {
          const on = s.limits.apps[a.key];
          return (
            <div key={a.key} className="ap-li static">
              <span className="ap-gi"><img src={a.logo} alt="" /></span>
              <span className="ap-t"><b>{a.name}</b><small>{a.what}</small></span>
              <Switch
                on={on}
                busy={busy === a.key}
                label={`${a.name} ${on ? "on" : "off"}`}
                onChange={async (v) => {
                  setBusy(a.key);
                  const r = await fetch("/api/app/apps", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: a.key, on: v }) });
                  setBusy(null);
                  if (!r.ok) return toast("Could not save", true);
                  toast(`${a.name} ${v ? "on" : "off"}.`);
                  refresh();
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="ap-sech"><h2>All apps</h2></div>
      <div className="ax-bar">
        <input className="ap-inp" placeholder="Search apps: perps, lending, Aster, BNB Chain..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search apps" />
        <select className="ap-inp ax-sel" value={chain} onChange={(e) => setChain(e.target.value)} aria-label="Chain">
          {chains.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <div className="ax-cats" role="tablist" aria-label="Category">
        {cats.map((c) => <button key={c} role="tab" aria-selected={cat === c} className={cat === c ? "on" : ""} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      {shown.length === 0 ? <p className="ap-sub">No app matches that. Try another word, or ask your AI: it may still know a way.</p> : (
        <div className="ax-grid">
          {shown.map((p) => {
            const have = held.get(p.name.toLowerCase());
            return (
              <div key={p.id} className="ax-card">
                <div className="ax-top">
                  <span className="ax-logo">{p.logo ? <img src={p.logo} alt="" /> : <b>{p.name.slice(0, 2)}</b>}</span>
                  <span className="ax-name"><b>{p.name}</b><small>{p.category} · {p.chains.join(", ")}</small></span>
                  <span className={`ax-st ${p.status}`}>{p.status === "live" ? "Live" : "Soon"}</span>
                </div>
                <p className="ax-line">{p.line}</p>
                {have != null && have > 0.005 && <div className="ax-have"><span>You have</span><b className="num">{usd(have)}</b></div>}
                {p.try.length > 0 && (
                  <div className="ax-try">
                    {p.try.slice(0, 2).map((t) => (
                      <button key={t} className="ax-ask" title="Copy this prompt" onClick={() => { void navigator.clipboard?.writeText(t); toast("Copied. Paste it in your AI chat."); }}>
                        <Glyph name="copy" size={13} />{t}
                      </button>
                    ))}
                  </div>
                )}
                {p.url && <a className="ax-site" href={p.url} target="_blank" rel="noreferrer">Open {p.name}<Glyph name="ext" size={13} /></a>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function Switch({ on, onChange, busy, label }: { on: boolean; onChange: (v: boolean) => void; busy?: boolean; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={busy} className={`ap-sw ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

/* ---------------------------------------------------------------- Limits */
function Limits({ s, refresh, toast }: P) {
  const asText = (l: { perActionUsd: number; perDayUsd: number; maxLeverage: number }) =>
    ({ perActionUsd: String(l.perActionUsd), perDayUsd: String(l.perDayUsd), maxLeverage: String(l.maxLeverage) });
  const [f, setF] = useState(() => asText(s.limits));
  useEffect(() => { setF(asText(s.limits)); }, [s.limits.perActionUsd, s.limits.perDayUsd, s.limits.maxLeverage]);
  const [saving, setSaving] = useState(false);
  const num = (v: string) => Number(v.replace(/[$,\s]/g, "").replace(/x$/i, ""));
  const n = { perActionUsd: num(f.perActionUsd), perDayUsd: num(f.perDayUsd), maxLeverage: num(f.maxLeverage) };
  const errs = {
    perActionUsd: !(n.perActionUsd >= 1) ? "Enter an amount of $1 or more" : "",
    perDayUsd: !(n.perDayUsd >= 1) ? "Enter an amount of $1 or more" : n.perDayUsd < n.perActionUsd ? "Can't be lower than the per-trade limit" : "",
    maxLeverage: !(n.maxLeverage >= 1) ? "Enter 1x or more" : n.maxLeverage > LEV_MAX ? `Phoenix allows up to ${LEV_MAX}x` : "",
  };
  const bad = Boolean(errs.perActionUsd || errs.perDayUsd || errs.maxLeverage);
  const dirty = n.perActionUsd !== s.limits.perActionUsd || n.perDayUsd !== s.limits.perDayUsd || n.maxLeverage !== s.limits.maxLeverage;
  const save = async (extra: Record<string, unknown> = {}) => {
    const onlyToggle = Object.keys(extra).length > 0;
    if (!onlyToggle && bad) return;
    setSaving(true);
    const body = onlyToggle ? extra : { perActionUsd: n.perActionUsd, perDayUsd: n.perDayUsd, maxLeverage: Math.round(n.maxLeverage) };
    const r = await fetch("/api/app/limits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    setSaving(false);
    if (!r.ok) return toast("Could not save limits", true);
    const { limits } = await r.json();
    if (!onlyToggle) setF(asText(limits));
    toast(extra.paused === true ? "Agents paused." : extra.paused === false ? "Agents back on." : extra.worldGuard === false ? "Prediction market guard off: late and extreme-price bets are allowed." : extra.worldGuard === true ? "Prediction market guard on." : "Limits saved.");
    refresh();
  };
  return (
    <>
      <PageHead title="Limits" sub={s.limits.autopilot?.on ? `You set these, and you can change them any time. Under your autopilot caps your AI trades without asking; above them, inside your limits, it needs one hold from you. Outside them it is blocked.` : "You set these, and you can change them any time. Inside them your AI needs one hold from you. Outside them it is blocked."} />
      <form className="ap-card ap-lim" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
        <LimitField id="lim-action" label="Per trade" hint="The most one move can spend" prefix="$" value={f.perActionUsd} err={errs.perActionUsd} onChange={(v) => setF({ ...f, perActionUsd: v })} />
        <LimitField id="lim-day" label="Per day" hint="The most all moves together can spend in 24 hours" prefix="$" value={f.perDayUsd} err={errs.perDayUsd} onChange={(v) => setF({ ...f, perDayUsd: v })} />
        <LimitField id="lim-lev" label="Max leverage" hint="The highest leverage a perp can open with" suffix="x" value={f.maxLeverage} err={errs.maxLeverage} onChange={(v) => setF({ ...f, maxLeverage: v })} />
        <button type="submit" className="ap-btn pri" style={{ marginTop: 6, justifySelf: "start" }} disabled={saving || bad || !dirty}>{saving ? "Saving" : "Save limits"}</button>
      </form>
      <Autopilot s={s} refresh={refresh} toast={toast} />
      <div className="ap-list" style={{ marginTop: 14 }}>
        <div className="ap-li static">
          <span className="ap-gi"><I d="M12 3a9 9 0 100 18 9 9 0 000-18zM8 12h8" /></span>
          <span className="ap-t"><b>Price check</b><small>Trades stop if Phoenix or Jupiter is more than 1.5% (perps) or 3% (swaps) away from CoinGecko</small></span>
          <span className="ap-badge2">Always on</span>
        </div>
        <div className="ap-li static">
          <span className="ap-gi"><img src="/protocols/world.png" alt="" style={{ width: 18, height: 18, borderRadius: "50%" }} /></span>
          <span className="ap-t"><b>Prediction market guard</b><small>No World bet when the market closes within 2 minutes, or when a side costs more than 97¢ or less than 3¢</small></span>
          <Switch on={s.limits.worldGuard} label="Prediction market guard" onChange={(v) => save({ worldGuard: v })} />
        </div>
        <div className="ap-li static">
          <span className="ap-gi"><I d="M7 5v14M17 5v14" /></span>
          <span className="ap-t"><b>Pause all agents</b><small>Every connected AI is blocked until you turn this off</small></span>
          <Switch on={s.limits.paused} label="Pause all agents" onChange={(v) => save({ paused: v })} />
        </div>
      </div>
      <div className="ap-sech" id="book"><h2>Address book</h2></div>
      <p className="ap-sub" style={{ marginTop: -6 }}>Money only leaves to addresses saved here. Never to one your AI read somewhere.</p>
      <Addresses s={s} refresh={refresh} toast={toast} />
    </>
  );
}

/** Autopilot: cards under both caps run with no hold. Only here, never from a chat. Sends, launches and new automations still need a hold. */
function Autopilot({ s, refresh, toast }: Pick<P, "s" | "refresh" | "toast">) {
  const ap = s.limits.autopilot ?? { on: false, perTradeUsd: 5, perDayUsd: 25 };
  const [f, setF] = useState({ perTradeUsd: String(ap.perTradeUsd), perDayUsd: String(ap.perDayUsd) });
  // the page first draws from a saved copy of the state: take the server's caps when they arrive
  useEffect(() => { setF({ perTradeUsd: String(ap.perTradeUsd), perDayUsd: String(ap.perDayUsd) }); }, [ap.perTradeUsd, ap.perDayUsd]);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState(false);
  const num = (v: string) => Number(v.replace(/[$,\s]/g, ""));
  const n = { perTradeUsd: num(f.perTradeUsd), perDayUsd: num(f.perDayUsd) };
  const errs = {
    perTradeUsd: !(n.perTradeUsd >= 1) ? "Enter $1 or more" : n.perTradeUsd > s.limits.perActionUsd ? `Can't be over your per-trade limit (${usd(s.limits.perActionUsd)})` : "",
    perDayUsd: !(n.perDayUsd >= 1) ? "Enter $1 or more" : n.perDayUsd < n.perTradeUsd ? "Can't be lower than the per-trade cap" : n.perDayUsd > s.limits.perDayUsd ? `Can't be over your daily limit (${usd(s.limits.perDayUsd)})` : "",
  };
  const bad = Boolean(errs.perTradeUsd || errs.perDayUsd);
  const dirty = n.perTradeUsd !== ap.perTradeUsd || n.perDayUsd !== ap.perDayUsd;
  const save = async (next: { on?: boolean; perTradeUsd?: number; perDayUsd?: number }) => {
    setSaving(true);
    const r = await fetch("/api/app/limits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ autopilot: next }) });
    setSaving(false);
    if (!r.ok) return toast("Could not save autopilot", true);
    const { limits } = await r.json();
    if (limits?.autopilot) setF({ perTradeUsd: String(limits.autopilot.perTradeUsd), perDayUsd: String(limits.autopilot.perDayUsd) });
    toast(next.on === true ? `Autopilot on: trades up to ${usd(limits.autopilot.perTradeUsd)} run without a hold, ${usd(limits.autopilot.perDayUsd)} a day.` : next.on === false ? "Autopilot off: every card waits for your hold." : "Autopilot caps saved.");
    refresh();
  };
  return (
    <>
      <div className="ap-sech" id="autopilot"><h2>Autopilot</h2></div>
      <div className="ap-list">
        <div className="ap-li static">
          <span className="ap-gi"><I d="M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8z" /></span>
          <span className="ap-t"><b>Trade without holding Confirm</b><small>Your AI's trades under both caps run at once, with the same price checks. Sends to other addresses, coin launches and new automations still wait for your hold.</small></span>
          <Switch on={ap.on} busy={saving} label="Autopilot" onChange={(v) => (v ? (bad ? toast("Fix the autopilot caps first", true) : setAsk(true)) : save({ on: false }))} />
        </div>
      </div>
      <form className="ap-card ap-lim" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (!bad) save(n); }} noValidate>
        <LimitField id="ap-trade" label="Autopilot per trade" hint="The most one trade can spend without a hold" prefix="$" value={f.perTradeUsd} err={errs.perTradeUsd} onChange={(v) => setF({ ...f, perTradeUsd: v })} />
        <LimitField id="ap-day" label="Autopilot per day" hint="The most autopilot can spend in 24 hours" prefix="$" value={f.perDayUsd} err={errs.perDayUsd} onChange={(v) => setF({ ...f, perDayUsd: v })} />
        <button type="submit" className="ap-btn" style={{ marginTop: 6, justifySelf: "start" }} disabled={saving || bad || !dirty}>{saving ? "Saving" : "Save caps"}</button>
      </form>
      {ask && (
        <div className="ap-sheet" role="dialog" aria-modal="true" aria-label="Turn on autopilot" onClick={(e) => e.target === e.currentTarget && setAsk(false)} onKeyDown={(e) => e.key === "Escape" && setAsk(false)}>
          <div className="ap-sheet-in">
            <div className="ap-row-sb"><h3 className="ap-h3" style={{ margin: 0 }}>Turn on autopilot</h3><button className="ap-x" aria-label="Close" onClick={() => setAsk(false)}><I d="M6 6l12 12M18 6L6 18" /></button></div>
            <div className="hm-row" style={{ marginTop: 12 }}><span>Per trade, no hold</span><b className="num">{usd(n.perTradeUsd)}</b></div>
            <div className="hm-row"><span>Per day, no hold</span><b className="num">{usd(n.perDayUsd)}</b></div>
            <p className="ap-note" style={{ margin: "12px 0" }}>Any connected AI can then trade up to these amounts without asking you. Price checks still run. Sends to other addresses, coin launches and new automations still wait for your hold. Turn it off here any time.</p>
            <HoldToConfirm label="Hold to turn on" busy={saving} onDone={async () => { await save({ on: true, ...n }); setAsk(false); }} />
          </div>
        </div>
      )}
    </>
  );
}

/** Press and hold to confirm (1.5 s); letting go early cancels. Space or Enter held works the same. */
function HoldToConfirm({ label, onDone, busy, ms = 1500 }: { label: string; onDone: () => void | Promise<void>; busy?: boolean; ms?: number }) {
  const [p, setP] = useState(0);
  const t = useRef<{ start: number; raf: number } | null>(null);
  const stop = () => { if (t.current) cancelAnimationFrame(t.current.raf); t.current = null; setP(0); };
  const start = () => {
    if (busy || t.current) return;
    const begin = performance.now();
    const step = () => {
      const v = Math.min(1, (performance.now() - begin) / ms);
      setP(v);
      if (v >= 1) { t.current = null; void onDone(); return; }
      t.current = { start: begin, raf: requestAnimationFrame(step) };
    };
    t.current = { start: begin, raf: requestAnimationFrame(step) };
  };
  useEffect(() => () => { if (t.current) cancelAnimationFrame(t.current.raf); }, []);
  return (
    <button type="button" className="ap-btn pri ap-hold" disabled={busy} style={{ ["--p" as string]: String(p), width: "100%" }}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } }}
      onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") stop(); }}>
      <span>{busy ? "Turning on" : p > 0 ? "Keep holding" : label}</span>
    </button>
  );
}

const LEV_MAX = 100; // the market's own maximum still applies on every perp card

function LimitField({ id, label, hint, prefix, suffix, value, err, onChange }: {
  id: string; label: string; hint: string; prefix?: string; suffix?: string; value: string; err: string; onChange: (v: string) => void;
}) {
  return (
    <div className="ap-limf">
      <label htmlFor={id}><b>{label}</b><small>{hint}</small></label>
      <div className={`ap-limin ${err ? "bad" : ""}`}>
        {prefix && <span aria-hidden>{prefix}</span>}
        <input id={id} className="num" inputMode="decimal" autoComplete="off" value={value} aria-invalid={Boolean(err)} aria-describedby={err ? `${id}-err` : undefined}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ""))} />
        {suffix && <span aria-hidden>{suffix}</span>}
      </div>
      {err && <small id={`${id}-err`} className="ap-limerr">{err}</small>}
    </div>
  );
}

function Addresses({ s, refresh, toast }: { s: AppState; refresh: () => Promise<void>; toast: (t: string, bad?: boolean) => void }) {
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  return (
    <div className="ap-list">
      {s.addresses.map((a) => (
        <div key={a.id} className="ap-li static">
          <span className="ap-gi"><I d="M4 5h12a2 2 0 012 2v12H6a2 2 0 01-2-2zM8 9h6M8 13h4" /></span>
          <span className="ap-t"><b>{a.label}</b><small className="num ap-trunc">{shortAddr(a.address, 6)}</small></span>
          <button className="ap-btn" onClick={async () => { await fetch(`/api/app/addresses?id=${a.id}`, { method: "DELETE" }); refresh(); }}>Remove</button>
        </div>
      ))}
      <form
        className="ap-li static col"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await fetch("/api/app/addresses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label, address }) });
          const b = await r.json();
          if (!r.ok) return setErrs(Object.fromEntries((b.errors ?? []).map((x: { field: string; message: string }) => [x.field, x.message])));
          setErrs({}); setLabel(""); setAddress(""); toast("Address saved."); refresh();
        }}
      >
        <div className="ap-form">
          <input id="ab-label" className="ap-inp" placeholder="Name, like My Phantom" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input id="ab-addr" className="ap-inp num" placeholder="Solana or 0x address" value={address} onChange={(e) => setAddress(e.target.value.trim())} />
          <button className="ap-btn pri" type="submit">Save</button>
        </div>
        {(errs.label || errs.address) && <p className="ap-err">{errs.label ?? errs.address}</p>}
      </form>
    </div>
  );
}

/* -------------------------------------------------------------- Activity */
function Automations({ s, refresh, toast }: P) {
  const [busy, setBusy] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  // relative times only after mount, so the server and browser render the same text
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const all = s.automations ?? [];
  const running = all.filter((a) => a.status === "active" || a.status === "paused");
  const finished = all.filter((a) => a.status !== "active" && a.status !== "paused");
  const list = showDone ? [...running, ...finished.slice(0, 10)] : running;
  if (!all.length) return null;
  const when = (a: AppState["automations"][number]) =>
    [a.every ? `every ${a.every}` : a.times === 1 ? "once" : null, a.when ? `when ${a.when}` : null].filter(Boolean).join(", ");
  const next = (iso: string | null) => {
    if (!iso || now == null) return null;
    const m = Math.round((new Date(iso).getTime() - now) / 60000);
    return m <= 1 ? "checking now" : m < 90 ? `next check in ${m} min` : m < 36 * 60 ? `next in ${Math.round(m / 60)} h` : `next ${new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" })}`;
  };
  return (
    <section style={{ marginBottom: 22 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", margin: "0 0 10px" }}>
        <h3 className="ap-h3" style={{ fontSize: 15, fontWeight: 600 }}>Automations{running.length ? ` (${running.length} running)` : ""}</h3>
        {finished.length > 0 && <button className="ap-link" style={{ fontSize: 13, color: "var(--ap-mute)", textDecoration: "underline", background: "none", border: 0, cursor: "pointer" }} onClick={() => setShowDone((v) => !v)}>{showDone ? "Hide finished" : `Show finished (${Math.min(finished.length, 10)})`}</button>}
      </div>
      {!list.length && <p style={{ fontSize: 13.5, color: "var(--ap-mute)", margin: "0 0 4px" }}>Nothing running right now.</p>}
      {list.length > 0 && <div className="ap-table" role="table">
        {list.map((a) => {
          const live = a.status === "active" || a.status === "paused";
          const last = a.lastResult?.status === "blocked" || a.lastResult?.status === "failed" ? a.lastResult.reason?.replace(/^Automation round skipped: /, "skipped: ") : null;
          return (
            <div key={a.id} className="ap-tr" role="row" style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}>
              <span className="ap-td-a">
                <span className="ap-t"><b className="ap-trunc">{a.label}</b><small className="ap-trunc">{[when(a), `${a.runs}/${a.times} rounds`, a.spentUsd ? `${usd(a.spentUsd)} used` : null, live ? next(a.nextRunAt) : null, last].filter(Boolean).join(" · ")}</small></span>
              </span>
              <span><StatusBadge status={a.status === "active" ? "auto_on" : a.status === "paused" ? "auto_paused" : a.status === "done" ? "done" : "rejected"} /></span>
              <span className="r">{live ? (
                <button className="ap-btn danger" disabled={busy === a.id} onClick={async () => {
                  setBusy(a.id);
                  const r = await fetch("/api/app/automations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: a.id }) });
                  const j = await r.json().catch(() => ({}));
                  setBusy(null);
                  toast(r.ok ? `Stopped: ${a.label}` : j.error ?? "Could not stop it.", !r.ok);
                  refresh();
                }}>{busy === a.id ? "Stopping" : "Stop"}</button>
              ) : null}</span>
            </div>
          );
        })}
      </div>}
      <p style={{ marginTop: 8, fontSize: 12.5, color: "var(--ap-mute)" }}>Set up in the chat: “long SOL 2x with $10 every day”, “close my SOL long if it falls 5% from its high”. Each round runs inside your limits.</p>
    </section>
  );
}

function ActivityPage(props: P) {
  const { s } = props;
  const [f, setF] = useState<"all" | "trades" | "money">("all");
  const items = s.intents.filter((i) => f === "all" || (f === "money" ? i.kind === "withdraw" : i.kind !== "withdraw"));
  return (
    <>
      <PageHead title="Activity" sub="Everything your AI prepared, including what your limits blocked." />
      <Automations {...props} />
      <div className="ap-seg" style={{ marginBottom: 12 }}>
        {(["all", "trades", "money"] as const).map((k) => <button key={k} className={f === k ? "on" : ""} onClick={() => setF(k)}>{k === "all" ? "All" : k === "trades" ? "Trades" : "Sends"}</button>)}
      </div>
      <ActivityList items={items} empty="Nothing here yet." />
    </>
  );
}

const STATUS: Record<string, [string, string]> = {
  needs_confirmation: ["Waiting", "wait"], needs_funding: ["Needs money", "wait"], blocked: ["Blocked", "down"], signed: ["Signing", "info"],
  filling: ["Sending", "info"], done: ["Done", "up"], auto_on: ["Running", "up"], auto_paused: ["Paused", "wait"], failed: ["Failed", "down"], rejected: ["Cancelled", "mute"], expired: ["Expired", "mute"],
};

function StatusBadge({ status }: { status: string }) {
  const [label, cls] = STATUS[status] ?? [status, "mute"];
  return <span className={`ap-sb ${cls}`}><i />{label}</span>;
}

/** Where a move happens, for the grey line under its title: "42, BNB Chain", "Jupiter, Solana". */
function placeOf(it: IntentView): string {
  const q = (it.quote ?? {}) as Record<string, unknown>;
  const chain = q.chainId ? String(q.chainName ?? "") : "Solana";
  const v = q.pancake ? "PancakeSwap" : q.vaultName ? String(q.vaultName) : q.venue ? String(q.venue)
    : it.kind === "swap" || it.kind === "limit" || it.kind === "dca" || it.kind === "order_cancel" || it.kind === "convert" ? "Jupiter"
    : it.kind === "lend" || it.kind === "lend_withdraw" ? "Kamino" : it.kind === "bet" || it.kind === "bet_sell" ? "World"
    : it.kind === "perp_open" || it.kind === "perp_close" ? "Phoenix" : it.kind === "launch" ? "pump.fun" : "";
  return [v, chain].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
}

function title(it: IntentView) {
  const q = (it.quote ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (it.kind === "perp_open") return `${q.side === "long" ? "Long" : "Short"} ${q.market} ${q.leverage}x with ${usd(Number(q.marginUsd))}`;
  if (it.kind === "perp_close") return `Close ${q.market}${q.venue && q.venue !== "Phoenix" ? ` on ${q.venue}` : ""}`;
  if (it.kind === "launch") return `Launch $${q.symbol}`;
  if ((it.kind === "lend" || it.kind === "lend_withdraw") && q.view) return String((q.view as { t1?: string }).t1) + (q.vaultName ? ` (${q.vaultName})` : q.validator ? ` (${q.validator})` : "");
  if (it.kind === "lend") return `Supply ${n(q.amount)} ${q.symbol}`;
  if (it.kind === "lend_withdraw") return `Withdraw ${q.all ? "all" : n(q.amount)} ${q.symbol}`;
  if (it.kind === "swap") return `${q.purpose === "stake" ? "Stake" : q.purpose === "unstake" ? "Unstake" : q.bridge ? "Bridge" : "Swap"} ${n(q.inAmount)} ${q.inSymbol} for ${n(q.outAmount)} ${q.outSymbol}${q.bridge ? ` to ${q.toChainName}` : ""}`;
  if (it.kind === "convert") {
    const amt = (v: unknown, sym: unknown) => (sym === "USDC" || sym === "USDT" ? Number(v).toFixed(2) : Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 }));
    return `Converted ${amt(q.inAmount, q.from)} ${q.from} to ${amt(q.outAmount, q.to)} ${q.to}`;
  }
  if (it.kind === "combo") return String(q.label ?? "World + Phoenix");
  const pick = q.outcome ? String(q.outcome) : String(q.side ?? "").toUpperCase();
  const about = q.eventTitle ?? q.title;
  if (it.kind === "bet") return `Bet ${usd(Number(it.usd))} on ${pick}${about ? `: ${about}` : ""}`;
  if (it.kind === "bet_sell") return `Sell ${pick} bet${about ? `: ${about}` : ""}`;
  if (it.kind === "limit") return `${q.stop ? "Stop loss on" : q.side === "buy" ? "Buy" : "Sell"} ${q.symbol} at ${usd(Number(q.priceUsd))}`;
  if (it.kind === "dca") return `DCA ${usd(Number(q.perRoundUsd))} into ${q.symbol} every ${q.every}`;
  if (it.kind === "order_cancel") return `Cancel ${q.family === "dca" ? "DCA" : "order"} ${q.inSymbol ?? ""} to ${q.outSymbol ?? ""}`.trim();
  if (it.kind === "automate") return `Automation: ${String(q.label ?? "")}`;
  if (it.kind === "withdraw") return `Send ${q.amount} ${q.asset}${q.to ? ` to ${(q.to as { label: string }).label}` : ""}`;
  return it.kind;
}

const KIND_LOGO: Record<string, string> = {
  perp_open: "/protocols/phoenix.png", perp_close: "/protocols/phoenix.png", swap: "/protocols/jupiter.png", stake: "/protocols/jito.png",
  lend: "/protocols/kamino.png", launch: "/protocols/pump.png", convert: "/protocols/jupiter.png",
  bet: "/protocols/world.png", bet_sell: "/protocols/world.png", combo: "/protocols/world.png", limit: "/protocols/jupiter.png", dca: "/protocols/jupiter.png", order_cancel: "/protocols/jupiter.png",
};
function KindMark({ it }: { it: IntentView }) {
  const q = (it.quote ?? {}) as Record<string, unknown>;
  const venue: Record<string, string> = { Kamino: "lend", "pump.fun": "launch", World: "bet", Phoenix: "perp_open" };
  const k = it.kind === "swap" && (q.purpose === "stake" || q.purpose === "unstake") ? "stake" : it.kind === "lend_withdraw" ? "lend" : it.kind === "automate" ? venue[String(q.venue)] ?? "perp_open" : it.kind;
  const VLOGO: Record<string, string> = { Aster: "/partners/aster.png", HertzFlow: "/partners/hertzflow.png", Venus: "/partners/venus.png", Lista: "/partners/lista.png", Aave: "/protocols/aave.png", "42": "/partners/42.png", Myriad: "/partners/myriad.png", "predict.fun": "/partners/predict.png", Probable: "/partners/probable.png", "Four.meme": "/partners/fourmeme.png", Flap: "/partners/flap.png", Relay: "/protocols/relay.png" };
  const evmLogo = q.chainId ? (q.pancake ? "/partners/pancakeswap.png" : VLOGO[String(q.venue)] ?? (it.kind === "swap" ? "/protocols/relay.png" : null)) : null;
  const logo = evmLogo ?? VLOGO[String(q.venue)] ?? KIND_LOGO[k];
  if (it.kind === "combo") return <span className="ap-km duo"><img src="/protocols/world.png" alt="" /><img src="/protocols/phoenix.png" alt="" /></span>;
  return (
    <span className="ap-km">
      {logo ? <img src={logo} alt="" /> : <Glyph name="out" size={15} />}
      {(it.kind === "perp_open" || it.kind === "perp_close") && <em className={q.side === "short" ? "dn" : "upx"}>{it.kind === "perp_close" ? "×" : q.side === "short" ? "S" : "L"}</em>}
      {it.kind === "convert" && <em className="cv">⇄</em>}
    </span>
  );
}

function ActivityList({ items, empty, flush = false }: { items: IntentView[]; empty: string; flush?: boolean }) {
  if (!items.length) return flush ? <div className="ap-clear">{empty}</div> : <p className="ap-empty">{empty}</p>;
  return (
    <div className={`ap-table ${flush ? "flush" : ""}`} role="table">
      <div className="ap-tr ap-th" role="row">
        <span role="columnheader">Action</span><span role="columnheader">Status</span><span role="columnheader" className="r">Amount</span><span role="columnheader" className="r">When</span>
      </div>
      {items.map((it) => {
        const q = (it.quote ?? {}) as Record<string, unknown>;
        const moved = it.status === "done" || it.status === "filling" || it.status === "signed";
        const amt = it.kind === "withdraw" ? Number(q.usd) || 0 : it.usd ?? 0;
        // money coming back: a sold prediction shows what it actually paid (filledUsd), not "—"
        const back = it.kind === "bet_sell" && it.status === "done" ? Number(q.filledUsd ?? q.valueUsd) || 0 : 0;
        const settled = q.settled as { won: boolean; paidUsd: number; stakeUsd: number; result: string } | undefined;
        const legs = it.kind === "combo" ? ((q.results as { kind: string; signature: string | null }[] | undefined) ?? []).filter((r) => r.signature) : [];
        const note = it.kind === "convert" ? (q.parentTitle ? `for ${q.parentTitle}` : String(it.reason ?? "automatic")) : it.status === "blocked" && it.reason ? it.reason : it.status === "failed" && it.error ? it.error : null;
        const inner = (
          <>
            <span className="ap-td-a">
              <KindMark it={it} />
              <span className="ap-t"><b className="ap-trunc">{title(it)}</b><small className="ap-trunc">{it.agent ?? "AI"}{(it.quote as { autopilot?: boolean } | null)?.autopilot ? " on autopilot" : ""}{placeOf(it) ? ` · ${placeOf(it)}` : ""}{note ? ` · ${note}` : ""}{settled ? <span className={settled.won ? "up" : "down"}>{settled.won ? ` · Won: World paid ${usd(settled.paidUsd)} in CASH` : ` · Lost: it resolved ${settled.result.toUpperCase()}`}</span> : null}{legs.map((r) => (
                <span key={r.signature}> · <a className="ap-txl" href={`https://solscan.io/tx/${r.signature}`} target="_blank" rel="noreferrer">{r.kind === "bet" ? "World tx" : "Phoenix tx"}</a></span>
              ))}</small></span>
            </span>
            <span><StatusBadge status={it.status} /></span>
            <span className={`r num ${(moved && it.kind !== "convert") || back ? "" : "ghost"}`}>{back ? `+${usd(back)}` : it.kind === "convert" ? `≈${usd(amt)}` : amt ? (moved ? "-" : "") + usd(amt) : "—"}</span>
            <span className="r ap-when" title={new Date(it.createdAt).toLocaleString()}>{ago(it.createdAt)}</span>
          </>
        );
        return it.explorer && !legs.length ? (
          <a key={it.id} href={it.explorer} target="_blank" rel="noreferrer" className="ap-tr" role="row">{inner}</a>
        ) : (
          <div key={it.id} className="ap-tr" role="row">{inner}</div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ Send */
/** Add a saved wallet right inside the Withdraw sheet: name + Solana address. */
function AddContact({ onSaved, onCancel, first }: { onSaved: (address: string) => void; onCancel?: () => void; first: boolean }) {
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="wd-add">
      {first && <div className="wd-add-h"><Glyph name="wallet" size={20} /><span><b>Add where to send</b><small>Save a wallet once, then withdraw to it in one tap. Warhol only sends to wallets you saved.</small></span></div>}
      <input className="ap-inp" placeholder="Name, like My Phantom" value={label} onChange={(e) => setLabel(e.target.value)} autoFocus />
      <input className="ap-inp num" placeholder="Solana or 0x address" value={address} onChange={(e) => setAddress(e.target.value.trim())} />
      {err && <p className="ap-err">{err}</p>}
      <div className="wd-add-a">
        {onCancel && <button type="button" className="ap-btn" onClick={onCancel}>Cancel</button>}
        <button type="button" className="ap-btn pri grow" disabled={busy || !label || !address} onClick={async () => {
          setBusy(true); setErr(null);
          const r = await fetch("/api/app/addresses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label, address }) });
          const b = await r.json().catch(() => ({}));
          setBusy(false);
          if (!r.ok) return setErr((b.errors?.[0]?.message as string) ?? b.error ?? "Could not save that wallet.");
          onSaved(address);
        }}>{busy ? "Saving" : "Save wallet"}</button>
      </div>
    </div>
  );
}

type SendCoin = { key: string; symbol: string; chain: string; chainName: string; chainLogo: string; logo: string | null; amount: number; usd: number | null; asset: string; mint?: string; evm: boolean };
function sendCoins(s: AppState): SendCoin[] {
  const sol = "/chains/solana.png";
  const out: SendCoin[] = [];
  const usdc = s.tokens.find((t) => t.symbol === "USDC");
  out.push({ key: "sol:USDC", symbol: "USDC", chain: "solana", chainName: "Solana", chainLogo: sol, logo: "/tokens/usdc.png", amount: usdc?.amount ?? s.balances?.usdc ?? 0, usd: usdc?.valueUsd ?? s.balances?.usdc ?? 0, asset: "USDC", evm: false });
  out.push({ key: "sol:SOL", symbol: "SOL", chain: "solana", chainName: "Solana", chainLogo: sol, logo: "/protocols/solana.png", amount: s.balances?.sol ?? 0, usd: s.balances && s.solPriceUsd ? s.balances.sol * s.solPriceUsd : null, asset: "SOL", evm: false });
  for (const t of s.tokens) if (t.symbol !== "USDC" && (t.valueUsd ?? 0) >= 0.01) out.push({ key: `sol:${t.mint}`, symbol: t.symbol, chain: "solana", chainName: "Solana", chainLogo: sol, logo: t.icon, amount: t.amount, usd: t.valueUsd, asset: t.symbol, mint: t.mint, evm: false });
  for (const h of s.evm?.holdings ?? []) out.push({ key: `${h.chain}:${h.address ?? h.symbol}`, symbol: h.symbol, chain: h.chain, chainName: h.chainName, chainLogo: h.chainLogo, logo: h.logo, amount: h.amount, usd: h.usd, asset: h.address ?? h.symbol, evm: true });
  return out.sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
}

function SendSheet({ s, onClose, refresh, toast }: { s: AppState; onClose: () => void; refresh: () => Promise<void>; toast: (t: string, bad?: boolean) => void }) {
  const coins = useMemo(() => sendCoins(s), [s]);
  const [pick, setPick] = useState(coins[0]?.key ?? "sol:USDC");
  const coin = coins.find((c) => c.key === pick) ?? coins[0];
  const [amount, setAmount] = useState("");
  const fits = (addr: string) => (coin?.evm ? /^0x/i.test(addr) : !/^0x/i.test(addr));
  const book = s.addresses.filter((a) => fits(a.address));
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  // keep the chosen address valid for the chosen coin's chain; pick a wallet the user just saved
  useEffect(() => {
    const hit = justAdded && book.find((a) => a.address === justAdded);
    if (hit) { setTo(hit.id); setJustAdded(null); }
    else if (!book.some((a) => a.id === to)) setTo(book[0]?.id ?? "");
  }, [book, justAdded, to]);
  const saved = async (address: string) => { setAdding(false); setJustAdded(address); toast("Wallet saved."); await refresh(); };
  const fmtAmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 2 : 6 });
  return (
    <div className="ap-sheet" role="dialog" aria-modal="true" aria-label="Send" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ap-sheet-in wl-sheet">
        <div className="ap-row-sb"><h3 className="ap-h3" style={{ margin: 0 }}>Send</h3><button className="ap-x" aria-label="Close" onClick={onClose}><I d="M6 6l12 12M18 6L6 18" /></button></div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!coin) return;
            setBusy(true);
            try {
              const r = await fetch("/api/app/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asset: coin.asset, amount: Number(amount), addressId: to, chain: coin.chain, mint: coin.mint }) });
              const b = await r.json();
              if (!r.ok) throw new Error(b.error);
              const it = b.intent as IntentView;
              if (it.status === "done") { toast(`Sent on ${coin.chainName}.`); onClose(); }
              else toast(it.reason ?? it.error ?? `Status: ${it.status}`, true);
            } catch (x) { toast((x as Error).message, true); }
            setBusy(false);
            refresh();
          }}
        >
          <span className="ap-lab wd-lab">Coin</span>
          <div className="sd-coins" role="radiogroup" aria-label="Coin">
            {coins.map((c) => (
              <button type="button" key={c.key} role="radio" aria-checked={pick === c.key} className={`sd-coin ${pick === c.key ? "on" : ""}`} onClick={() => { setPick(c.key); setAmount(""); }}>
                <span className="wl-ic sm">{c.logo ? <img src={c.logo} alt="" /> : <b>{c.symbol.slice(0, 2)}</b>}<span className="wl-chs"><img src={c.chainLogo} alt="" /></span></span>
                <span className="wd-t"><b>{c.symbol}</b><small>{fmtAmt(c.amount)} on {c.chainName}</small></span>
              </button>
            ))}
          </div>
          <div className="sd-amt">
            <input id="send-amt" className="ap-inp num" inputMode="decimal" placeholder={`Amount in ${coin?.symbol ?? ""}`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} required />
            <button type="button" className="ap-btn" onClick={() => coin && setAmount(String(coin.amount))}>Max</button>
          </div>
          <span className="ap-lab wd-lab">Send to{coin?.evm ? `, on ${coin.chainName}` : ""}</span>
          <div className="wd-list" role="radiogroup" aria-label="Send to">
            {book.map((a) => (
              <button type="button" key={a.id} role="radio" aria-checked={to === a.id} className={`wd-c ${to === a.id ? "on" : ""}`} onClick={() => setTo(a.id)}>
                <span className="wd-av">{a.label.slice(0, 1).toUpperCase()}</span>
                <span className="wd-t"><b>{a.label}</b><small className="num">{shortAddr(a.address, 5)}</small></span>
                {to === a.id && <Glyph name="check" size={16} />}
              </button>
            ))}
            {!adding && <button type="button" className="wd-c wd-new" onClick={() => setAdding(true)}><span className="wd-av"><Glyph name="plus" size={15} /></span><span className="wd-t"><b>Add a wallet</b><small>{coin?.evm ? "An 0x address: MetaMask, an exchange, a friend" : "Phantom, an exchange, a friend"}</small></span></button>}
          </div>
          {adding && <AddContact first={book.length === 0} onSaved={saved} onCancel={() => setAdding(false)} />}
          <p className="ap-note">Same limits as your AI. Signed in on Warhol, so this sends when you press the button.{coin?.evm ? " Network fee paid by Warhol when you hold no gas coin." : ""}</p>
          <button className="ap-btn pri" style={{ width: "100%", justifyContent: "center", marginTop: 10 }} disabled={busy || !to || !amount}>{busy ? "Sending" : `Send ${amount || ""} ${coin?.symbol ?? ""}`}</button>
        </form>
      </div>
    </div>
  );
}

function I({ d }: { d: string }) {
  return (
    <svg className="ap-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export { pct };
