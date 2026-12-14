"use client";

import { useEffect, useState } from "react";

/** The place the AI trades, cycling (Solana venues first, then BNB Chain and EVM): logo + name slide in, one every ~2s. Only venues Warhol really trades on. */
const VENUES: { name: string; logo: string; light?: string; tile?: boolean }[] = [
  { name: "Phoenix", logo: "/protocols/phoenix.png" },
  { name: "World", logo: "/protocols/world.png" },
  { name: "Jupiter", logo: "/protocols/jupiter.png", tile: true },
  { name: "pump.fun", logo: "/protocols/clear/pump.png" },
  { name: "Kamino", logo: "/protocols/kamino.png", tile: true },
  { name: "Raydium", logo: "/protocols/clear/raydium.png" },
  { name: "Meteora", logo: "/protocols/meteora.png", tile: true },
  { name: "predict.fun", logo: "/partners/predict.png", tile: true },
  { name: "PancakeSwap", logo: "/partners/pancakeswap.png", tile: true },
  { name: "Lista", logo: "/partners/lista.png", tile: true },
  { name: "Four.meme", logo: "/partners/fourmeme.png", tile: true },
  { name: "Venus", logo: "/partners/venus.png", tile: true },
  { name: "Flap", logo: "/partners/flap.png", tile: true },
  { name: "42", logo: "/partners/42.png", tile: true },
  { name: "Myriad", logo: "/partners/myriad.png", tile: true },
  { name: "HertzFlow", logo: "/partners/hertzflow.png", tile: true },
  { name: "Aave", logo: "/protocols/aave.png", tile: true },
  { name: "Relay", logo: "/protocols/relay.png", tile: true },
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
