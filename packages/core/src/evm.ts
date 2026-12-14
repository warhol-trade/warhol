/**
 * EVM chains: reads (balances, token info, receipts) and sends. Sends never touch a key: each transaction is built
 * here, serialized unsigned, signed by the signer backend under the executing intent's scope, then broadcast.
 */
import {
  createPublicClient, encodeFunctionData, erc20Abi, fallback, formatUnits, getAddress, http, isAddress, parseUnits,
  type Chain, type Hex, type PublicClient, type TransactionSerializable, serializeTransaction,
} from "viem";
import { arbitrum, base, bsc, mainnet, optimism, polygon } from "viem/chains";
import { defineChain } from "viem";
import { CHAINS, EVM_CHAINS, rpcUrlsOf, type EvmChainKey } from "./chains/registry";
import { backend, type SignScope, type Who } from "./signer";
import { prices } from "./coingecko";

const robinhood = defineChain({ id: 4663, name: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } } });
const VIEM: Record<EvmChainKey, Chain> = { bnb: bsc, base, ethereum: mainnet, arbitrum, optimism, polygon, robinhood };
/** Chains without Multicall3: every read is its own call (Robinhood Chain, per anychain's notes). */
const NO_MULTICALL = new Set<EvmChainKey>(["robinhood"]);

const clients = new Map<EvmChainKey, PublicClient>();
export function evmClient(k: EvmChainKey): PublicClient {
  let c = clients.get(k);
  if (!c) {
    const urls = rpcUrlsOf(k);
    c = createPublicClient({
      chain: VIEM[k],
      batch: { multicall: !NO_MULTICALL.has(k) },
      transport: fallback(urls.map((u) => http(u, { timeout: 10_000, retryCount: 1 })), { rank: false }),
    }) as PublicClient;
    clients.set(k, c);
  }
  return c;
}

export const isEvmAddress = (a: string) => isAddress(a.trim(), { strict: false });

// ---------- balances ----------

export type EvmHolding = { chain: EvmChainKey; symbol: string; name: string; address: string | null; decimals: number; amount: number; raw: string; usd: number | null; logo: string };

/** Native gas token, USDC and USDT on every EVM chain in the registry. A chain that fails to answer is left out. */
export async function evmHoldings(owner: string): Promise<{ holdings: EvmHolding[]; failed: EvmChainKey[]; asOf: string }> {
  const who = getAddress(owner);
  const px = await prices([...new Set(EVM_CHAINS.map((k) => CHAINS[k].gas.cgId))]).then((p) => p.prices).catch(() => ({} as Record<string, { usd: number }>));
  const failed: EvmChainKey[] = [];
  const per = await Promise.all(EVM_CHAINS.map(async (k) => {
    const c = CHAINS[k], cl = evmClient(k);
    try {
      const [native, ...toks] = await Promise.all([
        cl.getBalance({ address: who }),
        ...c.stables.map((s) => cl.readContract({ address: s.address as Hex, abi: erc20Abi, functionName: "balanceOf", args: [who] })),
      ]);
      const out: EvmHolding[] = [];
      const n = Number(formatUnits(native, c.gas.decimals));
      out.push({ chain: k, symbol: c.gas.symbol, name: c.gas.name, address: null, decimals: c.gas.decimals, amount: n, raw: native.toString(), usd: px[c.gas.cgId]?.usd != null ? n * px[c.gas.cgId].usd : null, logo: c.gas.logo });
      c.stables.forEach((s, i) => {
        const amt = Number(formatUnits(toks[i] as bigint, s.decimals));
        out.push({ chain: k, symbol: s.symbol, name: s.symbol === "USDC" ? "USD Coin" : s.symbol === "USDG" ? "Global Dollar" : "Tether USD", address: s.address, decimals: s.decimals, amount: amt, raw: String(toks[i]), usd: amt, logo: `/tokens/${s.symbol.toLowerCase()}.png` });
      });
      return out;
    } catch {
      failed.push(k);
      return [];
    }
  }));
  return { holdings: per.flat(), failed, asOf: new Date().toISOString() };
}

/** One balance, for the deposit watcher: native when token is null, else an ERC-20. Raw base units. */
export async function evmBalanceRaw(k: EvmChainKey, owner: string, token: string | null): Promise<bigint> {
  const cl = evmClient(k), who = getAddress(owner);
  return token ? cl.readContract({ address: getAddress(token), abi: erc20Abi, functionName: "balanceOf", args: [who] }) : cl.getBalance({ address: who });
}

