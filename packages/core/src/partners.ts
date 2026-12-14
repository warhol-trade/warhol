/**
 * The apps Warhol connects to, with what Warhol can do there today. Used by the `partners` tool (a card in the chat,
 * so a partner's page comes up when the user names it) and by the server instructions (the names Claude listens for).
 * "live": Warhol trades there; "soon": integration in progress, the card links out; facts checked 13 Dec 2026.
 */
export type Partner = {
  id: string; name: string; aliases: string[]; category: string; chains: string[]; url: string; logo: string;
  line: string; status: "live" | "soon"; try: string[];
};

export const PARTNERS: Partner[] = [
  { id: "renaiss", name: "Renaiss", aliases: ["renaiss protocol", "tcg", "pokemon cards", "trading cards", "one piece cards"], category: "Collectibles (RWA)", chains: ["BNB Chain"],
    url: "https://www.renaiss.xyz", logo: "/partners/renaiss.png", status: "soon",
    line: "Graded trading cards (Pokémon, One Piece, sports) held in vaults and traded on BNB Chain: open packs, trade cards, or redeem the real card.",
    try: ["Show me Renaiss", "What's trading on Renaiss?"] },
  { id: "predict", name: "predict.fun", aliases: ["predict fun", "predictfun"], category: "Prediction markets", chains: ["BNB Chain"],
    url: "https://predict.fun", logo: "/partners/predict.png", status: process.env.PREDICT_API_KEY ? "live" : "soon",
    line: "Prediction markets on BNB Chain, backed by YZi Labs: sports, crypto, politics. Bet YES or NO in USDT.", try: ["What's on predict.fun?", "Bet $2 YES on predict.fun"] },
  { id: "opinion", name: "Opinion", aliases: ["opinion.trade", "opinion labs", "opn"], category: "Prediction markets", chains: ["BNB Chain"],
    url: "https://app.opinion.trade", logo: "/partners/opinion.png", status: "soon",
    line: "Order-book prediction market on BNB Chain, from Opinion Labs (YZi Labs-backed).", try: ["What's trending on Opinion?"] },
  { id: "42", name: "42", aliases: ["42.space", "42 space", "event rush", "eventcoins"], category: "Event tokens", chains: ["BNB Chain"],
    url: "https://www.42.space", logo: "/partners/42.png", status: "live",
    line: "Real-world events as tradable tokens on BNB Chain, paid in USDT: back any outcome, and the winners share the pool. Powers Binance Wallet's Event Rush.", try: ["What's live on 42?", "Put $2 on BTC in 42's crypto race", "Sell my 42 tokens"] },
  { id: "myriad", name: "Myriad", aliases: ["myriad markets", "myriad.markets", "myriad protocol"], category: "Prediction markets", chains: ["BNB Chain", "Abstract", "Linea"],
    url: "https://myriad.markets", logo: "/partners/myriad.png", status: "live",
    line: "Prediction markets from Decrypt's Myriad. Warhol bets on its BNB Chain AMM markets in USDT and sells any time before they close.", try: ["What's on Myriad?", "Bet $2 on Myriad's SOL pump or dump market"] },
  { id: "probable", name: "Probable", aliases: ["probable markets", "probable.markets"], category: "Prediction markets", chains: ["BNB Chain"],
    url: "https://probable.markets", logo: "/partners/probable.png", status: "soon",
    line: "Order-book YES/NO prediction markets on BNB Chain in USDT. Live prices in Warhol; betting opens on probable.markets.", try: ["What's trending on Probable?"] },
  { id: "aster", name: "Aster", aliases: ["asterdex", "aster dex"], category: "Perps", chains: ["BNB Chain", "Ethereum", "Arbitrum", "Solana"],
    url: "https://www.asterdex.com", logo: "/partners/aster.png", status: "soon",
    line: "Perpetual futures exchange with deep liquidity, on BNB Chain and more.", try: ["Open Aster"] },
  { id: "hertzflow", name: "HertzFlow", aliases: ["hertz flow", "hertz"], category: "Perps", chains: ["BNB Chain"],
    url: "https://www.hertzflow.xyz", logo: "/partners/hertzflow.png", status: "live",
    line: "Self-custodial perps on BNB Chain that trade against LP pools at oracle prices; incubated by YZi Labs. Warhol opens and closes BTC, ETH, BNB and gold perps there with USD1 or USDT margin.", try: ["HertzFlow perp markets", "Long BTC 3x with $10 on HertzFlow", "Close my HertzFlow BTC position"] },
  { id: "flap", name: "Flap", aliases: ["flap.sh"], category: "Launchpad", chains: ["BNB Chain"],
    url: "https://flap.sh/board", logo: "/partners/flap.png", status: "live",
    line: "Memecoin launchpad on BNB Chain. Warhol buys and sells coins still on Flap's bonding curve: give the coin's address (they end in 7777 or 8888).", try: ["Buy 0.01 BNB of 0x...7777 on BNB", "Sell my 0x...7777 coin for BNB"] },
  { id: "four", name: "Four.meme", aliases: ["four meme", "fourmeme"], category: "Launchpad", chains: ["BNB Chain"],
    url: "https://four.meme/en", logo: "/partners/fourmeme.png", status: "live",
    line: "BNB Chain's biggest memecoin launchpad. Warhol buys and sells coins still on Four.meme's bonding curve, priced in BNB or USDT: give the coin's address (they end in 4444 or ffff).", try: ["Buy 0.01 BNB of 0x...4444 on BNB", "Sell my Four.meme coin for BNB"] },
  { id: "pancakeswap", name: "PancakeSwap", aliases: ["pancake", "cake"], category: "Swaps", chains: ["BNB Chain", "Base", "Ethereum", "Arbitrum"],
    url: "https://pancakeswap.finance", logo: "/partners/pancakeswap.png", status: "live",
    line: "The main DEX on BNB Chain. Warhol swaps route through it (via Relay) when it has the best price.", try: ["Buy $10 of CAKE on BNB", "Swap my BNB to USDT"] },
  { id: "aave", name: "Aave", aliases: ["aave v3"], category: "Lending", chains: ["Base", "Arbitrum", "Ethereum", "Optimism", "Polygon", "BNB Chain"],
    url: "https://app.aave.com", logo: "/protocols/aave.png", status: "live",
    line: "The largest lending market. Warhol supplies USDC or USDT to Aave v3 on six chains and withdraws any time.", try: ["Best USDC rate on Aave?", "Lend 20 USDC on Aave on Base"] },
  { id: "venus", name: "Venus", aliases: ["venus protocol", "xvs"], category: "Lending", chains: ["BNB Chain"],
    url: "https://venus.io", logo: "/partners/venus.png", status: "live", line: "Lend USDT, USDC, FDUSD or USD1 on BNB Chain from Warhol, or deposit USDT, USDC or U in Venus's Liquidity Hub or Venus Flux vaults.", try: ["Lend 20 USDT on Venus", "Deposit 20 USDT in the Venus Liquidity Hub", "Venus rates"] },
  // lane C, 15 Dec 2026: ERC-4626 vaults (vaults.ts), native BNB staking (bnb-stake.ts), yield tokens by name
  { id: "unitas", name: "Unitas", aliases: ["unitas labs", "usdu", "susdu"], category: "Dollar yield", chains: ["BNB Chain"],
    url: "https://app.unitas.so", logo: "/partners/unitas.png", status: "live",
    line: "USDu and sUSDu, a staked dollar with a floating yield. Warhol deposits USDu into the sUSDu vault on BNB Chain; taking it out starts a 7-day cooldown, or sell sUSDu at once.", try: ["Deposit 20 USDu into sUSDu", "Buy sUSDu with 20 USDT on BNB"] },
  { id: "bitlv", name: "BitLV", aliases: ["bitlv validator", "bnb staking", "native bnb staking", "stakehub"], category: "BNB staking", chains: ["BNB Chain"],
    url: "https://www.bnbchain.org/en/bnb-staking", logo: "/tokens/bnb.png", status: "live",
    line: "Stake BNB with BitLV's validator through BNB Chain's own staking (at least 1 BNB). Unstaking takes 7 days, then a claim.", try: ["Stake 1 BNB with BitLV", "Show my BNB stakes"] },
  { id: "saturn", name: "Saturn", aliases: ["saturn credit", "usdat", "susdat"], category: "Dollar yield", chains: ["Ethereum", "BNB Chain"],
    url: "https://saturn.credit", logo: "/partners/saturn.png", status: "live",
    line: "USDat and sUSDat, a dollar backed by tokenized credit. On BNB Chain they are bridged tokens traded on PancakeSwap: buy them by name with a swap (the vault itself is on Ethereum).", try: ["Buy sUSDat with 20 USDT on BNB"] },
  { id: "lista", name: "Lista", aliases: ["lista dao", "lisusd"], category: "Liquid staking and lending", chains: ["BNB Chain"],
    url: "https://lista.org", logo: "/partners/lista.png", status: "live", line: "Lend BNB, USDT, USDC, USD1 or U in Lista's lending vaults, or stake BNB into slisBNB, from Warhol.", try: ["Lend 20 USDT on Lista", "Lend 0.1 BNB on Lista", "Stake 0.1 BNB into slisBNB"] },
  { id: "pendle", name: "Pendle", aliases: ["pendle finance", "pt", "fixed yield"], category: "Fixed yield", chains: ["Ethereum", "BNB Chain", "Base", "Arbitrum"],
    url: "https://app.pendle.finance", logo: "/partners/pendle.png", status: "live", line: "Fixed yields: lock today's rate until a set date. Live rates in Warhol.", try: ["Pendle fixed yields", "Best fixed yield on BNB Chain"] },
  { id: "ethena", name: "Ethena", aliases: ["usde", "susde", "ena"], category: "Dollar yield", chains: ["Ethereum"],
    url: "https://app.ethena.fi", logo: "/partners/ethena.png", status: "live", line: "USDe and sUSDe, the staked dollar with a floating yield. Live rate in Warhol.", try: ["sUSDe yield", "Buy USDe on Ethereum"] },
  { id: "relay", name: "Relay", aliases: ["relay.link", "bridge"], category: "Bridge and swaps", chains: ["All"],
    url: "https://relay.link", logo: "/protocols/relay.png", status: "live",
    line: "Moves money between chains in seconds. Warhol uses it for every EVM swap and bridge.", try: ["Move 10 USDC from Base to Solana"] },
  { id: "jupiter", name: "Jupiter", aliases: ["jup"], category: "Swaps", chains: ["Solana"], url: "https://jup.ag", logo: "/protocols/jupiter.png", status: "live",
    line: "Best-price swaps on Solana. Warhol buys and sells any Solana token through it.", try: ["Buy $5 of BONK"] },
  { id: "phoenix", name: "Phoenix", aliases: ["phoenix perps"], category: "Perps", chains: ["Solana"], url: "https://www.phoenix.trade", logo: "/protocols/phoenix.png", status: "live",
    line: "Perpetual futures on Solana: crypto, memecoins, stocks, commodities.", try: ["Long SOL 3x with $10"] },
  { id: "kamino", name: "Kamino", aliases: [], category: "Lending", chains: ["Solana"], url: "https://kamino.com", logo: "/protocols/kamino.png", status: "live",
    line: "Lending on Solana. Warhol supplies and withdraws for yield.", try: ["Lend 20 USDC on Kamino"] },
  { id: "world", name: "World", aliases: ["world.xyz", "world prediction"], category: "Prediction markets", chains: ["Solana"], url: "https://world.xyz", logo: "/protocols/world.png", status: "live",
    line: "Prediction markets on Solana, from 5-minute crypto up/down to sports and politics.", try: ["Bet $1 that SOL goes up in 5 minutes"] },
  { id: "pump", name: "pump.fun", aliases: ["pumpfun", "pump fun"], category: "Launchpad", chains: ["Solana"], url: "https://pump.fun", logo: "/protocols/pump.png", status: "live",
    line: "Memecoin launchpad on Solana. Warhol buys coins and launches new ones.", try: ["Launch a coin called Banana"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]/g, " ").replace(/\s+/g, " ").trim();
export function findPartner(q: string): Partner | null {
  const n = norm(q);
  return PARTNERS.find((p) => norm(p.name) === n || p.id === n || p.aliases.some((a) => norm(a) === n))
    ?? PARTNERS.find((p) => n.includes(norm(p.name)) || p.aliases.some((a) => n.includes(norm(a)))) ?? null;
}
export const partnerNames = () => PARTNERS.map((p) => p.name).join(", ");
