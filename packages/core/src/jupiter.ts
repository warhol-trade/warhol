import { partiallySignWith, type WalletSigner } from "./signer";
import {
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionDecoder,
  assertIsFullySignedTransaction,
} from "@solana/kit";
import { rpc, waitForSignature, USDC_MINT } from "./solana";

/**
 * Jupiter routes through every Solana DEX (Raydium, Orca, Meteora, Pump, Phoenix spot...).
 * One integration gives Warhol spot swaps for any token and staking via liquid staking tokens.
 */
// api.jup.ag with our (free-tier) key when set; the keyless endpoint otherwise, and as the fallback on 429
const KEY = () => process.env.JUP_API_KEY || "";
const API = process.env.JUP_API_KEY ? "https://api.jup.ag" : "https://lite-api.jup.ag";
export const JUP = API;
export const jupHeaders = (): Record<string, string> => (KEY() ? { "x-api-key": KEY() } : {});
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const JUP_SOURCE = process.env.JUP_API_KEY ? "Jupiter (api.jup.ag)" : "Jupiter (lite-api.jup.ag)";

export type Token = {
  mint: string; symbol: string; name: string; decimals: number; priceUsd: number | null; verified: boolean;
  icon: string | null; liquidityUsd: number | null; mcapUsd: number | null;
};

