// Crypto news and social posts from free, keyless public sources: publishers' RSS feeds, official blogs, Binance's
// announcement list, Hacker News (Algolia), GDELT, public Telegram channels (t.me/s preview) and one X post at a time
// (the public embed endpoint the open-source react-tweet library uses). Headlines, a one-sentence feed summary, link
// and time only: never full articles. Each source has a 4 s timeout and a 5 minute cache; a bad source is skipped
// and reported, it never breaks the tool.

const UA = "Mozilla/5.0 (compatible; WarholNews/1.0; +https://warhol.trade)";
const TIMEOUT_MS = 4000;
const TTL_MS = 5 * 60_000;

export type NewsItem = {
  title: string; source: string; url: string; publishedAt: string; ago: string;
  summary?: string; views?: string; also?: { source: string; url: string }[];
};
type Raw = Omit<NewsItem, "ago" | "also">;
type Kind = "rss" | "binance" | "bnbblog" | "hn" | "gdelt" | "telegram";
type Source = { key: string; name: string; kind: Kind; url: string; group: "news" | "official" | "social"; chains?: string[]; aliases?: string[]; searchOnly?: boolean };

/** Publisher feeds checked on 15 Dec 2026 (each returned items with a keyless GET). */
const RSS: [string, string, string, string[]?][] = [
  ["coindesk", "CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"],
  ["cointelegraph", "Cointelegraph", "https://cointelegraph.com/rss"],
  ["theblock", "The Block", "https://www.theblock.co/rss.xml", ["the block"]],
  ["decrypt", "Decrypt", "https://decrypt.co/feed"],
  ["bitcoinmagazine", "Bitcoin Magazine", "https://bitcoinmagazine.com/feed", ["bitcoin magazine"]],
  ["cryptoslate", "CryptoSlate", "https://cryptoslate.com/feed/"],
  ["cryptobriefing", "Crypto Briefing", "https://cryptobriefing.com/feed/"],
  ["beincrypto", "BeInCrypto", "https://beincrypto.com/feed/"],
  ["thedefiant", "The Defiant", "https://thedefiant.io/api/feed", ["defiant"]],
  ["utoday", "U.Today", "https://u.today/rss", ["u.today"]],
  ["cryptopotato", "CryptoPotato", "https://cryptopotato.com/feed/"],
  ["newsbtc", "NewsBTC", "https://www.newsbtc.com/feed/"],
  ["bitcoinist", "Bitcoinist", "https://bitcoinist.com/feed/"],
  ["dlnews", "DL News", "https://www.dlnews.com/arc/outboundfeeds/rss/", ["dl news"]],
];

/** Public Telegram channels, each found linked from the project's own site (t.me/s preview works only for channels). */
export const TELEGRAM_CHANNELS: { channel: string; name: string; chains?: string[]; from: string }[] = [
  { channel: "binance_announcements", name: "Binance Announcements", chains: ["bnb"], from: "binance.com" },
  { channel: "bnbchain", name: "BNB Chain", chains: ["bnb"], from: "bnbchain.org" },
  { channel: "wublockchainenglish", name: "Wu Blockchain", from: "wu-talk.com" },
  { channel: "jup_marketing", name: "Jupiter", chains: ["solana"], from: "jup.ag" },
  { channel: "pump_tech_updates", name: "Pump.fun developer updates", chains: ["solana"], from: "pump.fun/docs/fees" },
];

