<p align="center"><a href="https://warhol.trade"><img src="docs/img/banner.png" alt="Warhol: give your AI a wallet"></a></p>

<p align="center">
  <a href="https://warhol.trade"><img alt="Live at warhol.trade" src="https://img.shields.io/badge/Live-warhol.trade-FFC800?style=flat-square&labelColor=111111"></a>
  <a href="https://warhol.trade/mcp"><img alt="MCP connector" src="https://img.shields.io/badge/MCP-warhol.trade%2Fmcp-111111?style=flat-square&logo=anthropic&logoColor=white"></a>
  <a href="https://warhol.trade/app"><img alt="Open the wallet" src="https://img.shields.io/badge/Wallet-Open%20app-E2683C?style=flat-square"></a>
  <a href="#how-solana-is-used"><img alt="Solana mainnet" src="https://img.shields.io/badge/Solana-mainnet-9945FF?style=flat-square&logo=solana&logoColor=white"></a>
  <a href="#how-coingecko-is-used"><img alt="Data by CoinGecko" src="https://img.shields.io/badge/Data-CoinGecko-8DC63F?style=flat-square&logo=coingecko&logoColor=white"></a>
  <a href="#what-your-ai-can-do"><img alt="Phoenix, Jupiter, Kamino, pump.fun" src="https://img.shields.io/badge/Phoenix%20%C2%B7%20Jupiter%20%C2%B7%20Kamino%20%C2%B7%20pump.fun-live-0F8A4F?style=flat-square&labelColor=111111"></a>
</p>

<p align="center">
  <b>A Solana wallet for Claude and ChatGPT.</b><br>
  Research any coin on any chain, trade and earn on Solana, and confirm every move yourself, right in the chat.
</p>

### Try it

