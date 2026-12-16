"use client";

import { useEffect, useState } from "react";

/** One wallet, every move: a list on the left, the real in-chat card on the right (Hermit-style). */
const BASE = [
  { key: "perps", title: "Perps", line: "Long or short 100+ markets.", body: "SOL, BTC, memecoins, stocks and gold on Phoenix, with leverage, take-profit and stop-loss. Limits and a CoinGecko price check run before you see the card.", img: "perps", live: true },
  { key: "pm", title: "Prediction markets", line: "Bet on what happens next.", body: "World markets, native to Solana: crypto up or down every 5 minutes, sports, politics. Buy YES or NO from $1, sell any time, and win here.", img: "pm", live: true },
  { key: "gap", title: "World vs Phoenix", line: "Where the markets disagree.", body: "World's odds that BTC closes the hour up, next to what Phoenix's perp market implies, with funding, open interest and the cheap side. Then bet and trade the perp on one card, one Confirm.", img: "gap", live: true },
  { key: "news", title: "News and social", line: "What's happening, from every source.", body: "Headlines from 18 free crypto sources, Binance announcements, public Telegram channels and any X post you paste, each with its source, time and a link to the original. Same story from five outlets shows once.", img: "news", live: true },
  { key: "coins", title: "Trending coins", line: "What's pumping, right now.", body: "Trending, new and top pump.fun coins with market cap, age and how close each is to graduating. Buy one by its address, capped at $25 while it is new.", img: "coins", live: true },
  { key: "bet42", title: "BNB prediction markets", line: "predict.fun, 42, Myriad and Probable.", body: "Bet YES or NO on BNB Chain's prediction markets in USDT, sell before they close, and claim winnings from 42 on one card. Thin order books are flagged before you bet.", img: "bet42", live: true },
  { key: "hertzflow", title: "BNB perps", line: "HertzFlow: BTC, ETH, BNB and gold.", body: "Long or short on BNB Chain with USD1 margin, liquidation price and keeper fee on the card. Warhol turns your USDT into USD1 first if it has to.", img: "hertzflow", live: true },
  { key: "swap", title: "Swap", line: "Any Solana token, best route.", body: "Buy or sell anything through Jupiter, routed across Raydium, Orca, Meteora and Pump. No SOL needed: Warhol covers the network fee from your USDC.", img: "swap", live: true },
  { key: "build", title: "Launch", line: "A new coin, from a sentence.", body: "Name it, give it a ticker and an image, and it goes live on pump.fun. Pair it with SOL, USDC or a stock like NVDAx or TSLAx.", img: "build", live: true },
  { key: "launch_four", title: "Launch on BNB Chain", line: "Four.meme and Flap, from a sentence.", body: "Name it and it goes live on Four.meme or Flap, priced in BNB, with an optional first buy. Or launch the same coin everywhere, one card per launchpad.", img: "launch_four", live: true },
  { key: "defi", title: "Earn", line: "Lend and stake in one line.", body: "Lend USDC or SOL on Kamino at live rates, or stake SOL into JitoSOL, JupSOL, mSOL, bSOL or INF. Withdraw any time.", img: "defi", live: true },
  { key: "bnb", title: "Earn on BNB Chain", line: "Lista, Venus and Aave, one card.", body: "Lend BNB, USDT, USDC, USD1 or U in Lista's vaults, or USDT on Venus and Aave, at live rates with LISTA rewards shown. BNB goes in and comes out as BNB. Withdraw any time.", img: "bnb", live: true },
  { key: "yields", title: "Yield finder", line: "The best rate, on any chain.", body: "Every yield on BNB Chain, Base, Solana and five more chains from DefiLlama, with risks flagged and a one-tap card where Warhol can do it for you.", img: "yields", live: true },
  { key: "curve", title: "BNB memecoins", line: "Four.meme and Flap, on the curve.", body: "Buy or sell a coin still on its Four.meme or Flap bonding curve by pasting its address. Capped at $25 a buy, because new coins are risky.", img: "curve", live: true },
  { key: "dash", title: "Your dashboard", line: "Every move, one place.", body: "Balance, allocation, open positions, today's budget and every move your AI made, live at warhol.trade/app. Shown with sample data.", img: "dashboard", live: true },
  { key: "dca", title: "Limit orders and DCA", line: "Buy the dip, or a little every day.", body: "Buy when a coin drops to your price, take profit, set a stop loss, or buy a little every hour, day or week. You approve once and it runs on its own. Cancel any time and the rest comes back.", img: "dca", live: true },
];

/** The right shot for the site's theme: light and dark versions, swapped by CSS. */
function Shot({ img, title, alt }: { img: string; title: string; alt: string }) {
  return (
    <>
      <img className="sc-lt" src={`/showcase/${img}-light.webp`} alt={alt.replace("{t}", title)} />
      <img className="sc-dk" src={`/showcase/${img}-dark.webp`} alt={alt.replace("{t}", title)} />
    </>
  );
}

export function Showcase({ items: words, comingSoon = "Coming soon", inClaude = "{t} in Claude" }: { items?: { key: string; title: string; line: string; body: string }[]; comingSoon?: string; inClaude?: string } = {}) {
  // the words come from the page language; the pictures and order stay ITEMS'
  const ITEMS = BASE.map((x) => { const w = words?.find((v) => v.key === x.key); return w ? { ...x, title: w.title, line: w.line, body: w.body } : x; });
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (hold || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const live = ITEMS.map((x, k) => (x.live ? k : -1)).filter((k) => k >= 0);
    const t = setInterval(() => setI((v) => live[(live.indexOf(v) + 1) % live.length]), 5200);
    return () => clearInterval(t);
  }, [hold]);
  const cur = ITEMS[i];
  return (
    <div className="sc">
      <ul className="sc-list">
        {ITEMS.map((it, k) => (
          <li key={it.key} className={k === i ? "on" : ""}>
            <button onClick={() => { if (it.live) { setI(k); setHold(true); } }} aria-expanded={k === i} disabled={!it.live} className={it.live ? "" : "sc-off"}>
              <span className="sc-t">{it.title}{!it.live && <em>{comingSoon}</em>}</span>
              {k === i && <i className="sc-bar" key={`${k}-${hold}`} style={{ animationPlayState: hold ? "paused" : "running" }} />}
            </button>
            {k === i && (
              <div className="sc-body">
                <b>{it.line}</b>
                <p>{it.body}</p>
                <div className="sc-shot sc-mobile">{it.img ? <Shot img={it.img} title={it.title} alt={inClaude} /> : <Soon title={it.title} label={comingSoon} />}</div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="sc-stage">
        <div className="sc-shot" key={cur.key}>{cur.img ? <Shot img={cur.img} title={cur.title} alt={inClaude} /> : <Soon title={cur.title} label={comingSoon} />}</div>
      </div>
    </div>
  );
}

function Soon({ title, label }: { title: string; label: string }) {
  return (
    <div className="sc-soon">
      <img src="/brand/mark-light.svg" alt="" />
      <b>{title}</b>
      <span>{label}</span>
    </div>
  );
}
