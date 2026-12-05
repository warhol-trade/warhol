"use client";

import { useState } from "react";

/** Monid's dark command box with the yellow copy key. */
export function Cli({ cmd, prefix = "$", light = false }: { cmd: string; prefix?: string; light?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <div className={`mono flex items-center gap-4 rounded-[8px] py-3 pl-5 pr-3 text-[14px] ${light ? "bg-white text-[#1e1e1e] shadow-[0_20px_60px_-20px_rgba(0,0,0,.4)]" : "bg-[#121212] text-white shadow-[0_20px_60px_-20px_rgba(0,0,0,.4),0_0_0_1px_rgba(255,255,255,.04)]"}`}>
      <span className="shrink-0 text-[#8a8a8a]">{prefix}</span>
      <span className="min-w-0 flex-1 truncate text-left" title={cmd}>{cmd}</span>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd);
            setOk(true);
            window.dispatchEvent(new CustomEvent("warhol:copied", { detail: cmd }));
            setTimeout(() => setOk(false), 1500);
          } catch {}
        }}
        aria-label="Copy"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-[var(--s-y)] text-[#1e1e1e] transition-colors hover:bg-[var(--s-y-hover)]"
      >
        {ok ? (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
        ) : (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9" /></svg>
        )}
      </button>
    </div>
  );
}