- **Add to Claude:** Settings → Connectors → Add custom connector → `https://warhol.trade/mcp`
- **Claude Code plugin:** `/plugin marketplace add warhol-trade/warhol` then `/plugin install warhol@warhol` (or `claude mcp add --transport http warhol https://warhol.trade/mcp`)
- **ChatGPT:** Settings → Apps → developer mode → create an app with the same URL
- **Your wallet:** [warhol.trade/app](https://warhol.trade/app) (sign in with Google, X, email or a Solana wallet)

### What you can ask it

- "What's trending on Solana?" lists hot coins and pools with CoinGecko numbers.
- "Chart SOL on the 1h with the 20 EMA and RSI" draws it in the chat and explains it.
- "Long SOL with $10 at 3x" opens a Phoenix card to confirm.
- "Buy $5 of BONK", "stake 1 SOL as JitoSOL", "lend 50 USDC on Kamino" each open a card.
- "Launch a coin called Banana, ticker BNNA" opens a pump.fun launch card.
- Wallet empty? The card shows how much to send, from Solana or any EVM chain, and updates by itself.

<p align="center"><img src="docs/directory/1-perp.png" width="49%" alt="Phoenix perp card"> <img src="docs/directory/3-chart.png" width="49%" alt="Chart card with indicators"></p>

<p align="center"><img src="docs/img/product.png" alt="Warhol cards inside the chat: a Phoenix trade, a SOL chart with indicators, and a funding card"></p>

## Use cases

| Use case | Example prompt |
|---|---|
| Check my wallet and positions | "What's in my Warhol wallet, and am I up on my SOL long?" |
| Research and chart a coin | "What's trending on Solana? Chart SOL on the 1h with the 20 EMA and RSI." |
| Trade with confirmation | "Long SOL with $10 at 3x on Phoenix" (or "Buy $5 of BONK") |

**Prerequisites.** A Warhol account (free; sign in with Google, X, email or a Solana wallet on first connect; a wallet is created automatically). To place trades, the wallet needs a few dollars of USDC; read and research tools work with an empty wallet.

**Reads and writes.** Read tools only look things up. `prepare_*` tools create a pending move that does nothing until you press Confirm on its card; only that confirm step signs a Solana transaction.

## What it is

Warhol is a remote [MCP](https://modelcontextprotocol.io) server. Add it to Claude (or ChatGPT in developer mode) as a connector, sign in once, and your AI gets its own Solana wallet with limits you set.

You talk; the AI prepares; **you** confirm on a card inside the chat. The model never gets a tool that signs.

```
you      long SOL with $10 at 3x
claude   ▸ perp_markets  ▸ prepare_perp_order
         ┌ Warhol · Open position ─────────── Quote valid 118 s ┐
         │  You put in $10.00  →  Long SOL 3x ($30 position)    │
         │  Mark $67.98 · liq $45.66 · fee $0.01                │
         │  [ Cancel ]  [ Confirm ]                             │
         └──────────────────────────────────────────────────────┘
you      *taps Confirm*  → lands on Solana, Solscan link in the card
```

## What your AI can do

| Area | Tools | Under the hood |
|---|---|---|
| Wallet | `wallet`, `deposit` | Solana RPC, Jupiter prices, Relay deposit addresses |
| Research | `trending`, `token_research`, `price` | CoinGecko + GeckoTerminal, every number sourced |
| Charts | `chart` (SMA, EMA, Bollinger, VWAP, RSI, MACD) | Phoenix candles (CoinGecko for other coins), drawn in the chat |
| Spot | `prepare_swap` | Jupiter (Raydium, Orca, Meteora, Pump, ...) |
| Staking | `prepare_stake`, `prepare_unstake` | JitoSOL, JupSOL, mSOL, bSOL, INF via Jupiter |
| Perps | `perp_markets`, `prepare_perp_order`, `prepare_close_position` | Phoenix (115+ markets: crypto, memes, stocks, gold) |
| Lending | `lending_rates`, `prepare_lend` | Kamino main market |
| Launches | `prepare_launch` | pump.fun official SDK |
| Money out | `prepare_withdraw` | saved addresses only |
| Status | `intent_status`, `get_limits` | |

Card-only tools (hidden from the model): `confirm_intent`, `cancel_intent`, `recheck_intent`.

<p align="center"><img src="docs/img/life.png" alt="Life of a trade: you ask, the AI prepares, Warhol checks, a card appears, you confirm, done"></p>

## Safety model

- **Prepare, never sign.** Every money tool creates an *intent* and shows a card. Signing happens only through `confirm_intent`, which is hidden from the model (`_meta.ui.visibility: ["app"]`) and needs a one-time token that only the card receives.
- **Limits, checked in order:** agent paused → app switched on → per-trade limit ($200 default) → per-day limit ($500) → CoinGecko price check (1.5% for perps, 3% for swaps) → price impact → liquidity → balance.
- **Short wallet ≠ blocked.** If the balance is short, the card shows exactly what to send (Solana or any EVM chain via Relay) and turns into a Confirm card once the money lands.
- **Quotes expire** after 120 s and are re-checked at confirm time.
- **Money only leaves** to addresses the user saved on warhol.trade, never to one the model read.
- **Disconnect** any AI from the dashboard and its access dies immediately.

## Architecture

<p align="center"><img src="docs/img/arch.png" alt="How Warhol works: Claude and ChatGPT talk to warhol.trade/mcp over MCP and OAuth; the intent engine checks limits; the card's Confirm signs; transactions go to Phoenix, Jupiter, Kamino, pump.fun"></p>

```
Claude / ChatGPT ──MCP (Streamable HTTP + OAuth 2.1)──▶ /mcp
   ▲  card (MCP Apps, ui://warhol/card.html)              │
   └── Confirm → app-only confirm_intent ──▶ intent engine → limits + price checks
                                                          │
                     per-user Solana wallet (AES-256-GCM keystore)
                                                          │ signed tx
     Jupiter · Phoenix · Kamino · pump.fun · Relay (in) · Phoenix + CoinGecko (read)
```

- Next.js 16 on Vercel, Neon Postgres
- `mcp-handler` + MCP SDK v2, MCP Apps card speaking the postMessage protocol directly
- OAuth 2.1 authorization server built in (DCR + client ID metadata documents, PKCE S256)
- Sign-in: Google, X, email (Privy) or any Solana wallet (signed message)
- `@solana/kit`, Phoenix Rise SDK, Kamino klend SDK, pump.fun SDK

## How CoinGecko is used

- `trending`: CoinGecko trending searches plus trending DEX pools across every chain (GeckoTerminal), flagged when tradable as a Phoenix perp.
- `token_research`, `price`: market data for any token on any chain, returned with source and timestamp.
- **Price guard:** before any perp or swap is confirmed, the venue's price is checked against CoinGecko's (`/simple/price`, `/simple/token_price/solana`). Too far apart and the trade is blocked.

## How Solana is used

Every user gets a Solana wallet at sign-in. Trades, stakes, loans and launches are real mainnet transactions signed by that wallet after the user confirms: Jupiter swaps, Phoenix isolated perps, Kamino deposits, pump.fun `create_v2`. Money from other chains arrives as SOL through Relay deposit addresses.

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

## Status

Beta. Wallets are custodial in practice (keys encrypted on the server so the chat can sign after you confirm). Keep small amounts.
