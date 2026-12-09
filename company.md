# Warhol

## Overview: A private banker inside your AI chat, on Solana

Warhol gives **Claude and ChatGPT a Solana wallet**. Add one connector (`https://warhol.trade/mcp`) and the AI you
already talk to can **research any coin and act on Solana mainnet**.

You type what you want in plain words, for example:

- "Long SOL with $10 at 3x, take profit at $66, stop at $56."
- "What does World say about BTC this hour vs Phoenix? Bet the cheap side and go long on one card."
- "DCA $10 a day into SOL, and put a 5% trailing stop on my position."
- "Launch a coin called Banana, ticker BNNA, and find it a logo."

The AI **prepares every move** and shows a card in the chat. **You hold Confirm**, and it is done. The AI can never
sign on its own.

Our goal: **a private banker for everyone**. JPMorgan's private bank wants $10,000,000 before it watches markets for
you. Warhol starts at **$1**.

## Pain point: AI can tell you what to do with your money, but it can't do it

People already ask AI about money. Three in four investors ask AI what to do with their money (SoFi survey), and
ChatGPT has more than **1 billion weekly users**.

An AI can already do most of a private banker's job, and some things a banker can't:

- watch every market at 3 am,
- check World's odds against Phoenix perps every 5 minutes and catch where they disagree,
- buy your DCA every day without forgetting,
- move your trailing stop as soon as the price does.

But **the AI can only talk. It can't spend a dollar.** To act on its answer you copy numbers into an exchange, juggle
wallets and gas, and hope the price it quoted was real. Handing an AI your keys is worse.

**So we gave the AI a wallet**, with your limits and your Confirm between the AI and the money.

## What we built: One MCP, 37 tools, the whole Solana market in one chat

- **One remote MCP server** that works in Claude, Claude Code and ChatGPT. Sign in with Google, X, email or a Solana
  wallet; a wallet is made for you.
- **Research on any chain**, every number with its source and time: CoinGecko trending coins and pools, token data,
  prices, pump.fun lists, and candle charts with SMA, EMA, Bollinger, VWAP, RSI and MACD drawn in the chat.
- **Act on Solana:**
  - **Phoenix perps**: 115+ markets incl. memecoins, stocks and gold, with take profit and stop loss.
  - **World prediction markets**: bet YES or NO from $1, sell any time; tap any market in the list to bet.
  - **World vs Phoenix**: `market_gap` puts World's crowd odds next to the probability Phoenix's perp market implies,
    and `prepare_combo` places the bet and the perp on **one card with one Confirm**.
  - **Jupiter** swaps for any token, limit and stop orders, and DCA; **liquid staking** (JitoSOL, JupSOL, mSOL, bSOL,
    INF); **Kamino** lending; **pump.fun launches** with a logo the AI finds or draws; sends to any address.
- **Automations**: approve once, and Warhol runs perp DCA, price or %-move entries, stop losses, take profits,
  **trailing stops**, scheduled launches and recurring bets, each round inside your limits.
- **Money in from anywhere**: Solana, or Base, Ethereum, Arbitrum, Optimism, Polygon and BNB Chain through Relay. No SOL
  needed for fees: Warhol covers gas from a few cents of USDC.
- **Safety by design**: the model only *prepares*; signing lives behind a card-only tool it cannot call. Per-trade and
  daily limits, a CoinGecko price check before the card and again at Confirm, and a hold-to-confirm card.
  [How it works](AGENTS.md#safety-model).

## Progress: Built and live on mainnet in six days

- **Live since 3 Dec 2026** at [warhol.trade](https://warhol.trade). **114 commits**, open source.
- **63 sign-ups** in the first six days. **40 users** had their AI prepare a move, and Claude prepared **390+ cards**.
- **69 mainnet transactions** across perps, bets, swaps, orders, lending, launches, sends and automations; test runs
  with transaction links are in [docs/TESTS.md](docs/TESTS.md).
- Submitted to the **Solana Perps & Prediction Markets** hackathon
  ([release](https://github.com/warhol-trade/warhol/releases/tag/hackathon-2026-12-08)).

## Product: Live in Claude today

<p>
<img src="public/showcase/perps-light.webp" width="49%" alt="Claude preparing a 3x SOL long on Phoenix with a hold-to-confirm card.">
<img src="public/showcase/gap-light.webp" width="49%" alt="World vs Phoenix: World's odds next to what Phoenix perps imply, with buttons to bet the cheap side.">
<img src="public/showcase/combo-light.webp" width="49%" alt="A World bet and a Phoenix perp on one card with one Confirm.">
<img src="public/showcase/auto-light.webp" width="49%" alt="An automation approved once on a card.">
</p>

Try it: [warhol.trade](https://warhol.trade) (connector: `https://warhol.trade/mcp`) ·
[Demo](https://x.com/MrRyanChi/status/2130358466195702252)

## Revenue model: Fees on what the AI does, licences for apps that want it

Private banks charge a percentage of assets. Exchanges and wallets charge per trade. Warhol can do both, at a size
that starts at $1. **The app is free today.**

**Users will pay for:**

- A small **fee on swaps, perps and bets** placed through Warhol.
- **Automations** beyond a free number of rounds a month.

**Businesses will pay for:**

- **Warhol for other AI apps and wallets**: our MCP, cards and limits engine inside their assistant, priced per monthly
  active user.
- **Order flow** for venues: Warhol routes AI-driven volume to Solana perps, prediction markets and DEXs.

## Team: Founders who have already built and scaled a trading agent

**[Ryan Chi](https://x.com/MrRyanChi)** ([site](https://www.ryanchi.com/))

- Won **2 private banking awards from HSBC** at university.
- Co-founded [insiders.bot](https://x.com/insidersdotbot), a prediction-market agent on Polymarket and Predict.fun.
  Peak **US$360K ARR** and **$1M+ monthly volume**.
- Guest lecturer on the **HKU MBA**.
- Co-president of **0xU Club**, Hong Kong's largest Web3 student group.
- **UPenn** (FranklinDAO) and **CUHK**.

**[Daksh Joshi](https://x.com/dakshbigshit)** ([LinkedIn](https://www.linkedin.com/in/joshidaksh/))

- Co-founded **insiders.bot** with Ryan, and **Sigmaboy.ai**.
- Technical BD at **Astralane** (low-latency trading infrastructure). Formerly **CPO at PublicAI**.
- Guest lecturer in **Solidity and DeFi** for a **CUHK Business School** master's course.
- CUHK finance and maths.

[warhol.trade](https://warhol.trade) · [Demo](https://x.com/MrRyanChi/status/2130358466195702252) ·
[GitHub](https://github.com/warhol-trade/warhol) · [X](https://x.com/WarholTrade)
