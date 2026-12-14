"use client";

import { useEffect, useRef, useState } from "react";

export type Sample = { key: string; group: string; title: string; ask: string; tool: string; args: Record<string, unknown>; result: unknown };

/**
 * One real Warhol card: the same widget Claude and ChatGPT run (packages/core/src/card.ts), in an iframe that this
 * page hosts the way a chat does (the MCP Apps handshake, then the tool result). Buttons inside do nothing here.
 */
function CardFrame({ html, sample, theme }: { html: string; sample: Sample; theme: "light" | "dark" }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(320);
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    const on = (e: MessageEvent) => {
      if (e.source !== f.contentWindow) return;
      const m = e.data;
      if (!m || m.jsonrpc !== "2.0") return;
      const post = (x: unknown) => f.contentWindow?.postMessage(x, "*");
      if (m.method === "ui/initialize") {
        post({ jsonrpc: "2.0", id: m.id, result: { hostContext: { theme } } });
        // a quote is good for about two minutes: the sample starts its countdown when the card opens, as in a chat
        const r = JSON.parse(JSON.stringify(sample.result)) as { structuredContent?: { intent?: { expiresAt?: string } } };
        if (r.structuredContent?.intent) r.structuredContent.intent.expiresAt = new Date(Date.now() + 98_500).toISOString();
        setTimeout(() => post({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: r }), 30);
      } else if (m.method === "ui/notifications/size-changed" && m.params?.height > 40) setH(Math.min(1400, m.params.height));
      else if (m.id != null) post({ jsonrpc: "2.0", id: m.id, result: {} });
    };
    window.addEventListener("message", on);
    f.srcdoc = html;
    return () => window.removeEventListener("message", on);
  }, [html, sample, theme]);
  return <iframe ref={ref} title={sample.title} sandbox="allow-scripts" style={{ height: h }} className="block w-full rounded-2xl border border-[var(--s-line,#e6e3dc)] bg-white" />;
}

export function CardGallery({ html, samples, groups }: { html: string; samples: Sample[]; groups: string[] }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [g, setG] = useState<string>("All");
  const list = samples.filter((s) => g === "All" || s.group === g);
  return (
    <div>
      <div className="sticky top-16 z-10 -mx-2 flex flex-wrap items-center gap-2 bg-[var(--s-bg,#fff)]/90 px-2 py-3 backdrop-blur">
        {["All", ...groups].map((x) => (
          <button key={x} onClick={() => setG(x)} className={`rounded-full border px-3 py-1 text-[13px] ${g === x ? "border-ink bg-ink text-white" : "border-[var(--s-line,#e6e3dc)] text-ink"}`}>{x}</button>
        ))}
        <button onClick={() => setTheme(theme === "light" ? "dark" : "light")} className="ml-auto rounded-full border border-[var(--s-line,#e6e3dc)] px-3 py-1 text-[13px] text-ink">{theme === "light" ? "Dark cards" : "Light cards"}</button>
      </div>
      <div className="mt-4 grid gap-8 md:grid-cols-2">
        {list.map((s) => (
          <section key={s.key} id={s.key} className="scroll-mt-32">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[var(--s-y-ink)]">{s.group}</p>
            <h3 className="mt-1 text-[19px] font-semibold text-ink">{s.title}</h3>
            <p className="mt-1 text-[14px]">Say: <span className="text-ink">&ldquo;{s.ask}&rdquo;</span></p>
            <code className="mt-1 block truncate text-[12px] text-[var(--s-muted)]">{s.tool}({Object.keys(s.args).length ? JSON.stringify(s.args) : ""})</code>
            <div className="mt-3"><CardFrame html={html} sample={s} theme={theme} /></div>
          </section>
        ))}
      </div>
    </div>
  );
}
