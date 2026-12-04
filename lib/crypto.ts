import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "./env";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const id = (prefix: string) => `${prefix}_${randomBytes(9).toString("base64url")}`;

/** AES-256-GCM with the master key. Output: base64(iv | tag | ciphertext). */
export function seal(plain: Uint8Array): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", env.walletMasterKey, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function open(sealed: string): Uint8Array {
  const b = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", env.walletMasterKey, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return new Uint8Array(Buffer.concat([d.update(b.subarray(28)), d.final()]));
}
