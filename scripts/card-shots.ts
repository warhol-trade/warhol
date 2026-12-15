/**
 * Card shots for the site showcase (public/showcase/<key>-<theme>.webp, a 1400x897 Claude window) and the
 * README (docs/img/chat/<key>-<theme>.webp, the chat column cropped out of it).
 *
 * The card is the real one (lib/card.ts), running in an iframe exactly as Claude hosts it: this page answers
 * its MCP Apps handshake (ui/initialize with the theme) and sends it a tool result. Headless Chrome takes the shot.
 *
 *   node --import tsx scripts/card-shots.ts pm          # one scene, light and dark
 *   node --import tsx scripts/card-shots.ts             # every scene in SCENES
 *   GAP_JSON=file.json   to shoot the World vs Phoenix card from a saved market_gap result (its "gap" field)
 * Needs Google Chrome and python3 with Pillow.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cardHtml } from "../packages/core/src/card";

const ROOT = resolve(import.meta.dirname, "..");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1400, H = 897;

type Scene = { title: string; ask: string; used: string; result: Record<string, unknown>; reply: string; recents?: string[] };

/** Scenes use real tool results (ids and prices from live runs); only the expiry is moved so the card reads "valid 98 s". */
/** A scene from a real tool result collected by scripts/card-samples.ts (apps/web/lib/card-samples.json). */
const fromSample = (key: string, title: string, used: string, reply: string): Scene => {
  const d = JSON.parse(readFileSync(join(ROOT, "apps/web/lib/card-samples.json"), "utf8")) as { samples: { key: string; ask: string; result: Record<string, unknown> }[] };
  const sm = d.samples.find((x) => x.key === key);
  if (!sm) throw new Error(`no sample ${key}: run scripts/card-samples.ts`);
  const r = JSON.parse(JSON.stringify(sm.result)) as { structuredContent?: { intent?: { expiresAt?: string } } };
  if (r.structuredContent?.intent) r.structuredContent.intent.expiresAt = new Date(Date.now() + 98_500).toISOString();
  return { title, ask: sm.ask, used, result: r as Record<string, unknown>, reply };
};

