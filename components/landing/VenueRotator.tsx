"use client";

import { useEffect, useState } from "react";

/** The place the AI trades, cycling: logo + name slide in, one every ~2s. Only venues Warhol really trades on. */
const VENUES = [
  { name: "Phoenix", logo: "/protocols/phoenix.png" },
  { name: "Jupiter", logo: "/protocols/jupiter.png" },
  { name: "pump.fun", logo: "/protocols/pump.png" },
  { name: "Kamino", logo: "/protocols/kamino.png" },
  { name: "Raydium", logo: "/protocols/raydium.png" },
  { name: "Meteora", logo: "/protocols/meteora.png" },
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
        <img src={v.logo} alt="" className="vr-logo" />
        <span className="vr-name">{v.name}</span>
      </span>
    </span>
  );
}
