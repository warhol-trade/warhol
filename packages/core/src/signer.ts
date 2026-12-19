/**
 * Every signature Warhol makes goes through here. Code that moves money never holds a private key:
 * it gets a WalletSigner that asks the signer backend for each signature, with a scope that says why.
 *
 * Policy (checked by the backend before every signature, see checkScope):
 *  - { intentId }: transactions or messages for one intent that is executing right now (status signed or
 *    filling, touched in the last 15 minutes) and belongs to that user. The gas tank may sign for any such intent.
 *  - { read: true }: printable text messages only (e.g. Jupiter's sign-in challenge). A transaction message
 *    always contains control bytes, so read scope can never sign anything that moves money.
 *
 * Backends: "local" (keys decrypted in this process; development and the transition) and "remote"
 * (the warhol-signer service over a Unix socket; the only process with the master key).
 */
import { warholRouter } from "./warhol-router-abi";
import {
  createKeyPairFromBytes, getAddressFromPublicKey, signBytes,
  type Address, type MessagePartialSigner, type SignatureBytes, type SignatureDictionary, type Transaction, type TransactionPartialSigner,
} from "@solana/kit";
import { request } from "node:http";
import { sql } from "./db";
import { open, seal } from "./crypto";
import { getBase58Decoder } from "@solana/kit";
import { newKeypairBytes } from "./solana";
import { evmAddressOfSecret, evmPolicy, evmSign, evmTankSecret, newEvmSecret, type EvmSignKind } from "./evm-sign";

export type SignScope = { intentId: string } | { read: true };
export type Who = { userId: string } | { tank: true };
export type SignKind = "transaction" | "message";
export type { EvmSignKind } from "./evm-sign";

export interface SignerBackend {
  /** The wallet's address (users), or the gas tank's (null when no tank is configured). */
  addressOf(who: Who): Promise<Address | null>;
  /** ed25519 signatures over each payload: a transaction's message bytes, or a message's content. */
  sign(who: Who, scope: SignScope, kind: SignKind, payloads: Uint8Array[]): Promise<SignatureBytes[]>;
  /** A fresh wallet for a new user; stores it sealed and returns its address. */
  createWallet(userId: string): Promise<Address>;
  /** The user's EVM address (one key for every EVM chain), or the EVM gas tank's; null when there is none. */
  evmAddressOf(who: Who): Promise<`0x${string}` | null>;
  /** Makes the user's EVM key if they have none yet (idempotent) and returns its address. */
  createEvmWallet(userId: string): Promise<`0x${string}`>;
  /**
   * The user's own private key, for them to take elsewhere (Phantom: base58 of the 64-byte secret; MetaMask: 0x hex).
   * Only with a grant the API wrote for a recently signed-in session: unused, under 2 minutes old, for that user and
   * that key. Using it marks it used, so each grant reveals one key once.
   */
  exportKey(userId: string, grantId: string, which: "solana" | "evm"): Promise<string>;
  /** EVM signatures, each checked against the policy first. evm_tx returns the signed serialized transaction. */
  signEvm(who: Who, scope: SignScope, kind: EvmSignKind, payloads: Uint8Array[]): Promise<Uint8Array[]>;
}

export type WalletSigner = TransactionPartialSigner & MessagePartialSigner & {
  scope: SignScope;
  /** Raw signature over a transaction's message bytes (for web3.js transactions, e.g. pump.fun). */
  signMessageBytes(messageBytes: Uint8Array): Promise<SignatureBytes>;
};

// ---------- policy (shared by both backends) ----------

const EXECUTING = new Set(["signed", "filling"]);
const SCOPE_WINDOW_MS = 15 * 60_000;

function printableText(b: Uint8Array): boolean {
  if (b.length === 0 || b.length > 4096) return false;
  for (const c of b) if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return false;
  return true;
}

