"use client";

import { useState } from "react";

/** The Monid move: one line you give your AI, with a copy key. */
export function CopyField({ value, prefix = "", tone = "dark", label }: { value: string; prefix?: string; tone?: "dark" | "light"; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  const dark = tone === "dark";
  return (
    <div className={`flex h-14 w-full items-center gap-3 rounded-[8px] pl-4 pr-2 shadow-[var(--shadow-float)] ${dark ? "bg-term text-term-ink dark:border dark:border-white/12" : "bg-surface text-ink border border-line"}`}>
      {prefix && <span className={`num shrink-0 text-[13px] ${dark ? "text-term-faint" : "text-faint"}`}>{prefix}</span>}
      <span className="num min-w-0 flex-1 truncate font-[family-name:var(--font-jetbrains)] text-[13.5px] sm:text-[14px]" title={value}>{value}</span>
      <button
        onClick={copy}
        aria-label={label ?? `Copy ${value}`}
        className="press flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] bg-[#ffc800] px-3 text-[13px] font-medium text-[#1e1e1e] hover:bg-[#f5bc00]"
      >
        {copied ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 012-2h9" /></svg>
        )}
        <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
