"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * A hanging light bulb. Lit = paper (light) mode, off = night mode.
 * Tap it, or pull it down and let go, to flip. Night is remembered per browser.
 */
export function ThemeKey({ className = "", cord = 18 }: { className?: string; cord?: number }) {
  const [dark, setDark] = useState(false);
  const [pull, setPull] = useState(0);
  const [swing, setSwing] = useState(0);
  const y0 = useRef<number | null>(null);
  const uid = useId().replace(/:/g, "");
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);

  const flip = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("warhol-theme", next ? "dark" : "light"); } catch {}
    setSwing((s) => s + 1);
  };

  return (
    <button
      type="button"
      aria-label={dark ? "Turn the light on (light mode)" : "Turn the light off (dark mode)"}
      aria-pressed={!dark}
      className={`bulb ${dark ? "off" : "on"} ${className}`}
      style={{ ["--cord" as string]: `${cord + pull}px` }}
      onPointerDown={(e) => { y0.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (y0.current != null) setPull(Math.max(0, Math.min(16, e.clientY - y0.current))); }}
      onPointerUp={() => { y0.current = null; setPull(0); flip(); }}
      onPointerCancel={() => { y0.current = null; setPull(0); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } }}
    >
      <span key={swing} className={`bulb-sw ${swing ? "go" : ""}`}>
        <span className="bulb-cord" />
        <svg width="26" height="40" viewBox="0 0 26 40" aria-hidden>
          <defs>
            <radialGradient id={`bg${uid}`} cx="50%" cy="62%" r="55%">
              <stop offset="0" stopColor="#fffbe8" />
              <stop offset=".45" stopColor="#ffe9a8" />
              <stop offset="1" stopColor="#f5c44d" stopOpacity=".55" />
            </radialGradient>
            <linearGradient id={`bc${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="#0d0d0d" /><stop offset=".45" stopColor="#4a4a4a" /><stop offset="1" stopColor="#111" />
            </linearGradient>
          </defs>
          <rect x="10.5" y="0" width="5" height="2.5" rx="1" fill="#222" />
          <rect x="7" y="2" width="12" height="11" rx="2" fill={`url(#bc${uid})`} />
          <rect x="7" y="5" width="12" height="1" fill="#000" opacity=".5" />
          <path className="bulb-glass" style={dark ? undefined : { fill: `url(#bg${uid})` }} d="M9 13h8v2c0 2.5 6 5 6 12.5a10 10 0 0 1-20 0C3 20 9 17.5 9 15z" />
          <path className="bulb-fil" d="M11 15v8.5l1 2 1-2 1 2 1-2V15" fill="none" strokeWidth=".9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7 24a6 6 0 0 1 3-5" stroke="#fff" strokeOpacity=".55" strokeWidth="1.1" fill="none" strokeLinecap="round" />
        </svg>
      </span>
    </button>
  );
}
