<p align="center"><a href="https://warhol.trade"><img src="docs/img/banner.png" alt="Warhol: give your AI a wallet"></a></p>

<p align="center">
  <a href="https://warhol.trade"><img alt="Live at warhol.trade" src="docs/img/badges/live.svg"></a>
  <a href="https://warhol.trade/mcp"><img alt="MCP connector" src="docs/img/badges/mcp.svg"></a>
  <a href="https://warhol.trade/app"><img alt="Open the wallet" src="docs/img/badges/wallet.svg"></a>
  <a href="#add-it-in-30-seconds"><img alt="Works in Claude" src="docs/img/badges/claude.svg"></a>
  <a href="#add-it-in-30-seconds"><img alt="Works in ChatGPT" src="docs/img/badges/chatgpt.svg"></a>
  <a href="#chains"><img alt="BNB Chain mainnet" src="docs/img/badges/bnb.svg"></a>
  <a href="#chains"><img alt="Solana mainnet" src="docs/img/badges/solana.svg"></a>
  <a href="#data-sources"><img alt="Data by CoinGecko" src="docs/img/badges/coingecko.svg"></a>
</p>

<h3 align="center">One MCP for all of crypto. A wallet inside Claude and ChatGPT.</h3>
<p align="center">
  Research any coin on any chain. Trade perps, swap, bet, lend, stake, launch coins and run strategies<br>
  on BNB Chain, Solana and six more chains, across 60+ apps.<br>
  The AI prepares every move. <b>You hold Confirm on a card, right in the chat.</b>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/hertzflow-dark.webp">
    <img src="apps/web/public/showcase/hertzflow-light.webp" width="88%" alt="Claude opening a 3x BTC long on HertzFlow, BNB Chain, through Warhol, with a hold-to-confirm card">
  </picture>
</p>

<p align="center"><a href="https://metrics.warhol.trade"><picture><source media="(prefers-color-scheme: dark)" srcset="https://metrics.warhol.trade/kpis-dark.svg"><img src="https://metrics.warhol.trade/kpis-light.svg" alt="Warhol live: users, trades, volume, AI tool calls, active this week"></picture></a></p>

## Why

**Who it's for:** people who already ask Claude or ChatGPT about markets and want it to act, not just talk.

**The problem:** an AI can read every chart and still can't place a trade. To act on its answer you copy numbers into an exchange, juggle wallets, chains and gas, and hope the price it quoted was real. Giving an AI your keys is worse.

**What Warhol does:** one connector gives the AI a wallet of your own: one EVM address that works on BNB Chain, Base, Ethereum, Arbitrum, Optimism, Polygon and Robinhood Chain, and one Solana address. The AI researches with sourced data, then *prepares* a trade, a bet, a loan, a stake or a launch. Warhol checks it against your limits and the market price, and a card appears in the chat. Nothing moves until you hold Confirm.

## Add it in 30 seconds

