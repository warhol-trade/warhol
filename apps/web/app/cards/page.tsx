import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { CardGallery, type Sample } from "@/components/site/CardGallery";
import { cardHtml } from "@warhol/core/card";
import { env } from "@warhol/core/env";
import data from "@/lib/card-samples.json";

export const metadata = { title: "Cards", description: "Every card Warhol shows in your chat: swaps, bridges, lending, perps, bets, launches, research. Live cards with real quotes." };
export const dynamic = "force-static";

export default function Cards() {
  const samples = (data as { asOf: string; samples: Sample[] }).samples;
  const groups = [...new Set(samples.map((s) => s.group))];
  return (
    <div className="site">
      <SiteHeader />
      <main className="mx-auto max-w-[1240px] px-5 pb-24 pt-10 text-[15.5px] leading-relaxed text-muted">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-[var(--s-y-ink)]">Cards</p>
        <h1 className="h mt-2 text-[clamp(36px,5vw,56px)] text-ink">Every card Warhol shows you.</h1>
        <p className="mt-4 max-w-[66ch] text-[18px]">Ask your AI in plain words; Warhol answers with one of these cards in the chat. Cards that move money check your limits, the price and your balance first, and only you can hold Confirm. These are the real cards, running here as they do in Claude and ChatGPT.</p>
        <p className="mt-3 max-w-[66ch] text-[13px]">Quotes, rates and prices are real, taken from Warhol on {new Date((data as { asOf: string }).asOf).toUTCString().slice(5, 16)} with an empty test wallet; on cards that move money, the balance and fee checks are shown as a funded wallet sees them. Buttons do nothing on this page. Every tool and how to call it: <Link href="/features" className="underline">Features</Link>.</p>
        <div className="mt-8"><CardGallery html={cardHtml(env.publicUrl)} samples={samples} groups={groups} /></div>
        <p className="mt-12 text-[13px]">Logos belong to their projects. Warhol is not affiliated with them. <Link href="/terms" className="underline">Terms</Link> · <Link href="/privacy" className="underline">Privacy</Link></p>
      </main>
    </div>
  );
}
