"use client";

import { useState } from "react";

export function Faq({ items }: { items: { q: string; a: React.ReactNode }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-line border-y border-line">
      {items.map((it, i) => {
        const on = open === i;
        return (
          <div key={it.q}>
            <button
              className="press flex w-full items-center justify-between gap-6 py-5 text-left text-[16px] font-semibold sm:text-[17px]"
              aria-expanded={on}
              onClick={() => setOpen(on ? null : i)}
            >
              {it.q}
              <svg className={`shrink-0 transition-transform duration-300 ${on ? "rotate-45" : ""}`} style={{ transitionTimingFunction: "var(--ease-out)" }} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </button>
            <div className={`grid transition-[grid-template-rows] duration-300 ${on ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} style={{ transitionTimingFunction: "var(--ease-out)" }}>
              <div className="overflow-hidden">
                <div className="max-w-[68ch] pb-5 text-[15px] leading-relaxed text-muted">{it.a}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
