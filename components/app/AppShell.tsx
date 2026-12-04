"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppState } from "@/lib/appstate";
import type { IntentView } from "@/lib/intents";
import { ThemeKey } from "@/components/ThemeKey";
import { ago, compact, pct, shortAddr, usd } from "@/lib/format";
import { protocols } from "@/lib/config";
import { PrivyProvider, useAddFunds } from "@privy-io/react-auth";
import type { PrivyLogin } from "@/lib/privy";

/**
 * The Warhol app, laid out as Ryan's demo: a sidebar of seven sections, the cash card and
 * account at its foot, and each section a calm page of real numbers.
 */
import { SECTIONS, type Section } from "@/lib/sections";
export type { Section };
type Deposit = { solana: { address: string; qr: string }; evm: { address: string; qr: string; chains: string[] } | null };
type Toast = { id: number; text: string; bad?: boolean };

const NAV: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Home", icon: <img className="ap-3d" src="/3d/home.png" alt="" /> },
  { id: "wallet", label: "Wallet", icon: <img className="ap-3d" src="/3d/wallet.png" alt="" /> },
  { id: "agents", label: "Agents", icon: <img className="ap-3d" src="/3d/agents.png" alt="" /> },
  { id: "approvals", label: "Approvals", icon: <img className="ap-3d" src="/3d/approvals.png" alt="" /> },
  { id: "apps", label: "Apps", icon: <img className="ap-3d" src="/3d/apps.png" alt="" /> },
  { id: "limits", label: "Limits", icon: <img className="ap-3d" src="/3d/limits.png" alt="" /> },
  { id: "activity", label: "Activity", icon: <img className="ap-3d" src="/3d/activity.png" alt="" /> },
];

export function AppShell({ section, initial, connectorUrl, deposit, focusIntent, privy }: { section: Section; initial: AppState; connectorUrl: string; deposit: Deposit; focusIntent: string | null; privy: PrivyLogin & { fiat: boolean } }) {
  const [s, setS] = useState(initial);
  const [stale, setStale] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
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

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const loop = () => { t = setTimeout(async () => { await refresh(); loop(); }, Math.min(60_000, 10_000 * 2 ** fails.current)); };
    loop();
    return () => clearTimeout(t);
  }, [refresh]);

  const pending = s.intents.filter((i) => i.status === "needs_confirmation" || i.status === "needs_funding");
  const walletUsd = s.totalUsd != null ? s.totalUsd - (s.phoenix?.portfolioValueUsd ?? 0) : null;
  const props = { s, stale, refresh, toast, connectorUrl, deposit, focusIntent, privy };

  return (
    <div className="ap-root">
      <aside className="ap-side">
        <Link href="/" className="ap-logo" aria-label="Warhol home"><img src="/brand/mark-light.svg" alt="" /></Link>
        <nav className="ap-nav" aria-label="Wallet">
          {NAV.map((n) => (
            <Link key={n.id} href={n.id === "home" ? "/app" : `/app/${n.id}`} className={`ap-navi ${section === n.id ? "on" : ""}`} aria-current={section === n.id ? "page" : undefined}>
              {n.icon}
              <span>{n.label}</span>
              {n.id === "approvals" && pending.length > 0 && <em className="ap-badge">{pending.length}</em>}
            </Link>
          ))}
        </nav>
        <div className="ap-foot">
          <div className="ap-cash">
            <span>Available</span>
            <b className="num">{walletUsd != null ? usd(walletUsd) : "Loading"}</b>
          </div>
          <div className="ap-acct">
            <span className="ap-av">{(s.login.replace(/^@/, "")[0] ?? "W").toUpperCase()}</span>
            <span className="ap-acct-t">
              <span className="ap-trunc">{s.login.includes("@") ? s.login : shortAddr(s.login, 4)}</span>
              <small>Solana wallet</small>
            </span>
            <ThemeKey className="!h-8 !w-8" />
          </div>
          <button
            className="ap-signout"
            onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.assign("/"); }}
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="ap-main">
        {section === "home" && <Home {...props} />}
        {section === "wallet" && <WalletPage {...props} />}
        {section === "agents" && <Agents {...props} />}
        {section === "approvals" && <Approvals {...props} items={pending} />}
        {section === "apps" && <Apps {...props} />}
        {section === "limits" && <Limits {...props} />}
        {section === "activity" && <ActivityPage {...props} />}
      </main>

      <div className="ap-toasts">
        {toasts.map((t) => (
          <button key={t.id} className={`ap-toast ${t.bad ? "bad" : ""}`} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>{t.text}</button>
        ))}
      </div>
    </div>
  );
}

