import type { WalletSigner } from "./signer";
import { priorityFee } from "./rpc";
import { generateKeyPairSync } from "node:crypto";
import {
  address,
  AccountRole,
  appendTransactionMessageInstructions,
  compressTransactionMessageUsingAddressLookupTables,
  fetchAddressesForLookupTables,
  createKeyPairSignerFromBytes,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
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
import { solanaRpc } from "./rpc";

export const USDC_MINT = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
export const USDC_DECIMALS = 6;
/** SOL kept back for fees whenever we move SOL out. */
export const SOL_FEE_RESERVE = 0.01;

export const rpc = solanaRpc;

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

/** Sign with the user's wallet, send, and wait for confirmation (up to ~40s). */
export async function sendInstructions(
  signer: WalletSigner,
  ixs: Instruction[],
  { computeUnits = 600_000, microLamports, lookupTables }: { computeUnits?: number; microLamports?: number; lookupTables?: string[] } = {},
): Promise<string> {
  // live fee for the programs this transaction touches, unless the caller fixed one
  microLamports ??= await priorityFee(computeUnits, [...new Set(ixs.map((ix) => String(ix.programAddress)))]);
  const { value: blockhash } = await rpc().getLatestBlockhash({ commitment: "confirmed" }).send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) =>
      appendTransactionMessageInstructions(
        [
          getSetComputeUnitLimitInstruction({ units: computeUnits }),
          getSetComputeUnitPriceInstruction({ microLamports }),
          ...ixs,
        ],
        m,
      ),
  );
  // address lookup tables (routes from Relay and others need them to fit in one transaction)
  const tables = lookupTables?.length ? await fetchAddressesForLookupTables(lookupTables.map((a) => address(a)), rpc()) : null;
  const signed = await signTransactionMessageWithSigners(tables ? compressTransactionMessageUsingAddressLookupTables(msg, tables) : msg);
  const sig = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await rpc().sendTransaction(wire, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }).send();
  return waitForSignature(sig, wire);
}

/** An instruction as JSON APIs send it (Relay: keys with isSigner/isWritable, hex data) in @solana/kit's shape. */
export function jsonInstruction(ix: { programId: string; data: string; keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[] }): Instruction {
  return {
    programAddress: address(ix.programId),
    accounts: ix.keys.map((k) => ({ address: address(k.pubkey), role: k.isSigner ? (k.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : k.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY })),
    data: Uint8Array.from(Buffer.from(ix.data.replace(/^0x/, ""), "hex")),
  };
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

export async function usdcTransferIxs(from: WalletSigner, to: string, amountUsd: number): Promise<Instruction[]> {
  const toAddr = address(to);
  const [fromAta] = await findAssociatedTokenPda({ owner: from.address, mint: USDC_MINT, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const [toAta] = await findAssociatedTokenPda({ owner: toAddr, mint: USDC_MINT, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  return [
    getCreateAssociatedTokenIdempotentInstruction({ payer: from, ata: toAta, owner: toAddr, mint: USDC_MINT }),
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

const TOKEN_2022 = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const SYSTEM = "11111111111111111111111111111111";

/** What an address is on chain, so a send never goes to a mint, a token account or a program by mistake. */
export async function addressKind(a: string): Promise<"wallet" | "new" | "token_account" | "mint" | "program" | "other"> {
  const { value: v } = await rpc().getAccountInfo(address(a), { encoding: "jsonParsed", commitment: "confirmed" }).send();
  if (!v) return "new";
  if (v.executable) return "program";
  const owner = String(v.owner);
  if (owner === SYSTEM) return "wallet";
  if (owner === TOKEN_PROGRAM_ADDRESS || owner === TOKEN_2022) {
    return (v.data as { parsed?: { type?: string } })?.parsed?.type === "mint" ? "mint" : "token_account";
  }
  return "other";
}

/** UI amount to integer atoms without float drift (0.1 + 0.2 style errors). */
export function toAtoms(ui: number, decimals: number): bigint {
  const [w, f = ""] = ui.toFixed(Math.min(decimals, 20)).split(".");
  return BigInt(w + f.padEnd(decimals, "0").slice(0, decimals));
}

/** Any SPL token (classic or Token-2022): create the recipient's token account if needed, then transfer. */
export async function tokenTransferIxs(from: WalletSigner, to: string, mint: string, amountUi: number): Promise<Instruction[]> {
  const m = address(mint);
  const { value: info } = await rpc().getAccountInfo(m, { encoding: "jsonParsed", commitment: "confirmed" }).send();
  if (!info) throw new Error("Token mint not found");
  const program = String(info.owner) === TOKEN_2022 ? TOKEN_2022 : TOKEN_PROGRAM_ADDRESS;
  const decimals = (info.data as { parsed: { info: { decimals: number } } }).parsed.info.decimals;
  const toAddr = address(to);
  const [fromAta] = await findAssociatedTokenPda({ owner: from.address, mint: m, tokenProgram: program });
  const [toAta] = await findAssociatedTokenPda({ owner: toAddr, mint: m, tokenProgram: program });
  return [
    getCreateAssociatedTokenIdempotentInstruction({ payer: from, ata: toAta, owner: toAddr, mint: m, tokenProgram: program }),
    getTransferCheckedInstruction({ source: fromAta, mint: m, destination: toAta, authority: from, amount: toAtoms(amountUi, decimals), decimals }, { programAddress: program }),
  ];
}

export function solTransferIx(from: WalletSigner, to: string, sol: number): Instruction {
  return getTransferSolInstruction({ source: from, destination: address(to) as Address, amount: BigInt(Math.round(sol * 1e9)) });
}

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (a: string) => `https://solscan.io/account/${a}`;
