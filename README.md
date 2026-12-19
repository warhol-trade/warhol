<p align="center"><a href="https://warhol.trade"><img src="docs/img/banner.png" alt="Warhol: give your AI a wallet"></a></p>

<p align="center">
  <a href="https://warhol.trade"><img alt="Live at warhol.trade" src="docs/img/badges/live.svg"></a>
  <a href="https://warhol.trade/mcp"><img alt="MCP connector" src="docs/img/badges/mcp.svg"></a>
  <a href="https://warhol.trade/app"><img alt="Open the wallet" src="docs/img/badges/wallet.svg"></a>
  <a href="#status"><img alt="Status: beta" src="docs/img/badges/beta.svg"></a>
  <a href="#chains"><img alt="Solana mainnet" src="docs/img/badges/solana.svg"></a>
  <a href="#chains"><img alt="BNB Chain mainnet" src="docs/img/badges/bnb.svg"></a>
  <a href="#data-sources"><img alt="Data by CoinGecko" src="docs/img/badges/coingecko.svg"></a>
</p>

<h3 align="center">One MCP for all of crypto. A wallet inside Claude and ChatGPT.</h3>
<p align="center">
  Research any coin on any chain. Trade perps, swap, bet, lend, stake, launch coins and run strategies<br>
  on Solana, BNB Chain and six more chains, across 60+ apps.<br>
  The AI prepares every move. <b>You hold Confirm on a card, right in the chat.</b>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/showcase/perps-dark.webp">
    <img src="public/showcase/perps-light.webp" width="88%" alt="Claude opening a 3x SOL long on Phoenix through Warhol, with a hold-to-confirm card">
  </picture>
</p>

<p align="center">
  <b>87</b> users · <b>283</b> trades · <b>$2,418</b> volume · <b>1,183</b> AI tool calls<br>
  <sub>Live numbers, updated every 5 minutes, at <a href="https://metrics.warhol.trade">metrics.warhol.trade</a> (as of 20 December 2026)</sub>
</p>

## Why

**Who it's for:** people who already ask Claude or ChatGPT about markets and want it to act, not just talk.

**The problem:** an AI can read every chart and still can't place a trade. To act on its answer you copy numbers into an exchange, juggle wallets, chains and gas, and hope the price it quoted was real. Giving an AI your keys is worse.

**What Warhol does:** one connector gives the AI a wallet of your own: one Solana address and one EVM address that works on BNB Chain, Base, Ethereum, Arbitrum, Optimism, Polygon and Robinhood Chain. The AI researches with sourced data, then *prepares* a trade, a bet, a loan, a stake or a launch. Warhol checks it against your limits and the market price, and a card appears in the chat. Nothing moves until you hold Confirm.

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
<td width="50%" valign="top"><b>World vs Phoenix: where they disagree</b><br><sub>"World vs Phoenix on BTC this window: where do they disagree?"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/gap-dark.webp"><img src="docs/img/chat/gap-light.webp" alt="World's odds next to what Phoenix perps imply, with the gap and the cheap side"></picture></td>
<td width="50%" valign="top"><b>Two trades, one Confirm</b><br><sub>"Bet $1 on it and go long BTC 3x with $3 on Phoenix, one card"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/combo-dark.webp"><img src="docs/img/chat/combo-light.webp" alt="A World bet and a Phoenix perp on one card"></picture></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Perp DCA, approved once</b><br><sub>"Long SOL 5x with $10 every day for a month"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/auto-dark.webp"><img src="docs/img/chat/auto-light.webp" alt="Perp DCA automation card"></picture></td>
<td width="50%" valign="top"><b>Trailing stop</b><br><sub>"Close my SOL long if it falls 5% from its high"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/trail-dark.webp"><img src="docs/img/chat/trail-light.webp" alt="Trailing stop card"></picture></td>
</tr>
<tr>
<td valign="top"><b>Prediction markets</b><br><sub>"Bet $1 that BTC is down in the next 15 minutes"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/pm-dark.webp"><img src="docs/img/chat/pm-light.webp" alt="Prediction bet card"></picture></td>
<td valign="top"><b>Launch a coin, with a logo Claude draws</b><br><sub>"Launch a coin called Warhol, ticker WARHOL, and draw it a logo"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/logo-dark.webp"><img src="docs/img/chat/logo-light.webp" alt="Launch card with a custom image"></picture></td>
</tr>
<tr>
<td valign="top"><b>Send to anyone</b><br><sub>"Send 25 USDC to 3uoW8K…"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/send-dark.webp"><img src="docs/img/chat/send-light.webp" alt="Send card showing the full address"></picture></td>
<td valign="top"><b>Swap any token</b><br><sub>"Buy $3 of BONK"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/swap-dark.webp"><img src="docs/img/chat/swap-light.webp" alt="Swap card"></picture></td>
</tr>
<tr>
<td valign="top"><b>DCA</b><br><sub>"DCA $50 into JUP, $10 a day"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/dca-dark.webp"><img src="docs/img/chat/dca-light.webp" alt="DCA card"></picture></td>
<td valign="top"><b>Earn on idle money</b><br><sub>"Put $50 of my USDC to work"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/defi-dark.webp"><img src="docs/img/chat/defi-light.webp" alt="Lending card"></picture></td>
</tr>
</table>