export async function erc20Info(k: EvmChainKey, token: string): Promise<{ symbol: string; decimals: number; name: string } | null> {
  const cl = evmClient(k), address = getAddress(token);
  try {
    const [symbol, decimals, name] = await Promise.all([
      cl.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      cl.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
      cl.readContract({ address, abi: erc20Abi, functionName: "name" }).catch(() => ""),
    ]);
    return { symbol, decimals, name };
  } catch {
    return null;
  }
}

/** "wallet" for an address with no code, "token" for an ERC-20 contract, "contract" for any other code. */
export async function evmAddressKind(k: EvmChainKey, a: string): Promise<"wallet" | "token" | "contract"> {
  const code = await evmClient(k).getCode({ address: getAddress(a) });
  if (!code || code === "0x") return "wallet";
  // EIP-7702 delegated EOAs carry 0xef0100 + address: still a person's wallet
  if (code.startsWith("0xef0100") && code.length === 48) return "wallet";
  return (await erc20Info(k, a)) ? "token" : "contract";
}

// ---------- sending ----------

export type EvmCall = { to: string; data?: Hex; value?: bigint };

/** Gas price fields for a new transaction: EIP-1559 where the chain has it, legacy on BNB Chain (its base fee is 0). */
export async function feeFields(k: EvmChainKey): Promise<Pick<TransactionSerializable, "type" | "gasPrice" | "maxFeePerGas" | "maxPriorityFeePerGas">> {
  const cl = evmClient(k);
  if (k === "bnb") {
    const gp = await cl.getGasPrice();
    return { type: "legacy", gasPrice: gp };
  }
  const f = await cl.estimateFeesPerGas();
  // a little headroom so a busy block does not strand the transaction
  return { type: "eip1559", maxFeePerGas: (f.maxFeePerGas! * 12n) / 10n, maxPriorityFeePerGas: f.maxPriorityFeePerGas! };
}

export const feeOf = (f: Awaited<ReturnType<typeof feeFields>>) => (f.type === "legacy" ? f.gasPrice! : f.maxFeePerGas!);

/** What a call will cost in native gas at today's prices (upper bound: gas limit × max fee). */
export async function estimateCost(k: EvmChainKey, from: string, call: EvmCall): Promise<{ gas: bigint; fees: Awaited<ReturnType<typeof feeFields>>; costWei: bigint }> {
  const cl = evmClient(k);
  const [fees, est] = await Promise.all([
    feeFields(k),
    cl.estimateGas({ account: getAddress(from), to: getAddress(call.to), data: call.data, value: call.value ?? 0n }),
  ]);
  const gas = (est * 13n) / 10n + 5_000n;
  return { gas, fees, costWei: gas * feeOf(fees) };
}

/** Sign (through the signer, under scope) and broadcast one transaction; waits for the receipt. */
export async function evmSend(k: EvmChainKey, who: Who, from: string, scope: SignScope, call: EvmCall, pre?: { gas: bigint; fees: Awaited<ReturnType<typeof feeFields>> }): Promise<{ hash: Hex; feeWei: bigint }> {
  const cl = evmClient(k), sender = getAddress(from);
  const { gas, fees } = pre ?? await estimateCost(k, sender, call);
  const nonce = await cl.getTransactionCount({ address: sender, blockTag: "pending" });
  const tx = { ...fees, chainId: CHAINS[k].chainId!, nonce, gas, to: getAddress(call.to), value: call.value ?? 0n, data: call.data } as TransactionSerializable;
  const unsigned = serializeTransaction(tx);
  const [signed] = await backend().signEvm(who, scope, "evm_tx", [new Uint8Array(Buffer.from(unsigned.slice(2), "hex"))]);
  const hash = await cl.sendRawTransaction({ serializedTransaction: `0x${Buffer.from(signed).toString("hex")}` });
  const r = await cl.waitForTransactionReceipt({ hash, timeout: 90_000, confirmations: 1 });
  if (r.status !== "success") throw new Error(`The transaction reverted on ${CHAINS[k].name} (${hash})`);
  return { hash, feeWei: r.gasUsed * r.effectiveGasPrice };
}

/** The call that sends `amount` of a token (null = the native gas token) to `to`. */
export function transferCall(token: { address: string | null; decimals: number }, to: string, amount: number | "raw", raw?: bigint): EvmCall {
  const units = amount === "raw" ? raw! : parseUnits(amount.toFixed(Math.min(token.decimals, 18)), token.decimals);
  if (!token.address) return { to, value: units };
  return { to: token.address, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [getAddress(to), units] }) };
}
