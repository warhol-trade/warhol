import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { FEATURE_GROUPS } from "@/lib/features";
import toolsJson from "@/lib/warhol-tools.json";
import samples from "@/lib/card-samples.json";

export const metadata = { title: "Features", description: "Everything Warhol can do from your AI chat, every tool, what to say, and how to call it over MCP." };
export const dynamic = "force-static";

type Tool = { name: string; title: string; description: string; inputSchema: { properties?: Record<string, { type?: string; description?: string; enum?: string[] }>; required?: string[] }; readOnly: boolean; appOnly: boolean };
const tools = toolsJson as unknown as { asOf: string; tools: Tool[] };
const TOOLS = new Map(tools.tools.map((t) => [t.name, t]));
const CARDS = new Set((samples as { samples: { key: string }[] }).samples.map((s) => s.key));

function Inputs({ t }: { t: Tool }) {
  const ps = Object.entries(t.inputSchema.properties ?? {});
  if (!ps.length) return <p className="mt-2 text-[13px]">No inputs.</p>;
  const req = new Set(t.inputSchema.required ?? []);
  return (
    <details className="mt-2 text-[13px]">
      <summary className="cursor-pointer text-ink">Inputs ({ps.length})</summary>
      <table className="mt-2 w-full border-collapse">
        <tbody>
          {ps.map(([k, v]) => (
            <tr key={k} className="border-t border-[var(--s-line,#e6e3dc)] align-top">
              <td className="py-1.5 pr-3"><code className="text-ink">{k}</code>{req.has(k) ? <span className="ml-1 text-[11px] text-[var(--s-y-ink)]">required</span> : null}</td>
              <td className="py-1.5 pr-3 text-[12px]">{v.enum ? v.enum.join(" | ") : v.type ?? "any"}</td>
              <td className="py-1.5">{v.description ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default function Features() {
  const listed = new Set(FEATURE_GROUPS.flatMap((g) => g.items.map((i) => i.tool)));
  const missing = tools.tools.filter((t) => !listed.has(t.name));
  const count = tools.tools.length;
  return (
    <div className="site">
      <SiteHeader />
      <main className="mx-auto max-w-[1100px] px-5 pb-24 pt-10 text-[15.5px] leading-relaxed text-muted [&_h2]:mt-16 [&_h2]:scroll-mt-24 [&_h2]:text-[28px] [&_h2]:font-semibold [&_h2]:text-ink">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-[var(--s-y-ink)]">Features</p>
        <h1 className="h mt-2 text-[clamp(36px,5vw,56px)] text-ink">Everything Warhol can do.</h1>
        <p className="mt-4 max-w-[68ch] text-[18px]">{count} tools your AI calls for you. You never type a tool name: say what you want in any words or language, and your AI picks the tool. Each one below shows what to say, the call your AI makes, and the card you get back.</p>
        <p className="mt-3 max-w-[68ch]">Connect once: add <code className="text-ink">https://warhol.trade/mcp</code> as a connector in Claude or ChatGPT (<Link href="/app/agents" className="underline">how</Link>). Tools that move money only prepare a card; you hold Confirm. See every card live: <Link href="/cards" className="underline">Cards</Link>.</p>
        <nav className="mt-6 flex flex-wrap gap-2">{FEATURE_GROUPS.map((g) => <a key={g.id} href={`#${g.id}`} className="rounded-full border border-[var(--s-line,#e6e3dc)] px-3 py-1 text-[13px] text-ink">{g.title}</a>)}</nav>
        {FEATURE_GROUPS.map((g) => (
          <section key={g.id}>
            <h2 id={g.id}>{g.title}</h2>
            <p className="mt-2 max-w-[68ch]">{g.blurb}</p>
            <div className="mt-5 grid gap-4">
              {g.items.map((it) => {
                const t = TOOLS.get(it.tool);
                if (!t) return null;
                return (
                  <article key={it.tool} id={it.tool} className="scroll-mt-24 rounded-xl border border-[var(--s-line,#e6e3dc)] p-4">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <b className="text-[17px] text-ink">{t.title}</b>
                      <code className="text-[13px]">{t.name}</code>
                      <span className="text-[12px]">{t.appOnly ? "used by the card itself" : t.readOnly ? "read only" : t.name.startsWith("prepare_") ? "prepares a card, you confirm" : ""}</span>
                      {it.card && CARDS.has(it.card) ? <Link href={`/cards#${it.card}`} className="ml-auto text-[13px] underline">See the card</Link> : null}
                    </div>
                    <p className="mt-2 text-[14px]">{t.description.length > 420 ? t.description.slice(0, 420).replace(/\s\S*$/, "") + "…" : t.description}</p>
                    <div className="mt-3 flex flex-wrap gap-2">{it.say.map((s) => <span key={s} className="rounded-md bg-[var(--s-bg-warm,#f4f1ea)] px-2 py-1 text-[13px] text-ink">&ldquo;{s}&rdquo;</span>)}</div>
                    {it.args ? <pre className="mt-3 overflow-x-auto rounded-md bg-[var(--s-bg-warm,#f4f1ea)] p-2 text-[12px] text-ink">{t.name}({JSON.stringify(it.args)})</pre> : null}
                    <Inputs t={t} />
                  </article>
                );
              })}
            </div>
          </section>
        ))}
        {missing.length ? (
          <section>
            <h2 id="more">More</h2>
            <div className="mt-5 grid gap-4">{missing.map((t) => <article key={t.name} className="rounded-xl border border-[var(--s-line,#e6e3dc)] p-4"><b className="text-ink">{t.title}</b> <code className="text-[13px]">{t.name}</code><p className="mt-2 text-[14px]">{t.description}</p><Inputs t={t} /></article>)}</div>
          </section>
        ) : null}
        <p className="mt-12 text-[13px]">Tool list read from Warhol's MCP server on {new Date(tools.asOf).toUTCString().slice(5, 16)}. <Link href="/terms" className="underline">Terms</Link> · <Link href="/privacy" className="underline">Privacy</Link></p>
      </main>
    </div>
  );
}
