## World prediction markets (8 Dec 2026, mainnet, through Claude + warhol.trade/mcp)

| Step | Result | Tx |
|---|---|---|
| Find "BTC down in the next 15 minutes" | `prediction_markets` found WXBTC15M-26DEC072230-15 (NO at 58.1¢) | |
| Bet $1 on NO | card quoted 1.722 contracts; filled 1.7288 (partially signed by the wallet, landed by World Lander) | 2V2XqrZcrSYFCR9JNuHhhGmGnmHTxmbDyviZJUpti6sB3ahRbSAz6cwWnkFhbmMmL2MAX13vNvYcTLBKbGTbRxQw |
| Sell the position | card estimated $0.79; paid $0.87 USDC | 2iYCXaeikU5RMKUVXbGjLpN3j1Ct5SkPF5t7qwW5cTro1e8hPNMffFkhay8J2gKdu8YyXfFtDcM9Dzvcr688Ez2x |

| Swap $2 USDC into CASH (World's settlement coin) | 2.0004 CASH through Jupiter | 3jk2pEhi3vHBHfipsmtv66xegAiuJYPJvw7bbZ4uUocExUBXg4Q3XG3RS3T7R4mQ9b9XL5QdiEu6inKqULKPKF76 |
| Bet $1 on NO from the World vs Phoenix card, paid with CASH | card: "$2.00 CASH pays for it"; on chain −1.000 CASH, +1.2173 NO, no USDC touched | Kb61x5CsSesnmxMckeR9VQdEpFWAgGrYhBn3cCHwRDaHdCEUy3ek7vRXeMR8e1o3B3d3RrzUh1mX5Px2hRMEmci |
| World bet + Phoenix long on one card (`prepare_combo`) | one Confirm; World YES filled 8.03 contracts, then Phoenix BTC long 3x opened | 42usfNzKCb3Rho8TiQXPiSFdLfGhEQsK4122ysKuS94hSPbsHfSZ2YhDJr3YihF8vt29V22iohUwWMhXh1X7Nd3Z, 4qXByi4oCYDPM8RF4DkyQpAdYSXaCxozPkuuJSJhGeiicYRrmuD1NheBEcHH31cv3kLWfM2z6uXxMs9XU2wr7pXf |

Also checked: a World-built $1 USDC→YES transaction simulates cleanly on mainnet; positions parse from World's
documented schema (raw 6-decimal units); search for "will the lakers win", "fed rates", "bitcoin 200k"; up/down by
series for every coin and window; CASH→USDC (2.006 → 2.0056) and CASH→SOL quotes on Jupiter.
Not yet run live: a CASH-only wallet topping up its own gas (CASH→SOL is quoted, not yet executed).


## Limit orders and DCA (6 Dec 2026, mainnet, through warhol.trade/mcp)

| Step | Result | Tx |
|---|---|---|
| Limit: buy $10 SOL at $40 | placed in 3.8s, listed by `orders` | oxuJNq8SKxTtc9wXx1ZnjMdoqiLzUUoNq38WeuqD3UdCxt79XSqHhfUADCgXriEZU5ioRBhXuYRm83YLeF82xhZ |
| Cancel limit | done in 7.2s, $10 back | 483z74wxbxC9Rki1FnA97hW2Zc6kTbG2rSWEUwgCmPxGMhxFbxNwor8eSEb5JWeFQjGkWRx7jkBSfhnXaRPM79oH |
| DCA: $20 into JUP, 2 daily rounds | created in 1.7s; round 1 filled within a minute (47.73 JUP) | 3d26cWD1mGJTNLogu5gFfiYH4bWmjwcHTe46cphZvB5mpRsPt3qK1yrw9rnxps6317VShKCUTyBr5CbqJnHZAjEE |
| Cancel DCA | done in 4.4s, unspent $10 back | 62AiaxQCeN8eW7vnSNyjcPyLd9WmmxkjNQ6G7BeqNqhqvPBxkyTCoBxuD96ccWV7wRmXh3vYWMNNicmCCextJDFt |
| Sell JUP back | 2.1s | 4UrtjDnSQkD3QpFVYL9CwL3HyQNK6q4zEE8y3Q39yA7yTcbarhEU1gjBpp5VVyQSzWe2tdvegSpaRH4gzeWvrH55 |

Total cost of both runs: about $0.40 (fees, gas top-up, JUP spread).
