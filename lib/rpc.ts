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
  return [env.rpcUrl, process.env.SOLANA_RPC_URL_2].filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
}

function balanced(urls: string[]) {
  const transports = urls.map((url) => createDefaultRpcTransport({ url }));
  let next = 0;
  const transport = (async (req: Parameters<(typeof transports)[0]>[0]) => {
    const start = next++ % transports.length;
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
