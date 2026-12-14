import { sql } from "./db";

/**
 * Money in from any chain, through Relay deposit addresses (docs.relay.link/features/deposit-addresses).
 * One reusable ("open") EVM address per user: send ETH, USDC or USDT on Base, Ethereum, Arbitrum,
 * Optimism, Polygon or BNB Chain and Relay delivers USDC to the user's Warhol wallet on Solana.
 * USDC is what Phoenix margin, swaps and Kamino use; Warhol turns a little of it into SOL for fees.
 */
const API = "https://api.relay.link";
const SOLANA = 792703809;
const SOL_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const ZERO = "0x0000000000000000000000000000000000000000";

export type RelayChain = { name: string; id: number; logo: string; coins: { symbol: string; logo: string }[] };
const STABLES = [{ symbol: "USDC", logo: "/tokens/usdc.png" }, { symbol: "USDT", logo: "/tokens/usdt.png" }];
export const RELAY_OPTIONS: RelayChain[] = [
  { name: "Base", id: 8453, logo: "/chains/base.png", coins: [{ symbol: "ETH", logo: "/tokens/eth.png" }, ...STABLES] },
  { name: "Ethereum", id: 1, logo: "/chains/ethereum.png", coins: [{ symbol: "ETH", logo: "/tokens/eth.png" }, ...STABLES] },
  { name: "Arbitrum", id: 42161, logo: "/chains/arbitrum.png", coins: [{ symbol: "ETH", logo: "/tokens/eth.png" }, ...STABLES] },
  { name: "Optimism", id: 10, logo: "/chains/optimism.png", coins: [{ symbol: "ETH", logo: "/tokens/eth.png" }, ...STABLES] },
  { name: "Polygon", id: 137, logo: "/chains/polygon.png", coins: [{ symbol: "POL", logo: "/tokens/pol.png" }, ...STABLES] },
  { name: "BNB Chain", id: 56, logo: "/chains/bnb.png", coins: [{ symbol: "BNB", logo: "/tokens/bnb.png" }, ...STABLES] },
];
export const RELAY_CHAINS = RELAY_OPTIONS.map((c) => c.name);

export type EvmDeposit = { address: string; chains: string[]; accepts: string; arrivesAs: string; source: string };

export async function evmDepositAddress(userId: string, recipient: string): Promise<EvmDeposit | null> {
  const found = await sql()`select address from deposit_routes where user_id = ${userId} and kind = 'evm_usdc'`;
  let address = found[0]?.address as string | undefined;
  if (!address) {
    try {
      const { ensureEvmAddress, getAccount } = await import("./users");
      const refund = await ensureEvmAddress(userId, (await getAccount(userId))?.evmAddress ?? null).catch(() => null);
      if (!refund) return null;
      const r = await fetch(`${API}/quote`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(process.env.RELAY_API_KEY ? { "x-api-key": process.env.RELAY_API_KEY } : {}) },
        body: JSON.stringify({
          user: ZERO,
          originChainId: 8453,
          originCurrency: ZERO,
          destinationChainId: SOLANA,
          destinationCurrency: SOL_USDC,
          recipient,
          tradeType: "EXACT_INPUT",
          amount: "10000000000000000",
          useDepositAddress: true,
          // Relay needs a real refund address; the user's own EVM address (their key) gets anything it cannot deliver
          refundTo: refund,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const q = (await r.json()) as { requestId?: string; steps?: { depositAddress?: { address?: string } | string }[] };
      const step = q.steps?.[0]?.depositAddress;
      address = typeof step === "string" ? step : step?.address;
      if (!address) return null;
      await sql()`insert into deposit_routes (user_id, kind, address, request_id) values (${userId}, 'evm_usdc', ${address}, ${q.requestId ?? null})
        on conflict (user_id, kind) do nothing`;
    } catch {
      return null;
    }
  }
  return { address, chains: RELAY_CHAINS, accepts: "ETH, USDC or USDT (and most tokens Relay supports)", arrivesAs: "USDC in your Warhol wallet, usually within a minute", source: "Relay" };
}
