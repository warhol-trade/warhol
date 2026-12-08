# AGENTS.md

A guide to Warhol for AI agents and the people who use them: what it is, how it behaves, and where each part lives in this repository.

## What Warhol is

Warhol gives an AI assistant a Solana wallet that belongs to the user. It is one remote MCP server at `https://warhol.trade/mcp` (Streamable HTTP, OAuth 2.1) that works in Claude, Claude Code and ChatGPT, plus a web dashboard at `https://warhol.trade/app`.

The assistant can research any coin on any chain and act on Solana mainnet: Phoenix perps, World prediction markets, Jupiter swaps, limit orders and DCA, liquid staking, Kamino lending, pump.fun launches, sends, and automations that run on a schedule or a trigger. It can never sign. Every move is prepared by the assistant, checked by Warhol, and confirmed by the user on a card inside the chat.

## How a move works

1. The assistant calls a `prepare_*` tool. Warhol creates an **intent**: the exact trade, a fresh quote, and the result of every check.
2. Checks run in order: agent paused, app switched on, per-trade limit ($200 default), 24-hour limit ($500), leverage cap, price check against CoinGecko (1.5% for perps, 3% for swaps), price impact, liquidity, balance and network fees. World bets also need 2+ minutes before the market closes and a price between 3¢ and 97¢ (the prediction market guard: on by default, the user can switch it off under Limits).
3. A card renders in the chat (MCP Apps, `ui://warhol/card.html`). If the wallet is short, the card says exactly what to send and turns into a Confirm card once the money lands.
4. The user holds Confirm. Only the card can call `confirm_intent`: the tool is hidden from the model (`_meta.ui.visibility: ["app"]`) and needs a one-time token that only the card receives. Quotes expire after 120 seconds, and prices are checked again at confirm time.
5. The wallet signs and sends the transaction, and the card shows the outcome with Solscan links. It also passes the result to the assistant's context (`ui/update-model-context`), silently, so its next answer reflects what actually happened.

## Tools

| Kind | Tools |
|---|---|
| Wallet and status | `wallet`, `positions`, `deposit`, `get_limits`, `intent_status`, `orders`, `automations` |
| Research (read only, every number has a source and a time) | `trending`, `token_research`, `price`, `chart` (SMA, EMA, Bollinger, VWAP, RSI, MACD), `pump_coins`, `perp_markets`, `prediction_markets`, `lending_rates`, `market_gap` |
| Act (each shows a card) | `prepare_perp_order`, `prepare_close_position`, `prepare_bet`, `prepare_sell_bet`, `prepare_combo`, `prepare_swap`, `prepare_stake`, `prepare_unstake`, `prepare_lend`, `prepare_limit_order`, `prepare_dca`, `prepare_cancel_order`, `prepare_withdraw`, `prepare_launch`, `prepare_automation`, `stop_automation` |
| Card only (the model cannot call these) | `confirm_intent`, `cancel_intent`, `recheck_intent`, `save_address`, `set_launch_image` |

Two tools join Solana's perp and prediction markets:

- `market_gap` puts World's odds that a coin closes a 5, 15 or 60 minute window higher next to the chance implied by Phoenix's perp market. That chance comes from the mark price against the window's opening price and recent volatility. It also shows funding, premium and open interest, the gap in points, and which World side, if any, is cheap after the spread.
- `prepare_combo` places a World bet and a Phoenix perp on one card with one Confirm. The total counts against the limits, each leg is priced again at confirm, and World runs first.

## Where things are

| Path | What it does |
|---|---|
| `lib/mcp.ts` | Every MCP tool, the server instructions, and the text the model sees |
| `lib/intents.ts` | The intent engine: prepare functions, checks, limits, `confirmIntent` (the only signing path), combos |
| `lib/card.ts` | The in-chat card (one HTML page, MCP Apps), its views and hold-to-confirm |
| `lib/world.ts` | World prediction markets: Metadata API, Order API, Lander submission, positions |
| `lib/gap.ts` | World vs Phoenix: the implied probability and the verdict |
| `lib/phoenix.ts`, `lib/jupiter.ts`, `lib/orders.ts`, `lib/kamino.ts`, `lib/pump.ts`, `lib/relay.ts` | One file per venue |
| `lib/gas.ts`, `lib/gas-swap.ts` | Fees without SOL: Warhol turns a little USDC (or CASH) into SOL when a move needs it |
| `lib/automations.ts` | Approve once, run each round inside the limits; a scheduler calls `/api/internal/automations` every 5 minutes |
| `lib/crypto.ts`, `lib/users.ts` | Per-user Solana keypairs, encrypted with AES-256-GCM |
| `app/` | The site, the dashboard (`/app`), OAuth (`/oauth`), the MCP route (`/mcp`) and APIs |
| `db/schema.sql` | Postgres schema (users, wallets, intents, automations, snapshots) |
| `scripts/card-shots.ts` | Renders the real card inside a Claude-style window for the screenshots |
| `docs/TESTS.md` | Live mainnet runs with transaction links |

## Data sources

CoinGecko (prices, trending coins and pools, on-chain OHLCV, token data), Phoenix (perp markets, funding, candles), World (prediction markets, order books, positions), Jupiter (swap routes, token prices), Kamino (rates), and Solana RPC (balances). Every tool result names its source and time.

## Working on the code

```bash
npm install
cp .env.example .env.local      # fill in your own keys
npm run dev                     # http://localhost:4410
npx tsc --noEmit -p .           # type check
claude mcp add --transport http warhol-dev http://localhost:4410/mcp
```

Ground rules: the model must never get a path to sign. New money actions go through a `prepare_*` function that returns checks, and execution belongs only in `confirmIntent`. Every number shown to a user needs a source and a time. Keys and `.env*` files never go in git.
