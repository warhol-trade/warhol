import { createPublicKey, verify } from "node:crypto";
import { getAddressEncoder, address } from "@solana/kit";
import { sql } from "./db";
import { token } from "./crypto";
import { env } from "./env";
import { getAddress, isAddress as isEvmAddress, verifyMessage } from "viem";
import { evmClient } from "./evm";

export async function newNonce() {
  const nonce = token(16);
  await sql()`insert into auth_nonces (nonce, expires_at) values (${nonce}, now() + interval '10 minutes')`;
  await sql()`delete from auth_nonces where expires_at < now()`;
  return nonce;
}

export function siwsMessage(addr: string, nonce: string, issuedAt: string) {
  const host = new URL(env.publicUrl).host;
  return `${host} wants you to sign in with your Solana account:\n${addr}\n\nSign in to Warhol. This signature costs nothing and moves no funds.\n\nURI: ${env.publicUrl}\nNonce: ${nonce}\nIssued At: ${issuedAt}`;
}

/** Verify an ed25519 signature over the exact message, and burn the nonce. */
export async function verifySiws(addr: string, message: string, signatureB64: string): Promise<boolean> {
  const nonce = /Nonce: (\S+)/.exec(message)?.[1];
  const issued = /Issued At: (\S+)/.exec(message)?.[1];
  if (!nonce || !issued || message !== siwsMessage(addr, nonce, issued)) return false;
  const used = await sql()`delete from auth_nonces where nonce = ${nonce} and expires_at > now() returning nonce`;
  if (!used[0]) return false;
  const pub = getAddressEncoder().encode(address(addr));
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(pub)]);
  const key = createPublicKey({ key: der, format: "der", type: "spki" });
  return verify(null, Buffer.from(message, "utf8"), key, Buffer.from(signatureB64, "base64"));
}

// ---------- Sign-In with Ethereum (EIP-4361), for MetaMask, Trust, OKX, Binance Wallet and other EVM wallets ----------

export const isEvmLogin = (a: string) => isEvmAddress(a, { strict: false });

export function siweMessage(addr: string, nonce: string, issuedAt: string) {
  const host = new URL(env.publicUrl).host;
  return `${host} wants you to sign in with your Ethereum account:\n${getAddress(addr)}\n\nSign in to Warhol. This signature costs nothing and moves no funds.\n\nURI: ${env.publicUrl}\nVersion: 1\nChain ID: 56\nNonce: ${nonce}\nIssued At: ${issuedAt}`;
}

/** Verify a personal_sign signature over the exact message, and burn the nonce. Plain accounts are checked
 *  offline; a smart-contract wallet (ERC-1271 / 6492) is asked on BNB Chain. */
export async function verifySiwe(addr: string, message: string, signature: string): Promise<boolean> {
  const nonce = /Nonce: (\S+)/.exec(message)?.[1];
  const issued = /Issued At: (\S+)/.exec(message)?.[1];
  if (!nonce || !issued || !/^0x[0-9a-fA-F]+$/.test(signature) || message !== siweMessage(addr, nonce, issued)) return false;
  const used = await sql()`delete from auth_nonces where nonce = ${nonce} and expires_at > now() returning nonce`;
  if (!used[0]) return false;
  const args = { address: getAddress(addr), message, signature: signature as `0x${string}` };
  if (await verifyMessage(args).catch(() => false)) return true;
  return evmClient("bnb").verifyMessage(args).catch(() => false);
}