<p align="center"><img src="docs/directory/3-chart.png" width="49%" alt="SOL chart with EMA and RSI drawn in the chat"> <img src="docs/directory/4-funding.png" width="49%" alt="Card asking for exactly the money it needs"></p>
<p align="center"><sub>Charts with indicators drawn in the chat · a short wallet shows exactly what to send and turns into a Confirm card when it lands</sub></p>

### And the wallet on the web

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/showcase/dashboard-dark.webp">
    <img src="public/showcase/dashboard-light.webp" width="88%" alt="warhol.trade dashboard: balance, allocation, today's budget, recent activity">
  </picture>
</p>

[warhol.trade/app](https://warhol.trade/app): balance and allocation across chains, every move your AI made, running automations with a Stop button, connected AIs, approvals, 60+ apps you can switch on or off, your limits, points and the leaderboard. The site is in English, 中文, Español, Français, 日本語 and 한국어.

## Chains

| Chain | What runs there |
|---|---|
| **Solana** | Phoenix perps (115+ markets), World prediction markets, Jupiter swaps, limit orders and DCA, liquid staking, Kamino lending, pump.fun |
| **BNB Chain** | Aster and HertzFlow perps; predict.fun, 42, Myriad and Probable prediction markets; PancakeSwap through the Warhol Router; Venus, Lista and Aave lending; native and liquid BNB staking; Four.meme and Flap launches; tokenized US stocks |
| **Base, Ethereum, Arbitrum, Optimism, Polygon, Robinhood Chain** | Swaps and bridges through Relay, Aave lending, sends; the same EVM address on every chain |

Money moves between chains, including into Solana, through Relay.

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

<p align="center"><img src="docs/img/life.png" alt="Life of a trade: you ask, the AI prepares, Warhol checks, a card appears, you confirm, done"></p>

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
  SIG --> CHAINS["Solana · BNB Chain · Base · Ethereum<br>Arbitrum · Optimism · Polygon · Robinhood Chain"]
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

## History

Warhol started on 3 December 2026 at the Solana Perps & Prediction Markets and the CoinGecko × Superteam Long Tail hackathons, as a Solana wallet for Claude. The tag `hackathon-2026-12-08` marks the code at that deadline. Since then it has grown to BNB Chain and six more EVM chains, 60+ partner apps, EVM wallet sign-in, points, Agent POV cards and six languages. Live mainnet runs, with transaction links, are in [docs/TESTS.md](docs/TESTS.md).

## For AI agents

[AGENTS.md](AGENTS.md) explains the product, the safety model and where everything lives in the code, for any agent reading this repository. The live site serves the same summary at [warhol.trade/llms.txt](https://warhol.trade/llms.txt).

## Status

**Beta.** Wallets are custodial in practice: keys are encrypted on the server so the chat can sign after you confirm. Keep small amounts.
