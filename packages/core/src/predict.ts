/**
 * Shared shapes for prediction markets. The venue is World (world.xyz): see lib/world.ts.
 */
export type Market = {
  marketId: string; title: string; status: string; result: string | null; closeTime: string | null;
  yesPrice: number | null; noPrice: number | null; yesSell: number | null; noSell: number | null; volumeUsd: number | null; provider: string | null; rules: string | null;
  image: string | null;
};
export type PredictEvent = { eventId: string; title: string; category: string; image: string | null; closeTime: string | null; volumeUsd: number | null; markets: Market[] };

export type BetPosition = {
  pubkey: string; marketId: string; side: "yes" | "no"; contracts: number; costUsd: number | null; valueUsd: number | null; pnlUsd: number | null;
  claimable: boolean; claimed: boolean; title: string | null; eventTitle: string | null;
};

/** Many markets have no picture. For one about a big coin, use that coin's logo from CoinGecko. */
const COIN_LOGOS: [RegExp, string][] = [
  [/\b(bitcoin|btc)\b/i, "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png"],
  [/\b(ethereum|eth|ether)\b/i, "https://coin-images.coingecko.com/coins/images/279/large/ethereum.png"],
  [/\b(solana|sol)\b/i, "https://coin-images.coingecko.com/coins/images/4128/large/solana.png"],
  [/\b(xrp|ripple)\b/i, "https://coin-images.coingecko.com/coins/images/44/large/xrp-symbol-white-128.png"],
  [/\b(dogecoin|doge)\b/i, "https://coin-images.coingecko.com/coins/images/5/large/dogecoin.png"],
];
export function marketImage(image: string | null | undefined, ...titles: (string | null | undefined)[]): string | null {
  if (image) return image;
  const t = titles.filter(Boolean).join(" ");
  return COIN_LOGOS.find(([re]) => re.test(t))?.[1] ?? null;
}
