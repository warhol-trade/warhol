/**
 * What a user can do through Warhol with each BNB Chain protocol. Built by scripts/bnb-warhol-map.ts from DefiLlama
 * (every protocol with over $100k locked on BNB Chain, plus the newest listings), with each protocol's token checked:
 * it resolves on BNB Chain and Relay quotes BNB into it. The result is data/bnb-warhol.json, read on first use by
 * bnb-projects.ts. RULES below is the hand-kept part: integrations Warhol has, by DefiLlama slug or parent slug.
 * When an integration ships, add or change its rule here and rerun the script.
 */
export type WarholAct = "swap its token" | "lend" | "stake" | "launch" | "bet" | "perps" | "partner card" | "read only";

/** `how`: one plain line for the user. `token`: the token people mean (BNB Chain contract), when not the protocol's own. */
export type Rule = { acts: WarholAct[]; how: string; try?: string; token?: string };

export const RULES: Record<string, Rule> = {
  // swaps: Relay routes same-chain swaps through BNB Chain's DEX liquidity (PancakeSwap first by volume)
  pancakeswap: { acts: ["swap its token", "partner card"], how: "Warhol's BNB Chain swaps fill on PancakeSwap's pools (through Relay) when it has the best price; buy or sell CAKE.", try: "Buy $10 of CAKE on BNB" },
  thena: { acts: ["swap its token", "partner card"], how: "Warhol's BNB Chain swaps use Thena's pools (through Relay) when they pay best; buy or sell THE.", try: "Buy $10 of THE on BNB" },
  // lending
  "venus-core-pool": { acts: ["lend", "swap its token", "partner card"], how: "Lend USDT, USDC, FDUSD or USD1 on Venus's core pool; buy or sell XVS.", try: "Lend 20 USDT on Venus" },
  "venus-flux": { acts: ["read only"], how: "Warhol lends in Venus's core pool, not Flux; buy or sell XVS." },
  "venus-isolated-pools": { acts: ["read only"], how: "Warhol lends in Venus's core pool, not the isolated pools; buy or sell XVS." },
  "lista-lending": { acts: ["lend", "swap its token", "partner card"], how: "Lend BNB, USDT, USDC, USD1 or U in Lista's lending vaults; buy or sell LISTA.", try: "Lend 20 USDT on Lista" },
  "lista-liquid-staking": { acts: ["stake", "swap its token", "partner card"], how: "Stake BNB into slisBNB (a swap into Lista's staking token).", try: "Stake 0.1 BNB into slisBNB", token: "0xB0b84D294e0C75A6abe60171b70edEb2EFd14A1B" },
  "aave-v3": { acts: ["lend", "partner card"], how: "Lend USDC or USDT on Aave v3 on BNB Chain (and five other chains).", try: "Lend 20 USDT on Aave on BNB" },
  "kinza-finance": { acts: ["read only"], how: "Kinza has frozen new deposits on BNB Chain (checked on chain); Warhol can withdraw an existing Kinza deposit.", try: "Withdraw my USDT from Kinza" },
  "avalon-finance": { acts: ["read only"], how: "Avalon's BNB Chain lending markets are paused (checked on chain)." },
  "alpaca-finance": { acts: ["read only"], how: "Alpaca Finance wound down in 2025; only withdrawals on its own site." },
  // staking and yield tokens (held by swapping into them)
  "binance-staked-eth": { acts: ["stake"], how: "Hold wBETH, Binance's staked ETH, by swapping into it.", try: "Swap 0.1 BNB to wBETH", token: "0xa2E3356610840701BDf5611a53974510Ae27E2e1" },
  "aster-asbnb": { acts: ["stake", "partner card"], how: "Stake BNB into asBNB, Aster's staked BNB (a swap).", try: "Swap 0.1 BNB to asBNB", token: "0x77734e70b6E88b4d82fE632a168EDf6e700912b6" },
  "aster-usdf": { acts: ["swap its token", "partner card"], how: "Hold asUSDF, Aster's yield-bearing dollar, by swapping into it.", try: "Swap 20 USDT to asUSDF", token: "0x917AF46B3C3c6e1Bb7286B9F59637Fb7C65851Fb" },
  "lorenzo-susd1+": { acts: ["swap its token"], how: "Hold sUSD1+, Lorenzo's USD1 yield token, by swapping into it.", try: "Swap 20 USDT to sUSD1+", token: "0x4F2760B32720F013E900DC92F65480137391199b" },
  "solv-basis-trading": { acts: ["swap its token"], how: "Hold xSolvBTC, Solv's yield-bearing BTC, by swapping into it.", try: "Swap 0.1 BNB to xSolvBTC", token: "0x1346b618dC92810EC74163e4c27004c921D446a5" },
  solvbtc: { acts: ["swap its token"], how: "Hold SolvBTC by swapping into it.", try: "Swap 0.1 BNB to SolvBTC", token: "0x4aae823a6a0b376De6A78e74eCC5b079d38cBCf7" },
  "unitas-usdu": { acts: ["swap its token"], how: "Hold USDu or sUSDu (Unitas's staked dollar) by swapping into it.", try: "Swap 20 USDT to sUSDu", token: "0x385c279445581a186a4182a5503094ebb652ec71" },
  ankr: { acts: ["stake"], how: "Stake BNB into ankrBNB (a swap into Ankr's staking token).", try: "Swap 0.1 BNB to ankrBNB", token: "0x52F24a5e03aee338Da5fd9Df68D2b6FAe1178827" },
  usdd: { acts: ["swap its token"], how: "Hold USDD by swapping into it.", try: "Swap 20 USDT to USDD", token: "0x45E51bc23D592EB2DBA86da3985299f7895d66Ba" },
  "pendle-v2": { acts: ["partner card"], how: "Pendle's fixed yields on BNB Chain, shown live in Warhol (buying PTs is not in Warhol yet).", try: "Best fixed yield on BNB Chain" },
  // launchpads
  "four.meme": { acts: ["launch", "partner card"], how: "Launch a coin on Four.meme, or buy and sell coins still on its bonding curve.", try: "Launch a coin called Banana on Four.meme" },
  "flap-sh": { acts: ["launch", "partner card"], how: "Launch a coin on Flap, or buy and sell coins still on its bonding curve.", try: "Launch a coin called Banana on Flap" },
  // partners with a card (integration in progress)
  "predict-fun": { acts: ["bet", "partner card"], how: "Bet YES or NO on predict.fun's markets, paid in USDT.", try: "What's on predict.fun?" },
  opinion: { acts: ["partner card"], how: "Opinion's prediction markets: a card that links out (trading through Warhol not yet)." },
  hertzflow: { acts: ["partner card"], how: "HertzFlow perps: a card that links out (trading through Warhol not yet)." },
  aster: { acts: ["partner card"], how: "Aster: a card that links out for perps; buy or sell ASTER; stake BNB into asBNB." },
};

