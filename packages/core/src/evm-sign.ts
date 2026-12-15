/**
 * EVM keys and signatures, for the signer only. Keys are raw 32-byte secp256k1 secrets, sealed in the database like
 * the Solana keys, opened per request and zeroed after. viem is used for encoding and hashing only: the secret never
 * becomes a hex string, so it never lives in an immutable JS string.
 *
 * Three signing kinds:
 *   evm_tx       an unsigned serialized transaction (EIP-1559 or legacy); the result is the signed serialized transaction
 *   evm_typed    EIP-712 typed data (JSON); the result is a 65-byte signature
 *   evm_message  EIP-191 personal message (printable text only); the result is a 65-byte signature
 *
 * evmPolicy() holds the rules that do not need the database, so they can be tested on their own.
 */
import { secp256k1 } from "@noble/curves/secp256k1";
import {
  bytesToHex, hashMessage, hashTypedData, keccak256, parseTransaction, serializeTransaction,
  getAddress, type Hex, type TransactionSerializable, type TypedDataDefinition,
} from "viem";
import { publicKeyToAddress } from "viem/accounts";
import { CHAINS, evmChainById } from "./chains/registry";
import { ROUTER_ADMIN_SELECTORS, ROUTER_SELECTORS } from "./warhol-router-abi";
import { asterTypedPolicy, isAsterDomain } from "./aster-sign";

export type EvmSignKind = "evm_tx" | "evm_typed" | "evm_message";
export const EVM_KINDS: EvmSignKind[] = ["evm_tx", "evm_typed", "evm_message"];

export function newEvmSecret(): Uint8Array {
  return secp256k1.utils.randomPrivateKey();
}

export function evmAddressOfSecret(secret: Uint8Array): `0x${string}` {
  const pub = secp256k1.getPublicKey(secret, false);
  return publicKeyToAddress(bytesToHex(pub));
}

/** The tank's secret from EVM_GAS_SPONSOR_KEY (hex, 32 bytes), or null. A fresh copy each call: the caller zeroes it. */
export function evmTankSecret(): Uint8Array | null {
  const k = (process.env.EVM_GAS_SPONSOR_KEY ?? "").trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(k)) return null;
  return new Uint8Array(Buffer.from(k, "hex"));
}

function signHash(hash: Hex, secret: Uint8Array) {
  const sig = secp256k1.sign(hash.slice(2), secret, { lowS: true });
  return { r: `0x${sig.r.toString(16).padStart(64, "0")}` as Hex, s: `0x${sig.s.toString(16).padStart(64, "0")}` as Hex, yParity: sig.recovery as 0 | 1 };
}

function sig65(hash: Hex, secret: Uint8Array): Uint8Array {
  const { r, s, yParity } = signHash(hash, secret);
  const out = new Uint8Array(65);
  out.set(Buffer.from(r.slice(2), "hex"), 0);
  out.set(Buffer.from(s.slice(2), "hex"), 32);
  out[64] = 27 + yParity;
  return out;
}

// ---------- payload decoding ----------

export function decodeTx(payload: Uint8Array): TransactionSerializable {
  const hex = bytesToHex(payload);
  const tx = parseTransaction(hex) as TransactionSerializable & { r?: unknown; s?: unknown; v?: unknown; yParity?: unknown };
  if (tx.r || tx.s) throw new Error("Signer: transaction is already signed");
  if (tx.type !== "eip1559" && tx.type !== "legacy") throw new Error(`Signer: ${tx.type ?? "unknown"} transactions are not allowed`);
  if (tx.chainId == null) throw new Error("Signer: transaction has no chain id");
  return tx;
}

/** Typed data arrives as JSON; numbers too large for JSON come as { "$bigint": "123" }. */
export function decodeTyped(payload: Uint8Array): TypedDataDefinition {
  const text = Buffer.from(payload).toString("utf8");
  const v = JSON.parse(text, (_k, x) => (x && typeof x === "object" && typeof x.$bigint === "string" && /^-?\d+$/.test(x.$bigint) ? BigInt(x.$bigint) : x));
  if (!v || typeof v !== "object" || !v.domain || !v.types || !v.primaryType || !v.message) throw new Error("Signer: bad typed data");
  return v as TypedDataDefinition;
}

export function printableText(b: Uint8Array): boolean {
  if (b.length === 0 || b.length > 4096) return false;
  for (const c of b) if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return false;
  return true;
}

// ---------- policy (no database) ----------

export type EvmPolicyCtx = {
  /** Who signs: a user's own key, or the gas tank. */
  signer: "user" | "tank";
  /** read scope (sign-in messages only) or an executing intent. */
  scope: "read" | "intent";
  /** The executing intent's chain id, when the intent is bound to an EVM chain. */
  intentChainId: number | null;
  /** The intent owner's EVM address (where the tank may send gas). */
  userEvmAddress: string | null;
  /** Chains this intent brings money from before it runs (quote.bring), where it may also sign. */
  bringChainIds?: number[];
  /** The configured Warhol Router on BNB Chain (WARHOL_ROUTER_BNB), or null when routing is off. */
  warholRouter?: string | null;
};

