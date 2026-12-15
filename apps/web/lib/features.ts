/**
 * warhol.trade/features: every Warhol tool, grouped, with things to say and the exact call. Tool titles,
 * descriptions and inputs come from the live MCP server (lib/warhol-tools.json, written by scripts/card-samples.ts);
 * this file only adds the grouping, the example asks and an example call for each.
 */
export type Feature = { tool: string; say: string[]; args?: Record<string, unknown>; card?: string };
export type FeatureGroup = { id: string; title: string; blurb: string; items: Feature[] };

export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: "wallet", title: "Wallet and money", blurb: "One wallet on Solana and seven EVM chains. Money in, money out, balances and limits.",
    items: [
      { tool: "wallet", say: ["What's in my wallet?", "My balance"], card: "wallet" },
      { tool: "deposit", say: ["How do I add money?", "Deposit USDC on Base", "Fund Warhol from Trust Wallet"] },
      { tool: "positions", say: ["My open positions", "How's my SOL long doing?"], card: "positions" },
      { tool: "prepare_withdraw", say: ["Send 5 USDC to 0x... on Base", "Withdraw my SOL to this address"], args: { asset: "USDC", amount: 5, to: "0x000000000000000000000000000000000000dEaD", chain: "base" }, card: "withdraw" },
      { tool: "save_address", say: ["Save this as my Binance address"] },
      { tool: "preferences", say: ["I only use Solana", "I'm a BNB maxi", "Keep my money safe, no risky pools", "Show me ideas on other chains too"], args: { chains: ["bnb"], other_chains: "ask", risk: "balanced" } },
      { tool: "get_limits", say: ["What are my limits?", "How much can my AI spend today?"], card: "limits" },
      { tool: "points", say: ["My Warhol points", "My invite link"], card: "points" },
    ],
  },
  {
    id: "research", title: "Research", blurb: "Prices, trending coins, charts, token stats and the latest news on every chain, each with its source.",
    items: [
      { tool: "price", say: ["Price of BTC, ETH and SOL", "How's BNB today?"], card: "price" },
      { tool: "trending", say: ["What's trending?", "Trending pools on BNB Chain"], card: "trending" },
      { tool: "token_research", say: ["Tell me about JUP", "Is this token safe? 0x..."], card: "token" },
      { tool: "chart", say: ["SOL chart, 1 hour, with RSI", "BTC 4h with Bollinger bands"], args: { coin: "SOL", interval: "1h", bars: 60, indicators: ["ema", "rsi"] }, card: "chart" },
      { tool: "pump_coins", say: ["Hot pump.fun coins", "New coins about to graduate"], card: "memes" },
      { tool: "news", say: ["Latest crypto news", "Any BNB news today?", "What's new on Binance's Telegram?", "News about Solana"], args: { coin: "BNB", limit: 8 } },
      { tool: "read_post", say: ["What does this post say? x.com/.../status/...", "Read t.me/bnbchain"], args: { link: "https://t.me/bnbchain", limit: 5 } },
      { tool: "bnb_projects", say: ["What is Lista?", "Is Taco Trade safe?", "Newest projects on BNB Chain", "Perps apps on BNB Chain"], args: { query: "lista" }, card: "bnb_projects" },
      { tool: "partners", say: ["What can I do with Aster?", "Show me Warhol's partners"], card: "partner" },
      { tool: "agent_identity", say: ["Who is agent 1 on BNB Chain?", "Check this agent's reputation"], args: { agent_id: "1" } },
      { tool: "partner_markets", say: ["Pendle fixed yields", "Ethena's sUSDe rate", "What's live on 42?", "Markets on Myriad"], args: { app: "pendle" }, card: "pendle" },
    ],
  },
  {
    id: "trade", title: "Swap and bridge", blurb: "Any token on Solana through Jupiter, any token on EVM chains and across chains through Relay, and BNB Chain memecoins on their bonding curves.",
    items: [
      { tool: "prepare_swap", say: ["Buy $10 of BONK", "Swap 20 USDT to CAKE on BNB", "Move my USDC from Base to Solana", "Stake 0.1 BNB into ankrBNB", "Buy 0.01 BNB of 0x...4444 (a Four.meme coin)", "Buy TWT on BNB", "Buy sUSD1+ with USDT"], args: { from: "USDT", to: "CAKE", amount: 20, chain: "bnb" }, card: "swap_bnb" },
      { tool: "prepare_limit_order", say: ["Buy SOL if it drops to $150", "Take profit on JUP at $1.20"], card: "limit" },
      { tool: "prepare_dca", say: ["Buy $10 of SOL every day for a week"] },
      { tool: "orders", say: ["My open orders"] },
      { tool: "prepare_cancel_order", say: ["Cancel my SOL limit order"] },
    ],
  },
  {
    id: "earn", title: "Earn", blurb: "Lend and stake at live rates on Solana and EVM chains, and find the best yield anywhere.",
    items: [
      { tool: "find_yields", say: ["Where can I earn on what I hold?", "Best yield for my USDT on BNB", "Stablecoin yields on Base", "Yields I can get in one tap"], args: { chain: "bnb", token: "USDT" }, card: "yields" },
      { tool: "lending_rates", say: ["Lending rates", "Best USDC rate?"], card: "rates" },
      { tool: "prepare_lend", say: ["Lend 20 USDT on Lista", "Lend 0.1 BNB on Lista", "Lend 50 USDC on Aave on Base", "Lend USDT on Venus", "Deposit 20 USDT in a vault", "Deposit USDu into sUSDu", "Withdraw my USDC from Kamino"], args: { symbol: "USDT", amount: 20, venue: "lista" }, card: "lend_lista" },
      { tool: "prepare_stake", say: ["Stake 1 SOL as JitoSOL"] },
      { tool: "prepare_bnb_stake", say: ["Stake 1 BNB with BitLV", "Unstake my BNB", "Claim my unstaked BNB"] },
      { tool: "bnb_staking", say: ["BNB Chain validators", "My BNB stakes"] },
      { tool: "prepare_unstake", say: ["Unstake my JitoSOL"] },
    ],
  },
  {
    id: "perps", title: "Perps", blurb: process.env.ASTER_TRADING === "1" ? "100+ perpetual futures on Phoenix (crypto, memecoins, stocks, commodities), HertzFlow on BNB Chain, and Aster on your own Aster account." : "100+ perpetual futures on Phoenix (crypto, memecoins, stocks, commodities), and HertzFlow on BNB Chain.",
    items: [
      { tool: "perp_markets", say: ["Perp markets", "Funding on SOL and BTC"], card: "markets" },
      { tool: "prepare_perp_order", say: ["Long SOL 3x with $20", "Short BTC 5x with $50, stop at 72k", "Long BTC 3x with $10 on HertzFlow", ...(process.env.ASTER_TRADING === "1" ? ["Long BTC 5x with $5 on Aster"] : [])], args: { symbol: "SOL", side: "long", margin_usd: 20, leverage: 3 }, card: "perp" },
      { tool: "prepare_close_position", say: ["Close my SOL long"] },
    ],
  },
  {
    id: "predict", title: "Prediction markets", blurb: "World on Solana; predict.fun, 42 and Myriad on BNB Chain. Bet YES or NO, sell any time.",
    items: [
      { tool: "prediction_markets", say: ["What can I bet on?", "BTC 15-minute markets"], card: "predict" },
      { tool: "prepare_bet", say: ["Bet $1 that BTC is down in the next 15 minutes", "$5 on YES for the Lakers", "Put $2 on BTC in 42's crypto race"], card: "bet" },
      { tool: "prepare_sell_bet", say: ["Sell my BTC bet"] },
      { tool: "market_gap", say: ["Where do World and Phoenix disagree on BTC?"], args: { coin: "BTC" }, card: "gap" },
      { tool: "prepare_combo", say: ["Bet BTC up and hedge with a short on one card"] },
    ],
  },
  {
    id: "launch", title: "Launch", blurb: "A new coin on pump.fun, Four.meme or Flap from one sentence.",
    items: [
      { tool: "prepare_launch", say: ["Launch a coin called Banana, ticker BNNA", "Launch a coin paired with NVDAx", "Launch it on Four.meme", "Launch it on pump.fun, Four.meme and Flap"], args: { name: "Banana", ticker: "BNNA", description: "A very serious banana" }, card: "launch" },
      { tool: "set_launch_image", say: ["Use this picture for my coin"] },
    ],
  },
  {
    id: "auto", title: "Automations", blurb: "Approved once on a card, then each round runs inside your limits.",
    items: [
      { tool: "prepare_automation", say: ["Long SOL 5x with $10 every day", "Stop loss on my SOL long at -20%", "Bet $1 on BTC up every hour, 5 times"] },
      { tool: "automations", say: ["My automations"] },
      { tool: "stop_automation", say: ["Stop my SOL DCA"] },
    ],
  },
  {
    id: "cards", title: "Your trader card", blurb: "How your AI sees you as a trader, on one shareable card.",
    items: [
      { tool: "agent_pov", say: ["Make my Warhol crypto card", "Make my Warhol crypto card in Chinese"] },
      { tool: "agent_pov_types", say: ["Show me the 100 trader characters"] },
    ],
  },
  {
    id: "confirm", title: "Confirm and status", blurb: "Your AI prepares; you hold Confirm on the card. These run behind the card.",
    items: [
      { tool: "confirm_intent", say: ["(the Confirm button on a card)"] },
      { tool: "recheck_intent", say: ["Check the card again"] },
      { tool: "cancel_intent", say: ["Cancel that"] },
      { tool: "intent_status", say: ["Did my trade go through?"] },
    ],
  },
];