const SCENES: Record<string, () => Scene | Promise<Scene>> = {
  news: () => fromSample("news", "BNB news today", "Get crypto news", "Upbit listing BNB is the big story today, picked up by news sites and Telegram. Each headline links to the original. Want the Binance Telegram too?"),
  bet42: () => fromSample("bet42", "42 crypto race", "Prepare a bet", "BTC is one of six coins in 42's race to Dec 31. If it gains the most, each token pays out. Hold Confirm to buy."),
  hertzflow: () => fromSample("hertzflow", "Long BTC on HertzFlow", "Prepare a perp order", "HertzFlow on BNB Chain, margin in USD1. Liquidation price and keeper fee are on the card. Hold Confirm to open."),
  launch_four: () => fromSample("launch_four", "Launch on Four.meme", "Prepare a launch", "Banana goes live on Four.meme, priced in BNB. Add a first buy if you want one. Hold Confirm to launch."),
  bnb: () => fromSample("lend_lista", "Earn on BNB Chain", "Prepare a lending deposit", "Lista's Saturn USDT vault pays the most right now, most of it in LISTA rewards. Hold Confirm to deposit; withdraw any time."),
  yields: () => fromSample("yields", "Best USDT yield on BNB", "Find yields", "The top two are newer protocols, so check their risk. <b>Lista</b>, <b>Venus</b> and <b>Aave</b> are one tap from here: say which and I'll make the card."),
  curve: () => fromSample("four", "Four.meme coin", "Prepare a swap", "This coin is still on Four.meme's bonding curve, so it trades there until it fills. A brand-new coin: buys are capped at $25. Hold Confirm to buy."),
  pm: () => ({
    title: "BTC 15-min bet",
    ask: "Bet $1 that BTC is down in the next 15 minutes",
    used: "Prepare a prediction market bet",
    reply: "Card's ready: <b>NO at 58¢</b> pays about <b>$1.72</b> if Bitcoin closes the window lower. Hold Confirm to place it.",
    result: {
      structuredContent: {
        view: "intent",
        intent: {
          id: "int_CJvszmmPTuXC", kind: "bet", status: "needs_confirmation", reason: null, usd: 1,
          params: { usd: 1, side: "no", marketId: "WXBTC15M-26DEC072230-15" },
          quote: {
            venue: "World", provider: "world", marketId: "WXBTC15M-26DEC072230-15", eventTicker: "WXBTC15M-26DEC072230",
            title: "BTC price up in next 15 mins?", eventTitle: "BTC Up or Down - 15 Minutes", side: "no", image: "https://m.world.xyz/img/BTC.png",
            price: 0.5806583853167753, impliedPct: 58.06583853167753, contracts: 1.722183, minContracts: 1.636074, payoutIfWinUsd: 1.722183, profitIfWinUsd: 0.722183,
            impactPct: 0, closeTime: "2026-12-07T22:45:00.000Z", payWith: "USDC", gasNeedSol: 0.0061, autoConvert: null,
            gasNote: "0.0460 SOL covers network fees", source: "World (api.world.xyz)", asOf: "2026-12-07T22:30:17.550Z",
            checks: [
              { ok: true, name: "Agent active", detail: "Not paused" },
              { ok: true, name: "Market", detail: "BTC price up in next 15 mins? is open on World" },
              { ok: true, name: "Per action", detail: "$1.00 of $200.00 allowed per action" },
              { ok: true, name: "Today", detail: "$1.00 of $500.00 per 24h" },
              { ok: true, name: "Price impact", detail: "0.00% on World (max 5%)" },
              { ok: true, name: "Balance", detail: "$5.19 USDC available, $1.00 needed" },
              { ok: true, name: "Fees", detail: "0.0460 SOL covers network fees" },
            ],
          },
          checks: [], signature: null, explorer: null, error: null,
          expiresAt: new Date(Date.now() + 98_500).toISOString(), createdAt: "2026-12-07T22:30:17.553Z", agent: "Claude",
        },
      },
      _meta: { warhol: { confirmToken: "shot" } },
    },
  }),
  /** World vs Phoenix, live: `market_gap` for BTC over 15 minutes, computed when the shot is taken. */
  gap: async () => {
    // GAP_JSON: a market_gap result saved at a moment worth showing (a real disagreement); otherwise compute one now
    const gap = await import("../packages/core/src/gap");
    const g = process.env.GAP_JSON ? JSON.parse(readFileSync(process.env.GAP_JSON, "utf8")).gap : await gap.marketGap("BTC", 15);
    g.verdict = gap.verdictOf({ coin: g.coin, mid: g.world.pUp, pUp: g.phoenix.pUp, pick: g.pick, minutesLeft: g.window.minutesLeft, yesAsk: g.world.yesAsk, noAsk: g.world.noAsk, movePct: g.phoenix.movePct });
    return { title: "World vs Phoenix", ask: "World vs Phoenix on BTC this window: where do they disagree?",
      used: "World vs Phoenix",
      reply: `World <b>${Math.round((g.world.pUp ?? 0) * 100)}%</b> up, Phoenix <b>${Math.round(g.phoenix.pUp * 100)}%</b>: ${g.pick ? `${g.pick.side.toUpperCase()} looks cheap at ${Math.round(g.pick.price * 100)}¢.` : "a gap, but World's spread eats it."}`,
      result: { structuredContent: { view: "gap", ...g } } };
  },
  /** A button on the World vs Phoenix card keeps the comparison and adds the trade card under it. */
  stack: async () => {
    const gap = await import("../packages/core/src/gap");
    const { gap: g, intent } = JSON.parse(readFileSync(process.env.COMBO_JSON!, "utf8"));
    g.verdict = gap.verdictOf({ coin: g.coin, mid: g.world.pUp, pUp: g.phoenix.pUp, pick: g.pick, minutesLeft: g.window.minutesLeft, yesAsk: g.world.yesAsk, noAsk: g.world.noAsk, movePct: g.phoenix.movePct });
    const it = { ...intent, status: "needs_confirmation", reason: null, quote: { ...intent.quote, funding: null }, expiresAt: new Date(Date.now() + 98_500).toISOString() };
    return { title: "World vs Phoenix", ask: "World vs Phoenix on BTC this window", used: "World vs Phoenix", reply: "",
      result: { structuredContent: { view: "intent", intent: it, parentGap: { view: "gap", ...g } }, _meta: { warhol: { confirmToken: "shot" } } } };
  },
  /** Two trades, one Confirm: a combo card built from a real prepare_combo result saved in COMBO_JSON. */
  combo: async () => {
    const { intent } = JSON.parse(readFileSync(process.env.COMBO_JSON!, "utf8"));
    const it = { ...intent, status: "needs_confirmation", reason: null, quote: { ...intent.quote, funding: null }, expiresAt: new Date(Date.now() + 98_500).toISOString() };
    return { title: "World + Phoenix", ask: "Bet $1 on it and go long BTC 3x with $3 on Phoenix, one card", used: "Prepare a World bet and a Phoenix perp together",
      reply: "Card's ready: both trades, one Hold to confirm.", result: { structuredContent: { view: "intent", intent: it }, _meta: { warhol: { confirmToken: "shot" } } } };
  },
};

