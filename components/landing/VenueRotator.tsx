"use client";

import { useEffect, useState } from "react";

/** The place the AI trades, cycling: logo + name slide in, one every ~2s. Only venues Warhol really trades on. */
const VENUES: { name: string; logo: string; light?: string }[] = [
  { name: "Phoenix", logo: "/protocols/phoenix.png" },
  { name: "Jupiter", logo: "/protocols/clear/jupiter.png" },
  { name: "pump.fun", logo: "/protocols/clear/pump.png" },
  // Kamino's glyph is pale: a navy version on the light theme
  { name: "Kamino", logo: "/protocols/clear/kamino.png", light: "/protocols/clear/kamino-lt.png" },
  { name: "Raydium", logo: "/protocols/clear/raydium.png" },
  { name: "Meteora", logo: "/protocols/clear/meteora.png" },
];

export function VenueRotator() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((v) => (v + 1) % VENUES.length), 2200);
    return () => clearInterval(t);
  }, []);
  const v = VENUES[i];
  return (
    <span className="vr" aria-live="polite">
      <span key={v.name} className="vr-in">
        {v.light ? (
          <>
            <img src={v.light} alt="" className="vr-logo vr-lt" />
            <img src={v.logo} alt="" className="vr-logo vr-dk" />
          </>
        ) : (
          <img src={v.logo} alt="" className="vr-logo" />
        )}
        <span className="vr-name">{v.name}</span>
      </span>
    </span>
  );
}
