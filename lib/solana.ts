import "server-only";
import { generateKeyPairSync } from "node:crypto";
import {
  address,
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  compileTransaction,
  getAddressFromPublicKey,
  partiallySignTransaction,
  type Address,
  type TransactionSigner,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from "@solana-program/compute-budget";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { env } from "./env";
import { gasTank, noteSpend, recordTopUp, takeTopUp } from "./gas";

export const USDC_MINT = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
export const USDC_DECIMALS = 6;
/** SOL kept back for fees whenever we move SOL out. */
export const SOL_FEE_RESERVE = 0.01;

let _rpc: ReturnType<typeof createSolanaRpc> | null = null;
export const rpc = () => (_rpc ??= createSolanaRpc(env.rpcUrl));

/** A fresh ed25519 keypair as the 64 bytes Solana uses (seed | public key). */
export function newKeypairBytes(): { bytes: Uint8Array; publicKey: Uint8Array } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const d = Buffer.from(privateKey.export({ format: "jwk" }).d!, "base64url");
  const x = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  return { bytes: new Uint8Array(Buffer.concat([d, x])), publicKey: new Uint8Array(x) };
}

export const signerFromBytes = (bytes: Uint8Array) => createKeyPairSignerFromBytes(bytes);

export type Balances = { sol: number; usdc: number; asOf: string };

export async function getBalances(owner: string): Promise<Balances> {
  const o = address(owner);
  const [lamports, tokens] = await Promise.all([
    rpc().getBalance(o, { commitment: "confirmed" }).send(),
    rpc().getTokenAccountsByOwner(o, { mint: USDC_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }).send(),
  ]);
  let usdc = 0;
  for (const t of tokens.value) {
    const info = (t.account.data as { parsed: { info: { tokenAmount: { uiAmount: number | null } } } }).parsed.info;
    usdc += info.tokenAmount.uiAmount ?? 0;
  }
  return { sol: Number(lamports.value) / 1e9, usdc, asOf: new Date().toISOString() };
}

/** UI balance of one token (any token program). Native SOL when mint is the wrapped SOL mint. */
export async function tokenBalance(owner: string, mint: string): Promise<number> {
  if (mint === "So11111111111111111111111111111111111111112") return (await getBalances(owner)).sol;
  const r = await rpc().getTokenAccountsByOwner(address(owner), { mint: address(mint) }, { encoding: "jsonParsed", commitment: "confirmed" }).send();
  let ui = 0;
  for (const t of r.value) ui += (t.account.data as { parsed: { info: { tokenAmount: { uiAmount: number | null } } } }).parsed.info.tokenAmount.uiAmount ?? 0;
  return ui;
}

export function isAddress(s: string): boolean {
  try {
    address(s);
    return true;
  } catch {
    return false;
  }
}

type Compiled = ReturnType<typeof compileTransaction>;

/** Sign a compiled transaction with every given key that it actually needs; throws if a required signature is still missing. */
export async function signWith(tx: Compiled, keyPairs: CryptoKeyPair[]): Promise<Compiled> {
  const need = new Set(Object.keys(tx.signatures));
  const use: CryptoKeyPair[] = [];
  for (const k of keyPairs) if (need.has(await getAddressFromPublicKey(k.publicKey))) use.push(k);
  const signed = await partiallySignTransaction(use, tx);
  const missing = Object.entries(signed.signatures).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Transaction is missing signatures from ${missing.join(", ")}`);
  return signed as Compiled;
}

/**
 * Send instructions signed by the user's wallet and wait for confirmation (up to ~40s).
 * With the gas tank on, the tank pays the fee (and, once per intent, any rent the user is short of).
 */
export async function sendInstructions(
  signer: KeyPairSigner,
  ixs: Instruction[],
  { computeUnits = 600_000, microLamports = 50_000 } = {},
): Promise<string> {
  const tank = await gasTank();
  const top = tank ? await takeTopUp() : null;
  const pre: Instruction[] = tank && top ? [getTransferSolInstruction({ source: tank, destination: signer.address, amount: BigInt(top.lamports) })] : [];
  const { value: blockhash } = await rpc().getLatestBlockhash({ commitment: "confirmed" }).send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(tank ?? signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) =>
      appendTransactionMessageInstructions(
        [getSetComputeUnitLimitInstruction({ units: computeUnits }), getSetComputeUnitPriceInstruction({ microLamports }), ...pre, ...ixs],
        m,
      ),
  );
  const signed = await signWith(compileTransaction(msg), tank ? [tank.keyPair, signer.keyPair] : [signer.keyPair]);
  const sig = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await rpc().sendTransaction(wire, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }).send();
  const done = await waitForSignature(sig, wire);
  if (top) await recordTopUp(top, done).catch(() => {});
  if (tank) await noteSpend(done).catch(() => {});
  return done;
}

export async function waitForSignature(sig: string, rebroadcast?: string): Promise<string> {
  const deadline = Date.now() + 40_000;
  let i = 0;
  while (Date.now() < deadline) {
    const { value } = await rpc().getSignatureStatuses([sig as never]).send();
    const s = value[0];
    if (s?.err) throw new Error(`Transaction failed on chain: ${JSON.stringify(s.err, (_k, v) => (typeof v === "bigint" ? String(v) : v))}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return sig;
    if (rebroadcast && ++i % 4 === 0) {
      await rpc().sendTransaction(rebroadcast as never, { encoding: "base64", skipPreflight: true }).send().catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`Not confirmed after 40s. Check https://solscan.io/tx/${sig}`);
}

export async function usdcTransferIxs(from: KeyPairSigner, to: string, amountUsd: number, rentPayer: TransactionSigner = from): Promise<Instruction[]> {
  const toAddr = address(to);
  const [fromAta] = await findAssociatedTokenPda({ owner: from.address, mint: USDC_MINT, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const [toAta] = await findAssociatedTokenPda({ owner: toAddr, mint: USDC_MINT, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  return [
    getCreateAssociatedTokenIdempotentInstruction({ payer: rentPayer, ata: toAta, owner: toAddr, mint: USDC_MINT }),
    getTransferCheckedInstruction({
      source: fromAta,
      mint: USDC_MINT,
      destination: toAta,
      authority: from,
      amount: BigInt(Math.round(amountUsd * 10 ** USDC_DECIMALS)),
      decimals: USDC_DECIMALS,
    }),
  ];
}

export function solTransferIx(from: KeyPairSigner, to: string, sol: number): Instruction {
  return getTransferSolInstruction({ source: from, destination: address(to) as Address, amount: BigInt(Math.round(sol * 1e9)) });
}

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (a: string) => `https://solscan.io/account/${a}`;
