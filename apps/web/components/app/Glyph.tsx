import * as React from "react";

/**
 * The dashboard's icons, drawn once on a 24px grid. Nav icons are solid glyphs in the
 * current text colour; small UI icons are 1.8px lines. No emoji, no 3D renders: they
 * look different on every machine and read as a toy next to real numbers.
 */
export type GlyphName =
  | "home" | "wallet" | "agents" | "approvals" | "apps" | "limits" | "activity"
  | "plus" | "out" | "link" | "copy" | "check" | "x" | "chev" | "chevDown" | "ext"
  | "sun" | "moon" | "logout" | "eye" | "eyeOff" | "shield" | "pause" | "book" | "globe" | "card" | "bolt" | "clock" | "dots" | "star" | "pen" | "search" | "key" | "qr";

const SOLID: Partial<Record<GlyphName, React.ReactNode>> = {
  home: <path d="M11.3 3.3a1 1 0 0 1 1.4 0l8 7.4a1 1 0 0 1-.7 1.8h-1V20a1 1 0 0 1-1 1h-3.5v-5.5a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V21H6a1 1 0 0 1-1-1v-7.5H4a1 1 0 0 1-.7-1.8z" />,
  wallet: <path fillRule="evenodd" d="M6.5 4A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H19a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H6.5a.5.5 0 0 1 0-1H17a1 1 0 1 0 0-2zM16.5 11.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />,
  agents: <path d="M12 2.5c.38 0 .7.25.8.6l1.17 4.1a3 3 0 0 0 2.06 2.06l4.1 1.17a.83.83 0 0 1 0 1.6l-4.1 1.17a3 3 0 0 0-2.06 2.06L12.8 19.4a.83.83 0 0 1-1.6 0l-1.17-4.1a3 3 0 0 0-2.06-2.06l-4.1-1.17a.83.83 0 0 1 0-1.6l4.1-1.17a3 3 0 0 0 2.06-2.06l1.17-4.1c.1-.35.42-.6.8-.6zM19 15.5c.2 0 .37.13.42.32l.33 1.12c.1.33.35.58.68.68l1.12.33a.44.44 0 0 1 0 .84l-1.12.33a1 1 0 0 0-.68.68l-.33 1.12a.44.44 0 0 1-.84 0l-.33-1.12a1 1 0 0 0-.68-.68l-1.12-.33a.44.44 0 0 1 0-.84l1.12-.33a1 1 0 0 0 .68-.68l.33-1.12c.05-.19.22-.32.42-.32z" />,
  approvals: <path fillRule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.7 7.7-5.5 5.5a1 1 0 0 1-1.4 0l-2.5-2.5a1 1 0 1 1 1.4-1.4l1.8 1.8 4.8-4.8a1 1 0 1 1 1.4 1.4z" />,
  apps: (
    <>
      <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" />
      <rect x="13" y="3.5" width="7.5" height="7.5" rx="3.75" />
      <rect x="3.5" y="13" width="7.5" height="7.5" rx="2" />
      <rect x="13" y="13" width="7.5" height="7.5" rx="2" />
    </>
  ),
  limits: <path d="M12 2.2a1 1 0 0 1 .37.07l7 2.75a1 1 0 0 1 .63.93v5.4c0 4.9-3.2 9.07-7.73 10.42a1 1 0 0 1-.54 0C7.2 20.42 4 16.25 4 11.35v-5.4a1 1 0 0 1 .63-.93l7-2.75A1 1 0 0 1 12 2.2z" />,
  activity: (
    <>
      <rect x="3.5" y="12.5" width="4" height="8" rx="1.2" />
      <rect x="10" y="7.5" width="4" height="13" rx="1.2" />
      <rect x="16.5" y="3.5" width="4" height="17" rx="1.2" />
    </>
  ),
  bolt: <path d="M13.2 2.4a.6.6 0 0 1 1 .55L12.9 10H19a.6.6 0 0 1 .47.97l-8.7 10.6a.6.6 0 0 1-1.04-.52L11.1 14H5a.6.6 0 0 1-.47-.97z" />,
};

const LINE: Partial<Record<GlyphName, string>> = {
  plus: "M12 5v14M5 12h14",
  out: "M7 17 17 7M9 7h8v8",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  copy: "M9 9h10v10H9zM5 15V5h10",
  check: "M5 12.5 10 17 19 7",
  x: "M6 6l12 12M18 6 6 18",
  chev: "M9 6l6 6-6 6",
  chevDown: "M6 9l6 6 6-6",
  ext: "M14 5h5v5M19 5l-8 8M18 14v5H5V6h5",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  logout: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 10 7a13 13 0 0 1-3 3.7M6.6 6.6C4.2 8.1 2.6 10.4 2 12c1 2 5 7 10 7 1.6 0 3-.4 4.3-1",
  shield: "M12 3 5 5.8v5.5c0 4.4 2.9 8.2 7 9.5 4.1-1.3 7-5.1 7-9.5V5.8zM9 12l2 2 4-4",
  pause: "M8 5v14M16 5v14",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  book: "M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6",
  card: "M3 6.5h18v11H3zM3 10h18M7 14.5h3",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2",
  dots: "M6 12h.01M12 12h.01M18 12h.01",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z",
  pen: "M14.2 5.6 18.4 9.8 9.2 19H5v-4.2zM12 7.8l4.2 4.2",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20",
  key: "M15 3.5a5.5 5.5 0 0 0-5.2 7.3L3.5 17.1v3.4h3.4v-2.1H9v-2.1h2.1l2.1-2.1A5.5 5.5 0 1 0 15 3.5zM16.6 7.4h.01",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z",
};

export function Glyph({ name, size = 18, className = "" }: { name: GlyphName; size?: number; className?: string }) {
  const solid = SOLID[name];
  if (solid) {
    return (
      <svg className={`gl ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        {solid}
      </svg>
    );
  }
  return (
    <svg className={`gl ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "dots" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={LINE[name]} />
    </svg>
  );
}
