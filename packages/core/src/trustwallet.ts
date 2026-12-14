/**
 * Fund Warhol from Trust Wallet: deep links that open Trust Wallet's send screen with the coin and the user's Warhol
 * address filled in; the user checks the amount and sends in the Trust Wallet app. No key, no account.
 * Link format (send?asset=c<coinId>[_t<token>]&address=...): Trust Wallet's developer reference,
 * github.com/trustwallet/tw-agent-skills/blob/main/skills/sdk/references/trust-developer.md. Coin ids from
 * github.com/trustwallet/wallet-core/blob/master/registry.json (smartchain 20000714, solana 501, base 8453, ethereum 60).
 */
import { CHAINS } from "./chains/registry";

const BASE = "https://link.trustwallet.com";
export const TW_COIN = { bnb: 20000714, solana: 501, base: 8453, ethereum: 60 } as const;

export type TrustLink = { label: string; chain: string; symbol: string; url: string };
const send = (coin: number, address: string, token?: string) =>
  `${BASE}/send?${new URLSearchParams({ asset: token ? `c${coin}_t${token}` : `c${coin}`, address })}`;
const stable = (k: "bnb" | "solana" | "base", sym: "USDC" | "USDT") => CHAINS[k].stables.find((s) => s.symbol === sym)?.address;

/** Send links for the coins people hold in Trust Wallet most, to this user's own Warhol addresses. */
export function trustWalletLinks(solana: string, evm: string | null): { evm: TrustLink[]; solana: TrustLink[]; open: string } {
  const e: TrustLink[] = evm ? [
    { label: "USDT on BNB Chain", chain: "BNB Chain", symbol: "USDT", url: send(TW_COIN.bnb, evm, stable("bnb", "USDT")) },
    { label: "BNB", chain: "BNB Chain", symbol: "BNB", url: send(TW_COIN.bnb, evm) },
    { label: "USDC on BNB Chain", chain: "BNB Chain", symbol: "USDC", url: send(TW_COIN.bnb, evm, stable("bnb", "USDC")) },
    { label: "USDC on Base", chain: "Base", symbol: "USDC", url: send(TW_COIN.base, evm, stable("base", "USDC")) },
  ] : [];
  const s: TrustLink[] = [
    { label: "USDC on Solana", chain: "Solana", symbol: "USDC", url: send(TW_COIN.solana, solana, stable("solana", "USDC")) },
    { label: "SOL", chain: "Solana", symbol: "SOL", url: send(TW_COIN.solana, solana) },
  ];
  return { evm: e, solana: s, open: `${BASE}/open_url?${new URLSearchParams({ coin_id: String(TW_COIN.bnb), url: "https://warhol.trade/app" })}` };
}
