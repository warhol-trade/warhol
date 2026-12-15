/**
 * Every chain Warhol touches, in one place. The signer refuses any EVM chain id that is not listed here,
 * and refuses EIP-712 data whose domain is not listed under that chain's typedDomains.
 *
 * Addresses checked on chain with scripts/evm-registry-check.ts on 13 Dec 2026 (Arbitrum and Polygon USDT now read "USD₮0"). BNB Chain's USDC and
 * USDT are bridged (Binance-Peg) tokens with 18 decimals; everywhere else they have 6.
 *
 * RPC: env EVM_RPC_<KEY> (e.g. EVM_RPC_BNB) goes first when set, then the public endpoints below.
 */
export type ChainKey = "solana" | "bnb" | "base" | "ethereum" | "arbitrum" | "optimism" | "polygon" | "robinhood";
export type EvmChainKey = Exclude<ChainKey, "solana">;

export type Stable = { symbol: "USDC" | "USDT" | "USDG"; address: string; decimals: number };

export type ChainInfo = {
  key: ChainKey;
  name: string;
  vm: "svm" | "evm";
  /** EIP-155 chain id (EVM only). */
  chainId: number | null;
  /** Relay's id for the chain. */
  relayId: number;
  /** CoinGecko asset-platform id, to find a token's address on this chain. */
  cgPlatform: string;
  logo: string;
  explorer: { name: string; url: string };
  gas: { symbol: string; name: string; decimals: number; cgId: string; logo: string };
  stables: Stable[];
  rpc: string[];
  /** What exchanges call this network on their withdraw screens. */
  exchangeNames: string[];
  /** How long a deposit takes to show, in words, and the blocks we wait for before calling it received. */
  arrival: string;
  confirmations: number;
  /** Gas tank: the most native gas one top-up may send (in whole units of the gas token), and the target it fills to. */
  tank: { maxTopUp: number; target: number } | null;
  /**
   * EIP-712 domains the signer will sign for on this chain (verifyingContract, lowercase; "" for a domain with no
   * contract). Empty: none. primaryType, when set, is the only message type allowed in that domain; rule adds a check
   * on the message (see evmPolicy).
   */
  typedDomains: { name: string; verifyingContract: string; primaryType?: string; rule?: "own-address" | "no-payment" }[];
};

const usdc = (address: string, decimals = 6): Stable => ({ symbol: "USDC", address, decimals });
const usdt = (address: string, decimals = 6): Stable => ({ symbol: "USDT", address, decimals });
const ETH_GAS = { symbol: "ETH", name: "Ether", decimals: 18, cgId: "ethereum", logo: "/tokens/eth.png" };