/** Throws "Signer: …" when a payload breaks the rules. */
export function evmPolicy(kind: EvmSignKind, payload: Uint8Array, ctx: EvmPolicyCtx): void {
  if (kind === "evm_message") {
    if (ctx.signer === "tank") throw new Error("Signer: the gas tank signs no messages");
    if (!printableText(payload)) throw new Error("Signer: only printable text messages can be signed");
    return;
  }
  if (ctx.scope === "read") throw new Error("Signer: read access can only sign text messages");

  if (kind === "evm_tx") {
    const tx = decodeTx(payload);
    const c = evmChainById(tx.chainId!);
    if (!c) throw new Error(`Signer: chain ${tx.chainId} is not in the registry`);
    const bring = (ctx.bringChainIds ?? []).includes(Number(tx.chainId));
    if (!bring && ctx.intentChainId != null && ctx.intentChainId !== Number(tx.chainId)) throw new Error(`Signer: this intent runs on chain ${ctx.intentChainId}, not ${tx.chainId}`);
    if (!bring && ctx.intentChainId == null) throw new Error("Signer: this intent is not an EVM move");
    if (ctx.signer === "tank") {
      // the tank only ever sends a little native gas to the owner of the executing intent, and nothing else
      if (!ctx.userEvmAddress || !tx.to || getAddress(tx.to) !== getAddress(ctx.userEvmAddress)) throw new Error("Signer: the gas tank only sends gas to the intent owner's address");
      if (tx.data && tx.data !== "0x") throw new Error("Signer: the gas tank only sends plain transfers");
      const cap = BigInt(Math.round(c.tank!.maxTopUp * 1e6)) * 10n ** BigInt(c.gas.decimals - 6);
      if ((tx.value ?? 0n) > cap) throw new Error(`Signer: gas top-up over the ${c.tank!.maxTopUp} ${c.gas.symbol} cap`);
    }
    // a Warhol Router action goes only to the router this server is configured with, and only on BNB Chain
    const sel = tx.data && tx.data.length >= 10 ? tx.data.slice(0, 10).toLowerCase() : null;
    // the router's owner functions (upgrade, allowlists, fees, rescue, ownership) are never signed from a user wallet
    if (sel && ROUTER_ADMIN_SELECTORS.has(sel) && ctx.warholRouter && tx.to && getAddress(tx.to) === getAddress(ctx.warholRouter)) throw new Error("Signer: Warhol Router owner functions are never signed here");
    if (sel && ROUTER_SELECTORS.has(sel)) {
      const want = ctx.warholRouter ? getAddress(ctx.warholRouter) : null;
      if (!want) throw new Error("Signer: Warhol Router calls are off (no router configured)");
      if (Number(tx.chainId) !== 56 || !tx.to || getAddress(tx.to) !== want) throw new Error("Signer: Warhol Router calls only go to the configured router on BNB Chain");
    }
    return;
  }

  if (kind === "evm_typed") {
    if (ctx.signer === "tank") throw new Error("Signer: the gas tank signs no typed data");
    const t = decodeTyped(payload);
    const d = t.domain ?? {};
    // Aster: agent approval and withdrawals for the user's own account only (aster-sign.ts)
    if (isAsterDomain(d as { name?: unknown })) return asterTypedPolicy(t, ctx.userEvmAddress, ctx.intentChainId);
    const c = d.chainId != null ? evmChainById(Number(d.chainId)) : null;
    if (!c) throw new Error("Signer: typed data must name a chain in the registry");
    if (ctx.intentChainId !== Number(d.chainId)) throw new Error("Signer: typed data is for another chain than this intent");
    const vc = String(d.verifyingContract ?? "").toLowerCase();
    const allowed = CHAINS[c.key].typedDomains.find((x) => x.verifyingContract === vc && x.name === d.name);
    if (!allowed) throw new Error(`Signer: ${d.name ?? "this"} domain is not on the allow list for ${c.name}`);
    if (allowed.primaryType && t.primaryType !== allowed.primaryType) throw new Error(`Signer: only ${allowed.primaryType} messages in the ${d.name} domain`);
    const m = (t.message ?? {}) as Record<string, unknown>;
    if (allowed.rule === "own-address" && (!ctx.userEvmAddress || typeof m.address !== "string" || getAddress(m.address) !== getAddress(ctx.userEvmAddress))) throw new Error("Signer: this login is only for the user's own address");
    if (allowed.rule === "no-payment" && BigInt(String(m.payment ?? 1)) !== 0n) throw new Error("Signer: no payment out of a new wallet");
    return;
  }
  throw new Error("Signer: bad kind");
}

// ---------- signing (after the policy passed) ----------

export function evmSign(kind: EvmSignKind, payload: Uint8Array, secret: Uint8Array): Uint8Array {
  if (kind === "evm_tx") {
    const tx = decodeTx(payload);
    const sig = signHash(keccak256(serializeTransaction(tx)), secret);
    // legacy transactions carry v (viem turns 27/28 into EIP-155's chainId*2+35/36); EIP-1559 ones carry yParity
    const signed = serializeTransaction(tx, tx.type === "legacy" ? { r: sig.r, s: sig.s, v: 27n + BigInt(sig.yParity) } : sig);
    return new Uint8Array(Buffer.from(signed.slice(2), "hex"));
  }
  if (kind === "evm_typed") return sig65(hashTypedData(decodeTyped(payload)), secret);
  return sig65(hashMessage({ raw: payload }), secret);
}

/** For callers: encode typed data so bigints survive JSON. */
export function encodeTyped(t: TypedDataDefinition): Uint8Array {
  return new Uint8Array(Buffer.from(JSON.stringify(t, (_k, v) => (typeof v === "bigint" ? { $bigint: v.toString() } : v)), "utf8"));
}