type P = { s: AppState; stale: boolean; refresh: () => Promise<void>; toast: (t: string, bad?: boolean) => void; connectorUrl: string; deposit: Deposit; focusIntent: string | null; privy: PrivyLogin & { fiat: boolean } };

/* ------------------------------------------------------------------ Home */
function Home({ s, stale, refresh, toast }: P) {
  const [range, setRange] = useState<"1W" | "1M" | "3M">("1M");
  const [hide, setHide] = useState(false);
  const [send, setSend] = useState(false);
  const series = useMemo(() => {
    const days = range === "1W" ? 7 : range === "1M" ? 30 : 90;
    const from = Date.now() - days * 86400_000;
    return s.series.filter((p) => new Date(p.at).getTime() >= from);
  }, [s.series, range]);
  const week = useMemo(() => {
    const from = Date.now() - 7 * 86400_000;
    const first = s.series.find((p) => new Date(p.at).getTime() >= from);
    if (!first || s.totalUsd == null || s.series.length < 2 || Date.now() - new Date(s.series[0].at).getTime() < 86400_000) return null;
    return s.totalUsd - first.usd;
  }, [s.series, s.totalUsd]);

  return (
    <>
      <div className="ap-hero">
        <div>
          <div className="ap-lab">
            Total balance
            <button className="ap-eye" aria-label={hide ? "Show balance" : "Hide balance"} onClick={() => setHide((v) => !v)}>
              <I d={hide ? "M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 5 10 7a13 13 0 01-3 3.7M6.6 6.6C4.2 8.1 2.6 10.4 2 12c1 2 5 7 10 7 1.6 0 3-.4 4.3-1" : "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z"} />
            </button>
            {stale && <span className="ap-stale">stale</span>}
          </div>
          <div className={`ap-total num ${hide ? "blur" : ""}`}>{s.totalUsd != null ? usd(s.totalUsd) : "Loading"}</div>
          {week != null && <div className={`ap-chg ${week >= 0 ? "up" : "down"}`}>{week >= 0 ? "+" : ""}{usd(week)} this week</div>}
          <div className="ap-acts">
            <Link href="/app/wallet#add" className="ap-pill pri"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>Add money</Link>
            <button className="ap-pill" onClick={() => setSend(true)}><img className="ap-3d" src="/3d/send.png" alt="" />Withdraw</button>
            <Link href="/app/agents" className="ap-pill"><img className="ap-3d" src="/brand/mark-light.svg" alt="" />Connect your AI</Link>
          </div>
        </div>
        <div className="ap-chartbox">
          <div className="ap-seg">
            {(["1W", "1M", "3M"] as const).map((r) => (
              <button key={r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r}</button>
            ))}
          </div>
          <Chart points={series} />
        </div>
      </div>

      <div className="ap-two">
        <Allocation s={s} />
        <div className="ap-card">
          <h3 className="ap-h3">Today</h3>
          <Meter label="Spent of your daily limit" value={`${usd(s.spentToday)} of ${usd(s.limits.perDayUsd)}`} ratio={s.spentToday / s.limits.perDayUsd} />
          <Meter label="Per trade, before it is blocked" value={usd(s.limits.perActionUsd)} ratio={0} hideBar />
          <div className="ap-row-sb" style={{ marginTop: 16 }}>
            <span>Agent spend, last 7 days</span>
            <b className="num">{usd(s.spend7d.reduce((a, d) => a + d.usd, 0))}</b>
          </div>
          <Bars days={s.spend7d} />
        </div>
      </div>

      <div className="ap-sech"><h2>Connected</h2><Link href="/app/agents">Manage</Link></div>
      <div className="ap-list">
        <Row href="/app/agents" wide icon={<AiStack names={s.agents.map((a) => a.name)} />} title="Agents" sub={s.agents.length ? s.agents.map((a) => a.name).join(", ") : "None yet. Connect Claude or ChatGPT."} right={`${s.agents.length} on`} />
        <Row href="/app/apps" icon={<img src="/3d/apps.png" alt="" />} title="Apps" sub="Phoenix, Jupiter, staking, pump.fun, Kamino" right={`${Object.values(s.limits.apps).filter(Boolean).length} on`} />
        <Row href="/app/limits" icon={<img src="/3d/limits.png" alt="" />} title="Limits" sub={s.limits.paused ? "Agents are paused" : `${usd(s.limits.perActionUsd)} a trade, ${usd(s.limits.perDayUsd)} a day`} right={s.limits.paused ? "Paused" : "On"} />
      </div>

      <div className="ap-sech"><h2>Recent activity</h2><Link href="/app/activity">See all</Link></div>
      <ActivityList items={s.intents.slice(0, 5)} empty="Nothing yet. Ask your AI to buy, stake or trade and it shows up here." />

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
  const px = s.phoenix?.portfolioValueUsd ?? 0;
  const tokens = [...s.tokens].filter((t) => (t.valueUsd ?? 0) > 0.009);
  let parts: { label: string; usd: number }[];
  if (by === "asset") {
    const base = [{ label: "SOL", usd: solUsd }, ...tokens.map((t) => ({ label: t.symbol === "USDC" ? "Cash (USDC)" : t.symbol, usd: t.valueUsd ?? 0 }))];
    if (px > 0) base.push({ label: "Phoenix perps", usd: px });
    base.sort((a, b) => b.usd - a.usd);
    parts = base.length > 5 ? [...base.slice(0, 4), { label: "Other", usd: base.slice(4).reduce((a, b) => a + b.usd, 0) }] : base;
  } else {
    parts = [{ label: "Wallet", usd: (s.totalUsd ?? 0) - px }, { label: "Phoenix", usd: px }];
  }
  parts = parts.filter((p) => p.usd > 0.009);
  const total = parts.reduce((a, p) => a + p.usd, 0);
  let acc = 0;
  const C = 2 * Math.PI * 42;
  return (
    <div className="ap-card">
      <div className="ap-row-sb">
        <h3 className="ap-h3" style={{ margin: 0 }}>Allocation</h3>
        <div className="ap-seg sm">
          <button className={by === "asset" ? "on" : ""} onClick={() => setBy("asset")}>By asset</button>
          <button className={by === "place" ? "on" : ""} onClick={() => setBy("place")}>By place</button>
        </div>
      </div>
      {total <= 0 ? (
        <p className="ap-empty">Empty for now. Add money and it shows here, split by what you hold.</p>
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
            <text x="50" y="60" textAnchor="middle" className="ap-donut-v">{total >= 1000 ? "$" + compact(total) : usd(total)}</text>
          </svg>
          <ul className="ap-legend">
            {parts.map((p, i) => (
              <li key={p.label}>
                <i style={{ background: PALETTE[i % PALETTE.length] }} />
                <span className="ap-trunc">{p.label}</span>
                <b className="num">{usd(p.usd)}</b>
                <em className="num">{((p.usd / total) * 100).toFixed(1)}%</em>
              </li>
            ))}
          </ul>
        </div>
      )}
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

const AI_LOGOS: [RegExp, string][] = [[/claude/i, "claude"], [/chatgpt|openai|gpt/i, "chatgpt"], [/gemini/i, "gemini"], [/cursor/i, "cursor"], [/perplexity/i, "perplexity"]];
function aiLogo(name: string) {
  return AI_LOGOS.find(([r]) => r.test(name))?.[1] ?? null;
}
function AiStack({ names }: { names: string[] }) {
  const own = [...new Set(names.map(aiLogo).filter(Boolean))] as string[];
  const show = (own.length ? own : []).concat(["claude", "chatgpt", "gemini"].filter((x) => !own.includes(x))).slice(0, 3);
  return (
    <span className="ap-ais" aria-hidden>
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
    <Link href={href} className="ap-li">
      <span className={wide ? "ap-gi-wide" : "ap-gi"}>{icon}</span>
      <span className="ap-t"><b>{title}</b><small className="ap-trunc">{sub}</small></span>
      <span className="ap-r">{right}</span>
      <I d="M9 6l6 6-6 6" />
    </Link>
  );
}

/* ---------------------------------------------------------------- Wallet */
function WalletPage({ s, deposit, privy, toast }: P) {
  const [tab, setTab] = useState<"crypto" | "card">("crypto");
  const chains = ["Solana", ...(deposit.evm ? deposit.evm.chains : [])];
  const [chain, setChain] = useState("Solana");
  const isSol = chain === "Solana";
  const addr = isSol ? deposit.solana.address : deposit.evm?.address ?? "";
  const solUsd = s.balances && s.solPriceUsd ? s.balances.sol * s.solPriceUsd : null;
  const usdc = s.tokens.find((t) => t.symbol === "USDC");
  const others = s.tokens.filter((t) => t.symbol !== "USDC");
  return (
    <>
      <h1 className="ap-h1">Wallet</h1>
      <p className="ap-sub">One Solana wallet. Money from any chain arrives here.</p>
      <div className="ap-list">
        <Item icon={<I d="M3 7h18v10H3zM12 12m-2 0a2 2 0 104 0 2 2 0 10-4 0" />} title="Cash" sub="USDC, used for trades" right={usd(usdc?.valueUsd ?? s.balances?.usdc ?? 0)} />
        <Item icon={<img src="/protocols/solana.png" alt="" />} title="Solana" sub={`${(s.balances?.sol ?? 0).toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`} right={solUsd != null ? usd(solUsd) : ""} />
        {others.map((t) => (
          <Item key={t.mint} icon={t.icon ? <img src={t.icon} alt="" /> : <b>{t.symbol.slice(0, 2)}</b>} title={t.name} sub={`${t.amount.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${t.symbol}`} right={t.valueUsd != null ? usd(t.valueUsd) : "No price"} />
        ))}
        {(s.phoenix?.portfolioValueUsd ?? 0) > 0 && <Item icon={<img src="/protocols/phoenix.png" alt="" />} title="Phoenix perps" sub={`${s.phoenix!.positions.length} open`} right={usd(s.phoenix!.portfolioValueUsd)} />}
      </div>

      {(s.phoenix?.positions.length ?? 0) > 0 && (
        <>
          <div className="ap-sech"><h2>Positions</h2></div>
          <div className="ap-list">
            {s.phoenix!.positions.map((p) => (
              <Item key={p.symbol + p.subaccount} icon={<b>{p.side === "long" ? "L" : "S"}</b>} title={`${p.side === "long" ? "Long" : "Short"} ${p.symbol}`} sub={`${p.size} at ${usd(p.entryPrice)} · mark ${usd(p.markPrice)}${p.liquidationPrice ? ` · liq ${usd(p.liquidationPrice)}` : ""}`} right={<span className={(p.unrealizedPnlUsd ?? 0) >= 0 ? "up" : "down"}>{usd(p.unrealizedPnlUsd)}</span>} />
            ))}
          </div>
        </>
      )}

      <div className="ap-sech" id="add"><h2>Add money</h2></div>
      <div className="ap-card">
        <div className="ap-seg">
          <button className={tab === "crypto" ? "on" : ""} onClick={() => setTab("crypto")}>Crypto</button>
          <button className={tab === "card" ? "on" : ""} onClick={() => setTab("card")}>Card or Apple Pay</button>
        </div>
        {tab === "card" ? (
          privy.fiat && privy.appId ? (
            <PrivyProvider appId={privy.appId} config={{ appearance: { theme: "light", accentColor: "#ffc800" }, embeddedWallets: { ethereum: { createOnLogin: "off" }, solana: { createOnLogin: "off" } } }}>
              <BuyWithCard address={deposit.solana.address} toast={toast} />
            </PrivyProvider>
          ) : (
            <p className="ap-empty">Card and Apple Pay are being switched on. For now, send crypto from an exchange or another wallet.</p>
          )
        ) : (
          <>
            <div className="ap-seg wrap" style={{ marginTop: 10 }}>
              {chains.map((c) => (
                <button key={c} className={chain === c ? "on" : ""} onClick={() => setChain(c)}>{c}</button>
              ))}
            </div>
            <div className="ap-dep">
              <div className="ap-qr" dangerouslySetInnerHTML={{ __html: isSol ? deposit.solana.qr : deposit.evm?.qr ?? "" }} />
              <div className="ap-dep-r">
                <span className="ap-lab">Your {chain} address</span>
                <CopyRow value={addr} />
                <p className="ap-note">
                  {isSol ? "Send USDC or SOL on Solana. Keep about 0.03 SOL for fees." : `Send ETH or USDC on ${chain}. Relay converts it and it lands in your wallet as SOL in about a minute.`}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Card, Apple Pay or Google Pay straight into the Warhol wallet as USDC, through Privy's onramp. */
function BuyWithCard({ address, toast }: { address: string; toast: (t: string, bad?: boolean) => void }) {
  const { addFunds } = useAddFunds();
  const [amount, setAmount] = useState("50");
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (method: "APPLE_PAY" | "CREDIT_DEBIT_CARD") => {
    setBusy(method);
    try {
      const r = await addFunds({ destination: { address, chain: SOLANA_MAINNET, asset: USDC }, fiat: { defaultAmount: amount || "50", preferredPaymentMethod: method, source: { defaultAsset: "usd" as never } } });
      toast(r.status === "confirmed" || r.status === "completed" ? "Payment done. USDC is on its way to your wallet." : "Payment sent. USDC usually lands within a few minutes.");
    } catch (e) {
      const m = String((e as Error)?.message ?? e);
      if (!/exit|clos|cancel/i.test(m)) toast(m, true);
    }
    setBusy(null);
  };
  return (
    <div style={{ marginTop: 16 }}>
      <span className="ap-lab">Amount in USD</span>
      <input id="buy-amt" className="ap-inp num" style={{ marginTop: 8, maxWidth: 220 }} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />
      <div className="ap-acts">
        <button className="ap-pill pri" disabled={!!busy} onClick={() => go("APPLE_PAY")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 4.9c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z" /></svg>
          {busy === "APPLE_PAY" ? "Opening" : "Apple Pay"}
        </button>
        <button className="ap-pill" disabled={!!busy} onClick={() => go("CREDIT_DEBIT_CARD")}>
          <img className="ap-3d" src="/3d/card.png" alt="" />
          {busy === "CREDIT_DEBIT_CARD" ? "Opening" : "Debit or credit card"}
        </button>
      </div>
      <p className="ap-note" style={{ marginTop: 12 }}>Arrives as USDC in this wallet. The payment partner may ask you to verify your identity the first time. Their fee is shown before you pay.</p>
    </div>
  );
}

function Item({ icon, title, sub, right }: { icon: React.ReactNode; title: string; sub: string; right: React.ReactNode }) {
  return (
    <div className="ap-li static">
      <span className="ap-gi">{icon}</span>
      <span className="ap-t"><b>{title}</b><small className="ap-trunc">{sub}</small></span>
      <span className="ap-r num">{right}</span>
    </div>
  );
}

function CopyRow({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="ap-copy">
      <span className="num ap-trunc">{value}</span>
      <button onClick={async () => { try { await navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1500); } catch {} }}>{ok ? "Copied" : "Copy"}</button>
    </div>
  );
}

/* ---------------------------------------------------------------- Agents */
const HOW: Record<string, string[]> = {
  Claude: ["Open Claude, then Settings, then Connectors.", "Add a custom connector and paste the address above.", "Sign in to Warhol when asked, and allow it."],
  ChatGPT: ["Open ChatGPT, then Settings, then Apps, and turn on developer mode.", "Create an app and paste the address above.", "Sign in to Warhol when asked, and allow it."],
  "Claude Code": ["Run the command below in your terminal.", "Then run /mcp in Claude Code and sign in.", "Claude Code shows no cards, so confirm trades under Approvals."],
};

function Agents({ s, connectorUrl, refresh, toast }: P) {
  const [host, setHost] = useState("Claude");
  return (
    <>
      <h1 className="ap-h1">Agents</h1>
      <p className="ap-sub">The AI apps that can use your wallet. They prepare; you confirm.</p>
      <div className="ap-card">
        <span className="ap-lab">Connector address</span>
        <CopyRow value={connectorUrl} />
        <div className="ap-seg" style={{ marginTop: 14 }}>
          {Object.keys(HOW).map((h) => <button key={h} className={host === h ? "on" : ""} onClick={() => setHost(h)}>{h}</button>)}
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
              <button className="ap-pill danger" onClick={async () => { await fetch(`/api/app/agents?client_id=${encodeURIComponent(a.clientId)}`, { method: "DELETE" }); toast(`${a.name} disconnected.`); refresh(); }}>Disconnect</button>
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
      toast(it.status === "done" ? "Done on Solana." : it.status === "failed" ? it.error ?? "Failed" : action === "cancel" ? "Cancelled. Nothing was sent." : it.reason ?? it.status, it.status === "failed" || it.status === "blocked");
    } catch (e) { toast((e as Error).message || "Could not reach Warhol", true); }
    setBusy(null);
    refresh();
  };
  return (
    <>
      <h1 className="ap-h1">Approvals</h1>
      <p className="ap-sub">Anything your AI prepared that is still waiting. Chat apps show these as cards; you can also confirm here.</p>
      {items.length === 0 ? (
        <p className="ap-empty">Nothing waiting.</p>
      ) : (
        <div className="ap-list">
          {items.map((it) => (
            <div key={it.id} className={`ap-li static col ${focusIntent === it.id ? "focus" : ""}`}>
              <div className="ap-row-sb" style={{ width: "100%" }}>
                <span className="ap-t"><b>{title(it)}</b><small>From {it.agent ?? "your AI"} · {it.status === "needs_funding" ? "needs money first" : `expires ${new Date(it.expiresAt).toLocaleTimeString()}`}</small></span>
              </div>
              {it.status === "needs_funding" ? (
                <div className="ap-acts" style={{ marginTop: 10 }}>
                  <Link href="/app/wallet#add" className="ap-pill pri">Add money</Link>
                  <button className="ap-pill" onClick={() => act(it.id, "cancel")} disabled={!!busy}>Cancel</button>
                </div>
              ) : (
                <div className="ap-acts" style={{ marginTop: 10 }}>
                  <button className="ap-pill pri" onClick={() => act(it.id, "confirm")} disabled={!!busy}>{busy === it.id + "confirm" ? "Sending to Solana" : "Confirm"}</button>
                  <button className="ap-pill" onClick={() => act(it.id, "cancel")} disabled={!!busy}>Cancel</button>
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
] as const;

function Apps({ s, refresh, toast }: P) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <>
      <h1 className="ap-h1">Apps</h1>
      <p className="ap-sub">What your AI may use. Off means it is blocked, whatever it asks.</p>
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
      <div className="ap-sech"><h2>Also built in</h2></div>
      <div className="ap-chips">
        {protocols.filter((p) => p.live && !["Phoenix", "Jupiter", "Pump"].includes(p.name)).map((p) => (
          <a key={p.name} href={p.href} target="_blank" rel="noreferrer" className="ap-chip"><img src={p.logo} alt="" />{p.name}<small>{p.what}</small></a>
        ))}
      </div>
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
  const [f, setF] = useState({ perActionUsd: s.limits.perActionUsd, perDayUsd: s.limits.perDayUsd, maxLeverage: s.limits.maxLeverage });
  const [saving, setSaving] = useState(false);
  const save = async (extra: Record<string, unknown> = {}) => {
    setSaving(true);
    const r = await fetch("/api/app/limits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...f, ...extra }) });
    setSaving(false);
    if (!r.ok) return toast("Could not save limits", true);
    const { limits } = await r.json();
    setF({ perActionUsd: limits.perActionUsd, perDayUsd: limits.perDayUsd, maxLeverage: limits.maxLeverage });
    toast(extra.paused === true ? "Agents paused." : extra.paused === false ? "Agents back on." : "Limits saved.");
    refresh();
  };
  return (
    <>
      <h1 className="ap-h1">Limits</h1>
      <p className="ap-sub">Inside these limits your AI needs one tap from you. Outside them it is blocked.</p>
      <div className="ap-card ap-lim">
        <Slider id="lim-action" label="Per trade" value={f.perActionUsd} min={1} max={1000} step={5} fmt={usd} onChange={(v) => setF({ ...f, perActionUsd: v })} />
        <Slider id="lim-day" label="Per day" value={f.perDayUsd} min={5} max={5000} step={25} fmt={usd} onChange={(v) => setF({ ...f, perDayUsd: v })} />
        <Slider id="lim-lev" label="Max leverage" value={f.maxLeverage} min={1} max={20} step={1} fmt={(v) => `${v}x`} onChange={(v) => setF({ ...f, maxLeverage: v })} />
        <button className="ap-pill pri" style={{ marginTop: 6, justifySelf: "start" }} disabled={saving} onClick={() => save()}>{saving ? "Saving" : "Save limits"}</button>
      </div>
      <div className="ap-list" style={{ marginTop: 14 }}>
        <div className="ap-li static">
          <span className="ap-gi"><I d="M12 3a9 9 0 100 18 9 9 0 000-18zM8 12h8" /></span>
          <span className="ap-t"><b>Price check</b><small>Trades stop if Phoenix or Jupiter is more than 1.5% (perps) or 3% (swaps) away from CoinGecko</small></span>
          <span className="ap-badge2">Always on</span>
        </div>
        <div className="ap-li static">
          <span className="ap-gi"><I d="M7 5v14M17 5v14" /></span>
          <span className="ap-t"><b>Pause all agents</b><small>Every connected AI is blocked until you turn this off</small></span>
          <Switch on={s.limits.paused} label="Pause all agents" onChange={(v) => save({ paused: v })} />
        </div>
      </div>
      <div className="ap-sech"><h2>Address book</h2></div>
      <p className="ap-sub" style={{ marginTop: -6 }}>Money only leaves to addresses saved here. Never to one your AI read somewhere.</p>
      <Addresses s={s} refresh={refresh} toast={toast} />
    </>
  );
}

function Slider({ id, label, value, min, max, step, fmt, onChange }: { id: string; label: string; value: number; min: number; max: number; step: number; fmt: (n: number) => string; onChange: (v: number) => void }) {
  return (
    <label htmlFor={id} className="ap-slider">
      <span className="ap-row-sb"><span>{label}</span><b className="num">{fmt(value)}</b></span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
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
          <button className="ap-pill" onClick={async () => { await fetch(`/api/app/addresses?id=${a.id}`, { method: "DELETE" }); refresh(); }}>Remove</button>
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
          <input id="ab-addr" className="ap-inp num" placeholder="Solana address" value={address} onChange={(e) => setAddress(e.target.value.trim())} />
          <button className="ap-pill pri" type="submit">Save</button>
        </div>
        {(errs.label || errs.address) && <p className="ap-err">{errs.label ?? errs.address}</p>}
      </form>
    </div>
  );
}

/* -------------------------------------------------------------- Activity */
function ActivityPage({ s }: P) {
  const [f, setF] = useState<"all" | "trades" | "money">("all");
  const items = s.intents.filter((i) => f === "all" || (f === "money" ? i.kind === "withdraw" : i.kind !== "withdraw"));
  return (
    <>
      <h1 className="ap-h1">Activity</h1>
      <p className="ap-sub">Everything your AI prepared, including what your limits blocked.</p>
      <div className="ap-seg" style={{ marginBottom: 12 }}>
        {(["all", "trades", "money"] as const).map((k) => <button key={k} className={f === k ? "on" : ""} onClick={() => setF(k)}>{k === "all" ? "All" : k === "trades" ? "Trades" : "Sends"}</button>)}
      </div>
      <ActivityList items={items} empty="Nothing here yet." />
    </>
  );
}

const STATUS: Record<string, [string, string]> = {
  needs_confirmation: ["Waiting", "wait"], needs_funding: ["Needs money", "wait"], blocked: ["Blocked", "down"], signed: ["Signing", "wait"],
  filling: ["Sending", "wait"], done: ["Done", "up"], failed: ["Failed", "down"], rejected: ["Cancelled", "mute"], expired: ["Expired", "mute"],
};

function title(it: IntentView) {
  const q = (it.quote ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (it.kind === "perp_open") return `${q.side === "long" ? "Long" : "Short"} ${q.market} ${q.leverage}x with ${usd(Number(q.marginUsd))}`;
  if (it.kind === "perp_close") return `Close ${q.market}`;
  if (it.kind === "launch") return `Launch $${q.symbol} on pump.fun`;
  if (it.kind === "lend") return `Supply ${n(q.amount)} ${q.symbol} on Kamino`;
  if (it.kind === "lend_withdraw") return `Withdraw ${n(q.amount)} ${q.symbol} from Kamino`;
  if (it.kind === "swap") return `${q.purpose === "stake" ? "Stake" : q.purpose === "unstake" ? "Unstake" : "Swap"} ${n(q.inAmount)} ${q.inSymbol} for ${n(q.outAmount)} ${q.outSymbol}`;
  return `Send ${q.amount} ${q.asset}${q.to ? ` to ${(q.to as { label: string }).label}` : ""}`;
}

function kindIcon(it: IntentView) {
  const q = (it.quote ?? {}) as Record<string, unknown>;
  if (it.kind === "swap" && (q.purpose === "stake" || q.purpose === "unstake")) return "stake";
  if (it.kind === "lend_withdraw") return "lend";
  return ["perp_open", "perp_close", "swap", "withdraw", "launch", "lend"].includes(it.kind) ? it.kind : "swap";
}

function ActivityList({ items, empty }: { items: IntentView[]; empty: string }) {
  if (!items.length) return <p className="ap-empty">{empty}</p>;
  return (
    <div className="ap-list">
      {items.map((it) => {
        const [label, cls] = STATUS[it.status] ?? [it.status, "mute"];
        const q = (it.quote ?? {}) as Record<string, unknown>;
        const moved = it.status === "done" || it.status === "filling" || it.status === "signed";
        const amt = !moved ? null : it.kind === "withdraw" ? -(Number(q.usd) || 0) : it.usd ? -it.usd : null;
        const inner = (
          <>
            <span className="ap-gi"><img src={`/3d/k_${kindIcon(it)}.png`} alt="" /></span>
            <span className="ap-t">
              <b className="ap-trunc">{title(it)}</b>
              <small className="ap-trunc">{it.agent ?? "AI"} · {ago(it.createdAt)}{it.status === "blocked" && it.reason ? ` · ${it.reason}` : ""}{it.status === "failed" && it.error ? ` · ${it.error}` : ""}</small>
            </span>
            <span className="ap-r">
              {amt ? <b className="num">{usd(amt)}</b> : null}
              <small className={`ap-st ${cls}`}>{label}</small>
            </span>
          </>
        );
        return it.explorer ? <a key={it.id} href={it.explorer} target="_blank" rel="noreferrer" className="ap-li">{inner}</a> : <div key={it.id} className="ap-li static">{inner}</div>;
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ Send */
function SendSheet({ s, onClose, refresh, toast }: { s: AppState; onClose: () => void; refresh: () => Promise<void>; toast: (t: string, bad?: boolean) => void }) {
  const [asset, setAsset] = useState<"USDC" | "SOL">("USDC");
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState(s.addresses[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <div className="ap-sheet" role="dialog" aria-modal="true" aria-label="Withdraw" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ap-sheet-in">
        <div className="ap-row-sb"><h3 className="ap-h3" style={{ margin: 0 }}>Withdraw</h3><button className="ap-x" aria-label="Close" onClick={onClose}><I d="M6 6l12 12M18 6L6 18" /></button></div>
        {s.addresses.length === 0 ? (
          <p className="ap-empty">Save an address first under <Link href="/app/limits" onClick={onClose}>Limits</Link>. Warhol only sends to addresses you saved.</p>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const r = await fetch("/api/app/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asset, amount: Number(amount), addressId: to }) });
                const b = await r.json();
                if (!r.ok) throw new Error(b.error);
                const it = b.intent as IntentView;
                if (it.status === "done") { toast("Withdrawn. It is on Solana."); onClose(); }
                else toast(it.reason ?? it.error ?? `Status: ${it.status}`, true);
              } catch (x) { toast((x as Error).message, true); }
              setBusy(false);
              refresh();
            }}
          >
            <div className="ap-seg" style={{ marginTop: 14 }}>
              {(["USDC", "SOL"] as const).map((a) => <button type="button" key={a} className={asset === a ? "on" : ""} onClick={() => setAsset(a)}>{a}</button>)}
            </div>
            <input id="send-amt" className="ap-inp num" style={{ marginTop: 10 }} inputMode="decimal" placeholder={`Amount in ${asset}`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} required />
            <select id="send-to" className="ap-inp" style={{ marginTop: 8 }} value={to} onChange={(e) => setTo(e.target.value)}>
              {s.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {shortAddr(a.address, 4)}</option>)}
            </select>
            <p className="ap-note">Same limits as your AI. Signed in on Warhol, so this sends when you press the button.</p>
            <button className="ap-pill pri" style={{ width: "100%", justifyContent: "center", marginTop: 10 }} disabled={busy}>{busy ? "Withdrawing" : `Withdraw ${amount || ""} ${asset}`}</button>
          </form>
        )}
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
