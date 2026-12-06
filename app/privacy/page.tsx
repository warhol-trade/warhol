import Link from "next/link";
export const metadata = { title: "Privacy" };
export default function Privacy() {
  return (
    <main className="site mx-auto max-w-[68ch] px-5 py-16 text-[15.5px] leading-relaxed text-muted [&_h2]:mt-8 [&_h2]:text-[18px] [&_h2]:font-bold [&_h2]:text-ink">
      <Link href="/" className="h inline-flex items-center gap-2 text-[24px] text-[var(--s-y-ink)]">Warhol<span className="beta-tag">Beta</span></Link>
      <h1 className="h mt-6 text-[56px] text-ink">Privacy</h1>
      <h2>What we store</h2>
      <p>The wallet address you sign in with, your Warhol wallet (key encrypted), your limits, the addresses you save, which AI apps you connected, and every trade your AI prepared with its outcome.</p>
      <h2>What we do not store</h2>
      <p>Your chats. Warhol only sees the tool calls your AI makes to it, not the conversation around them.</p>
      <h2>Who we share with</h2>
      <p>Trades go to Phoenix and the Solana network, which are public. Price lookups go to CoinGecko without your identity. We do not sell data.</p>
    </main>
  );
}
