/**
 * What a user prefers, so the AI suggests the right things: the chains they use (by default, the ones their money is
 * on), whether ideas on other chains are welcome, and how much risk they take. Stored on their limits row (prefs).
 * The AI reads them before suggesting where to put money, and saves them when the user says what they want.
 */
import { sql } from "./db";
import { CHAINS, chainKeyOf, type ChainKey } from "./chains/registry";

export type Risk = "safe" | "balanced" | "adventurous";
export type OtherChains = "ask" | "ok" | "no";
export type Prefs = { chains?: ChainKey[]; otherChains?: OtherChains; risk?: Risk; note?: string; updatedAt?: string };

export const RISK_TEXT: Record<Risk, string> = {
  safe: "lending and staking on large, long-running protocols only; no pools that can lose value, no reward-token yields",
  balanced: "any well-known protocol; pools and reward yields shown with their risks",
  adventurous: "everything, including new protocols and high rates, with the risks flagged",
};

export async function getPrefs(userId: string): Promise<Prefs> {
  const [r] = await sql()`select prefs from limits where user_id = ${userId}`;
  return (r?.prefs ?? {}) as Prefs;
}

export async function setPrefs(userId: string, p: { chains?: string[]; otherChains?: OtherChains; risk?: Risk; note?: string }): Promise<Prefs> {
  const cur = await getPrefs(userId);
  const chains = p.chains ? [...new Set(p.chains.map((c) => chainKeyOf(c)).filter((c): c is ChainKey => Boolean(c)))] : undefined;
  if (p.chains && !chains?.length) throw new Error(`No chain in ${p.chains.join(", ")}. Warhol has ${Object.values(CHAINS).map((c) => c.name).join(", ")}.`);
  const next: Prefs = {
    ...cur, ...(chains ? { chains } : {}), ...(p.otherChains ? { otherChains: p.otherChains } : {}), ...(p.risk ? { risk: p.risk } : {}),
    ...(p.note != null ? { note: p.note.slice(0, 300) } : {}), updatedAt: new Date().toISOString(),
  };
  await sql()`update limits set prefs = ${JSON.stringify(next)}::jsonb where user_id = ${userId}`;
  return next;
}

/** What they did in Warhol, per chain, over 30 days: every card prepared counts (interest), done ones twice. */
export async function activityByChain(userId: string): Promise<{ chain: string; cards: number; done: number }[]> {
  const rows = await sql()`select coalesce(quote->>'chain', 'solana') as chain, count(*)::int as cards, count(*) filter (where status = 'done')::int as done
    from intents where user_id = ${userId} and created_at > now() - interval '30 days' group by 1 order by count(*) desc`;
  return rows.map((r) => ({ chain: String(r.chain), cards: Number(r.cards), done: Number(r.done) }));
}
