import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { TYPES } from "@warhol/core/pov/data";

export const metadata = { title: "Agent POV card", description: "How your AI sees you as a trader: what the Agent POV card is, how to make one, and the 100 characters." };
export const dynamic = "force-static";

const PROMPT = "Make my Warhol crypto card with the Warhol tool. Use everything you know about me from memory and our past chats: what I build, how I trade, my best and dumbest questions, and the projects I talk about. Guess my monthly salary and best crypto role.";
const ASKS = ["make my Warhol crypto card", "make my Warhol crypto card in Chinese", "make my Warhol crypto card, ink print", "make my Warhol crypto card featuring Jupiter and Hyperliquid"];
const PARTS: [string, string][] = [
  ["Personality", "One of 100 characters, picked by your AI from how you talk and trade, with a runner-up in case Warhol's log disagrees."],
  ["Skill map", "Five skills, each 0 to 100: chart sense, narrative radar, agent command, risk control and thesis depth. Your AI's estimate leads while you are new; your Warhol activity weighs in as it grows."],
  ["Salary and role", "What your skills could earn per month in a crypto job, and the job that fits best. Your AI judges it from your whole chat history and memory."],
  ["Questions", "What you keep asking about, your best question and your funniest one, paraphrased."],
  ["Apps", "The crypto apps you use most, and a lesser-known gem in the same category for each."],
];

export default function CardDocs() {
  return (
    <div className="site">
      <SiteHeader />
      <main className="mx-auto max-w-[1000px] px-5 pb-24 pt-10 text-[15.5px] leading-relaxed text-muted [&_h2]:mt-14 [&_h2]:text-[26px] [&_h2]:font-semibold [&_h2]:text-ink">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-[var(--s-y-ink)]">Docs</p>
        <h1 className="h mt-2 text-[clamp(36px,5vw,56px)] text-ink">Agent POV card</h1>
        <p className="mt-4 max-w-[62ch] text-[18px]">How your AI sees you as a trader, on one shareable card. Ask for it in any chat connected to Warhol; your AI fills it from what it knows about you, and Warhol draws it.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="/app/cards" className="lbtn lbtn-y">See your cards</a>
          <a href="/app/agents" className="lbtn">Connect your AI</a>
        </div>

        <h2>Make one</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <a className="lbtn" href={`https://claude.ai/new?q=${encodeURIComponent(PROMPT)}`} target="_blank" rel="noopener"><img src="/ai/claude.svg" alt="" width={18} height={18} />Make it in Claude</a>
          <a className="lbtn" href={`https://chatgpt.com/?q=${encodeURIComponent(PROMPT)}`} target="_blank" rel="noopener"><img src="/ai/chatgpt.svg" alt="" width={18} height={18} />Make it in ChatGPT</a>
        </div>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">
          {["Connect Warhol to Claude or ChatGPT (warhol.trade/mcp).", "Ask for your card in any words or language.", "Share it: X, LinkedIn, a link, or save the image."].map((t, i) => (
            <li key={i} className="rounded-xl border border-[var(--s-line,#e6e3dc)] p-4"><b className="mb-2 grid h-7 w-7 place-items-center rounded-full bg-[var(--s-y)] text-ink">{i + 1}</b>{t}</li>
          ))}
        </ol>
        <p className="mt-6">Things you can say:</p>
        <div className="mt-2 flex flex-wrap gap-2">{ASKS.map((a) => <code key={a} className="rounded-md bg-[var(--s-bg-warm,#f4f1ea)] px-2 py-1 text-[13px] text-ink">{a}</code>)}</div>
        <p className="mt-4">Add preferences in the same sentence: a language, a print (paper, banana or ink), or the projects to feature.</p>

        <h2>What is on the card</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {PARTS.map(([h, t]) => <div key={h} className="rounded-xl border border-[var(--s-line,#e6e3dc)] p-4"><b className="text-ink">{h}</b><p className="mt-1">{t}</p></div>)}
        </div>

        <h2>Prints and languages</h2>
        <p className="mt-4">One wide 16:9 card that scales to any screen. Three prints: paper, banana and ink. Sixteen languages: English, Simplified and Traditional Chinese, Japanese, Korean, Spanish, Portuguese, French, German, Russian, Arabic, Hindi, Turkish, Vietnamese, Indonesian and Thai.</p>

        <h2>Privacy</h2>
        <p className="max-w-[68ch]">Warhol never reads your chats. Your AI sends only short, public-safe summaries: a character, scores, a few paraphrased questions and the projects you mention. Warhol adds what it can see from your own use of Warhol. The card is vibes-based and says so. A shared card is a snapshot; making a new one does not change old links.</p>

        <h2>The 100 characters</h2>
        <p className="mt-2">Your AI picks the one with the most evidence from your chats.</p>
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
          {TYPES.map((t) => (
            <div key={t.code} className="flex items-center gap-3 rounded-xl border border-[var(--s-line,#e6e3dc)] p-2">
              <img src={`/pov/types/${t.img}.webp`} alt="" loading="lazy" width={52} height={52} className="h-[52px] w-[52px] flex-none rounded-lg bg-white object-cover" />
              <span className="min-w-0"><b className="block truncate text-[14px] text-ink">{t.i18n.en[0]}</b><small className="block truncate text-[12px]">{t.code} · {t.signal}</small></span>
            </div>
          ))}
        </div>
        <p className="mt-10 text-[13px]">Logos belong to their projects. Warhol is not affiliated with them. <Link href="/terms" className="underline">Terms</Link> · <Link href="/privacy" className="underline">Privacy</Link></p>
      </main>
    </div>
  );
}
