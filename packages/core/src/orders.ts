import { partiallySignWith, type WalletSigner } from "./signer";
import {
  getBase58Decoder, getBase64EncodedWireTransaction, getCompiledTransactionMessageDecoder, getTransactionDecoder,
 
} from "@solana/kit";

/**
 * Limit orders and DCA on Solana, run by Jupiter's order API (v2). Money for an order sits in a
 * per-wallet vault that Jupiter runs until the order fills, expires or is cancelled.
 * Flow: sign a challenge for a JWT, find or open the vault, sign a deposit, create the order.
 */
export const ORDERS_API = "https://api.jup.ag/trigger/v2";
export const ORDERS_SOURCE = "Jupiter order API";
export const MIN_ORDER_USD = 10; // Jupiter's minimum: a limit order, and each DCA round
const KEY = () => process.env.JUP_API_KEY || "";

// Programs a deposit or withdrawal may touch. Anything else and Warhol refuses to sign.
const ALLOWED_PROGRAMS = new Set([
  "11111111111111111111111111111111", // System
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", // Associated token accounts
  "ComputeBudget111111111111111111111111111111", // Fees
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", // Memo
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
]);

type Json = Record<string, unknown>;
const tokens = new Map<string, { token: string; exp: number }>();

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, jwt?: string): Promise<T> {
  let r: Response;
  // Jupiter's gateway rate-limits per key; wait and retry instead of failing the user
  for (let i = 0; ; i++) {
    r = await fetch(ORDERS_API + path, { signal: AbortSignal.timeout(12_000),
      method, cache: "no-store",
      headers: { accept: "application/json", "content-type": "application/json", "x-api-key": KEY(), ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (r.status !== 429 || i >= 5) break;
    await new Promise((ok) => setTimeout(ok, 700 * (i + 1) + Math.random() * 300));
  }
  const text = await r.text();
  let j: Json = {};
  try { j = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!r.ok) {
    const m = String(j.error ?? j.message ?? text.slice(0, 200) ?? `HTTP ${r.status}`).replace(/^Error:\s*/, "");
    // Jupiter's server hides on-chain errors behind this text; the deposit did not land, so nothing moved
    if (/production bundles/i.test(m)) throw new Error("Jupiter could not take the deposit, so nothing moved. Check the wallet still holds the amount, then try again.");
    if (r.status === 429) throw new Error("Jupiter's order service is busy. Try again in a few seconds.");
    throw new Error(m);
  }
  return j as T;
}

/** A JWT for this wallet: sign Jupiter's challenge message. Cached until a minute before expiry. */
async function auth(signer: WalletSigner): Promise<string> {
  const hit = tokens.get(signer.address);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const ch = await call<{ challenge: string }>("POST", "/auth/challenge", { walletPubkey: signer.address, type: "message" });
  const [d] = await signer.signMessages([{ content: new TextEncoder().encode(ch.challenge), signatures: {} }]);
  const sig = d[signer.address];
  const v = await call<{ accessToken?: string; token?: string; expiresAt?: string }>("POST", "/auth/verify", {
    type: "message", walletPubkey: signer.address, signature: getBase58Decoder().decode(sig), authMode: "access_refresh",
  });
  const token = v.accessToken ?? v.token;
  if (!token) throw new Error("Jupiter did not return a session");
  tokens.set(signer.address, { token, exp: v.expiresAt ? Date.parse(v.expiresAt) : Date.now() + 14 * 60_000 });
  return token;
}

async function vault(jwt: string): Promise<void> {
  try { await call("GET", "/vault", undefined, jwt); } catch { await call("GET", "/vault/register", undefined, jwt); }
}

/** Sign a transaction Jupiter built, after checking it only uses token/system programs. Not sent here. */
async function signChecked(signer: WalletSigner, b64: string, mustPay = true): Promise<string> {
  const tx = getTransactionDecoder().decode(Buffer.from(b64, "base64"));
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  const keys = msg.staticAccounts.map(String);
  if (!("instructions" in msg)) throw new Error("Refused to sign: unknown transaction format.");
  for (const ix of msg.instructions) {
    const prog = keys[ix.programAddressIndex];
    if (!ALLOWED_PROGRAMS.has(prog)) throw new Error(`Refused to sign: the order transaction calls an unexpected program (${prog}).`);
  }
  // deposits are paid by the wallet; a cancel's withdrawal may be paid by the vault, but the wallet must still sign it
  if (mustPay && keys[0] !== signer.address) throw new Error("Refused to sign: the order transaction is not paid by this wallet.");
  if (!keys.slice(0, msg.header.numSignerAccounts).includes(signer.address)) throw new Error("Refused to sign: this wallet is not a signer of the order transaction.");
  return getBase64EncodedWireTransaction(await partiallySignWith([signer], tx));
}

async function deposit(signer: WalletSigner, jwt: string, p: { inputMint: string; outputMint: string; atoms: bigint; kind: "price" | "dca" }) {
  const d = await call<{ transaction: string; requestId: string }>("POST", "/deposit/craft", {
    inputMint: p.inputMint, outputMint: p.outputMint, userAddress: signer.address, amount: p.atoms.toString(),
    orderType: p.kind, ...(p.kind === "price" ? { orderSubType: "single" } : {}),
  }, jwt);
  return { depositRequestId: d.requestId, depositSignedTx: await signChecked(signer, d.transaction) };
}

export type LimitParams = {
  inputMint: string; outputMint: string; atoms: bigint; triggerMint: string;
  condition: "above" | "below"; priceUsd: number; expiresAt: number; slippageBps?: number;
};

/** One limit (or stop) order: swap input → output when triggerMint's USD price crosses priceUsd. */
export async function createLimitOrder(signer: WalletSigner, p: LimitParams): Promise<{ id: string; signature: string }> {
  const jwt = await auth(signer);
  await vault(jwt);
  const dep = await deposit(signer, jwt, { inputMint: p.inputMint, outputMint: p.outputMint, atoms: p.atoms, kind: "price" });
  const r = await call<{ id: string; txSignature: string }>("POST", "/orders/price", {
    orderType: "single", ...dep, userPubkey: signer.address,
    inputMint: p.inputMint, inputAmount: p.atoms.toString(), outputMint: p.outputMint,
    triggerMint: p.triggerMint, triggerCondition: p.condition, triggerPriceUsd: p.priceUsd, expiresAt: p.expiresAt,
    ...(p.slippageBps ? { slippageBps: p.slippageBps } : {}),
  }, jwt);
  return { id: r.id, signature: r.txSignature };
}

export type DcaParams = { inputMint: string; outputMint: string; atoms: bigint; rounds: number; intervalSeconds: number };

/** DCA: split the deposit into `rounds` equal buys, one every intervalSeconds, starting now. */
export async function createDcaOrder(signer: WalletSigner, p: DcaParams): Promise<{ id: string; signature: string }> {
  const jwt = await auth(signer);
  await vault(jwt);
  const dep = await deposit(signer, jwt, { inputMint: p.inputMint, outputMint: p.outputMint, atoms: p.atoms, kind: "dca" });
  const r = await call<{ id: string; txSignature: string }>("POST", "/orders/dca", {
    ...dep, userPubkey: signer.address, inputMint: p.inputMint, outputMint: p.outputMint,
    inputAmount: p.atoms.toString(), orderCount: p.rounds, intervalSeconds: p.intervalSeconds, orderType: "time_based",
  }, jwt);
  return { id: r.id, signature: r.txSignature };
}

/** Cancel an open limit order or an active DCA; the unfilled money comes back to the wallet. */
export async function cancelOrder(signer: WalletSigner, family: "price" | "dca", id: string): Promise<string> {
  const jwt = await auth(signer);
  const c = await call<{ transaction: string; requestId?: string; cancelRequestId?: string }>("POST", `/orders/${family}/cancel/${id}`, {}, jwt);
  const signedTransaction = await signChecked(signer, c.transaction, false);
  const r = await call<{ txSignature?: string; signature?: string }>("POST", `/orders/${family}/confirm-cancel/${id}`, {
    signedTransaction, cancelRequestId: c.requestId ?? c.cancelRequestId,
  }, jwt);
  return r.txSignature ?? r.signature ?? "";
}

export type OpenOrder = {
  id: string; family: "price" | "dca"; state: string; inputMint: string; outputMint: string;
  inputAtoms: string; remainingAtoms: string | null;
  condition?: string | null; priceUsd?: number | null; triggerMint?: string | null; expiresAt?: number | null;
  rounds?: number | null; roundsFilled?: number | null; intervalSeconds?: number | null; createdAt: number | null;
};

/** The wallet's open limit orders and active DCAs. Field names follow Jupiter's history responses. */
export async function openOrders(signer: WalletSigner): Promise<OpenOrder[]> {
  const jwt = await auth(signer);
  // the list may come wrapped as { orders } or { data }, or bare
  const list = (b: unknown): Json[] => (Array.isArray(b) ? b : ((b as Json)?.orders ?? (b as Json)?.data ?? [])) as Json[];
  const price = list(await call<unknown>("GET", "/orders/history?state=active&limit=50", undefined, jwt));
  const dca = list(await call<unknown>("GET", "/orders/history/dca?state=active&limit=50", undefined, jwt));
  const n = (v: unknown) => (v == null || v === "" ? null : Number(v));
  const t = (v: unknown) => (v == null ? null : typeof v === "number" ? v : Date.parse(String(v)) || null);
  const str = (v: unknown) => (v == null ? null : String(v));
  return [
    ...price.map((o): OpenOrder => ({
      id: String(o.id), family: "price", state: String(o.orderState ?? o.rawState ?? ""), inputMint: String(o.inputMint), outputMint: String(o.outputMint),
      inputAtoms: String(o.initialInputAmount ?? ""), remainingAtoms: str(o.remainingInputAmount),
      condition: (o.triggerCondition as string) ?? null, priceUsd: n(o.triggerPriceUsd), triggerMint: (o.triggerMint as string) ?? null,
      expiresAt: t(o.expiresAt), createdAt: t(o.createdAt),
    })),
    ...dca.map((o): OpenOrder => ({
      id: String(o.id), family: "dca", state: String(o.displayState ?? o.state ?? ""), inputMint: String(o.inputMint), outputMint: String(o.outputMint),
      inputAtoms: String(o.inputAmountInitial ?? ""), remainingAtoms: str(o.inputAmountRemaining),
      rounds: n(o.numberOfRounds), roundsFilled: n(o.roundsFilled), intervalSeconds: n(o.intervalSeconds), createdAt: t(o.createdAt),
    })),
  ];
}
