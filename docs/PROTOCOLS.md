# Protocols: what Warhol does today and what comes next

Checked against live APIs on 6 Dec 2026. "Live test" means a real mainnet transaction through warhol.trade/mcp.

## Live today

| What | Protocol | How | Live test |
|---|---|---|---|
| Perps, 115+ markets, TP/SL | Phoenix | Rise SDK 0.13, isolated market orders | see TESTS.md |
| Swap any Solana token, xStocks | Jupiter | Swap API (lite-api) | see TESTS.md |
| Liquid staking (JitoSOL, JupSOL, mSOL, bSOL, INF) | Jupiter routes into the LST pools | Swap API | see TESTS.md |
| Lend for yield | Kamino | klend-sdk 14 | see TESTS.md |
| Launch a coin | pump.fun | pump-sdk 4.3 | see TESTS.md |
| Charts, research, trending | CoinGecko Pro | REST + on-chain (GeckoTerminal) OHLCV, incl. pump.fun curves from creation | read only |
| Deposits from 6 EVM chains | Relay | deposit address, delivered as USDC | |
| Card / Apple Pay | MoonPay via Privy | onramp | |
| Limit orders, stop loss, DCA | Jupiter order API | trigger/v2, per-wallet vault run by Jupiter | live 6 Dec: limit placed+listed+cancelled, DCA round filled+cancelled |
| Gas without SOL | Warhol gas tank + Jupiter | swaps just enough USDC to SOL per move | see TESTS.md |

## Next, ranked by how much they help win and help users

| # | What the user says | Protocol | Status of the API | Notes |
|---|---|---|---|---|
| 1 | "Bet $5 that BTC hits $150k" | Jupiter Prediction (Polymarket + Kalshi markets) | Live, beta. `api.jup.ag/prediction/v1`. Reads keyless (0.5 rps); orders need an `x-api-key`. Min order $5. | The prediction half of the Perps & Prediction Markets track. Buy orders are refused from US, South Korea and Australia IPs; our server runs in iad1 (US), so this needs a compliance decision before shipping. |
| 2 | "Buy SOL if it drops to $50" / "DCA $10 a day into JUP" | Jupiter order API (limit + DCA) | Built 6 Dec, see Live today. | Phoenix next: a ladder of limit orders for "DCA into a perp". |
| 3 | "Show me the chart of the coin I just launched" | CoinGecko on-chain OHLCV | Live, Pro key. 1-minute candles from creation. | Built; ships with the next approved deploy. Pool endpoint also gives bonding-curve graduation %. |
| 4 | "Launch it on Bags so fees go to @friend" | Bags (Meteora DBC) | API with fee-share in basis points | Fee sharing to an X handle is a great demo. |
| 5 | "Launch on Jupiter Studio / LetsBonk / Meteora" | Meteora DBC, Raydium LaunchLab | SDK / on-chain | Same Launch card, choice of launchpad. |
| 6 | "Set my stop to $50" on an open trade | Phoenix conditional orders | Rise SDK | Edit TP/SL on open positions, limit orders, TWAP. Deepens the judge sponsor. |
| 7 | "Put my idle USDC to work" | Jupiter Lend, Kamino Multiply, Sanctum (any LST) | APIs/SDKs | Compare rates across venues in one card. |
| 8 | "Send 5 USDC to toly.sol" | SNS (.sol names) | public resolver | Resolve once when the user saves the address; never trust a name from model text. |
| 9 | World prediction markets | World | Catalog and orders behind Cloudflare Turnstile | Judge sponsor; needs builder access from them. |
| 10 | "Pay for this API" | x402 / Solana Pay | open standards | The "AI pays for APIs" roadmap item. |

Other chains, later: launchpads on Base (Zora, Clanker, Flaunch) and BNB Chain (four.meme), reached through Relay. The hackathon is Solana, so these wait.

## How we stop the next "Phoenix changed under us"

1. **Live matrix before every release**: `scratchpad live/run.mts` runs every action on mainnet with a test wallet (about $40). See TESTS.md for the last run.
2. **Hourly canary** (proposed): build every transaction type without signing (Phoenix, Jupiter, Kamino, pump.fun, Jupiter Prediction) and alert on any new error. A build-only check like this caught the Phoenix `executionPrice` change in one call.
3. **Watch SDK changelogs**: Phoenix ships Rise releases several times a week (0.12.1 → 0.13.0 in three days).
