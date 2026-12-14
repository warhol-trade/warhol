/**
 * Checks the chain registry against the chains themselves: every RPC answers with the right chain id, and every
 * USDC/USDT address is a token with the expected symbol and decimals.
 *   npx tsx scripts/evm-registry-check.ts
 */
import { createPublicClient, erc20Abi, getAddress, http } from "viem";
import { CHAINS, EVM_CHAINS, rpcUrlsOf } from "../packages/core/src/chains/registry";

let bad = 0;
for (const k of EVM_CHAINS) {
  const c = CHAINS[k];
  for (const url of rpcUrlsOf(k)) {
    const cl = createPublicClient({ transport: http(url, { timeout: 10_000 }) });
    const id = await cl.getChainId().catch((e) => `error ${(e as Error).message.slice(0, 60)}`);
    const ok = id === c.chainId;
    if (!ok) bad++;
    console.log(`${ok ? "ok " : "BAD"} ${c.name.padEnd(10)} rpc ${url} → chain ${id}`);
  }
  const cl = createPublicClient({ transport: http(rpcUrlsOf(k)[0], { timeout: 10_000 }) });
  for (const s of c.stables) {
    const a = getAddress(s.address);
    const [sym, dec] = await Promise.all([
      cl.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }).catch(() => "?"),
      cl.readContract({ address: a, abi: erc20Abi, functionName: "decimals" }).catch(() => -1),
    ]);
    // USDC on some chains reads "USDC", Binance-Peg reads "USDC"; USDT on Base reads "USDT"; accept symbols that start with the expected one
    const ok = String(sym).toUpperCase().replace(/₮/g, "T").replace(/[^A-Z]/g, "").startsWith(s.symbol) && dec === s.decimals;
    if (!ok) bad++;
    console.log(`${ok ? "ok " : "BAD"} ${c.name.padEnd(10)} ${s.symbol} ${a} → ${sym}, ${dec} decimals`);
  }
}
console.log(bad ? `\n${bad} problem(s)` : "\nregistry matches the chains");
process.exit(bad ? 1 : 0);
