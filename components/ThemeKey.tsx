"use client";

import { useEffect, useState } from "react";

/** Sun and moon. Paper is the default; night is remembered per browser. */
export function ThemeKey({ className = "" }: { className?: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const flip = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("warhol-theme", next ? "dark" : "light");
    } catch {}
  };
  return (
    <button onClick={flip} aria-label={dark ? "Switch to light" : "Switch to dark"} className={`press grid h-10 w-10 place-items-center rounded-[10px] text-ink hover:bg-sunk ${className}`}>
      <img src={dark ? "/theme/moon.png" : "/theme/sun.png"} alt="" width={20} height={20} className="theme-ic" />
    </button>
  );
}
