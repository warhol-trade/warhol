import "server-only";
import { createDefaultRpcTransport, createSolanaRpcFromTransport } from "@solana/kit";
import { env } from "./env";

/**
 * One Solana RPC client for the whole server, spread over every configured endpoint
 * (SOLANA_RPC_URL, SOLANA_RPC_URL_2). Calls take turns between endpoints; a call that hits
 * a per-second limit (HTTP 429) or a busy node (503) is retried on the next endpoint with a
 * short backoff instead of failing the user's request.
 */
export function rpcUrls(): string[] {
  // SOLANA_RPC_URL_2 is the Helius Pro plan: it goes first, the other endpoint is the fallback
  return [process.env.SOLANA_RPC_URL_2, env.rpcUrl].filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
}

function balanced(urls: string[]) {
  const transports = urls.map((url) => createDefaultRpcTransport({ url }));
  let next = 0;
  const transport = (async (req: Parameters<(typeof transports)[0]>[0]) => {
    // always start on the Pro endpoint; take turns only while falling back
    const start = 0;
    next++;
    for (let i = 0; ; i++) {
      try {
        return await transports[(start + i) % transports.length](req);
      } catch (e) {
        const status = (e as { context?: { statusCode?: number } })?.context?.statusCode;
        if (i >= 5 || (status !== 429 && status !== 503)) throw e;
        // other endpoint first; back off once every endpoint has been tried
        if ((i + 1) % transports.length === 0) await new Promise((r) => setTimeout(r, 250 * 2 ** Math.floor(i / transports.length) + Math.random() * 200));
      }
    }
  }) as (typeof transports)[0];
  return createSolanaRpcFromTransport(transport);
}

let client: ReturnType<typeof balanced> | null = null;
export const solanaRpc = () => (client ??= balanced(rpcUrls()));

/** For SDKs that take a URL (pump.fun, Phoenix): spread them over the endpoints too. */
export function rpcUrlFor(slot: number): string {
  const u = rpcUrls();
  return u[slot % u.length];
}

/**
 * Priority fee in microlamports per compute unit, from Helius's live estimate ("high" level),
 * so a transaction lands during busy minutes. Capped so the whole fee never passes
 * MAX_FEE_LAMPORTS; falls back to a fixed price if the estimate is unavailable.
 */
const MAX_FEE_LAMPORTS = 500_000; // 0.0005 SOL
export async function priorityFee(computeUnits: number, accountKeys: string[] = []): Promise<number> {
  const floor = 50_000;
  const cap = Math.floor((MAX_FEE_LAMPORTS * 1_000_000) / Math.max(computeUnits, 1));
  const url = rpcUrls().find((u) => u.includes("helius"));
  if (!url) return Math.min(floor, cap);
  try {
    const r = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(1500),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getPriorityFeeEstimate", params: [{ accountKeys: accountKeys.slice(0, 20), options: { priorityLevel: "High" } }] }),
    });
    const est = Number((await r.json())?.result?.priorityFeeEstimate);
    return Math.min(cap, Math.max(floor, Number.isFinite(est) ? Math.ceil(est) : floor));
  } catch {
    return Math.min(floor, cap);
  }
}
