"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { liquidGlass, type LiquidGlass } from "@/lib/liquid-glass";
import { ThemeKey } from "./ThemeKey";

/**
 * The menu is glass that bends what scrolls under it. One refractive surface on
 * the whole site, floating, never wider than 800px (the effect's GPU ceiling).
 */
export function GlassNav({ signedIn }: { signedIn: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!ref.current) return;
    let g: LiquidGlass | null = liquidGlass(ref.current, { scale: -96, chroma: 5, border: 0.08, mapBlur: 10, blur: 2, saturate: 1.6, fallbackBlur: 18 });
    return () => {
      g?.destroy();
      g = null;
    };
  }, []);

  const items = [
    ["How it works", "#how"],
    ["Markets", "#markets"],
    ["Safety", "#safety"],
    ["FAQ", "#faq"],
  ] as const;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3 sm:top-4">
      <nav ref={ref} className="glass-nav pointer-events-auto flex w-full max-w-[760px] items-center gap-1 py-2 pl-4 pr-2" aria-label="Main">
        <Link href="/" className="press mr-auto flex items-center gap-2" aria-label="Warhol home">
          <img src="/brand/mark-light.svg" alt="" width={28} height={28} className="h-7 w-7" />
          <span className="display text-[24px] leading-none">Warhol</span>
          <span className="beta-tag">Beta</span>
        </Link>
        <div className="hidden items-center md:flex">
          {items.map(([label, href]) => (
            <a key={href} href={href} className="press rounded-[10px] px-3 py-2 text-[14px] font-medium text-muted hover:text-ink">
              {label}
            </a>
          ))}
        </div>
        <ThemeKey />
        <Link href={signedIn ? "/app" : "/login"} className="btn btn-pink !h-10 !px-4 !text-[14px]">
          {signedIn ? <span>Open<span className="hidden md:inline"> wallet</span></span> : "Sign in"}
        </Link>
        <button
          className="press grid h-10 w-10 place-items-center rounded-[10px] text-ink md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 8h16M4 16h16" />}
          </svg>
        </button>
      </nav>
      {open && (
        <div className="pointer-events-auto absolute inset-x-3 top-[64px] rounded-[18px] border border-line bg-surface p-2 shadow-[var(--shadow-float)] md:hidden">
          {items.map(([label, href]) => (
            <a key={href} href={href} onClick={() => setOpen(false)} className="block rounded-[12px] px-4 py-3 text-[16px] font-medium hover:bg-sunk">
              {label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
