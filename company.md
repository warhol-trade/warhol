# Warhol

## Overview: A private banker inside your AI chat, on BNB Chain, Solana and six more chains

Warhol gives **Claude and ChatGPT a crypto wallet**. Add one connector (`https://warhol.trade/mcp`) and the AI you
already talk to can **research any coin and act on mainnet**: BNB Chain, Solana, Base, Ethereum, Arbitrum, Optimism,
Polygon and Robinhood Chain.

You type what you want in plain words, for example:

- "Long BTC 3x with $10 on HertzFlow, stop at $88,000."
- "Lend 20 USDT on Lista, or wherever the yield is best on BNB Chain."
- "Bet $2 on BTC in 42's crypto race, and buy 0.01 BNB of this Four.meme coin."
- "Send 50 USDT privately to this 0zk address."
- "Long SOL 5x with $10 every day for a month, with a 5% trailing stop."

The AI **prepares every move** and shows a card in the chat. **You hold Confirm**, and it is done. The AI can never
sign on its own.

Our goal: **a private banker for everyone**. JPMorgan's private bank wants $10,000,000 before it watches markets for
you. Warhol starts at **$1**.

## Pain point: AI can tell you what to do with your money, but it can't do it

People already ask AI about money. Three in four investors ask AI what to do with their money (SoFi survey), and
ChatGPT has more than **1 billion weekly users**.

An AI can already do most of a private banker's job, and some things a banker can't:

- watch every market at 3 am,
- compare yields across every lending app and move to the best one,
- check prediction-market odds against perp prices and catch where they disagree,
- buy your DCA every day without forgetting, and move your trailing stop as soon as the price does.

But **the AI can only talk. It can't spend a dollar.** To act on its answer you copy numbers into an exchange, juggle
wallets, chains and gas, and hope the price it quoted was real. Handing an AI your keys is worse.

**So we gave the AI a wallet**, with your limits and your Confirm between the AI and the money.

## What we built: One MCP, 50+ tools, 60+ apps, eight chains in one chat

- **One remote MCP server** that works in Claude, Claude Code, ChatGPT and Codex. Sign in with Google, X, email, a
  Solana wallet or an EVM wallet; a wallet is made for you, with one EVM address for every EVM chain and one Solana
  address.
- **BNB Chain, through the Warhol Router**: every BNB Chain move goes through one contract that records each trade on
  chain with the user and the venue (source verified on BscScan, Warhol's fee is 0).
  - **Perps**: Aster and HertzFlow, with take profit and stop loss.
  - **Prediction markets**: predict.fun, 42, Myriad and Probable.
  - **Swaps** on PancakeSwap; **lending** on Venus, Lista and Aave; native and liquid **BNB staking**; tokenized US
    stocks; **launches** on Four.meme and Flap, and buys on their bonding curves.
  - **Private sends** through Railgun: the recipient's 0zk address is not visible on chain.
- **Solana**: Phoenix perps, World prediction markets, Jupiter swaps, limit orders and DCA, liquid staking (JitoSOL,
  JupSOL, mSOL, bSOL, INF), Kamino lending and pump.fun launches.
- **Six more EVM chains**: swaps and bridges through Relay, Aave lending and sends. Money moves between any of them,
  including into Solana.
- **Research on any chain**, every number with its source and time: CoinGecko prices, trending coins and pools, token
  research, best yields for what you hold, news from 14+ outlets and Telegram channels, and candle charts with SMA, EMA,
  Bollinger, VWAP, RSI and MACD drawn in the chat.
- **One card, several moves**: a bet and a perp, or a bundle of trades, signed with one Confirm.
- **Automations**: approve once, and Warhol runs DCA, price or %-move entries, stop losses, take profits, trailing
  stops, scheduled launches and recurring bets, each round inside your limits.
- **Agent POV cards**: the AI shows its view of a market as a card you can act on. Each AI agent gets an on-chain
  identity (ERC-8004).
- **Points and invites**, and the site and cards in **six languages** (English, Chinese, Spanish, French, Japanese,
  Korean).
- **Safety by design**: the model only *prepares*; signing lives behind a card-only tool it cannot call, in a separate
  signer service that checks every intent is yours, confirmed and inside your limits. Per-trade and daily limits, a
  leverage cap, a CoinGecko price check before the card and again at Confirm, and a hold-to-confirm card. The servers
  have no open ports, and the database is backed up every hour. [How it works](AGENTS.md#safety-model).

## Progress: Live on mainnet since 3 December 2026

Live numbers, updated every minute: [metrics.warhol.trade](https://metrics.warhol.trade). As of 20 December 2026:

- **115 users**; 54 have connected an AI, signed in or traded.
- **872 completed moves** and **$52,095 volume** across 7 chains, 99% of it on BNB Chain.
- **7,404 AI tool calls**, from Claude, ChatGPT and Codex.
- **Warhol Router** (live since 15 December): 665 transactions, $51,428 volume, 18 wallets.
- **419 commits** in 18 days; open source at [github.com/warhol-trade/warhol](https://github.com/warhol-trade/warhol).
  Mainnet test runs with transaction links are in [docs/TESTS.md](docs/TESTS.md).

## Product: Live in Claude and ChatGPT today

<p>
<img src="apps/web/public/showcase/hertzflow-light.webp" width="49%" alt="Claude opening a 3x BTC long on HertzFlow, BNB Chain, with a hold-to-confirm card.">
<img src="apps/web/public/showcase/bnb-light.webp" width="49%" alt="Lending 20 USDT on Lista, BNB Chain.">
<img src="apps/web/public/showcase/bet42-light.webp" width="49%" alt="A $2 bet on BTC in 42's crypto race.">
<img src="apps/web/public/showcase/launch_four-light.webp" width="49%" alt="Launching a coin on Four.meme.">
</p>

Try it: [warhol.trade](https://warhol.trade) (connector: `https://warhol.trade/mcp`) ·
[Demo](https://x.com/MrRyanChi/status/2130358466195702252)

## Revenue model: Fees on what the AI does, licences for apps that want it

Private banks charge a percentage of assets. Exchanges and wallets charge per trade. Warhol can do both, at a size
that starts at $1. **The app is free today, and the Warhol Router's fee is 0.**

**Users will pay for:**

- A small **fee on swaps, perps and bets** placed through Warhol, taken on chain by the Warhol Router.
- **Automations** beyond a free number of rounds a month.

**Businesses will pay for:**

- **Warhol for other AI apps and wallets**: our MCP, cards and limits engine inside their assistant, priced per monthly
  active user.
- **Order flow** for venues: Warhol routes AI-driven volume to perps, prediction markets, DEXs and lending apps on BNB
  Chain, Solana and the EVM chains, and the Router proves on chain where each trade came from.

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

[warhol.trade](https://warhol.trade) · [Live metrics](https://metrics.warhol.trade) ·
[Demo](https://x.com/MrRyanChi/status/2130358466195702252) · [GitHub](https://github.com/warhol-trade/warhol) ·
[X](https://x.com/WarholTrade)
