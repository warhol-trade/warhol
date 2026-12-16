import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { Glass } from "@/components/site/Glass";
import { Cli } from "@/components/site/Cli";
import { ConnectButtons } from "@/components/site/ConnectButtons";
import { BinaryBanana } from "@/components/site/BinaryBanana";
import { BananaStage } from "@/components/landing/BananaStage";
import { Faq } from "@/components/landing/Faq";
import { VenueRotator } from "@/components/landing/VenueRotator";
import { BananaGrove } from "@/components/landing/BananaGrove";
import { AgentLogos } from "@/components/landing/AgentLogos";
import { Showcase } from "@/components/landing/Showcase";

/** Tools on the live MCP server (lib/warhol-tools.json, refreshed by scripts/card-samples.ts), rounded down to a 5: never overstated. */
// apps the AI can use: the partner list plus the built-in Solana apps not in it, rounded down to a ten ("60+")
const APP_COUNT = Math.floor(appCatalog(protocols).length / 10) * 10;
import { perpMarkets, type PerpMarket } from "@warhol/core/phoenix";
import { trendingCoins, type TrendingCoin } from "@warhol/core/coingecko";
import { WalletLink } from "@/components/site/signed-in";
import { env } from "@warhol/core/env";
import { links, protocols, safety, site } from "@warhol/core/config";
import { appCatalog } from "@warhol/core/partners";
import { pct, usd } from "@warhol/core/format";
import type { BananaVibe } from "@/lib/banana-vibes";
import type React from "react";
import { HOME, LANG_TAG, type Lang } from "@/lib/i18n";
import { LangInit } from "@/components/landing/LangInit";


async function data() {
  const [mk, tr] = await Promise.all([perpMarkets().catch(() => null), trendingCoins().catch(() => null)]);
  return { markets: mk?.markets.filter((m) => m.status === "active") ?? null, asOf: mk?.asOf ?? null, trending: tr?.coins ?? null };
}

