"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * A hanging light bulb. Lit = paper (light) mode, off = night mode.
 * Tap it, or pull it as far as you like and let go: the cord stretches like rubber, snaps back with a bounce,
 * and the light flips. Night is remembered per browser.
 */
export function ThemeKey({ className = "", cord = 18 }: { className?: string; cord?: number }) {
  const [dark, setDark] = useState(false);
  const el = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // spring state: stretch (px) and tilt (deg), with velocities
  const s = useRef({ y: 0, vy: 0, a: 0, va: 0, raf: 0 });
  const uid = useId().replace(/:/g, "");
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  useEffect(() => () => cancelAnimationFrame(s.current.raf), []);

  const paint = () => {
    const b = el.current;
    if (!b) return;
    const { y, a } = s.current;
    b.style.setProperty("--pull", `${y.toFixed(1)}px`);
    b.style.setProperty("--tilt", `${a.toFixed(2)}deg`);
    // rubber thins as it stretches
    b.style.setProperty("--thick", `${Math.max(1, 2 - y / 260).toFixed(2)}px`);
  };

  const spring = () => {
    cancelAnimationFrame(s.current.raf);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let last = performance.now();
    const step = (t: number) => {
      const st = s.current;
      const dt = Math.min(0.032, (t - last) / 1000);
      last = t;
      if (reduce) { st.y = st.a = st.vy = st.va = 0; paint(); return; }
      // stiff, lightly damped: overshoots up a little and wobbles like rubber
      st.vy += (-320 * st.y - 11 * st.vy) * dt;
      st.y += st.vy * dt;
      st.va += (-90 * st.a - 4.2 * st.va) * dt;
      st.a += st.va * dt;
      paint();
      if (Math.abs(st.y) > 0.2 || Math.abs(st.vy) > 2 || Math.abs(st.a) > 0.1 || Math.abs(st.va) > 0.5) st.raf = requestAnimationFrame(step);
      else { st.y = st.a = 0; paint(); }
    };
    s.current.raf = requestAnimationFrame(step);
  };

  const flip = (kick = true) => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("warhol-theme", next ? "dark" : "light"); } catch {}
    if (kick) { s.current.va += 70; s.current.vy -= 120; spring(); }
  };

  return (
    <button
      ref={el}
      type="button"
      aria-label={dark ? "Turn the light on (light mode)" : "Turn the light off (dark mode)"}
      aria-pressed={!dark}
      className={`bulb ${dark ? "off" : "on"} ${className}`}
      style={{ ["--cord" as string]: `${cord}px` }}
      onPointerDown={(e) => {
        cancelAnimationFrame(s.current.raf);
        drag.current = { x: e.clientX, y: e.clientY - s.current.y, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y;
        const dx = e.clientX - d.x;
        if (Math.abs(dy) > 4 || Math.abs(dx) > 4) d.moved = true;
        const st = s.current;
        // follows the finger all the way down the screen; pushing up only squeezes a little
        st.y = dy >= 0 ? Math.min(dy, window.innerHeight) : dy / 4;
        const len = cord + Math.max(0, st.y) + 30;
        st.a = Math.max(-35, Math.min(35, (-Math.atan2(dx, len) * 180) / Math.PI));
        st.vy = st.va = 0;
        paint();
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const pulled = s.current.y;
        // let go: the stretch turns into speed, so it snaps back past the top and bounces
        s.current.vy = -Math.min(2600, pulled * 9);
        if (!d.moved || pulled > 12) flip(false);
        if (!d.moved) { s.current.va += 70; s.current.vy -= 120; }
        spring();
      }}
      onPointerCancel={() => { drag.current = null; spring(); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } }}
    >
      <span className="bulb-sw">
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