/** Liquid staking tokens: staking SOL = swapping into one of these. Yield is earned inside the token's price. */
export const LSTS: Record<string, { mint: string; name: string; by: string }> = {
  JITOSOL: { mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", name: "Jito Staked SOL", by: "Jito" },
  JUPSOL: { mint: "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", name: "Jupiter Staked SOL", by: "Jupiter" },
  MSOL: { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", name: "Marinade Staked SOL", by: "Marinade" },
  BSOL: { mint: "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", name: "BlazeStake SOL", by: "BlazeStake" },
  INF: { mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", name: "Sanctum Infinity", by: "Sanctum" },
};

// fixed mints for names that other tokens copy: CASH is World's dollar (prediction winnings), USDT is Tether
const KNOWN: Record<string, string> = { SOL: SOL_MINT, WSOL: SOL_MINT, USDC: USDC_MINT, CASH: "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", ...Object.fromEntries(Object.entries(LSTS).map(([k, v]) => [k, v.mint])) };

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  let r = await fetch(API + path, { signal: AbortSignal.timeout(12_000), ...init, headers: { accept: "application/json", "content-type": "application/json", ...(KEY() ? { "x-api-key": KEY() } : {}), ...(init?.headers ?? {}) }, cache: "no-store" });
  if (r.status === 429 && KEY()) {
    // free-tier key over its limit: one retry on the keyless endpoint
    r = await fetch("https://lite-api.jup.ag" + path, { signal: AbortSignal.timeout(12_000), ...init, headers: { accept: "application/json", "content-type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  }
  const body = await r.json().catch(() => ({}));
  if (r.status === 429) throw new Error("Jupiter is busy for a moment. Try again in a few seconds.");
  if (!r.ok) throw new Error(`Jupiter: ${(body as { error?: string }).error ?? r.status}`);
  return body as T;
}

type Raw = { id: string; symbol: string; name: string; decimals: number; usdPrice?: number; isVerified?: boolean; icon?: string; liquidity?: number; mcap?: number };
const toToken = (t: Raw): Token => ({
  mint: t.id, symbol: t.symbol, name: t.name, decimals: t.decimals, priceUsd: t.usdPrice ?? null, verified: Boolean(t.isVerified),
  icon: t.icon ?? null, liquidityUsd: t.liquidity ?? null, mcapUsd: t.mcap ?? null,
});

/** Resolve a ticker, name or mint to one token. Prefers verified, then most liquid. */
export async function resolveToken(q: string): Promise<Token | null> {
  const key = q.trim();
  const query = KNOWN[key.toUpperCase()] ?? key;
  const list = await j<Raw[]>(`/tokens/v2/search?query=${encodeURIComponent(query)}`);
  if (!list.length) return null;
  const exactMint = list.find((t) => t.id === query);
  if (exactMint) return toToken(exactMint);
  const sym = list.filter((t) => t.symbol.toUpperCase() === key.toUpperCase());
  const pool = sym.length ? sym : list;
  pool.sort((a, b) => Number(Boolean(b.isVerified)) - Number(Boolean(a.isVerified)) || (b.liquidity ?? 0) - (a.liquidity ?? 0));
  return toToken(pool[0]);
}

export async function tokensByMint(mints: string[]): Promise<Record<string, Token>> {
  if (!mints.length) return {};
  const out: Record<string, Token> = {};
  for (let i = 0; i < mints.length; i += 50) {
    const list = await j<Raw[]>(`/tokens/v2/search?query=${mints.slice(i, i + 50).join(",")}`).catch(() => [] as Raw[]);
    for (const t of list) out[t.id] = toToken(t);
  }
  return out;
}

export type Quote = {
  inputMint: string; outputMint: string; inAmount: string; outAmount: string; otherAmountThreshold: string;
  slippageBps: number; priceImpactPct: string; routePlan: { swapInfo: { label?: string; inputMint?: string; outputMint?: string } }[];
};

export async function quote(inputMint: string, outputMint: string, amountAtoms: bigint, slippageBps = 50): Promise<Quote> {
  return j<Quote>(`/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountAtoms}&slippageBps=${slippageBps}&restrictIntermediateTokens=true`);
}

export const routeLabels = (q: Quote) => [...new Set(q.routePlan.map((r) => r.swapInfo.label).filter(Boolean))] as string[];

/** Build the swap with Jupiter, sign it with the user's wallet, send and confirm. */
export async function executeSwap(signer: WalletSigner, q: Quote, opts?: { payer?: WalletSigner }): Promise<string> {
  // `payer`: someone else pays the network fee and any temporary token-account rent (Warhol's gas tank, for gas swaps)
  const payer = opts?.payer;
  const { swapTransaction } = await j<{ swapTransaction: string }>("/swap/v1/swap", {
    method: "POST",
    body: JSON.stringify({
      quoteResponse: q,
      userPublicKey: signer.address,
      ...(payer ? { payer: payer.address } : {}),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 500_000, priorityLevel: "high" } },
    }),
  });
  const tx = getTransactionDecoder().decode(Buffer.from(swapTransaction, "base64"));
  const signed = await partiallySignWith(payer ? [payer, signer] : [signer], tx);
  assertIsFullySignedTransaction(signed);
  const sig = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await rpc().sendTransaction(wire, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }).send();
  return waitForSignature(sig, wire);
}

export type Holding = { mint: string; symbol: string; name: string; amount: number; priceUsd: number | null; valueUsd: number | null; icon: string | null };

/** Every SPL and Token-2022 balance in the wallet, priced by Jupiter. */
export async function holdings(owner: string): Promise<Holding[]> {
  const progs = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
  const res = await Promise.all(
    progs.map((p) => rpc().getTokenAccountsByOwner(owner as never, { programId: p as never }, { encoding: "jsonParsed", commitment: "confirmed" }).send().catch(() => null)),
  );
  const amounts = new Map<string, number>();
  for (const r of res) {
    for (const a of r?.value ?? []) {
      const info = (a.account.data as { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null } } } }).parsed.info;
      const ui = info.tokenAmount.uiAmount ?? 0;
      if (ui > 0) amounts.set(info.mint, (amounts.get(info.mint) ?? 0) + ui);
    }
  }
  const meta = await tokensByMint([...amounts.keys()]);
  return [...amounts.entries()]
    .map(([mint, amount]) => {
      const t = meta[mint];
      const priceUsd = t?.priceUsd ?? (mint === USDC_MINT ? 1 : null);
      return { mint, symbol: t?.symbol ?? mint.slice(0, 4), name: t?.name ?? "Unknown token", amount, priceUsd, valueUsd: priceUsd != null ? amount * priceUsd : null, icon: t?.icon ?? null };
    })
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
}
