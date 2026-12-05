"use client";

import { useEffect, useState } from "react";

/** One wallet, every move: a list on the left, the real in-chat card on the right (Hermit-style). */
const ITEMS = [
  { key: "perps", title: "Perps", line: "Long or short 100+ markets.", body: "SOL, BTC, memecoins, stocks and gold on Phoenix, with leverage, take-profit and stop-loss. Limits and a CoinGecko price check run before you see the card.", img: "/showcase/perps.jpg", live: true },
  { key: "swap", title: "Swap", line: "Any Solana token, best route.", body: "Buy or sell anything through Jupiter, routed across Raydium, Orca, Meteora and Pump. The card shows price impact and the least you will get.", img: "/showcase/swap.jpg", live: true },
  { key: "defi", title: "Earn", line: "Lend and stake in one line.", body: "Kamino lending rates live in the chat, and SOL into JitoSOL, JupSOL, mSOL, bSOL or INF. Withdraw any time.", img: "/showcase/defi.jpg", live: true },
  { key: "build", title: "Launch", line: "A new coin, from a sentence.", body: "Name it, give it a ticker and an image, and it goes live on pump.fun with an optional first buy.", img: "/showcase/build.jpg", live: true },
  { key: "pm", title: "Prediction markets", line: "Bet on what happens next.", body: "Odds and positions on World's Solana prediction markets, confirmed the same way.", img: null, live: false },
  { key: "dca", title: "DCA", line: "Buy a little, every day.", body: "Standing orders your AI sets up and you approve once, inside your limits.", img: null, live: false },
];

export function Showcase() {
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (hold || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((v) => (v + 1) % ITEMS.length), 5200);
    return () => clearInterval(t);
  }, [hold]);
  const cur = ITEMS[i];
  return (
    <div className="sc">
      <ul className="sc-list">
        {ITEMS.map((it, k) => (
          <li key={it.key} className={k === i ? "on" : ""}>
            <button onClick={() => { setI(k); setHold(true); }} aria-expanded={k === i}>
              <span className="sc-t">{it.title}{!it.live && <em>Soon</em>}</span>
              {k === i && <i className="sc-bar" key={`${k}-${hold}`} style={{ animationPlayState: hold ? "paused" : "running" }} />}
            </button>
            {k === i && (
              <div className="sc-body">
                <b>{it.line}</b>
                <p>{it.body}</p>
                <div className="sc-shot sc-mobile">{it.img ? <img src={it.img} alt={`${it.title} card in the chat`} /> : <Soon title={it.title} />}</div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="sc-stage">
        <div className="sc-shot" key={cur.key}>{cur.img ? <img src={cur.img} alt={`${cur.title} card in the chat`} /> : <Soon title={cur.title} />}</div>
      </div>
    </div>
  );
}

function Soon({ title }: { title: string }) {
  return (
    <div className="sc-soon">
      <img src="/brand/mark-light.svg" alt="" />
      <b>{title}</b>
      <span>Coming soon</span>
    </div>
  );
}
