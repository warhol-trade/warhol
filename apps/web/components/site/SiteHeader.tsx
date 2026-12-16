"use client";

import Link from "next/link";
import { site } from "@warhol/core/config";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { liquidGlass } from "@/lib/liquid-glass";
import { ThemeKey } from "@/components/ThemeKey";
import { useSignedIn } from "@/components/site/signed-in";
import { LANGS, LANG_NAME, homeHref, type Lang } from "@/lib/langs";

const EN_NAV = { home: "Home", protocols: "Protocols", how: "How it works", safety: "Safety", faq: "FAQ", card: "Card", start: "Get started", language: "Language" };

/** Monid's sticky bar, in liquid glass: it bends what scrolls under it. */
export function SiteHeader({ signedIn: signedInProp, right, nav: navOverride, lang, labels }: { signedIn?: boolean; right?: React.ReactNode; nav?: readonly (readonly [string, string])[]; lang?: Lang; labels?: typeof EN_NAV }) {
  const n = labels ?? EN_NAV;
  const home = homeHref(lang ?? "en");
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const signedInCookie = useSignedIn();
  const signedIn = signedInProp ?? signedInCookie;
  // Not signed in: once the page is idle, fetch the sign-in library (Privy) into the cache, so the sign-in page
  // does not wait for it after the tap. Skipped on data saver and 2G.
  useEffect(() => {
    if (signedIn) return;
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (c?.saveData || /2g/.test(c?.effectiveType ?? "")) return;
    const warm = () => { void import("@/components/login/PrivyBridge"); };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const t = setTimeout(() => { if (w.requestIdleCallback) w.requestIdleCallback(warm, { timeout: 4000 }); else warm(); }, 1500);
    return () => clearTimeout(t);
  }, [signedIn]);
  useEffect(() => {
    if (!ref.current) return;
    const g = liquidGlass(ref.current, { scale: -64, chroma: 4, border: 0.22, mapBlur: 9, blur: 2, saturate: 1.6, radius: 0, fallbackBlur: 18 });
    return () => g.destroy();
  }, []);
  // over the black footer the glass would turn grey and swallow the links: switch to a dark bar there
  const [overDark, setOverDark] = useState(false);
  useEffect(() => {
    // the black footer and any dark block marked data-hdr-dark (the terminal, the connect line)
    const els = Array.from(document.querySelectorAll(".site-foot, [data-hdr-dark]"));
    if (!els.length) return;
    const check = () => setOverDark(els.some((e) => { const r = e.getBoundingClientRect(); return r.top < 72 && r.bottom > 0; }));
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => { window.removeEventListener("scroll", check); window.removeEventListener("resize", check); };
  }, []);
  const nav = navOverride ?? ([
    [n.home, home],
    [n.protocols, `${home}#protocols`],
    [n.how, `${home}#how`],
    [n.safety, `${home}#safety`],
    [n.faq, `${home}#faq`],
    [n.card, "/docs/card"],
  ] as const);
  return (
    <div className="sticky top-0 z-50">
      <div ref={ref} className={`hdr ${overDark ? "over-dark" : ""}`}>
        <header className="mx-auto flex h-[72px] max-w-[1312px] items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-1.5" aria-label="Warhol home">
            <span className="h text-[26px] tracking-[-0.03em] text-[var(--s-y-ink)]">Warhol</span>
            <img src="/brand/mark-light.svg" alt="" className="-my-1 hidden h-10 w-10 min-[400px]:block" />
            <span className="beta-tag ml-1">Beta</span>
          </Link>
          <nav className="hidden gap-1 md:flex" aria-label="Main">
            {nav.map(([l, h], i) => (
              <a key={h} href={h} className={`rounded-[8px] px-3.5 py-2 text-[15px] transition-colors hover:bg-[var(--s-bg-warm)] ${path === h ? "font-medium text-[var(--s-ink)]" : "text-[var(--s-muted)] hover:text-[var(--s-ink)]"}`}>
                {l}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 self-stretch sm:gap-3">
            {site.x && (
              <a href={site.x} target="_blank" rel="noreferrer" aria-label="Warhol on X" className="hidden h-9 w-9 place-items-center rounded-[8px] text-[var(--s-muted)] transition-colors hover:text-[var(--s-ink)] md:grid">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M18.9 2H22l-6.8 7.8L23 22h-6.2l-4.9-6.4L6.3 22H3.2l7.3-8.3L1 2h6.3l4.4 5.9zm-1.1 18.2h1.7L6.3 3.7H4.5z" /></svg>
              </a>
            )}
            {site.github && (
              <a href={site.github} target="_blank" rel="noreferrer" aria-label="Warhol on GitHub" className="hidden h-9 w-9 place-items-center rounded-[8px] text-[var(--s-muted)] transition-colors hover:text-[var(--s-ink)] md:grid">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .5z" /></svg>
              </a>
            )}
            {lang && <LangPick lang={lang} label={n.language} />}
            <ThemeKey className="hidden self-start md:flex" cord={20} />
            {/* A plain link, not next/link: a full page load gets /login and /app from the Cloudflare edge copy,
                while an in-app navigation fetches them from the server in Sydney and waits on it. */}
            {right ?? (signedIn ? (
              <a href="/app" className="lbtn btn3d">
                Open<span className="hidden md:inline">&nbsp;wallet</span>
                <svg className="hidden md:block" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </a>
            ) : (
              <a href="/login" className="lbtn btn3d">{n.start}</a>
            ))}
            <div className="relative md:hidden">
            {!open && <ThemeKey className="absolute left-1/2 top-full -translate-x-1/2" cord={14} />}
            <button className="grid h-10 w-10 place-items-center rounded-[8px]" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">{open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
            </button>
            </div>
          </div>
        </header>
      </div>
      {open && (
        <div className="border-b border-[var(--s-line)] bg-[var(--s-bg)] px-4 pb-3 md:hidden">
          {nav.map(([l, h]) => (
            <a key={h} href={h} onClick={() => setOpen(false)} className="block rounded-[8px] px-3 py-3 text-[16px] hover:bg-[var(--s-bg-warm)]">{l}</a>
          ))}
          {lang && (
            <div className="flex flex-wrap gap-1 px-3 pt-2" aria-label={n.language}>
              {LANGS.map((l) => (
                <a key={l} href={homeHref(l)} hrefLang={l} className={`rounded-[8px] px-2.5 py-1.5 text-[14px] ${l === lang ? "bg-[var(--s-bg-warm)] font-medium" : "text-[var(--s-muted)]"}`}>{LANG_NAME[l]}</a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The homepage language: a globe that opens the list of the six. */
function LangPick({ lang, label }: { lang: Lang; label: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative hidden self-center md:block">
      <button onClick={() => setOpen((v) => !v)} aria-label={label} aria-expanded={open} className="flex h-9 items-center gap-1.5 rounded-[8px] px-2.5 text-[14px] text-[var(--s-muted)] transition-colors hover:text-[var(--s-ink)]">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></svg>
        <span>{lang === "en" ? "EN" : LANG_NAME[lang]}</span>
      </button>
      {open && (
        <ul className="absolute right-0 top-full z-10 mt-1 min-w-[150px] rounded-[10px] border border-[var(--s-line)] bg-[var(--s-bg)] p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,.25)]">
          {LANGS.map((l) => (
            <li key={l}>
              <a href={homeHref(l)} hrefLang={l} className={`block rounded-[7px] px-3 py-2 text-[14px] hover:bg-[var(--s-bg-warm)] ${l === lang ? "font-medium text-[var(--s-ink)]" : "text-[var(--s-muted)]"}`}>{LANG_NAME[l]}</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
