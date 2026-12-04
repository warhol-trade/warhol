import "server-only";
import { createDefaultRpcTransport, createSolanaRpcFromTransport } from "@solana/kit";
import { env } from "./env";

/**
 * One Solana RPC client for the whole server. Calls that hit the provider's per-second limit
 * (HTTP 429) are retried with a short backoff instead of failing the user's request.
 */
function retrying(url: string) {
  const base = createDefaultRpcTransport({ url });
  const transport = (async (req: Parameters<typeof base>[0]) => {
    for (let i = 0; ; i++) {
      try {
        return await base(req);
      } catch (e) {
        const status = (e as { context?: { statusCode?: number } })?.context?.statusCode;
        if (i >= 5 || (status !== 429 && status !== 503)) throw e;
        await new Promise((r) => setTimeout(r, 250 * 2 ** i + Math.random() * 200));
      }
    }
  }) as typeof base;
  return createSolanaRpcFromTransport(transport);
}

let client: ReturnType<typeof retrying> | null = null;
export const solanaRpc = () => (client ??= retrying(env.rpcUrl));
