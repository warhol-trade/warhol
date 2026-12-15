/** Everything launch-sensitive in one place. */
export const site = {
  name: "Warhol",
  tagline: "Give your AI a wallet",
  description:
    "One MCP for all of crypto. Warhol gives Claude and ChatGPT a wallet on Solana, BNB Chain and six more chains: swap and bridge any token, lend and stake for yield, trade perps and prediction markets, buy and launch memecoins, and confirm every move yourself, right in the chat.",
  url: process.env.NEXT_PUBLIC_SITE_URL || process.env.PUBLIC_URL || "http://localhost:4410",
  /** Add real, maintained links here; empty ones are hidden. */
  x: "https://x.com/WarholTrade",
  github: "https://github.com/warhol-trade",
  repo: "https://github.com/warhol-trade/warhol",
  support: "",
} as const;

export const links = {
  phoenix: "https://phoenix.trade",
  coingecko: "https://www.coingecko.com",
  claudeConnectors: "https://claude.ai/settings/connectors",
  chatgptApps: "https://chatgpt.com/#settings/Connectors",
} as const;

/**
 * Warhol's own fees. All 0 for now: nothing is charged anywhere. The wallets are set so a fee can be
 * turned on later by changing one number (basis points: 10 = 0.1%).
 */
export const fees = {
  evmRecipient: "0xbbb9a902ae7ffc06bbb85fb6f7933b5c960662b1",
  solanaRecipient: "DF8Y7T5uaqveUVV4VB1HrisJh4rkcRXvvvtBQNFJVKBG",
  relayBps: 0, // EVM swaps and bridges (Relay app fee, paid to evmRecipient)
  jupiterBps: 0, // Solana swaps (not wired yet: Jupiter needs a fee token account per coin)
} as const;

export const safety = {
  priceGuardPct: 1.5,
  quoteSeconds: 120,
} as const;

export const features = {
  googleLogin: false, // turns on with Privy
  appleLogin: false,
  predictionMarkets: true, // World
} as const;