export async function checkScope(who: Who, scope: SignScope, kind: SignKind, payloads: Uint8Array[]): Promise<void> {
  if (!payloads.length) throw new Error("Signer: nothing to sign");
  if ("read" in scope) {
    if (kind !== "message" || !payloads.every(printableText)) throw new Error("Signer: read access can only sign text messages");
    return;
  }
  const rows = await sql()`select i.user_id, i.status, i.updated_at, i.usd, l.paused, l.per_action_usd, l.per_day_usd,
      (select coalesce(sum(usd), 0) from intents s where s.user_id = i.user_id and s.kind <> 'convert'
         and s.status in ('signed', 'filling', 'done') and s.created_at > now() - interval '24 hours') as spent
    from intents i join limits l on l.user_id = i.user_id where i.id = ${scope.intentId}`;
  const it = rows[0];
  if (!it) throw new Error("Signer: unknown intent");
  if ("userId" in who && it.user_id !== who.userId) throw new Error("Signer: intent belongs to someone else");
  if (!EXECUTING.has(it.status as string)) throw new Error(`Signer: intent is ${it.status}, not executing`);
  if (Date.now() - new Date(it.updated_at as string).getTime() > SCOPE_WINDOW_MS) throw new Error("Signer: intent went stale");
  // the user's limits, checked again here at signing time from the database (the API may be wrong; this is the last word)
  const usd = Number(it.usd ?? 0);
  if (it.paused) throw new Error("Signer: agent trading is paused");
  if (usd > Number(it.per_action_usd) + 0.01) throw new Error("Signer: over the per-action limit");
  if (Number(it.spent) > Number(it.per_day_usd) + 0.01) throw new Error("Signer: over the daily limit");
}

/**
 * The EVM rules: everything checkScope checks (an executing intent of this user, inside the limits), plus
 * the chain must be in the registry and match the intent's chain, the gas tank may only send a capped amount
 * of plain gas to the intent owner, and typed data must be for an allow-listed domain (see evmPolicy).
 */
export async function checkEvmScope(who: Who, scope: SignScope, kind: EvmSignKind, payloads: Uint8Array[]): Promise<void> {
  if (!payloads.length) throw new Error("Signer: nothing to sign");
  const signer = "tank" in who ? "tank" as const : "user" as const;
  if ("read" in scope) {
    for (const p of payloads) evmPolicy(kind, p, { signer, scope: "read", intentChainId: null, userEvmAddress: null });
    return;
  }
  await checkScope(who, scope, "transaction", payloads); // intent scope: executing, this user, inside the limits
  const rows = await sql()`select (i.quote->>'chainId')::int as chain_id, w.evm_address,
      ((select coalesce(array_agg((x->>'chainId')::int), '{}') from jsonb_array_elements(case when jsonb_typeof(i.quote->'bring') = 'array' then i.quote->'bring' else '[]'::jsonb end) x)
        || (select coalesce(array_agg((x #>> '{}')::int), '{}') from jsonb_array_elements(case when jsonb_typeof(i.quote->'gasFrom') = 'array' then i.quote->'gasFrom' else '[]'::jsonb end) x)) as bring_ids
    from intents i join wallets w on w.user_id = i.user_id where i.id = ${scope.intentId}`;
  const r = rows[0];
  const ctx = { signer, warholRouter: warholRouter(), scope: "intent" as const, intentChainId: r?.chain_id == null ? null : Number(r.chain_id), userEvmAddress: (r?.evm_address as string) ?? null, bringChainIds: ((r?.bring_ids as number[] | null) ?? []).map(Number) };
  for (const p of payloads) evmPolicy(kind, p, ctx);
}

// ---------- local backend ----------

function tankSecret(): Uint8Array | null {
  const k = process.env.GAS_SPONSOR_KEY;
  if (!k) return null;
  const b = Buffer.from(k, "base64");
  return b.length === 64 ? new Uint8Array(b) : null;
}

async function keyPairOf(who: Who): Promise<CryptoKeyPair> {
  let bytes: Uint8Array | null;
  if ("tank" in who) bytes = tankSecret();
  else {
    const rows = await sql()`select secret_enc from wallets where user_id = ${who.userId}`;
    bytes = rows[0] ? open(rows[0].secret_enc as string) : null;
  }
  if (!bytes) throw new Error("tank" in who ? "Signer: no gas tank configured" : "Signer: no wallet");
  try {
    return await createKeyPairFromBytes(bytes);
  } finally {
    bytes.fill(0);
  }
}

let tankAddr: Promise<Address | null> | null = null;

