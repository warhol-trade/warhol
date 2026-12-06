import Link from "next/link";
export const metadata = { title: "Terms" };
export default function Terms() {
  return (
    <main className="site mx-auto max-w-[68ch] px-5 py-16 text-[15.5px] leading-relaxed text-muted [&_h2]:mt-8 [&_h2]:text-[18px] [&_h2]:font-bold [&_h2]:text-ink">
      <Link href="/" className="h inline-flex items-center gap-2 text-[24px] text-[var(--s-y-ink)]">Warhol<span className="beta-tag">Beta</span></Link>
      <h1 className="h mt-6 text-[56px] text-ink">Terms</h1>
      <p className="mt-4">Warhol is an early beta. Use small amounts you can afford to lose.</p>
      <h2>Your wallet</h2>
      <p>Warhol creates a Solana wallet for you and keeps its key encrypted on our servers so that trades you confirm in a chat can be signed. That makes Warhol custodial in practice. We can lose access to it, and so can you if our service goes away. Withdraw what you are not using.</p>
      <h2>Trading</h2>
      <p>Perpetual futures are leveraged and can be liquidated, losing your whole margin. Trades run on Phoenix, a third-party protocol. Prices come from Phoenix and CoinGecko and can be wrong or late. Nothing on Warhol is financial advice, and that includes anything your AI says.</p>
      <h2>Your AI</h2>
      <p>The AI you connect can prepare trades within your limits. It cannot confirm them; you do. You are responsible for what you confirm.</p>
      <h2>No warranty</h2>
      <p>Warhol is provided as is, without warranties of any kind, to the extent the law allows.</p>
    </main>
  );
}