/** The protocol wall on the site. "via" says how Warhol reaches it; soon = not wired yet. */
export const protocols = [
  { name: "Phoenix", what: "Perps and charts", via: "direct", logo: "/protocols/phoenix.png", href: "https://phoenix.trade", live: true },
  { name: "Jupiter", what: "Swaps, limit orders, DCA", via: "direct", logo: "/protocols/jupiter.png", href: "https://jup.ag", live: true },
  { name: "Raydium", what: "DEX liquidity", via: "Jupiter", logo: "/protocols/raydium.png", href: "https://raydium.io", live: true },
  { name: "Orca", what: "DEX liquidity", via: "Jupiter", logo: "/protocols/orca.png", href: "https://orca.so", live: true },
  { name: "Meteora", what: "DEX liquidity", via: "Jupiter", logo: "/protocols/meteora.png", href: "https://meteora.ag", live: true },
  { name: "Pump", what: "Trending coins, launch coins and buy", via: "direct", logo: "/protocols/pump.png", href: "https://pump.fun", live: true },
  { name: "Jito", what: "Stake as JitoSOL", via: "Jupiter", logo: "/protocols/jito.png", href: "https://jito.network", live: true },
  { name: "Marinade", what: "Stake as mSOL", via: "Jupiter", logo: "/protocols/marinade.png", href: "https://marinade.finance", live: true },
  { name: "Sanctum", what: "Stake as INF", via: "Jupiter", logo: "/protocols/sanctum.png", href: "https://sanctum.so", live: true },
  { name: "BlazeStake", what: "Stake as bSOL", via: "Jupiter", logo: "/protocols/blazestake.png", href: "https://stake.solblaze.org", live: true },
  { name: "Relay", what: "Swaps and bridges, any chain", via: "direct", logo: "/protocols/relay.png", href: "https://relay.link", live: true },
  { name: "CoinGecko", what: "Research, every chain", via: "direct", logo: "/protocols/coingecko.png", href: "https://www.coingecko.com", live: true },
  { name: "Kamino", what: "Lend for yield", via: "direct", logo: "/protocols/kamino.png", href: "https://kamino.finance", live: true },
  { name: "World", what: "Prediction markets", via: "direct", logo: "/protocols/world.png", href: "https://world.xyz", live: true },
  { name: "Aave", what: "Lend on Base, Arbitrum and more", via: "direct", logo: "/protocols/aave.png", href: "https://aave.com", live: true },
  { name: "Venus", what: "Lend on BNB Chain, Liquidity Hub and Flux vaults", via: "direct", logo: "/partners/venus.png", href: "https://venus.io", live: true },
  { name: "Lista", what: "Lend on BNB Chain, stake BNB as slisBNB", via: "direct", logo: "/partners/lista.png", href: "https://lista.org", live: true },
  { name: "predict.fun", what: "Prediction markets on BNB Chain", via: "direct", logo: "/partners/predict.png", href: "https://predict.fun", live: true },
  { name: "Four.meme", what: "Launch, buy and sell BNB memecoins", via: "direct", logo: "/partners/fourmeme.png", href: "https://four.meme", live: true },
  { name: "PancakeSwap", what: "BNB Chain swaps, any listed token", via: "Relay", logo: "/partners/pancakeswap.png", href: "https://pancakeswap.finance", live: true },
  { name: "Flap", what: "Launch, buy and sell BNB memecoins", via: "direct", logo: "/partners/flap.png", href: "https://flap.sh", live: true },
  { name: "42", what: "Event tokens on BNB Chain: bet and sell", via: "direct", logo: "/partners/42.png", href: "https://www.42.space", live: true },
  { name: "Myriad", what: "Prediction markets on BNB Chain", via: "direct", logo: "/partners/myriad.png", href: "https://myriad.markets", live: true },
  { name: "HertzFlow", what: "Perps on BNB Chain: BTC, ETH, BNB, gold", via: "direct", logo: "/partners/hertzflow.png", href: "https://www.hertzflow.xyz", live: true },
  { name: "BNB Chain staking", what: "Stake BNB with a validator (BitLV and more)", via: "direct", logo: "/chains/bnb.png", href: "https://www.bnbchain.org/en/bnb-staking", live: true },
  { name: "Unitas", what: "Earn on USDu as sUSDu", via: "direct", logo: "/partners/unitas.png", href: "https://app.unitas.so", live: true },
  // Aster perps go live with ASTER_TRADING=1 (aster.ts): then this tile can read "Perps on your own Aster account, earn as asUSDF" and via "direct"
  { name: "Aster", what: "Earn as asUSDF, stake BNB as asBNB", via: "Relay", logo: "/partners/aster.png", href: "https://www.asterdex.com", live: true },
  { name: "Saturn", what: "Hold USDat, earn as sUSDat", via: "Relay", logo: "/partners/saturn.png", href: "https://saturn.credit", live: true },
  { name: "Lorenzo", what: "Earn on USD1 as sUSD1+", via: "Relay", logo: "/partners/lorenzo.png", href: "https://lorenzo-protocol.xyz", live: true },
  { name: "Ankr", what: "Stake BNB as ankrBNB", via: "Relay", logo: "/partners/ankr.png", href: "https://www.ankr.com/staking", live: true },
  { name: "Thena", what: "BNB Chain swaps", via: "Relay", logo: "/partners/thena.png", href: "https://thena.fi", live: true },
  { name: "Probable", what: "Prediction markets on BNB Chain", via: "direct", logo: "/partners/probable.png", href: "https://probable.markets", live: true },
  { name: "AlloX", what: "US stocks as tokens on BNB Chain", via: "Relay", logo: "/partners/allox.png", href: "https://www.allox.ai", live: true },
  { name: "Solv", what: "Hold SolvBTC on BNB Chain", via: "Relay", logo: "/partners/solv.png", href: "https://solv.finance", live: true },
  { name: "Crypto news", what: "Headlines from 18 free sources, with links", via: "direct", logo: "/protocols/news.png", href: "https://warhol.trade/features", live: true },
  { name: "Binance", what: "Announcements, listings and delistings", via: "direct", logo: "/protocols/binance.png", href: "https://www.binance.com/en/support/announcement", live: true },
  { name: "Telegram", what: "Read public channels and posts", via: "direct", logo: "/protocols/telegram.png", href: "https://telegram.org", live: true },
  { name: "X", what: "Read any post from its link", via: "direct", logo: "/protocols/x.png", href: "https://x.com", live: true },
  { name: "Trust Wallet", what: "Fund Warhol from Trust Wallet", via: "direct", logo: "/partners/trustwallet.png", href: "https://trustwallet.com", live: true },
] as const;
