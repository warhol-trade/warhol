"use client";

import { useEffect, useState } from "react";

/** The place the AI trades, cycling: logo + name slide in, one every ~2s. Only venues Warhol really trades on. */
const VENUES: { name: string; logo: string; light?: string; tile?: boolean }[] = [
  { name: "Phoenix", logo: "/protocols/phoenix.png" },
  { name: "World", logo: "/protocols/world.png" },
  { name: "Jupiter", logo: "/protocols/jupiter.png", tile: true },
  { name: "pump.fun", logo: "/protocols/clear/pump.png" },
  { name: "Kamino", logo: "/protocols/kamino.png", tile: true },
  { name: "Raydium", logo: "/protocols/clear/raydium.png" },
  { name: "Meteora", logo: "/protocols/meteora.png", tile: true },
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
          <img src={v.logo} alt="" className={`vr-logo ${v.tile ? "vr-tile" : ""}`} />
        )}
        <span className="vr-name">{v.name}</span>
      </span>
    </span>
  );
}