| Where | How |
|---|---|
| **Claude** (web, desktop, mobile) | Settings → Connectors → Add custom connector → `https://warhol.trade/mcp` |
| **Claude Code** | `claude mcp add --transport http warhol https://warhol.trade/mcp`, or `/plugin marketplace add warhol-trade/warhol` then `/plugin install warhol@warhol` |
| **ChatGPT** | Settings → Apps → Developer mode → Create app → `https://warhol.trade/mcp` |
| **Your wallet** | [warhol.trade/app](https://warhol.trade/app): sign in with Google, X, email, a Solana wallet (Phantom, Solflare) or an EVM wallet (MetaMask, Trust Wallet) |

Sign in once and your wallets are made for you. Send USDC, USDT, SOL, BNB or ETH from any supported chain; a card shows exactly what to send when a move needs more.

## See it in Claude

<table>
<tr>
<td width="50%" valign="top"><b>Earn on BNB Chain</b><br><sub>"Lend 20 USDT on Lista"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/bnb-dark.webp"><img src="apps/web/public/showcase/bnb-light.webp" alt="Lista lending card on BNB Chain"></picture></td>
<td width="50%" valign="top"><b>Best yield for what you hold</b><br><sub>"Best yield for my USDT on BNB"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/yields-dark.webp"><img src="apps/web/public/showcase/yields-light.webp" alt="Best USDT yields on BNB Chain, each with the Warhol action that takes it"></picture></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Perps on BNB Chain</b><br><sub>"Long BTC 3x with $10 on HertzFlow"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/hertzflow-dark.webp"><img src="apps/web/public/showcase/hertzflow-light.webp" alt="HertzFlow perp card"></picture></td>
<td width="50%" valign="top"><b>Prediction markets on BNB Chain</b><br><sub>"Bet $2 on BTC in 42's crypto race"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/bet42-dark.webp"><img src="apps/web/public/showcase/bet42-light.webp" alt="42 prediction bet card"></picture></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Buy a coin on its bonding curve</b><br><sub>"Buy 0.01 BNB of 0x…ffff"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/curve-dark.webp"><img src="apps/web/public/showcase/curve-light.webp" alt="Four.meme bonding-curve buy card"></picture></td>
<td width="50%" valign="top"><b>Launch on Four.meme</b><br><sub>"Launch Banana on Four.meme"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/launch_four-dark.webp"><img src="apps/web/public/showcase/launch_four-light.webp" alt="Four.meme launch card"></picture></td>
</tr>
<tr>
<td width="50%" valign="top"><b>World vs Phoenix on Solana</b><br><sub>"Where do World and Phoenix disagree on BTC?"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/gap-dark.webp"><img src="docs/img/chat/gap-light.webp" alt="World odds next to what Phoenix perps imply"></picture></td>
<td width="50%" valign="top"><b>Two trades, one Confirm</b><br><sub>"Bet $1 on it and go long BTC 3x with $3 on Phoenix, one card"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/combo-dark.webp"><img src="docs/img/chat/combo-light.webp" alt="A World bet and a Phoenix perp on one card"></picture></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Perp DCA, approved once</b><br><sub>"Long SOL 5x with $10 every day for a month"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/auto-dark.webp"><img src="docs/img/chat/auto-light.webp" alt="Perp DCA automation card"></picture></td>
<td width="50%" valign="top"><b>Launch a coin, with a logo Claude draws</b><br><sub>"Launch a coin called Warhol and draw it a logo"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/logo-dark.webp"><img src="docs/img/chat/logo-light.webp" alt="Launch card with a custom image"></picture></td>
</tr>
</table>

<p align="center"><img src="docs/directory/3-chart.png" width="49%" alt="SOL chart with EMA and RSI drawn in the chat"> <img src="docs/directory/4-funding.png" width="49%" alt="Card asking for exactly the money it needs"></p>
<p align="center"><sub>Charts with indicators drawn in the chat · a short wallet shows exactly what to send and turns into a Confirm card when it lands</sub></p>

### And the wallet on the web

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/showcase/dashboard-dark.webp">
    <img src="apps/web/public/showcase/dashboard-light.webp" width="88%" alt="warhol.trade dashboard: balance, allocation, today's budget, recent activity">
  </picture>
</p>

[warhol.trade/app](https://warhol.trade/app): balance and allocation across chains, every move your AI made, running automations with a Stop button, connected AIs, approvals, 60+ apps you can switch on or off, your limits, points and the leaderboard. The site is in English, 中文, Español, Français, 日本語 and 한국어.

## Chains

<table align="center">
<tr><th>Chain</th><th align="left">What runs there</th></tr>
<tr>
<td align="center" width="190"><img src="apps/web/public/chains/bnb.png" height="36" alt=""><br><b>BNB Chain</b></td>
<td><b>Perps</b>&ensp;<img src="apps/web/public/partners/aster.png" height="18" alt="">&nbsp;Aster &nbsp;·&nbsp; <img src="apps/web/public/partners/hertzflow.png" height="18" alt="">&nbsp;HertzFlow<br><b>Predictions</b>&ensp;<img src="apps/web/public/partners/predict.png" height="18" alt="">&nbsp;predict.fun &nbsp;·&nbsp; <img src="apps/web/public/partners/42.png" height="18" alt="">&nbsp;42 &nbsp;·&nbsp; <img src="apps/web/public/partners/myriad.png" height="18" alt="">&nbsp;Myriad &nbsp;·&nbsp; <img src="apps/web/public/partners/probable.png" height="18" alt="">&nbsp;Probable<br><b>Swaps</b>&ensp;<img src="apps/web/public/partners/pancakeswap.png" height="18" alt="">&nbsp;PancakeSwap, through the Warhol Router<br><b>Lending</b>&ensp;<img src="apps/web/public/partners/venus.png" height="18" alt="">&nbsp;Venus &nbsp;·&nbsp; <img src="apps/web/public/partners/lista.png" height="18" alt="">&nbsp;Lista &nbsp;·&nbsp; <img src="apps/web/public/protocols/aave.png" height="18" alt="">&nbsp;Aave<br><b>Staking</b>&ensp;<img src="apps/web/public/chains/bnb.png" height="18" alt="">&nbsp;native and liquid BNB<br><b>Launches</b>&ensp;<img src="apps/web/public/partners/fourmeme.png" height="18" alt="">&nbsp;Four.meme &nbsp;·&nbsp; <img src="apps/web/public/partners/flap.png" height="18" alt="">&nbsp;Flap<br><b>Stocks</b>&ensp;tokenized US stocks</td>
</tr>
<tr>
<td align="center" width="190"><img src="apps/web/public/chains/solana.png" height="36" alt=""><br><b>Solana</b></td>
<td><b>Perps</b>&ensp;<img src="apps/web/public/protocols/phoenix.png" height="18" alt="">&nbsp;Phoenix<br><b>Predictions</b>&ensp;<img src="apps/web/public/protocols/world.png" height="18" alt="">&nbsp;World<br><b>Swaps</b>&ensp;<img src="apps/web/public/protocols/jupiter.png" height="18" alt="">&nbsp;Jupiter swaps, limit orders and DCA<br><b>Lending</b>&ensp;<img src="apps/web/public/protocols/kamino.png" height="18" alt="">&nbsp;Kamino<br><b>Staking</b>&ensp;<img src="apps/web/public/protocols/jito.png" height="18" alt="">&nbsp;JitoSOL &nbsp;·&nbsp; <img src="apps/web/public/protocols/marinade.png" height="18" alt="">&nbsp;mSOL &nbsp;·&nbsp; JupSOL, bSOL, INF<br><b>Launches</b>&ensp;<img src="apps/web/public/protocols/pump.png" height="18" alt="">&nbsp;pump.fun</td>
</tr>
<tr>
<td align="center" width="190"><img src="apps/web/public/chains/base.png" height="22" alt=""> <img src="apps/web/public/chains/ethereum.png" height="22" alt=""> <img src="apps/web/public/chains/arbitrum.png" height="22" alt=""> <img src="apps/web/public/chains/optimism.png" height="22" alt=""> <img src="apps/web/public/chains/polygon.png" height="22" alt=""> <img src="apps/web/public/chains/robinhood.svg" height="22" alt=""><br><b>Base, Ethereum, Arbitrum,<br>Optimism, Polygon,<br>Robinhood Chain</b></td>
<td><b>Swaps and bridges</b>&ensp;<img src="apps/web/public/protocols/relay.png" height="18" alt="">&nbsp;Relay<br><b>Lending</b>&ensp;<img src="apps/web/public/protocols/aave.png" height="18" alt="">&nbsp;Aave<br><b>Sends</b>&ensp;the same EVM address on every chain
</td>
</tr>
</table>

Money moves between chains, including into Solana, through Relay.

```mermaid
flowchart TB
  W(("Your Warhol wallet"))
  W --> EVM["One EVM address"]
  W --> SOL["Solana address"]
  EVM --> BNB["BNB Chain"]
  EVM --> L2["Base · Ethereum · Arbitrum<br>Optimism · Polygon · Robinhood Chain"]
  BNB --> B1["Aster · HertzFlow perps"] & B2["predict.fun · 42 · Myriad · Probable"] & B3["PancakeSwap via Warhol Router"] & B4["Venus · Lista · Aave"] & B5["BNB staking"] & B6["Four.meme · Flap"]
  L2 --> E1["Relay swaps and bridges · Aave"]
  SOL --> S1["Phoenix perps"] & S2["World bets"] & S3["Jupiter swaps, orders, DCA"] & S4["Kamino · liquid staking"] & S5["pump.fun"]
  EVM -. "Relay" .- SOL
```

## Everything it can do

**Research** (read only; every number comes with its source and time)

| Ask | Tools |
|---|---|
| "What's trending?", any coin on any chain, prices | `trending`, `token_research`, `price` |
| "Chart SOL on the 1h with the 20 EMA and RSI" (SMA, EMA, Bollinger, VWAP, RSI, MACD) | `chart` |
| pump.fun trending, new and top coins | `pump_coins` |
| Crypto news by coin, project or chain; one X or Telegram post read from its link | `news`, `read_post` |
| Perp markets, funding, open interest | `perp_markets` |
| Prediction markets and odds; World vs Phoenix for the same coin and window | `prediction_markets`, `partner_markets`, `market_gap` |
| Best yields for what you hold, lending rates, BNB staking | `find_yields`, `lending_rates`, `bnb_staking` |
| 313 BNB Chain projects, Warhol's partner apps, ERC-8004 agent identities | `bnb_projects`, `partners`, `agent_identity` |
| Wallet, positions, orders, automations, limits, points, the status of any move | `wallet`, `positions`, `orders`, `automations`, `get_limits`, `points`, `intent_status` |

**Act** (each one shows a card; nothing moves until you hold Confirm)

| Ask | Tools |
|---|---|
| "Long SOL with $10 at 3x, stop at $56" · "Long BTC 5x on Aster" · "close it" | `prepare_perp_order`, `prepare_close_position`, `prepare_aster_withdraw` |
| "Buy $5 of BONK" · "Swap 20 USDT to CAKE on BNB" · "Move my USDC from Base to Solana" | `prepare_swap` |
| "Bet $1 that BTC is down in 15 minutes" · "Bet $2 YES on predict.fun" · "sell my bet" | `prepare_bet`, `prepare_sell_bet` |
| "Bet on it and go long on Phoenix, one card" | `prepare_combo` |
| "Buy SOL if it drops to $55" · "DCA $10 a day into JUP" · "cancel that order" | `prepare_limit_order`, `prepare_dca`, `prepare_cancel_order` |
| "Stake 1 SOL as JitoSOL" · "Stake 1 BNB with a validator" | `prepare_stake`, `prepare_unstake`, `prepare_bnb_stake` |
| "Lend 50 USDC" on Kamino, Venus, Lista or Aave | `prepare_lend` |
| "Launch a coin called Banana" on pump.fun, Four.meme or Flap | `prepare_launch` |
| "Send 25 USDC to …" on any chain | `prepare_withdraw` |
| "Long SOL 5x with $10 every day", "trailing stop 5%" | `prepare_automation`, `stop_automation` |
| Money in | `deposit` |

**Card-only tools** (the model can't see or call them): `confirm_intent`, `cancel_intent`, `recheck_intent`, `save_address`, `set_launch_image`.

### Automations

Approve once on a card, and Warhol runs each round for you. Every round is a normal Warhol action with the same limits, leverage cap and price check.

- **Perp DCA:** long or short with $X every 15 min, 30 min, hour, 4 h, 12 h, day or week
- **Entries** at a price or after a % move; **exits** by price or PnL %, and **trailing stops** that follow the high
- **Scheduled launches**, **recurring prediction bets** and **lending rounds**
- A round that can't run is skipped and never leaves a card waiting. 3 skips in a row pause it. Stop any one from the chat or the website.

### Agent POV

Ask **"Make my Warhol POV card"** in your language (or `/warhol:pov` in Claude Code). Your assistant draws a personality card from what it knows about how you trade, in wide, square, portrait, story or social formats, with a public link and a social preview image.

## Safety model

- **Prepare, never sign.** Every money tool creates an *intent* and shows a card. Signing happens only through `confirm_intent`, which is hidden from the model (`_meta.ui.visibility: ["app"]`) and needs a one-time token only the card receives.
- **Hold to confirm.** The card shows the coin, the app, the chain, the amount, fees and your limit, and expires in about 2 minutes. Prices are checked again at confirm time.
- **Limits, checked in order:** agent paused → app switched on → leverage cap → per-trade limit ($200 default) → per-day limit ($500 default) → CoinGecko price check → price impact → liquidity → balance. Prediction bets also need time left before the close and a sane price.
- **Keys live in their own process.** Wallet keys are encrypted (AES-256-GCM) and only a separate signer service can decrypt them. It signs nothing unless the database holds a confirmed intent of that user, inside their limits, at that moment. The website and the API never hold a key.
- **Sends show the whole address** on the card, flag a first-time address, and refuse a token contract, a program or the wallet itself.
- **Disconnect** any AI from the dashboard and its access ends immediately. **Pause all agents** with one switch.

### Life of a trade

```mermaid
sequenceDiagram
  actor You
  participant AI as Claude / ChatGPT
  participant W as Warhol API
  participant S as Signer
  participant C as Chain
  You->>AI: "Long BTC 3x with $10 on HertzFlow"
  AI->>W: prepare_perp_order
  W->>W: fresh quote + every check
  W-->>AI: a card, valid ~2 minutes
  AI-->>You: the card in the chat
  You->>W: hold Confirm (one-time token only the card has)
  W->>W: price and limits checked again
  W->>S: sign this confirmed intent
  S->>S: intent is yours, confirmed, inside your limits?
  S->>C: signed transaction
  C-->>You: filled, with the explorer link on the card
```

### What every move passes

```mermaid
flowchart LR
  A["Agents paused?"] --> B["App switched on?"] --> C["Leverage cap"] --> D["Per-trade limit"] --> E["Daily limit"] --> F["Price vs CoinGecko"] --> G["Price impact and liquidity"] --> H["Balance and fees"] --> I(["Card: hold to confirm"])
```

## Architecture

```mermaid
flowchart LR
  AI["Claude · ChatGPT · Claude Code"] -- "MCP over HTTP + OAuth 2.1" --> CF["Cloudflare<br>warhol.trade"]
  U["You, in the browser"] --> CF
  CF -- "/mcp, /api, /oauth" --> API["API<br>(Hono on Vercel)"]
  CF -- "pages" --> WEB["Website + dashboard<br>(Next.js)"]
  API --> DB[("Postgres")]
  WEB --> DB
  API -- "confirmed intent only" --> SIG["Signer<br>(holds the keys)"]
  WORKER["Automations worker"] --> SIG
  SIG --> CHAINS["BNB Chain · Solana · Base · Ethereum<br>Arbitrum · Optimism · Polygon · Robinhood Chain"]
```

- **`apps/api`**: the MCP server, OAuth 2.1 authorization server (dynamic client registration, client ID metadata documents, PKCE S256) and the JSON API, one Hono app.
- **`apps/web`**: the site, the dashboard and the OAuth consent page (Next.js 16).
- **`apps/signer`**: the only process that can decrypt wallet keys; checks every signature against the user's confirmed intent and limits.
- **`apps/worker`**: runs automations and scheduled jobs.
- **`packages/core`**: everything else: the intent engine, every venue integration, the in-chat card (MCP Apps), limits and checks.
- **`edge/`**: serves static pages and files from Cloudflare's network.
- **`contracts/`**: the Warhol Router on BNB Chain (PancakeSwap V3 swaps).

## Data sources

CoinGecko (prices, trending coins and pools, on-chain OHLCV, token data, and the reference price every trade is checked against), Phoenix, World, Jupiter, Kamino, Relay, Aster, HertzFlow, predict.fun, 42, Myriad, Venus, Lista, Aave, 14 crypto publishers' RSS, Binance and BNB Chain announcements, and Solana and EVM RPC. Every tool result names its source and time.

## Run it

```bash
cp .env.example .env.local      # fill in the values
npm install
npm run db:migrate
npm run dev                     # the site on http://localhost:4410
npm run dev -w @warhol/api      # the API and MCP server on http://localhost:4420
npm run typecheck
```

Then add `http://localhost:4420/mcp` as a connector (Claude Code: `claude mcp add --transport http warhol-dev http://localhost:4420/mcp`). Without a signer address configured, the API signs in-process, which is fine for development.

| Variable | What for |
|---|---|
| `DATABASE_URL` | Postgres |
| `WALLET_MASTER_KEY` | 32 random bytes, base64. Encrypts each user's wallet keys |
| `SESSION_SECRET` | 32 random bytes, base64. Signs sessions and access tokens |
| `PUBLIC_URL` | Public origin; the connector is `$PUBLIC_URL/mcp` |
| `SOLANA_RPC_URL` | Solana mainnet RPC |
| `COINGECKO_API_KEY`, `COINGECKO_PLAN` | Optional; keyless works at a lower rate limit |
| `PRIVY_APP_ID`, `NEXT_PUBLIC_PRIVY_APP_ID`, `PRIVY_APP_SECRET` | Google, X and email sign-in |
| `JUP_API_KEY`, `WORLD_API_KEY`, `RELAY_API_KEY`, `PREDICT_API_KEY` | Jupiter, World, Relay and predict.fun APIs |
| `GAS_SPONSOR_KEY`, `EVM_GAS_SPONSOR_KEY` | Optional: funded keys that cover network fees for users |
| `SIGNER_SOCKET` or `SIGNER_URL` + `SIGNER_TOKEN` | Where the separate signer runs (production) |
| `INTERNAL_PROXY_KEY`, `CRON_SECRET` | Let the scheduler call `/api/internal/automations` |

## For AI agents

[AGENTS.md](AGENTS.md) explains the product, the safety model and where everything lives in the code, for any agent reading this repository. The live site serves the same summary at [warhol.trade/llms.txt](https://warhol.trade/llms.txt).