export const localBackend: SignerBackend = {
  async addressOf(who) {
    if ("tank" in who) {
      tankAddr ??= (async () => (tankSecret() ? getAddressFromPublicKey((await keyPairOf(who)).publicKey) : null))();
      return tankAddr;
    }
    const rows = await sql()`select address from wallets where user_id = ${who.userId}`;
    return rows[0] ? (rows[0].address as Address) : null;
  },
  async sign(who, scope, kind, payloads) {
    await checkScope(who, scope, kind, payloads);
    const kp = await keyPairOf(who);
    return Promise.all(payloads.map((p) => signBytes(kp.privateKey, p)));
  },
  async evmAddressOf(who) {
    if ("tank" in who) {
      const k = evmTankSecret();
      if (!k) return null;
      try { return evmAddressOfSecret(k); } finally { k.fill(0); }
    }
    const rows = await sql()`select evm_address from wallets where user_id = ${who.userId}`;
    return (rows[0]?.evm_address as `0x${string}` | null) ?? null;
  },
  async createEvmWallet(userId) {
    const found = await sql()`select evm_address from wallets where user_id = ${userId}`;
    if (!found[0]) throw new Error("Signer: no wallet");
    if (found[0].evm_address) return found[0].evm_address as `0x${string}`;
    const k = newEvmSecret();
    try {
      const addr = evmAddressOfSecret(k);
      await sql()`update wallets set evm_address = ${addr}, evm_secret_enc = ${seal(k)} where user_id = ${userId} and evm_address is null`;
      const rows = await sql()`select evm_address from wallets where user_id = ${userId}`;
      return rows[0].evm_address as `0x${string}`;
    } finally {
      k.fill(0);
    }
  },
  async signEvm(who, scope, kind, payloads) {
    await checkEvmScope(who, scope, kind, payloads);
    let secret: Uint8Array | null;
    if ("tank" in who) secret = evmTankSecret();
    else {
      const rows = await sql()`select evm_secret_enc from wallets where user_id = ${who.userId}`;
      secret = rows[0]?.evm_secret_enc ? open(rows[0].evm_secret_enc as string) : null;
    }
    if (!secret) throw new Error("tank" in who ? "Signer: no EVM gas tank configured" : "Signer: no EVM wallet");
    try {
      return payloads.map((p) => evmSign(kind, p, secret!));
    } finally {
      secret.fill(0);
    }
  },
  async exportKey(userId, grantId, which) {
    if (which !== "solana" && which !== "evm") throw new Error("Signer: bad key");
    const used = await sql()`update key_exports set used_at = now()
      where id = ${grantId} and user_id = ${userId} and which = ${which} and used_at is null and created_at > now() - interval '2 minutes'
      returning id`;
    if (!used[0]) throw new Error("Signer: key export not approved");
    const rows = await sql()`select secret_enc, evm_secret_enc from wallets where user_id = ${userId}`;
    const enc = which === "solana" ? rows[0]?.secret_enc : rows[0]?.evm_secret_enc;
    if (!enc) throw new Error("Signer: no wallet");
    const bytes = open(enc as string);
    try {
      return which === "solana" ? getBase58Decoder().decode(bytes) : "0x" + Buffer.from(bytes).toString("hex");
    } finally {
      bytes.fill(0);
    }
  },
  async createWallet(userId) {
    const kp = newKeypairBytes();
    try {
      const addr = (await getAddressFromPublicKey((await createKeyPairFromBytes(kp.bytes)).publicKey)) as Address;
      await sql()`insert into wallets (user_id, address, secret_enc) values (${userId}, ${addr}, ${seal(kp.bytes)}) on conflict (user_id) do nothing`;
      const rows = await sql()`select address from wallets where user_id = ${userId}`;
      return rows[0].address as Address;
    } finally {
      kp.bytes.fill(0);
    }
  },
};

// ---------- remote backend (warhol-signer over a Unix socket) ----------

async function callHttp<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(process.env.SIGNER_URL!.replace(/\/$/, "") + path, {
    method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    headers: {
      "content-type": "application/json", authorization: "Bearer " + process.env.SIGNER_TOKEN,
      // Cloudflare Access in front of signer.warhol.trade lets in only this service token, before the token check here
      ...(process.env.CF_ACCESS_CLIENT_ID ? { "cf-access-client-id": process.env.CF_ACCESS_CLIENT_ID, "cf-access-client-secret": process.env.CF_ACCESS_CLIENT_SECRET ?? "" } : {}),
    },
  }).catch((e) => { throw new Error(`Signer unavailable: ${(e as Error).message}`); });
  const j = (await r.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
  if (r.status !== 200) throw new Error(j.error ?? `Signer: HTTP ${r.status}`);
  return j as T;
}

