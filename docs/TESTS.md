## World prediction markets (8 Dec 2026, mainnet, through Claude + warhol.trade/mcp)

| Step | Result | Tx |
|---|---|---|
| Find "BTC down in the next 15 minutes" | `prediction_markets` found WXBTC15M-26DEC072230-15 (NO at 58.1¢) | |
| Bet $1 on NO | card quoted 1.722 contracts; filled 1.7288 (partially signed by the wallet, landed by World Lander) | 2V2XqrZcrSYFCR9JNuHhhGmGnmHTxmbDyviZJUpti6sB3ahRbSAz6cwWnkFhbmMmL2MAX13vNvYcTLBKbGTbRxQw |
| Sell the position | card estimated $0.79; paid $0.87 USDC | 2iYCXaeikU5RMKUVXbGjLpN3j1Ct5SkPF5t7qwW5cTro1e8hPNMffFkhay8J2gKdu8YyXfFtDcM9Dzvcr688Ez2x |

Also checked: a World-built $1 USDC→YES transaction simulates cleanly on mainnet; positions parse from World's
documented schema (raw 6-decimal units); search for "will the lakers win", "fed rates", "bitcoin 200k"; up/down by
series for every coin and window; CASH→USDC (2.006 → 2.0056) and CASH→SOL quotes on Jupiter.
Not yet run live: a bet paid with CASH, and a CASH-only wallet topping up its own gas.


## Limit orders and DCA (6 Dec 2026, mainnet, through warhol.trade/mcp)

| Step | Result | Tx |
|---|---|---|
| Limit: buy $10 SOL at $40 | placed in 3.8s, listed by `orders` | oxuJNq8SKxTtc9wXx1ZnjMdoqiLzUUoNq38WeuqD3UdCxt79XSqHhfUADCgXriEZU5ioRBhXuYRm83YLeF82xhZ |
| Cancel limit | done in 7.2s, $10 back | 483z74wxbxC9Rki1FnA97hW2Zc6kTbG2rSWEUwgCmPxGMhxFbxNwor8eSEb5JWeFQjGkWRx7jkBSfhnXaRPM79oH |
| DCA: $20 into JUP, 2 daily rounds | created in 1.7s; round 1 filled within a minute (47.73 JUP) | 3d26cWD1mGJTNLogu5gFfiYH4bWmjwcHTe46cphZvB5mpRsPt3qK1yrw9rnxps6317VShKCUTyBr5CbqJnHZAjEE |
| Cancel DCA | done in 4.4s, unspent $10 back | 62AiaxQCeN8eW7vnSNyjcPyLd9WmmxkjNQ6G7BeqNqhqvPBxkyTCoBxuD96ccWV7wRmXh3vYWMNNicmCCextJDFt |
| Sell JUP back | 2.1s | 4UrtjDnSQkD3QpFVYL9CwL3HyQNK6q4zEE8y3Q39yA7yTcbarhEU1gjBpp5VVyQSzWe2tdvegSpaRH4gzeWvrH55 |

Total cost of both runs: about $0.40 (fees, gas top-up, JUP spread).
