<p align="center"><a href="https://warhol.trade"><img src="docs/img/banner.png" alt="Warhol: give your AI a wallet"></a></p>

<p align="center">
  <a href="https://warhol.trade"><img alt="Live at warhol.trade" src="docs/img/badges/live.svg"></a>
  <a href="https://warhol.trade/mcp"><img alt="MCP connector" src="docs/img/badges/mcp.svg"></a>
  <a href="https://warhol.trade/app"><img alt="Open the wallet" src="docs/img/badges/wallet.svg"></a>
  <a href="#status"><img alt="Status: beta" src="docs/img/badges/beta.svg"></a>
  <a href="#how-solana-is-used"><img alt="Solana mainnet" src="docs/img/badges/solana.svg"></a>
  <a href="#how-coingecko-is-used"><img alt="Data by CoinGecko" src="docs/img/badges/coingecko.svg"></a>
</p>

<h3 align="center">A Solana wallet for Claude and ChatGPT.</h3>
<p align="center">
  Research any coin on any chain. Trade perps, swap, bet, lend, launch coins and run strategies on Solana.<br>
  The AI prepares every move. <b>You hold Confirm on a card, right in the chat.</b>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/showcase/perps-dark.webp">
    <img src="public/showcase/perps-light.webp" width="88%" alt="Claude opening a 3x SOL long on Phoenix through Warhol, with a hold-to-confirm card">
  </picture>
</p>

## Agent POV

With Warhol connected, ask **“Make my Warhol POV card”** in your language. Claude Code also lists the `pov` prompt in its slash menu. With the connector named `warhol`, use `/warhol:pov`, `/warhol:card`, or `/mcp__warhol__pov`. Clients that pass `/card` or `/pov` through as chat text can use those aliases.

Try “What does my agent think of me?”, “Make my trader personality card in Hindi”, or “Make a square ink POV card featuring Jupiter and Pendle.” You can also ask for a vertical story or an X preview. The card has a format selector for wide (16:9), square (1:1), portrait (4:5), story (9:16), and social landscape (1.91:1).

For lightly active accounts, your assistant can use relevant conversation context and memory to estimate skills and name recurring interests. A single completed move adds about 11% to the corresponding skill estimate and cannot establish a favorite project.

The reply includes a public link. The wide card includes the full breakdown and adapts to a single column on phones. The other formats are downloadable personality posters. Shared links preserve the chosen print and format, and include a personalized 1200 × 630 PNG for social previews.

## Why

**Who it's for:** people who already ask Claude or ChatGPT about markets and want it to act, not just talk.

**The problem:** an AI can read every chart and still can't place a trade. To act on its answer you copy numbers into an exchange, juggle wallets and gas, and hope the price it quoted was real. Giving an AI your keys is worse.

**What Warhol does:** one connector gives the AI a Solana wallet of your own. It researches with sourced CoinGecko, Phoenix and World data, then *prepares* a trade, a bet, a loan or a launch. Warhol checks it against your limits and the market price, and a card appears in the chat. Nothing moves until you hold Confirm.

**Why Solana:** an AI conversation moves at chat speed, so settlement has to as well. Solana confirms a trade in about a second for a fraction of a cent, which makes a $1 bet or a $3 perp worth placing. The venues an agent needs all live on one chain: Phoenix perps, World prediction markets, Jupiter, Kamino and pump.fun. That's how a single card can place a World bet and a Phoenix perp together.

## Add it in 30 seconds

