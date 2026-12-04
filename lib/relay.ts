import "server-only";
import { sql } from "./db";

/**
 * Money in from any chain, through Relay deposit addresses (docs.relay.link/features/deposit-addresses).
 * One reusable ("open") EVM address per user: send ETH or USDC on Base, Ethereum, Arbitrum, Optimism,
 * Polygon, BSC... and Relay delivers SOL to the user's Warhol wallet. SOL pays fees and Warhol swaps
 * what a trade needs into USDC through Jupiter, so one deposit is enough.
 */
const API = "https://api.relay.link";
const SOLANA = 792703809;
const NATIVE_SOL = "11111111111111111111111111111111";
const ZERO = "0x0000000000000000000000000000000000000000";

export const RELAY_CHAINS = ["Base", "Ethereum", "Arbitrum", "Optimism", "Polygon", "BNB Chain"];

export type EvmDeposit = { address: string; chains: string[]; accepts: string; arrivesAs: string; source: string };

export async function evmDepositAddress(userId: string, recipient: string): Promise<EvmDeposit | null> {
  const found = await sql()`select address from deposit_routes where user_id = ${userId} and kind = 'evm'`;
  let address = found[0]?.address as string | undefined;
  if (!address) {
    try {
      const r = await fetch(`${API}/quote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          user: ZERO,
          originChainId: 8453,
          originCurrency: ZERO,
          destinationChainId: SOLANA,
          destinationCurrency: NATIVE_SOL,
          recipient,
          tradeType: "EXACT_INPUT",
          amount: "10000000000000000",
          useDepositAddress: true,
          refundTo: ZERO,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const q = (await r.json()) as { requestId?: string; steps?: { depositAddress?: { address?: string } | string }[] };
      const step = q.steps?.[0]?.depositAddress;
      address = typeof step === "string" ? step : step?.address;
      if (!address) return null;
      await sql()`insert into deposit_routes (user_id, kind, address, request_id) values (${userId}, 'evm', ${address}, ${q.requestId ?? null})
        on conflict (user_id, kind) do nothing`;
    } catch {
      return null;
    }
  }
  return { address, chains: RELAY_CHAINS, accepts: "ETH or USDC (and most tokens Relay supports)", arrivesAs: "SOL in your Warhol wallet, usually within a minute", source: "Relay" };
}
