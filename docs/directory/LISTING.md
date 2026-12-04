# Warhol: directory listing

Everything the Claude directory forms ask for, ready to paste. Submit at
[claude.ai/directory/manage](https://claude.ai/directory/manage) → **Submit new**.

- **MCP connector** (Claude on the web, desktop and mobile): server URL `https://warhol.trade/mcp`
- **Plugin bundle** (Claude Code): repository `warhol-trade/warhol`, plugin path `plugin`, branch `main`

Images in this folder: `icon.png` (512×512) and five 1200px screenshots of the in-chat cards, each with the prompt that produced it.

---

## Listing

**Server name** (max 100)
Warhol

**One-liner** (max 200)
Give Claude a Solana wallet: research any coin, chart it, and trade perps, swap, stake, lend or launch tokens, with every move confirmed by you.

**Description** (max 2,000)

Warhol gives Claude its own Solana wallet, with limits you set and a confirm step you control.

Ask in plain words and Warhol prepares the move:
- Research any coin on any chain with CoinGecko data, every number sourced and timestamped.
- Draw price charts with indicators (EMA, SMA, Bollinger bands, RSI, MACD, VWAP) right in the chat.
- Trade 115+ Phoenix perpetual futures: crypto, memecoins, stocks and gold.
- Swap any Solana token through Jupiter, which routes across Raydium, Orca, Meteora and Pump.
- Stake SOL as JitoSOL, JupSOL, mSOL, bSOL or INF, and lend USDC or SOL on Kamino.
- Launch a coin on pump.fun.

How it stays safe:
- Claude never gets a tool that signs. Every money move opens a card in the chat showing the amount, price, fees and route; it only goes through when you press Confirm. The confirm button is an app-only tool the model cannot call.
- Before the card appears, Warhol checks your per-trade and per-day limits, the venue's price against CoinGecko, price impact and liquidity.
- Money only leaves to addresses you saved yourself on warhol.trade, never to one the AI read somewhere.
- Short on money? The card shows exactly what to send, from Solana or from Base, Ethereum, Arbitrum, Optimism, Polygon or BNB Chain, and turns into a Confirm card once it lands. You never need SOL for fees.
- Pause every agent or disconnect one from your dashboard at any time.

Sign in with Google, X, email or a Solana wallet. Your wallet is created on first sign-in.

**Categories** (pick up to 5)
Finance · Data & analytics · Productivity

**Documentation URL**
https://github.com/warhol-trade/warhol#readme

**Privacy policy URL**
https://warhol.trade/privacy

**Terms of service URL**
https://warhol.trade/terms

**Support contact**
https://github.com/warhol-trade/warhol/issues (add your support email in the form)

**Icon**
`icon.png` (512×512)

**URL slug** (permanent)
warhol

---

## Use cases

**Primary use cases**
1. Check a wallet: balances, perp positions, limits and recent activity.
2. Research and chart: trending coins, token data and price charts with indicators.
3. Trade with confirmation: Phoenix perps, Jupiter swaps, liquid staking, Kamino lending, pump.fun launches, each confirmed by the user on a card.
4. Fund the wallet from any chain: a Solana address plus a Relay deposit address for six EVM chains, delivered as USDC.

**Setup needed**
Add the connector and sign in once (Google, X, email or a Solana wallet). A Solana wallet is created for the user. To trade, the user sends USDC to it; the card shows how much and where.

**Reads, writes or both**
Both. Read tools are marked `readOnlyHint: true`. `prepare_*` tools only create a pending intent (`destructiveHint: false`). The single money-moving tool, `confirm_intent`, is app-only (hidden from the model, callable only by the card's Confirm button) and marked `destructiveHint: true`.

---

## Company

**Company**: Warhol
**Website**: https://warhol.trade
**Primary contact**: (your name and email)

## Authentication

OAuth 2.1 authorization server built in: dynamic client registration and client ID metadata documents, PKCE S256, refresh-token rotation. Discovery at `https://warhol.trade/.well-known/oauth-authorization-server` and `https://warhol.trade/.well-known/oauth-protected-resource`. Users sign in with Google, X or email (Privy), or by signing a message with a Solana wallet.

## Data handling

- **APIs**: Warhol's own API (warhol.trade), which calls third parties: CoinGecko and GeckoTerminal (market data), Phoenix (perps), Jupiter (swaps and prices), Kamino (lending), pump.fun (launches), Relay (cross-chain deposits), Solana RPC, and Privy (sign-in and card payments via MoonPay).
- **Stored**: sign-in identity, an AES-256-GCM encrypted wallet key, limits, saved addresses, prepared moves and hourly balance snapshots.
- **Not stored**: conversations. Warhol sees only the tool calls made to it.
- **Personal health data**: no. **Sponsored content**: no.

## Test & launch

Every tool was run through a custom connector in Claude and an automated MCP client (`scripts/e2e.ts`): OAuth, tool list, wallet, deposit, trending, token_research, price, chart, perp_markets, lending_rates, every `prepare_*` tool, intent_status, get_limits, and the card's confirm, recheck and cancel buttons.

For Verified review, a reviewer can sign in with any email at https://warhol.trade/login; a funded test wallet can be provided on request.

## Compliance notes

- **Financial transactions**: yes. Real Solana mainnet transactions, only after the user confirms each one on the card; limits are enforced server-side; the model cannot confirm.
- **Prompt injection**: tool outputs never supply a destination address; withdrawals go only to user-saved addresses; amounts above limits are blocked.
- **Public documentation**: README at https://github.com/warhol-trade/warhol.

---

## Screenshots (MCP App)

| File | Prompt |
|---|---|
| `1-perp.png` | Long SOL with $10 at 3x |
| `2-swap.png` | Buy $5 of BONK |
| `3-chart.png` | Chart SOL on the 1h with the 20 EMA, Bollinger bands and RSI |
| `4-funding.png` | Buy $5 of BONK (empty wallet) |
| `5-done.png` | Confirm |