const SOURCES: Source[] = [
  ...RSS.map(([key, name, url, aliases]): Source => ({ key, name, kind: "rss", url, group: "news", aliases })),
  { key: "binance", name: "Binance announcements", kind: "binance", url: "https://www.binance.com/bapi/apex/v1/public/apex/cms/article/list/query?type=1&pageNo=1&pageSize=10", group: "official", chains: ["bnb"] },
  { key: "bnbchain", name: "BNB Chain blog", kind: "bnbblog", url: "https://www.bnbchain.org/en/blog", group: "official", chains: ["bnb"], aliases: ["bnb chain", "bnb blog"] },
  { key: "ethereum", name: "Ethereum Foundation blog", kind: "rss", url: "https://blog.ethereum.org/feed.xml", group: "official", chains: ["ethereum"], aliases: ["ethereum blog", "ef"] },
  { key: "base", name: "Base blog", kind: "rss", url: "https://blog.base.org/rss.xml", group: "official", chains: ["base"], aliases: ["base blog"] },
  { key: "hackernews", name: "Hacker News", kind: "hn", url: "https://hn.algolia.com/api/v1/search_by_date", group: "social", aliases: ["hn", "hacker news"] },
  { key: "gdelt", name: "GDELT", kind: "gdelt", url: "https://api.gdeltproject.org/api/v2/doc/doc", group: "news", searchOnly: true },
  ...TELEGRAM_CHANNELS.map((c): Source => ({ key: "tg:" + c.channel.toLowerCase(), name: `Telegram @${c.channel}`, kind: "telegram", url: `https://t.me/s/${c.channel}`, group: "social", chains: c.chains })),
];
const NOT_KEYLESS: Record<string, string> = {
  solana: "Solana's blog (solana.com/news) sits behind a Vercel bot check that answers 429 to feed readers",
  blockworks: "Blockworks' feed (blockworks.co/feed) still answers but its newest item is from January 2026, so it is left out",
  coinbase: "Coinbase's blog sits behind a Cloudflare check (403) and its old Medium feed stopped in 2022",
  reddit: "Reddit blocks keyless JSON and RSS reads (403/429) and its Data API needs an app and OAuth",
  cryptopanic: "CryptoPanic needs a free key (https://cryptopanic.com/developers/api/)",
  cryptocompare: "CryptoCompare news needs a free key (https://developers.coindesk.com/)",
};

export function newsSourceNames(): string {
  return [...SOURCES.filter((s) => s.kind !== "telegram").map((s) => s.key), "telegram"].join(", ");
}