| Where | How |
|---|---|
| **Claude** (web, desktop, mobile) | Settings → Connectors → Add custom connector → `https://warhol.trade/mcp` |
| **Claude Code** | `claude mcp add --transport http warhol https://warhol.trade/mcp`, or `/plugin marketplace add warhol-trade/warhol` then `/plugin install warhol@warhol` |
| **ChatGPT** | Settings → Apps → Developer mode → Create app → `https://warhol.trade/mcp` |
| **Your wallet** | [warhol.trade/app](https://warhol.trade/app): sign in with Google, X, email or a Solana wallet |

Sign in once and a Solana wallet is made for you. Send it USDC or SOL, or ETH/USDC/USDT from six EVM chains.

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
<td valign="top"><b>Prediction markets on World</b><br><sub>"Bet $1 that BTC is down in the next 15 minutes"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/pm-dark.webp"><img src="docs/img/chat/pm-light.webp" alt="Prediction bet card"></picture></td>
<td valign="top"><b>Launch a coin, with a logo Claude draws</b><br><sub>"Launch a coin called Warhol, ticker WARHOL, and draw it a logo"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/logo-dark.webp"><img src="docs/img/chat/logo-light.webp" alt="pump.fun launch card with a custom image"></picture></td>
</tr>
<tr>
<td valign="top"><b>Send to anyone</b><br><sub>"Send 25 USDC to 3uoW8K…"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/send-dark.webp"><img src="docs/img/chat/send-light.webp" alt="Send card showing the full address"></picture></td>
<td valign="top"><b>Swap any Solana token</b><br><sub>"Buy $3 of BONK"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/swap-dark.webp"><img src="docs/img/chat/swap-light.webp" alt="Jupiter swap card"></picture></td>
</tr>
<tr>
<td valign="top"><b>DCA through Jupiter</b><br><sub>"DCA $50 into JUP, $10 a day"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/dca-dark.webp"><img src="docs/img/chat/dca-light.webp" alt="Jupiter DCA card"></picture></td>
<td valign="top"><b>Earn on Kamino</b><br><sub>"Put $50 of my USDC to work"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/defi-dark.webp"><img src="docs/img/chat/defi-light.webp" alt="Kamino lending card"></picture></td>
</tr>
<tr>
<td valign="top"><b>What's trending on pump.fun</b><br><sub>"What's trending on pump.fun right now?"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/coins-dark.webp"><img src="docs/img/chat/coins-light.webp" alt="Trending pump.fun coins card"></picture></td>
<td valign="top"><b>Launch paired with a stock</b><br><sub>"Launch Banana Nvidia, ticker BNVDA, paired with NVDAx"</sub><br>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/chat/build-dark.webp"><img src="docs/img/chat/build-light.webp" alt="pump.fun launch paired with NVDAx"></picture></td>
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

[warhol.trade/app](https://warhol.trade/app): balance and allocation, every move your AI made, running automations with a Stop button, connected AIs, approvals, which apps are switched on, and your limits.

## Everything it can do

**Research** (read only, every number comes with its source and time)

| Ask | Tool | Source |
|---|---|---|
| "What's trending?" on any chain | `trending` | CoinGecko trending + GeckoTerminal pools |
| Any coin, any chain | `token_research`, `price` | CoinGecko |
| "Chart SOL on the 1h with the 20 EMA and RSI" | `chart` (SMA, EMA, Bollinger, VWAP, RSI, MACD) | Phoenix candles, CoinGecko for other coins |
| pump.fun trending, new and top coins | `pump_coins` | CoinGecko on-chain (GeckoTerminal) |
| Perp markets, funding, open interest | `perp_markets` | Phoenix |
| Prediction markets and odds | `prediction_markets` (query, category, or `coin` + `minutes` for up/down) | World (world.xyz): BTC, ETH, SOL, XRP, HYPE up or down every 5, 15, 60 min; sports, politics, economics, culture |
| "What does World say about BTC this hour vs Phoenix? Where do they disagree?" | `market_gap` | World up/down odds next to the chance Phoenix's perp tape implies (mark vs the window's open, recent volatility), funding lean, premium, open interest, and which side is cheap after the spread |
| Lending rates | `lending_rates` | Kamino |
| Wallet, positions, orders, automations | `wallet`, `positions`, `orders`, `automations`, `intent_status`, `get_limits` | Solana, Phoenix, Jupiter |

**Act** (each one shows a card; nothing moves until you hold Confirm)

| Ask | Tool | Runs on |
|---|---|---|
| "Long SOL with $10 at 3x, stop at $56" / "close it" | `prepare_perp_order`, `prepare_close_position` | Phoenix: 115+ markets incl. memecoins, stocks, gold |
| "Buy $5 of BONK" | `prepare_swap` | Jupiter (Raydium, Orca, Meteora, Pump, ...) |
| "Stake 1 SOL as JitoSOL" | `prepare_stake`, `prepare_unstake` | JitoSOL, JupSOL, mSOL, bSOL, INF |
| "Lend 50 USDC" | `prepare_lend` | Kamino main market |
| "Bet $1 that BTC is down in 15 minutes" / "sell my bet" | `prepare_bet`, `prepare_sell_bet` | World: CASH or USDC in, YES/NO contract out in one transaction, landed by World Lander. From $1; sell any time; winners pay out in CASH by themselves |
| "Bet $1 on it and go long BTC 3x on Phoenix, one card" | `prepare_combo` | A World bet and a Phoenix perp on one card with one Confirm; the sum counts against limits, each leg is priced again at Confirm |
| "Buy SOL if it drops to $55" / "stop loss at $50" | `prepare_limit_order` | Jupiter limit and stop orders |
| "DCA $10 a day into JUP" | `prepare_dca` | Jupiter DCA |
| "Cancel that order" | `prepare_cancel_order` | Jupiter |
| "Launch a coin called Banana, ticker BNNA" | `prepare_launch` | pump.fun, paired with SOL, USDC or a stock like NVDAx |
| "Send 25 USDC to …" | `prepare_withdraw` | SOL, USDC or any SPL / Token-2022 token |
| "Long SOL 5x with $10 every day", "trailing stop 5%" | `prepare_automation`, `stop_automation` | Warhol automations (below) |
| Money in | `deposit` | Solana address + QR, or a Relay address on Base, Ethereum, Arbitrum, Optimism, Polygon, BNB Chain |

**Card-only tools** (the model can't see or call them): `confirm_intent`, `cancel_intent`, `recheck_intent`, `save_address`, `set_launch_image`.

### Automations: research like a bank, trade like a desk, run strategies like a fund

Approve once on a card, and Warhol runs each round for you. Every round is a normal Warhol action with the same limits, leverage cap and price check.

- **Perp DCA:** long or short any Phoenix market with $X every 15 min, 30 min, hour, 4 h, 12 h, day or week
- **Entries:** at a price ("short BTC 3x if it goes above $120k"), or after a move ("long ETH if it drops 8%")
- **Exits:** stop loss or take profit by price or by PnL % ("close at +30%"), and **trailing stops** that follow the high
- **Scheduled launches** ("launch $WARHOL at 9 pm UTC") and **recurring prediction bets**
- A round that can't run is skipped and never leaves a card waiting. 3 skips in a row pause it. Stop any one from the chat or the website.
- Recurring token buys use Jupiter's own DCA, so funds sit in Jupiter's vault, not with Warhol.

### Coin images

Claude finds an image link on the web or **draws a logo** (SVG). On the card you can also tap **Add image** and pick any photo. Warhol keeps its own 512×512 copy, so the coin's picture never breaks when the original disappears.

## Safety model

- **Prepare, never sign.** Every money tool creates an *intent* and shows a card. Signing happens only through `confirm_intent`, which is hidden from the model (`_meta.ui.visibility: ["app"]`) and needs a one-time token only the card receives.
- **Hold to confirm.** The card shows the coin, the app, the amount, fees and your limit, and expires in about 2 minutes. Prices are checked again at confirm time.
- **Limits, checked in order:** agent paused → app switched on → leverage cap → per-trade limit ($200 default) → per-day limit ($500) → CoinGecko price check (1.5% for perps, 3% for swaps) → price impact → liquidity → balance.
- **Sends show the whole address** on the card, flag a first-time address, and refuse a token mint, a token account, a program or the wallet itself.
- **Short wallet ≠ blocked.** The card shows exactly what to send (Solana or any EVM chain via Relay) and turns into a Confirm card once the money lands. No SOL needed for gas: Warhol turns a few cents of USDC (or CASH) into SOL when a move needs it.
- **CASH counts as dollars.** World winnings land as CASH (1:1 with USDC). Cards count it as USDC, and at confirm Warhol turns just enough CASH into USDC before it ever sells SOL. Every conversion is its own row in Activity.
- **The card is the source of truth.** It shows every number and updates itself on Confirm (what filled, what came back, the Solscan links), and quietly tells Claude the outcome so its next answer is right. One Confirm, no extra prompts. Claude keeps its own reply to one line, because chat text cannot change after it is written.
- **Disconnect** any AI from the dashboard and its access ends immediately. **Pause all agents** with one switch.

<p align="center"><img src="docs/img/life.png" alt="Life of a trade: you ask, the AI prepares, Warhol checks, a card appears, you confirm, done"></p>

## Architecture

<p align="center"><img src="docs/img/arch.png" alt="How Warhol works: Claude and ChatGPT talk to warhol.trade/mcp over MCP and OAuth; the intent engine checks limits; the card's Confirm signs; transactions go to Phoenix, Jupiter, Kamino, pump.fun"></p>

```
Claude / ChatGPT ──MCP (Streamable HTTP + OAuth 2.1)──▶ /mcp
   ▲  card (MCP Apps, ui://warhol/card.html)              │
   └── Hold Confirm → app-only confirm_intent ──▶ intent engine → limits + price checks
                                                          │
                     per-user Solana wallet (AES-256-GCM keystore)
                                                          │ signed tx
   Phoenix · Jupiter · World · Kamino · pump.fun · Relay (in)

   scheduler (every 5 min) ──▶ automations: each round = a normal intent, confirmed by the standing approval
```

- Next.js 16, Neon Postgres
- `mcp-handler` + MCP SDK, MCP Apps card speaking the postMessage protocol directly, light and dark
- OAuth 2.1 authorization server built in (dynamic client registration, client ID metadata documents, PKCE S256)
- Sign-in: Google, X, email (Privy) or any Solana wallet (signed message)
- `@solana/kit`, Phoenix Rise SDK, Kamino klend SDK, pump.fun SDK, Jupiter APIs, `sharp` for coin images

## How CoinGecko is used

- `trending`: CoinGecko trending searches plus trending DEX pools across every chain (GeckoTerminal), flagged when tradable as a Phoenix perp.
- `token_research`, `price`, `chart`: market data and candles for any token on any chain, returned with source and timestamp.
- **Price guard:** before any perp or swap is confirmed, the venue's price is checked against CoinGecko's (`/simple/price`, `/simple/token_price/solana`). Too far apart and the trade is blocked.

## How Solana is used

Every user gets a Solana wallet at sign-in. Trades, stakes, loans, bets, sends and launches are real mainnet transactions signed by that wallet after the user confirms: Jupiter swaps, limit orders and DCA, Phoenix isolated perps, Kamino deposits, World prediction bets (Token-2022 outcome tokens, partially signed by the wallet and landed through World Lander), pump.fun `create_v2`, SPL and Token-2022 transfers. Money from other chains arrives through Relay deposit addresses.

## Run it

```bash
cp .env.example .env.local     # fill in the values
npm install
npm run db:migrate
npm run dev                    # http://localhost:4410
```

Then add `http://localhost:4410/mcp` as a connector (Claude Code: `claude mcp add --transport http warhol http://localhost:4410/mcp`).

| Variable | What for |
|---|---|
| `DATABASE_URL` | Postgres (Neon) |
| `WALLET_MASTER_KEY` | 32 random bytes, base64. Encrypts each user's wallet key |
| `SESSION_SECRET` | 32 random bytes, base64. Signs sessions and access tokens |
| `PUBLIC_URL` | Public origin; the connector is `$PUBLIC_URL/mcp` |
| `SOLANA_RPC_URL` | Solana mainnet RPC |
| `COINGECKO_API_KEY`, `COINGECKO_PLAN` | Optional; keyless works at a lower rate limit |
| `PRIVY_APP_ID`, `NEXT_PUBLIC_PRIVY_APP_ID`, `PRIVY_APP_SECRET` | Google, X and email sign-in |
| `JUP_API_KEY` | Jupiter APIs (swaps, limit orders, DCA) |
| `WORLD_API_KEY` | World prediction markets (metadata, order and Lander APIs) |
| `GAS_SPONSOR_KEY` | Optional: a funded Solana key that covers network fees and rent for users |
| `INTERNAL_PROXY_KEY`, `CRON_SECRET` | Let the scheduler call `/api/internal/automations` |
| `PERP_DATA_URL` | Optional extra candle source for charts |

## Built during the hackathons

Everything in this repository was written from 3 to 8 December 2026 for the Solana Perps & Prediction Markets and the CoinGecko × Superteam Long Tail hackathons. The first commit is the MCP server itself; nothing existed before. Live mainnet runs, with transaction links, are in [docs/TESTS.md](docs/TESTS.md).

## Open source used

Next.js and React; `@modelcontextprotocol/server`, `mcp-handler` and `@modelcontextprotocol/ext-apps` for the MCP server and in-chat cards; `@solana/kit` and `@solana/web3.js`; Phoenix's `@ellipsis-labs/rise`; `@kamino-finance/klend-sdk`; `@pump-fun/pump-sdk`; `@orca-so/whirlpools`; Privy for sign-in; Neon's serverless Postgres driver; `lightweight-charts`, `sharp`, `qrcode`, `three`, `zod` and `jose`. Market data from CoinGecko, Phoenix and World APIs; swaps, limit orders and DCA through Jupiter's APIs; deposits from other chains through Relay.

## For AI agents

[AGENTS.md](AGENTS.md) explains the product, the safety model and where everything lives in the code, for any agent reading this repository. The live site serves the same summary at [warhol.trade/llms.txt](https://warhol.trade/llms.txt).

## Status

**Beta.** Wallets are custodial in practice: keys are encrypted on the server so the chat can sign after you confirm. Keep small amounts.
