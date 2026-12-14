/**
 * Probable (probable.markets): an order-book YES/NO prediction market on BNB Chain, paid in USDT. Read-only in
 * Warhol: listings come from Probable's public market API (market-api.probable.markets, no key) and the best bid
 * and ask from its public order book (api.probable.markets/public/api/v1/book). Placing orders needs per-user API
 * credentials made by signing Probable's ClobAuthDomain message, and EIP-712 orders for Probable's exchange; the
 * signer does not allow either yet, so trading stays on probable.markets.
 */
import { getJson } from "./bnb-bets";
import type { ListRow } from "./partner-markets";

const MARKETS = "https://market-api.probable.markets/public/api/v1";
const CLOB = "https://api.probable.markets/public/api/v1";
export const PROBABLE_SOURCE = "Probable API (market-api.probable.markets, api.probable.markets)";

type PbMarket = { id: string; question: string; icon?: string; groupItemTitle?: string; volume24hr: string; liquidity: string; endDate: string; active: boolean; closed: boolean; tokens: { token_id: string; outcome: string }[] };
type PbEvent = { id: string; slug: string; title: string; icon?: string; image?: string; active: boolean; closed: boolean; volume?: string; markets: PbMarket[] };
type Book = { bids: { price: string; size: string }[]; asks: { price: string; size: string }[] };

export async function probableRows(query?: string): Promise<{ rows: ListRow[]; text: string }> {
  const events = await getJson<PbEvent[]>(`${MARKETS}/events?active=true&closed=false&limit=100`, undefined, 60_000);
  const words = (query ?? "").toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const all = events.flatMap((e) => e.markets.filter((m) => m.active && !m.closed && Date.parse(m.endDate) > Date.now()).map((m) => ({ e, m })))
    .filter(({ e, m }) => !words.length || words.every((w) => `${e.title} ${m.question}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(b.m.volume24hr) - Number(a.m.volume24hr)).slice(0, 6);
  if (!all.length) throw new Error(`No open Probable market matches "${query ?? ""}".`);
  const books = await Promise.all(all.map(({ m }) => {
    const yes = m.tokens.find((t) => /^yes$/i.test(t.outcome)) ?? m.tokens[0];
    return yes ? getJson<Book>(`${CLOB}/book?token_id=${yes.token_id}`).catch(() => null) : null;
  }));
  const best = (b: Book | null) => {
    const bid = b?.bids.length ? Math.max(...b.bids.map((x) => Number(x.price))) : null;
    const ask = b?.asks.length ? Math.min(...b.asks.map((x) => Number(x.price))) : null;
    return { bid, ask };
  };
  const c = (x: number | null) => (x == null ? "n/a" : `${(x * 100).toFixed(1)}¢`);
  const rows = all.map(({ e, m }, i): ListRow => {
    const { bid, ask } = best(books[i]);
    return {
      title: m.question, sub: `YES bid ${c(bid)} / ask ${c(ask)} · ends ${m.endDate.slice(0, 10)}`, right: ask != null ? c(ask) : "n/a", rightSub: "YES ask",
      img: m.icon ?? e.icon ?? null, href: `https://probable.markets/event/${e.slug}`,
    };
  });
  const text = all.map(({ m }, i) => { const { bid, ask } = best(books[i]); return `"${m.question}": YES bid ${c(bid)}, ask ${c(ask)}, ends ${m.endDate.slice(0, 10)}`; }).join("; ");
  return { rows, text };
}
