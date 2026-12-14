/** Everything launch-sensitive in one place. */
export const site = {
  name: "Warhol",
  tagline: "Give your AI a wallet",
  description:
    "Warhol gives Claude and ChatGPT a Solana wallet. Research any coin on any chain with CoinGecko, buy any Solana token through Jupiter, stake SOL, launch coins on pump.fun, trade Phoenix perps, and confirm every move yourself, right in the chat.",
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
  { name: "Pump", what: "Trending coins, launch and buy", via: "direct", logo: "/protocols/pump.png", href: "https://pump.fun", live: true },
  { name: "Jito", what: "Stake as JitoSOL", via: "Jupiter", logo: "/protocols/jito.png", href: "https://jito.network", live: true },
  { name: "Marinade", what: "Stake as mSOL", via: "Jupiter", logo: "/protocols/marinade.png", href: "https://marinade.finance", live: true },
  { name: "Sanctum", what: "Stake as INF", via: "Jupiter", logo: "/protocols/sanctum.png", href: "https://sanctum.so", live: true },
  { name: "BlazeStake", what: "Stake as bSOL", via: "Jupiter", logo: "/protocols/blazestake.png", href: "https://stake.solblaze.org", live: true },
  { name: "Relay", what: "Swaps and bridges, any chain", via: "direct", logo: "/protocols/relay.png", href: "https://relay.link", live: true },
  { name: "CoinGecko", what: "Research, every chain", via: "direct", logo: "/protocols/coingecko.png", href: "https://www.coingecko.com", live: true },
  { name: "Kamino", what: "Lend for yield", via: "direct", logo: "/protocols/kamino.png", href: "https://kamino.finance", live: true },
  { name: "World", what: "Prediction markets", via: "direct", logo: "/protocols/world.png", href: "https://world.xyz", live: true },
  { name: "Aave", what: "Lend on Base, Arbitrum and more", via: "direct", logo: "/protocols/aave.png", href: "https://aave.com", live: true },
  { name: "Venus", what: "Lend on BNB Chain", via: "direct", logo: "/partners/venus.png", href: "https://venus.io", live: true },
  { name: "Lista", what: "Stake BNB as slisBNB", via: "Relay", logo: "/partners/lista.png", href: "https://lista.org", live: true },
] as const;