// ---------- fetch + cache ----------
const cache = new Map<string, { at: number; p: Promise<Raw[]> }>();
async function get(url: string, accept = "*/*"): Promise<string> {
  const r = await fetch(url, { headers: { "user-agent": UA, accept }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
function cached(key: string, load: () => Promise<Raw[]>): Promise<Raw[]> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  const p = load();
  cache.set(key, { at: Date.now(), p });
  p.catch(() => cache.delete(key)); // a failure is retried on the next call, not cached
  return p;
}

// ---------- text helpers ----------
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const strip = (s: string) => decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t\r\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
/** At most one sentence, at most 200 characters. */
function oneSentence(s: string): string | undefined {
  const t = s.replace(/\s+/g, " ").trim();
  if (!t) return undefined;
  const m = t.match(/^(.{20,200}?[.!?])(\s|$)/);
  const out = m ? m[1] : t.length > 200 ? t.slice(0, 197).replace(/\s+\S*$/, "") + "…" : t;
  return /^(the post |read more|read this story|continue reading)|appeared first on/i.test(out) ? undefined : out;
}
function iso(d: string | number | undefined | null): string | null {
  if (d == null || d === "") return null;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
export function ago(isoTime: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(isoTime).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(isoTime).toISOString().slice(0, 10);
}

// ---------- parsers ----------
const tag = (block: string, name: string) => block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"))?.[1];
export function parseFeed(xml: string, source: string): Raw[] {
  const out: Raw[] = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  for (const b of blocks.slice(0, 40)) {
    const title = strip(tag(b, "title") ?? "");
    let url = strip(tag(b, "link") ?? "");
    if (!url) url = b.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/i)?.[1] ?? b.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? "";
    if (!/^https?:\/\//.test(url)) url = strip(tag(b, "guid") ?? "");
    const when = iso(strip(tag(b, "pubDate") ?? tag(b, "published") ?? tag(b, "dc:date") ?? tag(b, "updated") ?? ""));
    if (!title || !/^https?:\/\//.test(url) || !when) continue;
    out.push({ title, source, url: decode(url), publishedAt: when, summary: oneSentence(strip(tag(b, "description") ?? tag(b, "summary") ?? "")) });
  }
  return out;
}

export type TgPost = { channel: string; id: number; url: string; text: string; publishedAt: string; views?: string; title?: string };
export function parseTelegram(html: string, channel: string): TgPost[] {
  const title = decode(html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] ?? "");
  const parts = html.split(/<div class="tgme_widget_message(?:_wrap|\s)/).slice(1);
  const out: TgPost[] = [];
  for (const p of parts) {
    const post = p.match(/data-post="([^"\/]+)\/(\d+)"/);
    const textHtml = p.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";
    const when = iso(p.match(/<time datetime="([^"]+)"/)?.[1]);
    if (!post || !when) continue;
    const text = strip(textHtml);
    const views = p.match(/tgme_widget_message_views">([^<]+)</)?.[1];
    out.push({ channel: post[1] || channel, id: Number(post[2]), url: `https://t.me/${post[1] || channel}/${post[2]}`, text, publishedAt: when, views, title: title || undefined });
  }
  return out;
}
const tgTitle = (t: string) => { const first = t.split("\n").find((l) => l.trim().length > 3) ?? t; return first.length > 160 ? first.slice(0, 157).replace(/\s+\S*$/, "") + "…" : first; };

function parseBnbBlog(html: string): Raw[] {
  const out: Raw[] = [];
  const re = /<a[^>]*href="\/en\/blog\/([a-z0-9-]+)"[^>]*class="css-1cmkkpd"[^>]*>([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    const ps = [...m[2].matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((x) => strip(x[1]));
    const d = m[2].match(/<span>(\d{4})\.(\d{1,2})\.(\d{1,2})<\/span>/);
    if (!ps[0] || !d) continue;
    out.push({ title: ps[0], source: "BNB Chain blog", url: `https://www.bnbchain.org/en/blog/${m[1]}`, publishedAt: new Date(Date.UTC(+d[1], +d[2] - 1, +d[3], 12)).toISOString(), summary: oneSentence(ps[1] ?? "") });
  }
  return out;
}

// ---------- loaders ----------
async function load(s: Source, q: string | undefined): Promise<Raw[]> {
  switch (s.kind) {
    case "rss": return cached(s.key, async () => parseFeed(await get(s.url, "application/rss+xml, application/xml, text/xml"), s.name));
    case "bnbblog": return cached(s.key, async () => parseBnbBlog(await get(s.url, "text/html")));
    case "telegram": {
      const ch = s.url.split("/").pop()!;
      return cached(s.key, async () => parseTelegram(await get(s.url, "text/html"), ch).reverse().slice(0, 15)
        .filter((p) => p.text).map((p) => ({ title: tgTitle(p.text), source: `Telegram @${p.channel}`, url: p.url, publishedAt: p.publishedAt, views: p.views, summary: oneSentence(p.text.slice(tgTitle(p.text).length)) })));
    }
    case "binance": return cached(s.key, async () => {
      type A = { code: string; title: string; releaseDate: number };
      const d = JSON.parse(await get(s.url, "application/json")) as { data?: { catalogs?: { catalogName: string; articles?: A[] }[] } };
      return (d.data?.catalogs ?? []).flatMap((c) => (c.articles ?? []).map((a) => ({
        title: a.title, source: "Binance announcements", url: `https://www.binance.com/en/support/announcement/detail/${a.code}`,
        publishedAt: new Date(a.releaseDate).toISOString(), summary: c.catalogName,
      })));
    });
    case "hn": {
      const term = q || "crypto OR bitcoin OR ethereum OR solana";
      return cached(`hn:${term}`, async () => {
        const d = JSON.parse(await get(`${s.url}?query=${encodeURIComponent(q || "crypto")}&tags=story&hitsPerPage=20`, "application/json")) as { hits: { title: string; url: string | null; objectID: string; created_at: string; points: number }[] };
        return d.hits.filter((h) => h.title).map((h) => ({
          title: h.title, source: "Hacker News", url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, publishedAt: iso(h.created_at)!,
          summary: `${h.points} points, discussion at news.ycombinator.com/item?id=${h.objectID}`,
        }));
      });
    }
    case "gdelt": {
      if (!q) return [];
      return cached(`gdelt:${q}`, async () => {
        const u = `${s.url}?query=${encodeURIComponent(`${q.includes(" ") ? `"${q}"` : q} sourcelang:english`)}&mode=artlist&format=json&maxrecords=20&sort=datedesc&timespan=3d`;
        const body = await get(u, "application/json");
        if (!body.trim().startsWith("{")) throw new Error(body.slice(0, 80));
        const d = JSON.parse(body) as { articles?: { title: string; url: string; seendate: string; domain: string }[] };
        return (d.articles ?? []).map((a) => ({
          title: a.title, source: `${a.domain} (via GDELT)`, url: a.url,
          publishedAt: iso(a.seendate.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z")) ?? new Date().toISOString(),
        }));
      });
    }
  }
}

// ---------- matching and grouping ----------
const ALIASES: Record<string, string[]> = {
  bnb: ["bnb", "bsc", "bnb chain", "bnbchain", "binance smart chain"], bsc: ["bnb", "bsc", "bnb chain"],
  btc: ["btc", "bitcoin"], bitcoin: ["btc", "bitcoin"], eth: ["eth", "ether", "ethereum"], ethereum: ["eth", "ether", "ethereum"],
  sol: ["sol", "solana"], solana: ["sol", "solana"], base: ["base"], xrp: ["xrp", "ripple"], doge: ["doge", "dogecoin"],
  arbitrum: ["arbitrum", "arb"], polygon: ["polygon", "pol", "matic"], "four.meme": ["four.meme", "fourmeme"], "pump.fun": ["pump.fun", "pumpfun"],
};
const CHAIN_KEYS: Record<string, string> = { bnb: "bnb", bsc: "bnb", "bnb chain": "bnb", binance: "bnb", solana: "solana", sol: "solana", ethereum: "ethereum", eth: "ethereum", base: "base" };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function matcher(terms: string[]): ((t: string) => boolean) | null {
  const words = [...new Set(terms.flatMap((t) => ALIASES[t.toLowerCase()] ?? [t.toLowerCase()]))].filter(Boolean);
  if (!words.length) return null;
  const re = new RegExp(`(^|[^a-z0-9])(${words.map(esc).join("|")})([^a-z0-9]|$)`, "i");
  return (t) => re.test(t);
}
const STOP = new Set("the a an and or of to in on for with as at by is are be its it this that from after over into amid says new will has have how why what".split(" "));
const tokens = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9$ ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
function sameStory(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 3 || b.size < 3) return false;
  let n = 0; for (const w of a) if (b.has(w)) n++;
  return n / Math.min(a.size, b.size) >= 0.6 && n >= 3;
}

export type NewsArgs = { query?: string; coin?: string; project?: string; source?: string; chain?: string; limit?: number };
export type NewsResult = { items: NewsItem[]; sources: { ok: string[]; failed: { source: string; error: string }[] }; asOf: string; note?: string };

function pickSources(source: string | undefined, chain: string | undefined, searching: boolean): Source[] {
  const all = SOURCES;
  if (source) {
    const s = source.trim().toLowerCase().replace(/^@/, "");
    if (s === "telegram" || s === "tg") return all.filter((x) => x.kind === "telegram");
    const tg = s.match(/^(?:https?:\/\/)?(?:t\.me\/(?:s\/)?|tg:|telegram:)([a-z0-9_]{4,})/i)?.[1];
    if (tg) return [{ key: "tg:" + tg.toLowerCase(), name: `Telegram @${tg}`, kind: "telegram", url: `https://t.me/s/${tg}`, group: "social" }];
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    const hit = all.filter((x) => norm(x.key) === norm(s) || norm(x.name) === norm(s) || (x.aliases ?? []).some((a) => norm(a) === norm(s)));
    if (hit.length) return hit;
    const why = Object.entries(NOT_KEYLESS).find(([k]) => norm(s).includes(k))?.[1];
    throw new Error(`Unknown news source "${source}".${why ? ` ${why}.` : ""} Sources: ${newsSourceNames()} (or t.me/<channel> for any public Telegram channel).`);
  }
  const ck = chain ? CHAIN_KEYS[chain.toLowerCase().trim()] : undefined;
  // GDELT answers in 8-12 s from most networks, past the 4 s budget, so it runs only when asked for by name
  return all.filter((x) => x.kind !== "gdelt" && (x.kind !== "hn" || searching) && (x.kind !== "telegram" || (ck && x.chains?.includes(ck)) || searching)
    && (!x.chains || !ck || x.chains.includes(ck) || x.group === "news"));
}

/** Headlines from every matching source, newest first, duplicates grouped. Never throws for one bad source. */
export async function news(a: NewsArgs = {}): Promise<NewsResult> {
  const terms = [a.query, a.coin, a.project].map((t) => t?.trim()).filter((t): t is string => Boolean(t));
  const q = terms.join(" ") || undefined;
  const srcs = pickSources(a.source, a.chain, Boolean(q));
  const ck = a.chain ? CHAIN_KEYS[a.chain.toLowerCase().trim()] : undefined;
  const settled = await Promise.allSettled(srcs.map((s) => load(s, q)));
  const ok: string[] = [], failed: { source: string; error: string }[] = [];
  let raw: Raw[] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") { ok.push(srcs[i].name); raw.push(...r.value); }
    else failed.push({ source: srcs[i].name, error: String((r.reason as Error)?.name === "TimeoutError" ? "timed out after 4 s" : (r.reason as Error)?.message ?? r.reason).slice(0, 120) });
  });
  // a search filters every item except search-engine results (GDELT, HN already matched the query upstream)
  const m = matcher(terms);
  if (m) raw = raw.filter((x) => /via GDELT/.test(x.source) || m(`${x.title} ${x.summary ?? ""}`));
  const now = Date.now();
  raw = raw.filter((x) => new Date(x.publishedAt).getTime() <= now + 15 * 60_000); // feeds that date items in the future
  // a chain narrows general news to that chain's names, while the chain's own sources pass as they are
  if (ck && !a.source) {
    const cm = matcher([ck === "bnb" ? "bnb" : ck]);
    const own = new Set(srcs.filter((s) => s.chains?.includes(ck)).map((s) => s.name));
    raw = raw.filter((x) => own.has(x.source) || x.source.startsWith("Telegram") || cm?.(`${x.title} ${x.summary ?? ""}`));
  }
  const seen = new Set<string>();
  raw = raw.filter((x) => { const k = x.url.replace(/[?#].*$/, ""); if (seen.has(k)) return false; seen.add(k); return true; });
  raw.sort((x, y) => y.publishedAt.localeCompare(x.publishedAt));
  const groups: { item: NewsItem; tok: Set<string> }[] = [];
  const limit = Math.min(Math.max(a.limit ?? 15, 1), 50);
  // one busy feed cannot fill the list: each source gets a fair share unless the user asked for that source
  const cap = a.source ? Infinity : Math.max(3, Math.ceil(limit / 4));
  const per = new Map<string, number>();
  for (const x of raw) {
    const tok = tokens(x.title);
    const g = groups.find((g) => sameStory(g.tok, tok));
    if (g) { if (g.item.source !== x.source && (g.item.also?.length ?? 0) < 4) (g.item.also ??= []).push({ source: x.source, url: x.url }); continue; }
    if ((per.get(x.source) ?? 0) >= cap) continue;
    per.set(x.source, (per.get(x.source) ?? 0) + 1);
    groups.push({ item: { ...x, ago: ago(x.publishedAt, now) }, tok });
  }
  const items = groups.slice(0, limit).map((g) => g.item);
  return { items, sources: { ok, failed }, asOf: new Date().toISOString(),
    note: items.length ? undefined : q ? `No recent headline mentions "${q}" in ${ok.length} sources.` : "No headlines came back." };
}

// ---------- one Telegram channel or post ----------
export async function telegramRead(link: string, limit = 10): Promise<{ channel: string; title?: string; posts: TgPost[]; source: string; asOf: string }> {
  const m = link.trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{4,})(?:\/(\d+))?/) ?? link.trim().match(/^@?([A-Za-z0-9_]{4,})$/);
  if (!m) throw new Error(`"${link}" is not a public Telegram channel or post link (t.me/<channel> or t.me/<channel>/<id>).`);
  const [, ch, id] = m;
  const html = await get(id ? `https://t.me/${ch}/${id}?embed=1&mode=tme` : `https://t.me/s/${ch}`, "text/html");
  let posts = parseTelegram(html, ch);
  if (id) posts = posts.filter((p) => p.id === Number(id));
  if (!posts.length) throw new Error(id ? `Telegram post t.me/${ch}/${id} is not public or does not exist.` : `t.me/${ch} has no public preview: it is a group, private, or does not exist. Only public channels can be read.`);
  return { channel: ch, title: posts[0].title, posts: posts.reverse().slice(0, Math.min(Math.max(limit, 1), 20)).map((p) => ({ ...p, text: p.text.length > 1200 ? p.text.slice(0, 1197) + "…" : p.text })), source: `Telegram public preview (t.me/s/${ch})`, asOf: new Date().toISOString() };
}

// ---------- one X post ----------
/** The token cdn.syndication.twimg.com expects, computed as the open-source react-tweet library (vercel/react-tweet) does. */
export const xToken = (id: string) => ((Number(id) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, "");
export function xPostId(s: string): string | null {
  const t = s.trim();
  if (/^\d{1,25}$/.test(t)) return t;
  return t.match(/^(?:https?:\/\/)?(?:(?:www|mobile)\.)?(?:x|twitter|fxtwitter|vxtwitter)\.com\/(?:[A-Za-z0-9_]+|i(?:\/web)?)\/status(?:es)?\/(\d{1,25})/i)?.[1] ?? null;
}

export type XPost = {
  id: string; url: string; author: string; handle: string; verified: boolean; text: string; publishedAt: string; ago: string; lang?: string;
  likes?: number; replies?: number; media: { type: string; url: string }[];
  quoted?: { author: string; handle: string; text: string; url: string; publishedAt?: string } | null;
  replyTo?: string | null; source: string;
};
type TwUser = { name: string; screen_name: string; is_blue_verified?: boolean; verified?: boolean };
type Tw = {
  __typename?: string; id_str: string; text: string; created_at: string; lang?: string; favorite_count?: number; conversation_count?: number;
  user: TwUser; entities?: { urls?: { url: string; expanded_url: string }[]; media?: { url: string }[] };
  mediaDetails?: { type: string; media_url_https: string; video_info?: { variants?: { url: string; content_type: string }[] } }[];
  photos?: { url: string }[]; video?: { poster?: string }; quoted_tweet?: Tw; in_reply_to_screen_name?: string; tombstone?: unknown;
};
const twText = (t: Tw) => {
  let s = t.text;
  for (const u of t.entities?.urls ?? []) s = s.split(u.url).join(u.expanded_url);
  for (const u of t.entities?.media ?? []) s = s.split(u.url).join("");
  return decode(s).trim();
};
export async function xPost(linkOrId: string): Promise<XPost> {
  const id = xPostId(linkOrId);
  if (!id) throw new Error(`"${linkOrId}" is not an X post link (x.com/<user>/status/<id>) or post id.`);
  const r = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${xToken(id)}`, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = r.ok ? await r.text() : "";
  const t = body.trim().startsWith("{") ? JSON.parse(body) as Tw : null;
  if (!t || !t.id_str || t.tombstone || !t.user) throw new Error(`X post ${id} is not public (deleted, protected, age-restricted or never existed), so it cannot be read without signing in.`);
  const media = [
    ...(t.mediaDetails ?? []).map((m) => ({ type: m.type, url: m.type === "photo" ? m.media_url_https : m.video_info?.variants?.find((v) => v.content_type === "video/mp4")?.url ?? m.media_url_https })),
  ];
  const q = t.quoted_tweet;
  const when = iso(t.created_at)!;
  return {
    id, url: `https://x.com/${t.user.screen_name}/status/${id}`, author: t.user.name, handle: "@" + t.user.screen_name, verified: Boolean(t.user.is_blue_verified || t.user.verified),
    text: twText(t), publishedAt: when, ago: ago(when), lang: t.lang, likes: t.favorite_count, replies: t.conversation_count, media,
    quoted: q?.user ? { author: q.user.name, handle: "@" + q.user.screen_name, text: twText(q), url: `https://x.com/${q.user.screen_name}/status/${q.id_str}`, publishedAt: iso(q.created_at) ?? undefined } : null,
    replyTo: t.in_reply_to_screen_name ? "@" + t.in_reply_to_screen_name : null,
    source: "X public embed (cdn.syndication.twimg.com)",
  };
}

/** The 3 newest headlines that name a coin, for token_research. Empty on any failure. */
export async function coinHeadlines(name: string, symbol: string, n = 3): Promise<NewsItem[]> {
  const r = await news({ coin: symbol.length >= 2 ? symbol : undefined, project: name && name.toLowerCase() !== symbol.toLowerCase() ? name : undefined, limit: n }).catch(() => null);
  return r?.items.filter((i) => i.source !== "Hacker News").slice(0, n) ?? [];
}
