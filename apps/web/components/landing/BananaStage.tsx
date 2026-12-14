"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { BananaVibe } from "@/lib/banana-vibes";

const Banana3D = dynamic(() => import("@/components/Banana3D").then((m) => m.Banana3D), {
  ssr: false,
  loading: () => <img src="/brand/mark-light.svg" alt="" className="mx-auto h-full w-auto opacity-90" />,
});

/** The demo's banana, turning, with the theme's stage. */
export function BananaStage({ className = "", vibe = "realhologlitch" }: { className?: string; vibe?: BananaVibe }) {
  const [light, setLight] = useState(true);
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setLight(!el.classList.contains("dark"));
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return <Banana3D key={light ? "l" : "d"} vibe={vibe} shape="classic" light={light} className={className} />;
}
