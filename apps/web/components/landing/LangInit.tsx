"use client";

import { useEffect } from "react";

/** The homepage in another language: sets <html lang> (the root layout says en) and remembers the choice. */
export function LangInit({ lang, tag }: { lang: string; tag: string }) {
  useEffect(() => {
    document.documentElement.lang = tag;
    if (lang !== "en") try { localStorage.setItem("warhol-lang", lang); } catch {}
  }, [lang, tag]);
  return null;
}
