/**
 * Money in, chain-neutral. One Solana address covers Solana; one EVM address (the user's own key, held by the signer)
 * covers BNB Chain, Base, Ethereum, Arbitrum, Optimism and Polygon. Whatever arrives is credited as the asset sent, on
 * the chain it was sent on: nothing is bridged or converted on the way in.
 *
 * The flow, studied from Insiders' bridge deposit and Polymarket's deposit screen: pick an asset (or search any
 * token), pick a network it lives on, then the address with QR, what arrives, how fast, and a live
 * "waiting… received" state (depositWatch, polled by the dashboard).
 */
import QRCode from "qrcode";
import { CHAINS, CHAIN_ORDER, EVM_CHAINS, chainKeyOf, publicChains, type ChainKey, type EvmChainKey } from "./chains/registry";
import { cg, searchCoin } from "./coingecko";
import { erc20Info, evmBalanceRaw, isEvmAddress } from "./evm";
import { getBalances, tokenBalance } from "./solana";
import { ensureEvmAddress, type Account } from "./users";
import { formatUnits } from "viem";

export const qrSvg = (v: string) => QRCode.toString(v, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1e1e1e", light: "#ffffff" } });

/** One asset, and the networks Warhol can receive it on (contract or mint per network; null = the chain's own coin). */
export type DepositAsset = { id: string; symbol: string; name: string; logo: string | null; networks: { chain: ChainKey; token: string | null; decimals: number | null }[] };

const allStable = (sym: "USDC" | "USDT" | "USDG"): DepositAsset["networks"] =>
  CHAIN_ORDER.map((k) => ({ k, s: CHAINS[k].stables.find((x) => x.symbol === sym) })).filter((x) => x.s).map((x) => ({ chain: x.k, token: x.s!.address, decimals: x.s!.decimals }));

export const DEPOSIT_ASSETS: DepositAsset[] = [
  { id: "usdc", symbol: "USDC", name: "USD Coin", logo: "/tokens/usdc.png", networks: allStable("USDC") },
  { id: "usdt", symbol: "USDT", name: "Tether", logo: "/tokens/usdt.png", networks: allStable("USDT") },
  { id: "sol", symbol: "SOL", name: "Solana", logo: "/protocols/solana.png", networks: [{ chain: "solana", token: null, decimals: 9 }] },
  { id: "eth", symbol: "ETH", name: "Ether", logo: "/tokens/eth.png", networks: (["base", "ethereum", "arbitrum", "optimism", "robinhood"] as const).map((chain) => ({ chain, token: null, decimals: 18 })) },
  { id: "bnb", symbol: "BNB", name: "BNB", logo: "/tokens/bnb.png", networks: [{ chain: "bnb", token: null, decimals: 18 }] },
  { id: "usdg", symbol: "USDG", name: "Global Dollar", logo: "/tokens/usdg.png", networks: allStable("USDG") },
  { id: "pol", symbol: "POL", name: "Polygon", logo: "/tokens/pol.png", networks: [{ chain: "polygon", token: null, decimals: 18 }] },
];

export type DepositInfo = {
  solana: { address: string; qr: string };
  evm: { address: string; qr: string } | null;
  chains: ReturnType<typeof publicChains>;
  assets: DepositAsset[];
};

export async function depositInfo(acct: Account): Promise<DepositInfo> {
  const evm = await ensureEvmAddress(acct.userId, acct.evmAddress);
  const [sq, eq] = await Promise.all([qrSvg(acct.wallet), evm ? qrSvg(evm) : null]);
  return { solana: { address: acct.wallet, qr: sq }, evm: evm ? { address: evm, qr: eq! } : null, chains: publicChains(), assets: DEPOSIT_ASSETS };
}

/** The address to send to on a network. */
export const depositAddressOn = (d: Pick<DepositInfo, "solana" | "evm">, k: ChainKey) => (k === "solana" ? d.solana.address : d.evm?.address ?? null);

// ---------- search: any token, on the networks it exists on ----------

const PLATFORM_TO_CHAIN = new Map(CHAIN_ORDER.map((k) => [CHAINS[k].cgPlatform, k] as const));

/** A few candidates for a search ("pepe", "wif", a contract address). Pick one, then depositNetworks(id). */
export async function depositSearch(q: string): Promise<{ id: string; symbol: string; name: string; logo: string | null }[]> {
  const s = q.trim();
  if (!s) return [];
  const known = DEPOSIT_ASSETS.filter((a) => a.symbol.toLowerCase().startsWith(s.toLowerCase()) || a.name.toLowerCase().startsWith(s.toLowerCase()));
  if (isEvmAddress(s)) return [{ id: `evm:${s}`, symbol: "Token", name: `${s.slice(0, 6)}…${s.slice(-4)}`, logo: null }];
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return [{ id: `spl:${s}`, symbol: "Token", name: `${s.slice(0, 4)}…${s.slice(-4)}`, logo: null }];
  const r = await cg<{ coins: { id: string; name: string; symbol: string; thumb?: string; market_cap_rank: number | null }[] }>(`/search?query=${encodeURIComponent(s)}`, 300_000).catch(() => ({ coins: [] }));
  const found = r.coins.slice(0, 8).map((c) => ({ id: `cg:${c.id}`, symbol: c.symbol.toUpperCase(), name: c.name, logo: c.thumb ?? null }));
  const curated = new Set(["cg:usd-coin", "cg:tether", "cg:solana", "cg:ethereum", "cg:binancecoin", "cg:polygon-ecosystem-token", "cg:global-dollar"]);
  return [...known.map((a) => ({ id: a.id, symbol: a.symbol, name: a.name, logo: a.logo })), ...found.filter((f) => !curated.has(f.id))].slice(0, 8);
}

/** The networks Warhol can receive one asset on, with its contract or mint there. */
export async function depositNetworks(id: string): Promise<DepositAsset | null> {
  const known = DEPOSIT_ASSETS.find((a) => a.id === id);
  if (known) return known;
  if (id.startsWith("evm:")) {
    const addr = id.slice(4);
    const found = await Promise.all(EVM_CHAINS.map(async (k) => ({ k, info: await erc20Info(k, addr).catch(() => null) })));
    const nets = found.filter((f) => f.info).map((f) => ({ chain: f.k as ChainKey, token: addr, decimals: f.info!.decimals }));
    const first = found.find((f) => f.info)?.info;
    return first ? { id, symbol: first.symbol, name: first.name || first.symbol, logo: null, networks: nets } : null;
  }
  if (id.startsWith("spl:")) return { id, symbol: "Token", name: "Solana token", logo: null, networks: [{ chain: "solana", token: id.slice(4), decimals: null }] };
  if (id.startsWith("cg:")) {
    type C = { id: string; name: string; symbol: string; image?: { small?: string }; platforms?: Record<string, string>; detail_platforms?: Record<string, { decimal_place: number | null; contract_address: string }> };
    const c = await cg<C>(`/coins/${encodeURIComponent(id.slice(3))}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, 600_000).catch(() => null);
    if (!c) return null;
    const nets: DepositAsset["networks"] = [];
    for (const [plat, addr] of Object.entries(c.platforms ?? {})) {
      const k = PLATFORM_TO_CHAIN.get(plat);
      if (k && addr) nets.push({ chain: k, token: addr, decimals: c.detail_platforms?.[plat]?.decimal_place ?? null });
    }
    // a chain's own coin has no contract: CoinGecko lists it with an empty platform
    for (const k of CHAIN_ORDER) if (CHAINS[k].gas.cgId === c.id && !nets.some((n) => n.chain === k)) nets.push({ chain: k, token: null, decimals: CHAINS[k].gas.decimals });
    nets.sort((a, b) => CHAIN_ORDER.indexOf(a.chain) - CHAIN_ORDER.indexOf(b.chain));
    return { id, symbol: c.symbol.toUpperCase(), name: c.name, logo: c.image?.small ?? null, networks: nets };
  }
  const s = await searchCoin(id).catch(() => null);
  return s ? depositNetworks(`cg:${s.id}`) : null;
}

// ---------- live status ----------

/**
 * The balance of one asset at the user's address on one network, right now. The dashboard keeps the first answer as a
 * baseline and shows "received" when a later one is higher. Raw units as a string, plus the readable amount.
 */
export async function depositWatch(acct: Account, chainIn: string, token: string | null): Promise<{ chain: ChainKey; raw: string; amount: number; asOf: string }> {
  const k = chainKeyOf(chainIn);
  if (!k) throw new Error("Unknown network");
  if (k === "solana") {
    const amount = token ? await tokenBalance(acct.wallet, token) : (await getBalances(acct.wallet)).sol;
    return { chain: k, raw: String(amount), amount, asOf: new Date().toISOString() };
  }
  const evm = await ensureEvmAddress(acct.userId, acct.evmAddress);
  if (!evm) throw new Error("Your EVM address is being set up");
  if (token && !isEvmAddress(token)) throw new Error("Bad token address");
  const raw = await evmBalanceRaw(k as EvmChainKey, evm, token);
  const st = token ? CHAINS[k].stables.find((s) => s.address.toLowerCase() === token.toLowerCase()) : null;
  const decimals = !token ? CHAINS[k].gas.decimals : st ? st.decimals : (await erc20Info(k as EvmChainKey, token))?.decimals ?? 18;
  return { chain: k, raw: raw.toString(), amount: Number(formatUnits(raw, decimals)), asOf: new Date().toISOString() };
}