export const CHAINS: Record<ChainKey, ChainInfo> = {
  solana: {
    key: "solana", name: "Solana", vm: "svm", chainId: null, relayId: 792703809, cgPlatform: "solana",
    logo: "/chains/solana.png", explorer: { name: "Solscan", url: "https://solscan.io" },
    gas: { symbol: "SOL", name: "Solana", decimals: 9, cgId: "solana", logo: "/protocols/solana.png" },
    stables: [usdc("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), usdt("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB")],
    rpc: [], exchangeNames: ["Solana", "SOL", "SPL"], arrival: "a few seconds", confirmations: 1, tank: null, typedDomains: [],
  },
  bnb: {
    key: "bnb", name: "BNB Chain", vm: "evm", chainId: 56, relayId: 56, cgPlatform: "binance-smart-chain",
    logo: "/chains/bnb.png", explorer: { name: "BscScan", url: "https://bscscan.com" },
    gas: { symbol: "BNB", name: "BNB", decimals: 18, cgId: "binancecoin", logo: "/tokens/bnb.png" },
    stables: [usdc("0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18), usdt("0x55d398326f99059fF775485246999027B3197955", 18)],
    rpc: ["https://bsc-dataseed.bnbchain.org", "https://bsc-rpc.publicnode.com"],
    exchangeNames: ["BNB Smart Chain (BEP20)", "BSC", "BEP20"], arrival: "about 5 seconds", confirmations: 3,
    tank: { maxTopUp: 0.003, target: 0.0006 },
    // predict.fun's four order exchanges (standard, neg-risk, yield-bearing, both), from dev.predict.fun/resources/order-signing
    typedDomains: [
      "0x8bc070bedab741406f4b1eb65a72bee27894b689", "0x365fb81bd4a24d6303cd2f19c349de6894d8d58a",
      "0x6beb5a40c032afc305961162d8204cda16decfa5", "0x8a289d458f5a134ba40015085a8f50ffb681b41d",
    ].map((verifyingContract) => ({ name: "predict.fun CTF Exchange", verifyingContract } as ChainInfo["typedDomains"][number])).concat([
      // Probable (probable.markets), from its official SDK @prob/core 0.3.0 (npm, published by dev@probable.markets) and
      // checked on chain 15 Dec 2026: the exchange's domainSeparator() and the factory's equal these domains' hashes.
      // Orders on Probable's CTF exchange:
      { name: "Probable CTF Exchange", verifyingContract: "0xf99f5367ce708c66f0860b77b4331301a5597c86", primaryType: "Order" },
      // the login that makes the user's Probable API key (no contract in this domain); only for the user's own address
      { name: "ClobAuthDomain", verifyingContract: "", primaryType: "ClobAuth", rule: "own-address" },
      // creating the user's Probable wallet (a Safe owned by their key) on Probable's Safe factory; no payment out of it
      { name: "Probable Contract Proxy Factory", verifyingContract: "0xb99159abf0bf59a512970586f38292f8b9029924", primaryType: "CreateProxy", rule: "no-payment" },
    ]),
  },
  base: {
    key: "base", name: "Base", vm: "evm", chainId: 8453, relayId: 8453, cgPlatform: "base",
    logo: "/chains/base.png", explorer: { name: "BaseScan", url: "https://basescan.org" }, gas: ETH_GAS,
    stables: [usdc("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"), usdt("0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2")],
    rpc: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
    exchangeNames: ["Base"], arrival: "a few seconds", confirmations: 3,
    tank: { maxTopUp: 0.0005, target: 0.00005 }, typedDomains: [],
  },
  ethereum: {
    key: "ethereum", name: "Ethereum", vm: "evm", chainId: 1, relayId: 1, cgPlatform: "ethereum",
    logo: "/chains/ethereum.png", explorer: { name: "Etherscan", url: "https://etherscan.io" }, gas: ETH_GAS,
    stables: [usdc("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"), usdt("0xdAC17F958D2ee523a2206206994597C13D831ec7")],
    rpc: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
    exchangeNames: ["Ethereum (ERC20)", "ERC20", "ETH"], arrival: "about a minute", confirmations: 2,
    tank: { maxTopUp: 0.003, target: 0.0008 }, typedDomains: [],
  },
  arbitrum: {
    key: "arbitrum", name: "Arbitrum", vm: "evm", chainId: 42161, relayId: 42161, cgPlatform: "arbitrum-one",
    logo: "/chains/arbitrum.png", explorer: { name: "Arbiscan", url: "https://arbiscan.io" }, gas: ETH_GAS,
    stables: [usdc("0xaf88d065e77c8cC2239327C5EDb3A432268e5831"), usdt("0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9")],
    rpc: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"],
    exchangeNames: ["Arbitrum One", "ARB", "Arbitrum"], arrival: "a few seconds", confirmations: 3,
    tank: { maxTopUp: 0.0005, target: 0.00005 }, typedDomains: [],
  },
  optimism: {
    key: "optimism", name: "Optimism", vm: "evm", chainId: 10, relayId: 10, cgPlatform: "optimistic-ethereum",
    logo: "/chains/optimism.png", explorer: { name: "Optimistic Etherscan", url: "https://optimistic.etherscan.io" }, gas: ETH_GAS,
    stables: [usdc("0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85"), usdt("0x94b008aA00579c1307B0EF2c499aD98a8ce58e58")],
    rpc: ["https://mainnet.optimism.io", "https://optimism-rpc.publicnode.com"],
    exchangeNames: ["Optimism", "OP Mainnet", "OP"], arrival: "a few seconds", confirmations: 3,
    tank: { maxTopUp: 0.0005, target: 0.00005 }, typedDomains: [],
  },
  robinhood: {
    key: "robinhood", name: "Robinhood Chain", vm: "evm", chainId: 4663, relayId: 4663, cgPlatform: "robinhood-chain",
    logo: "/chains/robinhood.svg", explorer: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" }, gas: ETH_GAS,
    // Global Dollar (USDG) is the chain's dollar; Relay lists it, 6 decimals. No USDC/USDT there yet.
    stables: [{ symbol: "USDG", address: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", decimals: 6 }],
    rpc: ["https://rpc.mainnet.chain.robinhood.com"],
    exchangeNames: ["Robinhood Chain"], arrival: "a few seconds", confirmations: 3,
    tank: { maxTopUp: 0.0005, target: 0.00005 }, typedDomains: [],
  },
  polygon: {
    key: "polygon", name: "Polygon", vm: "evm", chainId: 137, relayId: 137, cgPlatform: "polygon-pos",
    logo: "/chains/polygon.png", explorer: { name: "PolygonScan", url: "https://polygonscan.com" },
    gas: { symbol: "POL", name: "Polygon", decimals: 18, cgId: "polygon-ecosystem-token", logo: "/tokens/pol.png" },
    stables: [usdc("0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359"), usdt("0xc2132D05D31c914a87C6611C10748AEb04B58e8F")],
    rpc: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
    exchangeNames: ["Polygon POS", "Polygon", "MATIC"], arrival: "about 10 seconds", confirmations: 5,
    tank: { maxTopUp: 0.5, target: 0.05 }, typedDomains: [],
  },
};

/** Display order: Solana, then BNB Chain (the first EVM rail), then the rest. */
export const CHAIN_ORDER: ChainKey[] = ["solana", "bnb", "base", "ethereum", "arbitrum", "optimism", "polygon", "robinhood"];
export const EVM_CHAINS: EvmChainKey[] = CHAIN_ORDER.filter((k): k is EvmChainKey => CHAINS[k].vm === "evm");

export const chain = (k: ChainKey) => CHAINS[k];

export function evmChainById(chainId: number | bigint): (ChainInfo & { key: EvmChainKey }) | null {
  const n = Number(chainId);
  const c = EVM_CHAINS.map((k) => CHAINS[k]).find((x) => x.chainId === n);
  return (c as ChainInfo & { key: EvmChainKey }) ?? null;
}

/** "bnb", "BNB Chain", "bsc", "BEP20", "base", "eth", "arbitrum one" … → the chain key. */
export function chainKeyOf(input: string | null | undefined): ChainKey | null {
  const s = String(input ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (!s) return null;
  const alias: Record<string, ChainKey> = {
    sol: "solana", solana: "solana", spl: "solana",
    bnb: "bnb", "bnb chain": "bnb", "bnb smart chain": "bnb", bsc: "bnb", bep20: "bnb", "bnb smart chain (bep20)": "bnb", binance: "bnb",
    base: "base", eth: "ethereum", ethereum: "ethereum", mainnet: "ethereum", erc20: "ethereum", "ethereum (erc20)": "ethereum",
    arb: "arbitrum", arbitrum: "arbitrum", "arbitrum one": "arbitrum",
    op: "optimism", optimism: "optimism", "op mainnet": "optimism",
    polygon: "polygon", matic: "polygon", pol: "polygon", "polygon pos": "polygon",
    robinhood: "robinhood", "robinhood chain": "robinhood", rh: "robinhood", hood: "robinhood",
  };
  return alias[s] ?? null;
}

export function rpcUrlsOf(k: EvmChainKey): string[] {
  const own = process.env[`EVM_RPC_${k.toUpperCase()}`];
  // fork tests: only the given endpoint (a local fork), never a public fallback a fork-signed transaction could reach
  if (process.env.EVM_RPC_ONLY === "1") return own ? [own] : [];
  return [own, ...CHAINS[k].rpc].filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
}

export const explorerTx = (k: ChainKey, tx: string) => `${CHAINS[k].explorer.url}/tx/${tx}`;
export const explorerAddress = (k: ChainKey, a: string) => `${CHAINS[k].explorer.url}/${k === "solana" ? "account" : "address"}/${a}`;

/** "BNB Chain, Base, …, Robinhood Chain" and how many: for copy that must not go stale when a chain is added. */
export const evmNames = () => EVM_CHAINS.map((k) => CHAINS[k].name);

export function stableOf(k: ChainKey, symbol: string): Stable | null {
  return CHAINS[k].stables.find((s) => s.symbol === symbol.toUpperCase()) ?? null;
}

/** The chain list without server-only fields, for the dashboard and cards. */
export function publicChains() {
  return CHAIN_ORDER.map((k) => {
    const c = CHAINS[k];
    return { key: c.key, name: c.name, vm: c.vm, chainId: c.chainId, logo: c.logo, explorer: c.explorer.url, gas: { symbol: c.gas.symbol, logo: c.gas.logo }, stables: c.stables.map((s) => s.symbol), exchangeNames: c.exchangeNames, arrival: c.arrival };
  });
}
export type PublicChain = ReturnType<typeof publicChains>[number];
