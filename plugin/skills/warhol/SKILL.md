---
name: warhol
description: Use when the user wants to check their Solana wallet, research or chart a coin, or trade, swap, stake, lend or launch a token through Warhol. Explains the prepare-then-confirm flow and where the user confirms in Claude Code.
---

# Using Warhol

Warhol is the user's own Solana wallet, connected through the `warhol` MCP server. Sign-in happens once in the browser when the server is first used (run `/mcp` and pick warhol if it asks).

## What to call

- Balances, positions, limits: `wallet`, `get_limits`.
- Money in: `deposit` (a Solana address, plus an address on Base, Ethereum, Arbitrum, Optimism, Polygon or BNB Chain that arrives as USDC through Relay).
- Research: `trending`, `token_research`, `price` (CoinGecko data, every number with its source and time).
- Charts: `chart` with indicators such as `ema:20`, `sma:50`, `bb:20`, `rsi:14`, `macd`, `vwap`.
- Perps: `perp_markets`, then `prepare_perp_order` or `prepare_close_position` (Phoenix).
- Spot and staking: `prepare_swap`, `prepare_stake`, `prepare_unstake` (Jupiter).
- Lending: `lending_rates`, `prepare_lend` (Kamino).
- Launches: `prepare_launch` (pump.fun).
- Money out: `prepare_withdraw` (only to addresses the user saved on warhol.trade).
- Follow-up: `intent_status`.

## How a move works

1. A `prepare_*` tool checks the user's limits, the price against CoinGecko, liquidity and balance, and creates an intent. It never moves money.
2. The user confirms. In Claude Code there are no in-chat cards, so tell the user to open **https://warhol.trade/app/approvals** and press Confirm there.
3. Poll `intent_status` with the intent id to report the result and the Solscan link.

If the wallet is short, the intent says exactly how much USDC to send and where; tell the user that, not that the trade was blocked. Users never need SOL: Warhol turns a little of their USDC into SOL for network fees.

Never claim a trade happened until `intent_status` says `done`.