const RECENTS = ["SOL long, 3x", "Buy BONK", "Kamino USDC", "Launch BNVDA", "", "Trending on pump.fun"];

/** JSON for inside a <script>: the card is a whole HTML page, and its own "</script>" would end ours. */
const inline = (v: unknown) => JSON.stringify(v).replace(/<\//g, "<\\/");

function page(s: Scene, theme: "light" | "dark"): string {
  const card = cardHtml(process.env.CARD_PUBLIC_URL ?? "https://warhol.trade");
  const recents = RECENTS.map((r) => r || s.title);
  const font = (f: string) => `url("file://${join(ROOT, "packages/core/fonts", f)}")`;
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:${font("Inter-Regular.ttf")};font-weight:400}
@font-face{font-family:Inter;src:${font("Inter-Bold.ttf")};font-weight:600 700}
:root{--bg:#faf9f5;--side:#f3f2ec;--ink:#1f1e1d;--mute:#6b6a66;--line:#e6e4dc;--bubble:#efeee6;--sel:#e9e7de;--compose:#fff;--send:#e8a48a}
[data-theme=dark]{--bg:#262624;--side:#1f1e1d;--ink:#ecebe6;--mute:#a3a29d;--line:#3a3936;--bubble:#141413;--sel:#33322f;--compose:#30302e;--send:#b9674d}
*{box-sizing:border-box;margin:0}
html{background:#0d0d0d}
body{border-radius:12px;width:${W}px;height:${H}px;overflow:hidden;background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;display:flex}
aside{width:271px;flex:none;background:var(--side);border-right:1px solid var(--line);padding:18px 14px;display:flex;flex-direction:column}
.logo{font:400 22px Georgia,'Times New Roman',serif;margin:2px 8px 26px}
.nav{display:flex;align-items:center;gap:10px;padding:7px 8px;font-size:15.5px}
.plus{width:24px;height:24px;border-radius:50%;background:#d97757;color:#fff;display:grid;place-items:center;font-size:17px;line-height:1}
.lab{color:var(--mute);font-size:13px;margin:22px 8px 6px}
.rec{padding:7px 8px;border-radius:9px;font-size:15.5px;margin-bottom:2px}.rec.on{background:var(--sel)}
.me{margin-top:auto;border-top:1px solid var(--line);padding:16px 8px 0;display:flex;gap:10px;align-items:center}
.av{width:30px;height:30px;border-radius:50%;background:#7c6ae8;color:#fff;display:grid;place-items:center;font-weight:600}
.me small{display:block;color:var(--mute);font-size:12.5px;line-height:1.2}
main{flex:1;position:relative}
.top{height:56px;display:flex;align-items:center;justify-content:space-between;padding:0 22px}
.share{border:1px solid var(--line);border-radius:8px;padding:5px 13px;color:var(--mute);font-size:14px}
.col{position:absolute;left:195px;width:742px;top:72px}
.ask{margin-left:auto;width:max-content;max-width:520px;background:var(--bubble);border-radius:18px;padding:12px 16px;font-size:16px}
.used{color:var(--mute);margin:20px 0 10px;font-size:15px}.used b{color:var(--ink);font-weight:400}
.moon{display:inline-block;vertical-align:-1px;margin-right:9px;width:11px;height:11px;border-radius:50%;box-shadow:inset -3px 2px 0 0 #c6962b}
/* the 7 Dec shots show the card at 1.1x, as Claude draws it on a large screen */
iframe{display:block;width:100%;zoom:1.1;border:0;border-radius:16px;height:400px;background:transparent}
.reply{margin-top:22px;font:17px/1.65 Georgia,'Times New Roman',serif}
.compose{position:absolute;left:192px;width:746px;bottom:18px;height:96px;background:var(--compose);border:1px solid var(--line);border-radius:20px;padding:14px 16px;color:var(--mute);font-size:16.5px;box-shadow:0 2px 8px rgba(0,0,0,.05)}
.compose .p{position:absolute;left:14px;bottom:12px;width:32px;height:32px;border:1px solid var(--line);border-radius:9px;display:grid;place-items:center;font-size:17px}
.compose .s{position:absolute;right:14px;bottom:12px;width:34px;height:34px;border-radius:9px;background:var(--send);color:#fff;display:grid;place-items:center}
</style></head><body>
<aside><div class="logo">Claude</div>
<div class="nav"><span class="plus">+</span>New chat</div><div class="nav">Chats</div><div class="nav">Projects</div>
<div class="lab">Recents</div>${recents.map((r) => `<div class="rec ${r === s.title ? "on" : ""}">${r}</div>`).join("")}
<div class="me"><span class="av">A</span><div>Alex<small>Pro plan</small></div></div></aside>
<main><div class="top"><span>${s.title}</span><span class="share">Share</span></div>
<div class="col"><div class="ask">${s.ask}</div>
<div class="used"><span class="moon"></span>Used <b>Warhol</b>: ${s.used}</div>
<iframe id="card"></iframe><div class="reply">${s.reply}</div></div>
<div class="compose">Reply to Claude<span class="p">+</span><span class="s">&uarr;</span></div></main>
<script>
const f=document.getElementById("card");const result=${inline(s.result)};
window.addEventListener("message",(e)=>{const m=e.data;if(!m||m.jsonrpc!=="2.0")return;
 if(m.method==="ui/initialize"){f.contentWindow.postMessage({jsonrpc:"2.0",id:m.id,result:{hostContext:{theme:"${theme}"}}},"*");
  setTimeout(()=>f.contentWindow.postMessage({jsonrpc:"2.0",method:"ui/notifications/tool-result",params:result},"*"),50);return}
 if(m.method==="ui/notifications/size-changed"&&m.params.height>40)f.style.height=m.params.height+"px";
 else if(m.id!=null)f.contentWindow.postMessage({jsonrpc:"2.0",id:m.id,result:{}},"*")});
f.srcdoc=${inline(card)};
</script></body></html>`;
}

async function shoot(key: string) {
  const s = await SCENES[key]();
  const dir = mkdtempSync(join(tmpdir(), "warhol-shot-"));
  for (const theme of ["light", "dark"] as const) {
    const html = join(dir, `${key}-${theme}.html`), png = join(dir, `${key}-${theme}.png`);
    writeFileSync(html, page(s, theme));
    execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", `--window-size=${W},${H}`,
      "--force-device-scale-factor=1", "--virtual-time-budget=8000", `--screenshot=${png}`, `file://${html}`], { stdio: "ignore" });
    readFileSync(png); // fails loudly when Chrome wrote nothing
    // README: the chat column, from the question down to the end of Claude's reply
    const crop = join(dir, `${key}-${theme}-col.png`);
    execFileSync("python3", ["-I", "-c", `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB"); bg = im.getpixel((1380, 700))
x0, x1, y0 = 445, 1225, 52
bottom = y0
for y in range(y0, 770):
    if any(sum(abs(a - b) for a, b in zip(im.getpixel((x, y)), bg)) > 30 for x in range(x0, x1, 3)): bottom = y
im.crop((x0, y0, x1, min(bottom + 30, 780))).save(sys.argv[2])`, png, crop]);
    const webp = (src: string, out: string) => execFileSync("python3", ["-I", "-c", "import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=90, method=6)", src, out]);
    webp(png, join(ROOT, "apps/web/public/showcase", `${key}-${theme}.webp`));
    webp(crop, join(ROOT, "docs/img/chat", `${key}-${theme}.webp`));
    console.log(`${key}-${theme}: public/showcase and docs/img/chat written`);
  }
}

const want = process.argv[2];
for (const key of want ? [want] : Object.keys(SCENES)) await shoot(key);
