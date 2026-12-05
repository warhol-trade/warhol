"use client";

import { useEffect, useState } from "react";

/** Every agent that can add Warhol as an MCP connector; one lights up at a time. */
const AGENTS = [
  { name: "Claude", logo: "/ai/claude-color.svg" },
  { name: "ChatGPT", logo: "/ai/chatgpt.svg" },
  { name: "Gemini", logo: "/ai/gemini-color.svg" },
  { name: "Grok", logo: "/ai/grok.svg" },
  { name: "Perplexity", logo: "/ai/perplexity-color.svg" },
  { name: "Cursor", logo: "/ai/cursor.svg" },
];

export function AgentLogos() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((v) => (v + 1) % AGENTS.length), 1400);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="al" aria-label={`Works with ${AGENTS.map((a) => a.name).join(", ")}`}>
      {AGENTS.map((a, k) => (
        <span key={a.name} className={`al-i ${k === i ? "on" : ""}`} title={a.name}>
          <img src={a.logo} alt="" />
          <em>{a.name}</em>
        </span>
      ))}
    </span>
  );
}