/** Default line by DefiLlama category, when no rule and no tradable token. */
export const CATEGORY_LINE: Record<string, string> = {
  CEX: "A centralized exchange: Warhol cannot trade on it.",
  Bridge: "A bridge: Warhol moves money between chains through Relay instead.",
  "Cross Chain Bridge": "A bridge: Warhol moves money between chains through Relay instead.",
  "Canonical Bridge": "A bridge: Warhol moves money between chains through Relay instead.",
  Dexs: "Warhol does not trade on this DEX by name; Relay routes swaps through whichever pools pay best.",
  Lending: "Lending here is not in Warhol; Warhol lends on Venus, Lista and Aave.",
  CDP: "Borrowing against collateral here is not in Warhol.",
  Derivatives: "Perps here are not in Warhol.",
  Options: "Options here are not in Warhol.",
  Launchpad: "Launches here are not in Warhol; Warhol launches on Four.meme and Flap.",
  "Prediction Market": "Bets here are not in Warhol.",
  "Liquid Staking": "Staking here is not in Warhol.",
  "Token Locker": "A token locker: nothing for Warhol to do.",
  Privacy: "A privacy pool: not in Warhol.",
  Payments: "Payments app: not in Warhol.",
};
export const DEFAULT_LINE = "Deposits into this app are not in Warhol.";

// ---- runtime lookup (bnb-projects.ts) ----
export type WarholEntry = {
  slug: string; name: string; category: string; tvlBnbUsd: number; url: string | null; listedAt: string | null;
  token: { symbol: string; address: string; routes: boolean; byName: boolean; checkedBy?: string } | null;
  acts: WarholAct[]; warhol: string; try: string | null;
};
type MapFile = { asOf: string; source: string; entries: WarholEntry[] };
let map: { file: MapFile; byName: Map<string, WarholEntry> } | null = null;
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

export async function warholMap() {
  if (!map) {
    const file = (await import("./data/bnb-warhol.json")).default as unknown as MapFile;
    map = { file, byName: new Map(file.entries.map((e) => [norm(e.name), e])) };
  }
  return map;
}
export async function warholFor(name: string): Promise<WarholEntry | null> {
  return (await warholMap()).byName.get(norm(name)) ?? null;
}