function call<T>(path: string, body: unknown): Promise<T> {
  // the API on Vercel reaches the signer over HTTPS (tunnel + token); on our own server it uses the Unix socket
  if (!process.env.SIGNER_SOCKET && process.env.SIGNER_URL) return callHttp<T>(path, body);
  const socketPath = process.env.SIGNER_SOCKET!;
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data) }, timeout: 30_000 }, (res) => {
      let out = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (out += c));
      res.on("end", () => {
        let j: { error?: string } & Record<string, unknown> = {};
        try { j = JSON.parse(out); } catch { /* keep empty */ }
        if (res.statusCode !== 200) return reject(new Error(j.error ?? `Signer: HTTP ${res.statusCode}`));
        resolve(j as T);
      });
    });
    req.on("timeout", () => req.destroy(new Error("Signer: timed out")));
    req.on("error", (e) => reject(new Error(`Signer unavailable: ${e.message}`)));
    req.end(data);
  });
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

export const remoteBackend: SignerBackend = {
  async addressOf(who) {
    if ("tank" in who) {
      tankAddr ??= call<{ address: string | null }>("/address", { who }).then((r) => (r.address as Address | null));
      return tankAddr;
    }
    const rows = await sql()`select address from wallets where user_id = ${who.userId}`;
    return rows[0] ? (rows[0].address as Address) : null;
  },
  async sign(who, scope, kind, payloads) {
    const r = await call<{ signatures: string[] }>("/sign", { who, scope, kind, payloads: payloads.map(b64) });
    return r.signatures.map((s) => new Uint8Array(Buffer.from(s, "base64")) as SignatureBytes);
  },
  async createWallet(userId) {
    return (await call<{ address: string }>("/create-wallet", { userId })).address as Address;
  },
  async evmAddressOf(who) {
    if ("tank" in who) {
      evmTankAddr ??= call<{ address: string | null }>("/evm-address", { who }).then((r) => r.address as `0x${string}` | null).catch((e) => { evmTankAddr = null; throw e; });
      return evmTankAddr;
    }
    const rows = await sql()`select evm_address from wallets where user_id = ${who.userId}`;
    return (rows[0]?.evm_address as `0x${string}` | null) ?? null;
  },
  async createEvmWallet(userId) {
    return (await call<{ address: string }>("/create-evm-wallet", { userId })).address as `0x${string}`;
  },
  async exportKey(userId, grantId, which) {
    return (await call<{ key: string }>("/export-key", { userId, grantId, which })).key;
  },
  async signEvm(who, scope, kind, payloads) {
    const r = await call<{ signatures: string[] }>("/sign", { who, scope, kind, payloads: payloads.map(b64) });
    return r.signatures.map((s) => new Uint8Array(Buffer.from(s, "base64")));
  },
};
let evmTankAddr: Promise<`0x${string}` | null> | null = null;

export function backend(): SignerBackend {
  return process.env.SIGNER_SOCKET || (process.env.SIGNER_URL && process.env.SIGNER_TOKEN) ? remoteBackend : localBackend;
}

// ---------- signers handed to the money-moving code ----------

export function walletSigner(addr: Address, who: Who, scope: SignScope): WalletSigner {
  const dict = (s: SignatureBytes) => Object.freeze({ [addr]: s }) as SignatureDictionary;
  return Object.freeze({
    address: addr,
    scope,
    async signTransactions(txs: Parameters<TransactionPartialSigner["signTransactions"]>[0]) {
      return (await backend().sign(who, scope, "transaction", txs.map((t) => t.messageBytes as unknown as Uint8Array))).map(dict);
    },
    async signMessages(msgs: readonly { content: Uint8Array }[]) {
      return (await backend().sign(who, scope, "message", msgs.map((m) => m.content))).map(dict);
    },
    async signMessageBytes(messageBytes: Uint8Array) {
      return (await backend().sign(who, scope, "transaction", [messageBytes]))[0];
    },
  }) as WalletSigner;
}

/** Add these signers' signatures to an already-built transaction (others' signatures are kept). */
export async function partiallySignWith(signers: readonly TransactionPartialSigner[], tx: Transaction): Promise<Transaction> {
  let signatures = { ...tx.signatures };
  for (const s of signers) {
    const [d] = await s.signTransactions([tx as never]);
    signatures = { ...signatures, ...d };
  }
  return Object.freeze({ ...tx, signatures: Object.freeze(signatures) }) as Transaction;
}
