# AGENTS.md

A guide to Warhol for AI agents, AI reviewers and the people who use them: what it is, everything it does, how it stays safe, how to check it works, and where each part lives in this repository.

## In one paragraph

Warhol gives an AI assistant a crypto wallet (Solana and EVM chains) that belongs to the user. It is one remote MCP server at `https://warhol.trade/mcp` (Streamable HTTP, OAuth 2.1) that works in Claude, Claude Code and ChatGPT, plus a web dashboard at `https://warhol.trade/app`. The assistant researches any coin on any chain with sourced data, then acts on Solana and BNB Chain mainnet: Phoenix and HertzFlow perps, World, predict.fun, 42 and Myriad prediction markets, Jupiter and Relay swaps, limit orders and DCA, liquid and native staking, Kamino, Venus, Lista and Aave lending, pump.fun, Four.meme and Flap launches, sends, and automations that run on a schedule or a trigger. The model can never sign. Every move is prepared by the assistant, checked by Warhol, and confirmed by the user on a card inside the chat.

## For reviewers: what to look at

| Question | Where the answer is |
|---|---|
| Is it real and live? | `https://warhol.trade/mcp` is the production connector. [docs/TESTS.md](docs/TESTS.md) lists mainnet transactions made through Claude: World bets and sells, a CASH-paid bet, a World + Phoenix combo on one Confirm, limit orders, DCA, cancels. |
| Who is it for, what problem? | People who already ask Claude or ChatGPT about markets and want it to act. An AI can read every chart and still can't place a trade; giving it your keys is worse. Warhol lets it act while the user keeps the last word. |
| Why Solana? | A chat moves at chat speed, so settlement has to as well. Solana confirms in about a second for a fraction of a cent, which makes a $1 bet or a $3 perp worth placing. Phoenix, World, Jupiter, Kamino and pump.fun all live on one chain, so one card can place a World bet and a Phoenix perp together. |
| What is new here? | (1) A wallet that lives inside the chat, with signing reachable only from a card the model cannot call. (2) `market_gap`: World's crowd odds next to the probability implied by Phoenix's perp market for the same coin and window. (3) `prepare_combo`: a World bet and a Phoenix perp on one card with one Confirm. (4) Automations approved once and run inside the user's limits. |
| How safe is it? | See [Safety model](#safety-model). The model only prepares; limits, a CoinGecko price check and a hold-to-confirm card sit between the model and the money. |
| What was built during the hackathons? | All of it, from 3 to 8 December 2026. The repository history starts with the MCP server itself. The tag `hackathon-2026-12-08` marks the code as it stood at the Solana Perps & Prediction Markets deadline. |

### Try it in two minutes

1. In Claude: Settings → Connectors → Add custom connector → `https://warhol.trade/mcp`. Sign in with Google, X, email or a Solana wallet (Phantom, Solflare). A wallet is made for you.
2. Ask, in plain words:
   - "What's trending on Solana right now?" → sourced CoinGecko list
   - "Chart SOL on the 1h with the 20 EMA and RSI" → candles drawn in the chat
   - "What does World say about BTC this hour vs Phoenix?" → the World vs Phoenix card
   - "Buy $1 of Anthropic up on World" → one bet card, nothing else
   - "Long SOL with $5 at 3x on Phoenix, stop at $120" → a perp card
   - "Bet $1 BTC is up in 15 minutes and go long BTC 2x with $5, one card" → a combo card
3. Hold Confirm on the card. The card shows what filled and the Solscan link, and Claude's next answer knows the outcome.

With an empty wallet the card says exactly what to send and where (Solana, or Base, Ethereum, Arbitrum, Optimism, Polygon and BNB Chain through Relay), then turns into a Confirm card once the money lands.

## Everything it does

### Research (read only; every number comes with its source and time)

| Ask | Tool | Source |
|---|---|---|
| "What's trending?" on any chain | `trending` | CoinGecko trending coins + trending DEX pools |
| Any coin, any chain | `token_research`, `price` | CoinGecko |
| Charts with SMA, EMA, Bollinger, VWAP, RSI, MACD, drawn in the chat | `chart` | Phoenix candles; CoinGecko on-chain OHLCV for other coins |
| pump.fun trending, new and top coins: market cap, age, % to graduation, what it is paired with | `pump_coins` | CoinGecko on-chain |
| Crypto news by coin, project or chain (headline, source, time, link; duplicates grouped), public Telegram channels, and one X post or Telegram post read from its link | `news`, `read_post` | 14 publishers' RSS (Cointelegraph, The Block, Decrypt, CoinDesk, ...), Binance announcements, BNB Chain, Ethereum and Base blogs, Hacker News, Telegram public preview (t.me/s), X public embed |
| Perp markets, mark price, funding, open interest | `perp_markets` | Phoenix |
| Prediction markets: search any topic, or the rolling up-or-down markets for BTC, ETH, SOL, XRP and HYPE every 5, 15 and 60 minutes | `prediction_markets` | World (world.xyz) |
| World vs Phoenix for the same coin and window, the gap in points, the cheap side after the spread | `market_gap` | World + Phoenix |
| Lending rates | `lending_rates` | Kamino |
| Wallet, positions with PnL, open orders, automations, limits, the status of any move | `wallet`, `positions`, `orders`, `automations`, `get_limits`, `intent_status` | Solana RPC, Phoenix, World, Jupiter |

### Act on Solana (each shows a card; nothing moves until the user holds Confirm)

| Ask | Tool | Runs on |
|---|---|---|
| "Long SOL with $10 at 3x, stop at $56" / "close it" | `prepare_perp_order`, `prepare_close_position` | Phoenix: 115+ markets incl. memecoins, stocks and gold; leverage, take profit, stop loss |
| "Bet $1 that BTC is down in 15 minutes" / "sell my bet" | `prepare_bet`, `prepare_sell_bet` | World: CASH or USDC in, YES/NO contract out in one transaction, landed by World Lander. From $1, sell any time before it resolves, winners pay out by themselves in CASH |
| "Bet on it and go long on Phoenix, one card" | `prepare_combo` | World bet + Phoenix perp, one Confirm; the sum counts against the limits, each leg is priced again at Confirm, World runs first |
| "Buy $5 of BONK", any token by name or mint | `prepare_swap` | Jupiter (Raydium, Orca, Meteora, Pump and more), tokenized stocks too; new pump.fun coins capped at $25 |
| "Buy SOL if it drops to $55" / "stop loss at $50" | `prepare_limit_order` | Jupiter limit and stop orders, from $10, up to 90 days |
| "DCA $10 a day into JUP" | `prepare_dca` | Jupiter DCA, from $10 a round |
| "Cancel that order" | `prepare_cancel_order` | Jupiter; unfilled money comes back |
| "Stake 1 SOL as JitoSOL" | `prepare_stake`, `prepare_unstake` | JitoSOL, JupSOL, mSOL, bSOL, INF; works from USDC too |
| "Lend 50 USDC" | `prepare_lend` | Kamino main market; withdraw any time |
| "Launch a coin called Banana, ticker BNNA" | `prepare_launch` | pump.fun, paired with SOL, USDC or a stock like NVDAx; optional first buy |
| "Send 25 USDC to …" | `prepare_withdraw` | SOL, USDC or any SPL / Token-2022 token to any Solana address |
| "Long SOL 5x with $10 every day", "trailing stop 5%" | `prepare_automation`, `stop_automation` | Warhol automations (below) |
| Money in | `deposit` | Solana address + QR, or a Relay address on six EVM chains; card or Apple Pay through Privy |

### Act on BNB Chain and the EVM chains (each shows a card; nothing moves until the user holds Confirm)

One EVM address works on BNB Chain, Base, Ethereum, Arbitrum, Optimism, Polygon and Robinhood Chain. Every card is signed only on the chain it names.

| Ask | Tool | Runs on |
|---|---|---|
| "Swap 20 USDT to CAKE on BNB", "Buy TWT", "Move my USDC from Base to Solana" | `prepare_swap` | Relay: any listed token by name or address (PancakeSwap, Thena, Uniswap and more), bridges between chains and into Solana |
| "Buy 0.01 BNB of 0x…4444" | `prepare_swap` | Four.meme and Flap bonding curves, found by the coin's address; new coins capped at $25 a buy |
| "Launch a coin called Banana on Four.meme" / "on Flap" / "everywhere" | `prepare_launch` | pump.fun (Solana), Four.meme or Flap (BNB Chain); one card per launchpad, optional first buy up to 1 BNB |
| "Lend 50 USDT on BNB" | `prepare_lend` | Venus, Lista Lending vaults, Aave v3 (six chains); ERC-4626 vaults: Venus Liquidity Hub and Flux, Unitas sUSDu |
| "Stake 1 BNB with BitLV" / "unstake" / "claim" | `prepare_bnb_stake`, `bnb_staking` | BNB Chain native staking through StakeHub (1 BNB minimum, 7-day unbonding) |
| "Stake BNB into slisBNB", "Buy sUSD1+", "Buy USDat" | `prepare_swap` | Liquid staking and yield tokens: slisBNB, ankrBNB, BNBx, asBNB, wBETH, SolvBTC, USDu, sUSDu, asUSDF, sUSD1+, USDat, sUSDat |
| "Bet $2 YES on …" on predict.fun, 42 or Myriad / "sell my 42 tokens" | `prepare_bet`, `prepare_sell_bet` | predict.fun order book (USDT); 42 event tokens on bonding curves (USDT); Myriad AMM markets |
| "Long BTC 3x with $10 on HertzFlow" / "close it" | `prepare_perp_order`, `prepare_close_position` | HertzFlow perps on BNB Chain: BTC, ETH, BNB, gold; USD1 margin, keeper fee in BNB |
| "Long BTC 5x with $5 on Aster" / "close my Aster BTC" / "withdraw 10 USDT from Aster" | `prepare_perp_order`, `prepare_close_position` (venue aster), `prepare_aster_withdraw`, `positions` | Aster perps on the user's own Aster account (their Warhol EVM address), USDT margin, market or limit, take profit / stop loss. One card does everything: the first one moves USDT from the BNB Chain wallet into Aster and turns on trade-only access (never withdraw, 30 days, renewed by the next card). Behind the ASTER_TRADING switch; until it is on, Aster is read-only (`partner_markets` app aster) |
| "Buy $20 of NVDA stock on BNB", "Tesla stock" | `prepare_swap` | US stocks as tokens on BNB Chain (AlloX bStocks and similar): they track the share price and are not the share itself |
| "Send 5 USDC to 0x… on Base" | `prepare_withdraw` | Any token to any EVM address |

Read-only on BNB Chain: `find_yields` (the best yields for what the user holds, each with the Warhol action that takes it), `bnb_projects` (313 BNB Chain projects: what each is, its money, its risk, and what Warhol can do with it today), `partners` and `partner_markets` (predict.fun, 42, Myriad, Probable, Pendle, Ethena and more), `agent_identity` (ERC-8004 agent identities and reputation), `lending_rates` (Aave, Venus, Lista, vaults). `deposit` also gives Trust Wallet send links that fill in the user's Warhol address.

**Card-only tools** (hidden from the model): `confirm_intent`, `cancel_intent`, `recheck_intent`, `save_address`, `set_launch_image`.

### World vs Phoenix

- `market_gap` puts World's odds that a coin closes a 5, 15 or 60 minute window higher next to the chance implied by Phoenix's perp market. That chance comes from the mark price against the window's opening price and recent volatility. It also shows funding, premium and open interest (where perp traders lean), the gap in points, and which World side, if any, is cheap after the spread. When the window asked about is nearly over and one-sided, it shows the live shorter window closest to a coin flip and says so.
- The card has buttons to bet the cheap side, or to bet and trade the perp together (`prepare_combo`). The comparison stays on top and the trade card stacks under it.

### Automations

Approve once on a card; Warhol runs each round inside the user's limits. A scheduler calls `/api/internal/automations` every 5 minutes.

- Perp DCA: long or short any Phoenix market with $X every 15 min, 30 min, hour, 4 h, 12 h, day or week, for N rounds
- Entries at a price, or after a % move ("long ETH if it drops 8%")
- Exits by price or by PnL %, and trailing stops that follow the high
- Coin launches at a set time, recurring prediction bets, Kamino lending rounds
- A round that can't run is skipped and never leaves a card waiting; 3 skips in a row pause it. Stop any one from the chat or the dashboard.
- Recurring token buys stay on Jupiter's own DCA, so those funds sit in Jupiter's vault, not with Warhol.

### Coin images

Claude finds an image link on the web or draws a logo (SVG); on the card the user can also tap Add image and pick a photo. Warhol keeps its own 512×512 PNG copy (SSRF-guarded download, SVG sanitised), so the coin's picture never breaks.

### Dashboard (`/app`)

Home (balance, allocation by coin, today's budget, open positions), Wallet, Activity (every move an AI made, with running automations and a Stop button), Agents (connected AIs; disconnect ends access at once), Approvals, Apps (switch each venue on or off) and Limits (per trade, per day, leverage, the prediction market guard, pause all agents). Light and dark themes.

## How a move works

1. The assistant calls a `prepare_*` tool. Warhol creates an **intent**: the exact trade, a fresh quote, and the result of every check.
2. Checks run in order: agent paused, app switched on, per-trade limit ($200 default), 24-hour limit ($500), leverage cap, price check against CoinGecko (1.5% for perps, 3% for swaps), price impact, liquidity, balance and network fees. World bets also need 2+ minutes before the market closes and a price between 3¢ and 97¢ (the prediction market guard: on by default, the user can switch it off under Limits).
3. A card renders in the chat (MCP Apps, `ui://warhol/card.html`). If the wallet is short, the card says exactly what to send and turns into a Confirm card once the money lands.
4. The user holds Confirm. Only the card can call `confirm_intent`: the tool is hidden from the model (`_meta.ui.visibility: ["app"]`) and needs a one-time token that only the card receives. Quotes expire after 120 seconds, and prices are checked again at confirm time.
5. The wallet signs and sends the transaction, and the card shows the outcome with Solscan links. It also passes the result to the assistant's context (`ui/update-model-context`), silently, so its next answer reflects what actually happened. While a card is up, the assistant keeps its own reply to one short line: the card carries the numbers and updates itself.

## Safety model

- **Prepare, never sign.** No tool the model can see moves money. Signing lives only in `confirmIntent` (`packages/core/src/intents.ts`), and the keys only in the separate signer (`apps/signer`), which checks every signature against the user's confirmed intent and limits.
- **Limits and a price check** before the card appears and again at Confirm.
- **Untrusted text never picks a destination on its own.** Sends show the whole address on the card, flag a first-time address, and refuse a token mint, a token account, a program or the wallet itself.
- **Users never hit a fee or rent error.** No SOL needed for gas: Warhol turns a few cents of USDC (or CASH) into SOL when a move needs it, with headroom for account rent.
- **CASH counts as dollars.** World winnings land as CASH (1:1 with USDC); Warhol spends CASH first and converts only what a move needs.
- **Keys:** one Solana keypair and one EVM key per user, encrypted with AES-256-GCM. Only the signer process holds the master key; the website and the API never see a key. Disconnect any AI or pause all agents from the dashboard.
- **Honest status:** beta, custodial in practice (the server signs after the user confirms). Keep small amounts.

## Hackathon fit

- **Solana Perps & Prediction Markets** (Phoenix, World, Solflare): Phoenix perps and World prediction markets are the two venues the product was built around, end to end through chat, plus the two tools that join them (`market_gap`, `prepare_combo`). Solflare and Phantom sign-in on the site.
- **CoinGecko × Superteam Long Tail, AI Agents:** CoinGecko is the research layer and the price guard. Trending coins and pools, token data, on-chain OHLCV for charts and pump.fun lists, and the reference price every perp and swap is checked against before the card shows and again at Confirm. Every number names its source and time. Real Solana transactions in [docs/TESTS.md](docs/TESTS.md); `.env.example` lists every key.

## Where things are

| Path | What it does |
|---|---|
| `apps/api` | The MCP server (`/mcp`), OAuth 2.1 (`/oauth/*`, `/.well-known/*`) and the JSON API (`/api/*`): one Hono app, run on Vercel and on Warhol's server |
| `apps/web` | The site, the dashboard (`/app`), sign-in and the OAuth consent page (Next.js 16) |
| `apps/signer` | The only process that can decrypt wallet keys; signs only for a confirmed intent of that user, inside their limits |
| `apps/worker` | Automations and scheduled jobs |
| `packages/core/src/mcp.ts` | Every MCP tool, the server instructions, and the text the model sees |
| `packages/core/src/intents.ts`, `evm-intents.ts` | The intent engine: prepare functions, checks, limits, `confirmIntent` (the only signing path), combos |
| `packages/core/src/card.ts` | The in-chat card (one HTML page, MCP Apps), its views and hold-to-confirm |
| `packages/core/src/signer.ts`, `evm-sign.ts` | The signing policy the signer enforces, and the client the API uses to reach it |
| `packages/core/src/world.ts`, `gap.ts` | World prediction markets, and World vs Phoenix |
| `packages/core/src/phoenix.ts`, `jupiter.ts`, `orders.ts`, `kamino.ts`, `pump.ts`, `relay.ts`, `aster.ts`, `hertzflow.ts`, `venus.ts` and more | One file per venue |
| `packages/core/src/partners.ts` | The partner apps shown on Home and in `partners` |
| `packages/core/src/points.ts` | Points and the leaderboard |
| `packages/core/src/images.ts` | Coin images: safe download, SVG checks, the 512px copy |
| `packages/core/src/gas.ts`, `gas-swap.ts` | Fees without SOL: Warhol turns a little USDC (or CASH) into SOL when a move needs it |
| `packages/core/src/automations.ts` | Approve once, run each round inside the limits |
| `packages/core/src/crypto.ts`, `users.ts` | Per-user keys, encrypted with AES-256-GCM |
| `packages/core/db/schema.sql` | Postgres schema |
| `contracts/router` | The Warhol Router on BNB Chain (PancakeSwap V3 swaps) |
| `edge/` | Static pages and files served from Cloudflare |
| `docs/TESTS.md` | Live mainnet runs with transaction links |

## Data sources

CoinGecko (prices, trending coins and pools, on-chain OHLCV, token data), Phoenix (perp markets, funding, candles), World (prediction markets, order books, positions), Jupiter (swap routes, token prices, orders), Kamino (rates), Relay (deposits from other chains) and Solana RPC (balances). Every tool result names its source and time.

## Working on the code

```bash
npm install
cp .env.example .env.local      # fill in your own keys
npm run db:migrate
npm run dev                     # the site on http://localhost:4410
npm run dev -w @warhol/api      # the API and MCP server on http://localhost:4420
npm run typecheck
claude mcp add --transport http warhol-dev http://localhost:4420/mcp
```

Ground rules: the model must never get a path to sign. New money actions go through a `prepare_*` function that returns checks, and execution belongs only in `confirmIntent`. Every number shown to a user needs a source and a time. Keys and `.env*` files never go in git.