/** The home page. Hero concepts reuse it with their own hero background. */
export async function HomeView({ bananaVibe = "pop", lang = "en" }: { bananaVibe?: BananaVibe; lang?: Lang } = {}) {
  const { markets, trending } = await data();
  const t = HOME[lang];
  const connector = `${env.publicUrl}/mcp`;
  const sol = markets?.find((m) => m.symbol === "SOL") ?? null;
  const count = markets?.length ?? null;

  return (
    <div className="site relative overflow-x-clip">
      <LangInit lang={lang} tag={LANG_TAG[lang]} />
      <SiteHeader lang={lang} labels={t.nav} />

      {/* ---------- hero ---------- */}
      <section className="relative px-4 pb-6 pt-10 text-center sm:px-6" style={{ ["--astrid" as string]: "min(62vw, calc(100vh + 10px))" }}>
        <div className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block">
          <BinaryBanana side="left" />
          <BinaryBanana side="right" />
        </div>
        <div className="relative mx-auto max-w-[1100px]">
          <div className="sol-badge" role="note" aria-label={t.badge(APP_COUNT)}>
            <span className="sb-logo" aria-hidden="true">
              <span className="sb-banana" />
              
            </span>
            <span className="sb-text">{t.badge(APP_COUNT).split(" · ")[0]} <span className="sb-count">· {t.badge(APP_COUNT).split(" · ")[1]}</span></span>
            <svg className="sb-crown" viewBox="0 0 64 48" aria-hidden="true">
              <defs>
                <linearGradient id="crG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset=".45" stopColor="#ffd23f" /><stop offset="1" stopColor="#d98e04" /></linearGradient>
                <linearGradient id="crS" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#b86e00" /><stop offset=".5" stopColor="#f6b100" /><stop offset="1" stopColor="#a86200" /></linearGradient>
                <radialGradient id="crJ" cx=".35" cy=".35" r=".7"><stop offset="0" stopColor="#ffd1e8" /><stop offset=".5" stopColor="#ff3d8b" /><stop offset="1" stopColor="#9c0a4a" /></radialGradient>
              </defs>
              <path d="M6 38 L4 12 L19 24 L32 6 L45 24 L60 12 L58 38 Z" fill="url(#crG)" stroke="#8a5300" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M8 16 L19 26 L32 9 L19 22 Z" fill="#fffbe0" opacity=".7" />
              <rect x="5" y="36" width="54" height="9" rx="3" fill="url(#crS)" stroke="#8a5300" strokeWidth="1.6" />
              <rect x="9" y="38" width="40" height="2" rx="1" fill="#fff6c8" opacity=".75" />
              <circle cx="4" cy="11" r="3.4" fill="url(#crG)" stroke="#8a5300" strokeWidth="1.2" />
              <circle cx="32" cy="5" r="3.8" fill="url(#crG)" stroke="#8a5300" strokeWidth="1.2" />
              <circle cx="60" cy="11" r="3.4" fill="url(#crG)" stroke="#8a5300" strokeWidth="1.2" />
              <circle cx="32" cy="27" r="5" fill="url(#crJ)" stroke="#7a0838" strokeWidth="1.2" />
              <circle cx="30.4" cy="25.4" r="1.4" fill="#fff" opacity=".9" />
            </svg>
          </div>
          <h1 className="h mx-auto mt-6 text-[clamp(34px,6.5vw,90px)]">
            <Words text={t.heroA} from={0} /> <span className="hero-acc"><Words text={t.heroB} from={3} /></span>
            <br />
            {t.heroC ? <><Words text={t.heroC} from={5} /> </> : null}<span className="w" style={{ ["--i" as string]: 9 }}><VenueRotator /></span>{t.heroD ? <span className="w" style={{ ["--i" as string]: 10 }}>{t.heroD}</span> : null}
          </h1>
          <p className="hero-sub rise" style={{ ["--d" as string]: "900ms" }}>
            {t.heroSub}
          </p>

          <p className="hero-give rise" style={{ ["--d" as string]: "1050ms" }}>
            <span>{t.giveAgent}</span>
            <AgentLogos />
          </p>
          <div className="rise mx-auto mt-5 max-w-[560px]" style={{ ["--d" as string]: "1150ms" }}>
            <Cli cmd={connector} prefix="$ connect" />
          </div>
          <div className="rise" style={{ ["--d" as string]: "1250ms" }}>
            <ConnectButtons url={connector} />
          </div>
          <p className="hero-tail rise mt-6 text-[clamp(18px,2vw,22px)] text-[var(--s-ink-2)]" style={{ ["--d" as string]: "1350ms" }}>{t.tail}</p>

          <div className="relative mx-auto mt-6 h-[150px] w-[150px] sm:h-[170px] sm:w-[170px]">
            <BananaStage vibe={bananaVibe} className="absolute inset-0" />
          </div>
          <div className="relative flex justify-center">
            <span className="h inline-flex items-center gap-1.5 rounded-full bg-[#1e1e1e] px-4 py-2 text-[16px] text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,.5)]">
              Warhol <img src="/brand/mark-light.svg" alt="" className="h-4 w-4" />
            </span>
          </div>
          <Fan />
        </div>

        {/* the wall: every protocol Warhol reaches */}
        <div id="protocols" className="relative mx-auto max-w-[1240px] scroll-mt-24">
          <div className="relative grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {protocols.map((p) => (
              <a key={p.name} href={p.href} target="_blank" rel="noreferrer" className={`glass lg-fallback group flex min-h-[64px] items-center gap-3 px-4 py-3 text-left transition-transform duration-200 hover:-translate-y-0.5 ${p.live ? "" : "opacity-60"}`}>
                <img src={p.logo} alt="" width={32} height={32} loading="lazy" className="h-8 w-8 shrink-0 rounded-[8px] object-cover" />
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold">{p.name}</p>
                  <p className="mono truncate text-[12px] text-[var(--s-muted)]">
                    {p.what}
                    {p.live ? "" : ` · ${t.soon}`}
                  </p>
                </div>
              </a>
            ))}
            <WalletLink className="flex min-h-[64px] items-center justify-between rounded-[10px] bg-[var(--s-y)] px-4 py-3 text-[15px] font-semibold text-[#1e1e1e] transition-colors hover:bg-[var(--s-y-hover)]" label={t.getWallet}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </WalletLink>
          </div>
          <p className="mt-3 text-right text-[12px] text-[var(--s-faint)]">{t.logos}</p>
        </div>
      </section>

      {/* ---------- how ---------- */}
      <section id="how" className="how-y scroll-mt-20">
        <img src="/brand/mark-light.svg" alt="" aria-hidden className="how-mark" />
        <h2 className="h how-h">{t.howH[0]}<br />{t.howH[1]}</h2>
        <div className="how-grid">
          <HowCard n="01" icon={<img src="/3d/search.png" alt="" />} title={t.how[0].title} pill="trending()" line={t.how[0].line} />
          <HowCard n="02" icon={<img src="/3d/bolt.png" alt="" />} title={t.how[1].title} pill="prepare_perp_order()" line={t.how[1].line} />
          <HowCard n="03" icon={<img src="/3d/check.png" alt="" />} title={t.how[2].title} pill={t.howPill3} line={t.how[2].line} />
        </div>
      </section>

      {/* ---------- showcase ---------- */}
      <section className="mx-auto max-w-[1240px] px-4 py-[72px] sm:px-6 sm:py-[100px]">
        <h2 className="h text-[clamp(36px,5vw,64px)]">{t.showH}</h2>
        <p className="mt-3 max-w-[60ch] text-[clamp(16px,1.6vw,19px)] text-[var(--s-muted)]">{t.showSub[0]}<Link href="/features" className="underline">{t.showSub[1]}</Link>{t.showSub[2]}<Link href="/cards" className="underline">{t.showSub[3]}</Link>{t.showSub[4]}</p>
        <Showcase items={t.show} comingSoon={t.comingSoon} inClaude={t.inClaude("{t}")} />
      </section>

      {/* ---------- killed ---------- */}
      <section className="px-4 py-[72px] sm:px-6 sm:py-[100px]">
        <h2 className="h text-center text-[clamp(40px,6vw,80px)]">{t.killedH}</h2>
        <p className="mt-4 text-center text-[clamp(16px,1.6vw,19px)] text-[var(--s-muted)]">{t.killedSub}</p>
        <div className="mx-auto mt-14 grid max-w-[1000px] gap-8 text-center sm:grid-cols-3">
          <BigStat a={count ? String(count) : "100+"} b={t.stat1} />
          <BigStat a={t.stat2a} b={t.stat2} />
          <BigStat a={t.stat3a} b={t.stat3} />
        </div>

        <div className="relative mx-auto mt-14 max-w-[880px]">
          <Terminal sol={sol} trending={trending} />
        </div>
      </section>

      {/* ---------- safety ---------- */}
      <section id="safety" className="scroll-mt-20 border-y border-[var(--s-line)] bg-[var(--s-bg-subtle)] px-4 py-[72px] sm:px-6 sm:py-[100px]">
        <div className="relative mx-auto max-w-[1240px]">
          <h2 className="h text-[clamp(40px,6vw,80px)]">{t.safetyH}</h2>
          <p className="mt-4 max-w-[60ch] text-[clamp(16px,1.6vw,19px)] text-[var(--s-muted)]">{t.safetySub}</p>
          <div className="safety-art relative mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {t.safety.map(([title, body], k) => (
              <GlassCard key={k} title={title.replace("{n}", String(k === 1 ? safety.priceGuardPct : safety.quoteSeconds))} body={body} />
            ))}
          </div>
        </div>
      </section>

      {/* ---------- connect ---------- */}
      <section className="mx-auto max-w-[1240px] px-4 py-[72px] sm:px-6 sm:py-[100px]">
        <h2 className="h text-[clamp(40px,6vw,80px)]">{t.connectH}</h2>
        <p className="mt-4 text-[clamp(16px,1.6vw,19px)] text-[var(--s-muted)]">{t.connectSub}</p>
        <div className="mt-10 grid gap-3 md:grid-cols-3">
          <Way logo="/ai/claude-color.svg" title="Claude" body={t.ways[0]} href={`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Warhol&connectorUrl=${encodeURIComponent(connector)}`} />
          <Way logo="/ai/chatgpt.svg" title="ChatGPT" body={t.ways[1]} href="https://chatgpt.com/plugins" />
          <Way logo="/ai/claude-color.svg" title="Claude Code" body={t.ways[2]} href="#cli" />
        </div>
        <div id="cli" className="mt-4 max-w-[760px]">
          <Cli cmd="/plugin marketplace add warhol-trade/warhol" />
          <div className="mt-2"><Cli cmd={`claude mcp add --transport http warhol ${connector}`} /></div>
        </div>
      </section>

      {/* ---------- cta ---------- */}
      <section className="relative overflow-hidden bg-[var(--s-y)] px-4 py-[72px] text-center text-[#1e1e1e] sm:px-6 sm:py-[88px]">
        <img src="/brand/mark-light.svg" alt="" aria-hidden className="pointer-events-none absolute -right-6 -top-8 h-32 w-32 rotate-12 sm:right-12 sm:h-40 sm:w-40" />
        <h2 className="h relative text-[clamp(40px,6vw,76px)]">{t.ctaH}</h2>
        <p className="relative mt-4 text-[17px] text-[#1e1e1e]/75">{t.ctaSub}</p>
        <div className="relative mx-auto mt-8 max-w-[560px]">
          <Cli cmd={connector} prefix="$ connect" light />
        </div>
      </section>

      {/* ---------- faq ---------- */}
      <section id="faq" className="mx-auto max-w-[760px] scroll-mt-20 px-4 py-[72px] sm:px-6 sm:py-[100px]">
        <h2 className="h mb-12 text-center text-[clamp(40px,5vw,64px)]">{t.faqH}</h2>
        <Faq items={t.faq(count)} />
      </section>

      {/* ---------- built on ---------- */}
      <section className="mx-auto max-w-[1240px] px-4 pb-[72px] sm:px-6 sm:pb-[100px]">
        <div className="relative overflow-hidden rounded-[10px] bg-[var(--s-bg-warm)] px-6 py-14 text-center sm:py-16">
          <h2 className="h relative text-[clamp(36px,5vw,64px)]">{t.builtH}</h2>
          <p className="relative mx-auto mt-4 max-w-[52ch] text-[17px] text-[var(--s-muted)]">{t.builtSub}</p>
          <WalletLink className="lbtn lbtn-y lbtn-lg relative mt-8" label={t.getWallet} signedInLabel={t.openWallet}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </WalletLink>
        </div>
      </section>

      {/* ---------- footer ---------- */}
      <footer className="site-foot relative overflow-hidden bg-black px-4 pt-[72px] text-white sm:px-6">
        <div className="mx-auto flex max-w-[1312px] flex-col justify-between gap-12 md:flex-row">
          <div className="max-w-[340px]">
            <p className="text-[14px] leading-[1.55] text-[#adadad]">{site.description}</p>
            <p className="mt-11 text-[13px] text-[#8a8a8a]">© {new Date().getFullYear()} Warhol</p>
          </div>
          <div className="flex gap-12 sm:gap-24">
            <FooterCol title={t.foot.product} items={[[t.foot.wallet, "/app"], [t.foot.features, "/features"], [t.foot.cards, "/cards"], [t.foot.traderCard, "/docs/card"], [t.foot.protocols, "#protocols"], [t.foot.faq, "#faq"]]} />
            <FooterCol title={t.foot.company} items={[[t.foot.terms, "/terms"], [t.foot.privacy, "/privacy"], ...(site.x ? ([["X", site.x]] as [string, string][]) : []), ["GitHub", site.github], [t.foot.source, site.repo]]} />
          </div>
        </div>
        <div className="mx-auto mt-14 max-w-[1312px]">
          <p className="mono mb-4 text-[11px] uppercase tracking-[0.14em] text-[#8a8a8a]">{t.foot.worksWith}</p>
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {[{ name: "Solana", logo: "/protocols/solana.png", href: "https://solana.com" }, { name: "BNB Chain", logo: "/chains/bnb.png", href: "https://www.bnbchain.org" }, ...protocols].map((p) => (
              <li key={p.name}>
                <a href={p.href} target="_blank" rel="noreferrer" title={p.name} aria-label={p.name} className="block opacity-85 transition-opacity hover:opacity-100">
                  <img src={p.logo} alt={p.name} width={28} height={28} loading="lazy" className="h-7 w-7 rounded-[7px] object-cover" />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div aria-hidden className="foot-scene select-none">
          <span className="foot-word h" data-t="Warhol">Warhol</span>
          <BananaGrove />
        </div>
      </footer>
    </div>
  );
}

/** The headline split into words, so each can come in on its own (only while a background option is on). */
function Words({ text, from }: { text: string; from: number }) {
  const ws = text.split(" ");
  return (
    <>
      {ws.map((w, i) => (
        <span key={i}>
          <span className="w" style={{ ["--i" as string]: from + i }}>{w}</span>
          {i < ws.length - 1 ? " " : ""}
        </span>
      ))}
    </>
  );
}

function Fan() {
  const xs = [100, 300, 500, 700, 900];
  return (
    <svg aria-hidden viewBox="0 0 1000 80" preserveAspectRatio="none" className="mx-auto block h-[64px] w-full max-w-[1000px] text-[var(--s-y)] sm:h-[80px]">
      {xs.map((x, i) => (
        <path key={x} pathLength={1} className="draw" style={{ animationDelay: `${200 + i * 70}ms` }} d={`M500 0 C500 40, ${x} 36, ${x} 80`} fill="none" stroke="currentColor" strokeWidth="2" strokeOpacity={i === 2 ? 1 : 0.7} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function HowCard({ icon, title, pill, line }: { n?: string; icon: React.ReactNode; title: string; pill: string; line: string }) {
  return (
    <div className="how-c">
      <div className="how-ct">
        <span className="how-ic">{icon}</span>
      </div>
      <h3 className="h how-t">{title}</h3>
      <span className="mono how-p">{pill}</span>
      <p className="how-l">{line}</p>
    </div>
  );
}

function BigStat({ a, b }: { a: string; b: string }) {
  return (
    <div>
      <p className="h text-[clamp(44px,5vw,60px)] text-[var(--s-y-ink)]">{a}</p>
      <p className="mt-2 text-[14px] text-[var(--s-muted)]">{b}</p>
    </div>
  );
}

function GlassCard({ title, body }: { title: string; body: string }) {
  return (
    <Glass className="glass-clear p-6" strength={-60}>
      <h3 className="h text-[20px] tracking-[-0.02em]">{title}</h3>
      <p className="mt-2 text-[15px] leading-relaxed text-[var(--s-muted)]">{body}</p>
    </Glass>
  );
}

function Way({ logo, title, body, href }: { logo: string; title: string; body: string; href: string }) {
  const ext = href.startsWith("http");
  return (
    <Glass as="a" href={href} target={ext ? "_blank" : undefined} rel={ext ? "noreferrer" : undefined} className="group block p-6 transition-transform duration-200 hover:-translate-y-0.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-3"><img src={logo} alt="" className="h-9 w-9 rounded-[10px] bg-white p-1.5 shadow-[0_0_0_1px_rgba(0,0,0,.08)]" /><h3 className="h text-[24px] tracking-[-0.02em]">{title}</h3></span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--s-faint)] transition-transform group-hover:translate-x-0.5"><path d="M9 6l6 6-6 6" /></svg>
      </div>
      <p className="mt-3 text-[15px] text-[var(--s-muted)]">{body}</p>
    </Glass>
  );
}

function FooterCol({ title, items }: { title: string; items: [string, string][] }) {
  return (
    <div>
      <p className="mono mb-4 text-[11px] uppercase tracking-[0.14em] text-[#8a8a8a]">{title}</p>
      <ul className="space-y-2.5 text-[14px]">
        {items.map(([l, h]) => (
          <li key={l}>
            <a href={h} className="text-white/90 transition-colors hover:text-[var(--s-y)]" {...(h.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{l}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Monid's terminal, telling a Warhol session. Labelled as an example; numbers are live. */
function Terminal({ sol, trending }: { sol: PerpMarket | null; trending: TrendingCoin[] | null }) {
  const t = trending?.slice(0, 3) ?? [];
  const mark = sol?.markPrice;
  const lines: [string, string, string?][] = [
    ["$", "what's moving? if SOL looks weak, short $10 at 3x", ""],
    [">", 'trending({ network: "all" })', ""],
    ["", `  → ${t.length ? t.map((c) => `${c.symbol} ${pct(c.change24hPct, 1)}`).join(" · ") : "trending coins + pools"}  (CoinGecko)`, ""],
    [">", 'perp_markets({ symbols: ["SOL"] })', ""],
    ["", `  → SOL ${mark != null ? usd(mark) : "live"} ${sol?.change24hPct != null ? pct(sol.change24hPct, 1) : ""} · funding ${sol?.fundingAnnualPct != null ? sol.fundingAnnualPct.toFixed(1) + "%/yr" : "live"}  (Phoenix)`, ""],
    [">", 'prepare_perp_order({ symbol: "SOL", side: "short", margin_usd: 10, leverage: 3 })', ""],
    ["", "  → limits ok · price check ok · card shown", ""],
    ["→", "you held Confirm", "solscan ↗"],
  ];
  return (
    <div data-hdr-dark className="relative overflow-hidden rounded-[10px] bg-[#121212] text-left shadow-[0_30px_80px_-30px_rgba(0,0,0,.55)]">
      <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
        <span className="mono ml-3 truncate text-[12px] text-[#8a8a8a]">~/claude/warhol · example session, live numbers</span>
        <span className="mono ml-auto shrink-0 rounded-[6px] bg-[var(--s-y)] px-2 py-1 text-[11.5px] font-medium text-[#1e1e1e]">wallet · Solana</span>
      </div>
      <div className="mono space-y-1.5 overflow-x-auto px-5 py-5 text-[12.5px] leading-relaxed text-[#d4d4d4] sm:text-[13px]">
        {lines.map(([p, l, r], i) => (
          <div key={i} className={`flex gap-3 whitespace-pre ${i === lines.length - 1 ? "text-white" : ""}`}>
            <span className="w-3 shrink-0 text-[#8a8a8a]">{p}</span>
            <span className="flex-1">{l}</span>
            {r && <span className="shrink-0 text-[var(--s-y)]">{r}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

const IconSearch = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
);
const IconBolt = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>
);
const IconTap = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
);
