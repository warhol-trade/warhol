import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { address, createKeyPairSignerFromBytes, createSolanaRpc, type KeyPairSigner } from "@solana/kit";
import { env } from "./env";
import { sql } from "./db";

/**
 * Gasless: a Warhol-funded "gas tank" wallet is the fee payer on every user transaction,
 * so users never need SOL for fees. Where a transaction opens accounts that the program
 * charges to the user (a pump.fun launch, a first Kamino deposit), the tank also sends the
 * missing rent inside that same transaction, capped per user. If the tank runs low,
 * everything falls back to the user paying, as before.
 *
 * The tank is refilled by the people who use it: every lamport it spends on a user's
 * transaction (fee, rent, top-up: read from the chain as the fee payer's balance change)
 * goes on that user's gas ledger, and after each confirmed intent Warhol takes it back from
 * their USDC (or SOL if they hold no USDC). See lib/gas-settle.ts.
 */
export const GAS = {
  /** Rent the tank will cover for one user in 24 hours. */
  dailyCapSol: 0.05,
  /** Rent the tank will ever cover for one user. */
  lifetimeCapSol: 0.2,
  /** Below this the tank stops paying and users pay their own fees. */
  tankMinSol: 0.02,
  /** pump.fun create: mint, bonding curve and metadata rent charged to the creator. */
  launchRentSol: 0.025,
  /** Kamino first deposit: user metadata + obligation rent. */
  kaminoFirstRentSol: 0.035,
  /** Kamino later deposits: a temporary wrapped-SOL or token account at most. */
  kaminoRentSol: 0.003,
};

let rpcC: ReturnType<typeof createSolanaRpc> | null = null;
const rpc = () => (rpcC ??= createSolanaRpc(env.rpcUrl));

export function tankSecret(): Uint8Array | null {
  const k = process.env.GAS_SPONSOR_KEY;
  if (!k) return null;
  const b = Buffer.from(k, "base64");
  return b.length === 64 ? new Uint8Array(b) : null;
}

let signerP: Promise<KeyPairSigner> | null = null;
let balCache: { at: number; sol: number } | null = null;

async function tankSigner(): Promise<KeyPairSigner | null> {
  const s = tankSecret();
  if (!s) return null;
  signerP ??= createKeyPairSignerFromBytes(s);
  return signerP;
}

export async function tankBalanceSol(): Promise<number | null> {
  const t = await tankSigner();
  if (!t) return null;
  if (balCache && Date.now() - balCache.at < 20_000) return balCache.sol;
  const { value } = await rpc().getBalance(address(t.address), { commitment: "confirmed" }).send();
  balCache = { at: Date.now(), sol: Number(value) / 1e9 };
  return balCache.sol;
}

/** The tank, when it is configured and has enough SOL to pay. */
export async function gasTank(): Promise<KeyPairSigner | null> {
  const t = await tankSigner();
  if (!t) return null;
  const sol = await tankBalanceSol().catch(() => null);
  return sol != null && sol >= GAS.tankMinSol ? t : null;
}

export async function gasStatus() {
  const t = await tankSigner();
  const sol = t ? await tankBalanceSol().catch(() => null) : null;
  return { configured: Boolean(t), address: t?.address ?? null, sol, on: sol != null && sol >= GAS.tankMinSol };
}

/** SOL the tank may still send this user as rent (daily and lifetime caps). */
export async function rentAllowance(userId: string): Promise<number> {
  const [r] = await sql()`select coalesce(sum(lamports) filter (where at > now() - interval '1 day'), 0) as day, coalesce(sum(lamports), 0) as life
    from gas_topups where user_id = ${userId}`;
  const day = Number(r?.day ?? 0) / 1e9, life = Number(r?.life ?? 0) / 1e9;
  return Math.max(0, Math.min(GAS.dailyCapSol - day, GAS.lifetimeCapSol - life));
}

type Ctx = { userId: string; wallet: string; needSol: number; used: boolean };
const ctx = new AsyncLocalStorage<Ctx>();

/** Run one confirmed intent with gas context: needSol is what its transaction needs from the user's own SOL. */
export function withGas<T>(c: { userId: string; wallet: string; needSol: number }, fn: () => Promise<T>): Promise<T> {
  return ctx.run({ ...c, used: false }, fn);
}

/** Lamports the tank adds to the user's wallet inside the next transaction (once per intent, only the shortfall, within caps). */
export async function takeTopUp(): Promise<{ lamports: number; userId: string } | null> {
  const c = ctx.getStore();
  if (!c || c.used || c.needSol <= 0) return null;
  c.used = true;
  const { value } = await rpc().getBalance(address(c.wallet), { commitment: "confirmed" }).send();
  const short = c.needSol - Number(value) / 1e9;
  if (short <= 0) return null;
  const sol = Math.min(short + 0.0005, await rentAllowance(c.userId));
  if (sol < 0.0005) return null;
  return { lamports: Math.ceil(sol * 1e9), userId: c.userId };
}

export async function recordTopUp(t: { lamports: number; userId: string }, signature: string) {
  await sql()`insert into gas_topups (user_id, lamports, signature) values (${t.userId}, ${t.lamports}, ${signature})`;
  balCache = null;
}

/** Read what the tank actually spent on a transaction (its balance change as fee payer) and owe it to the user in context. */
export async function noteSpend(signature: string, userIdArg?: string) {
  const userId = userIdArg ?? ctx.getStore()?.userId;
  const t = await tankSigner();
  if (!userId || !t) return;
  let spent: number | null = null;
  for (let i = 0; i < 6 && spent == null; i++) {
    const tx = await rpc().getTransaction(signature as never, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }).send().catch(() => null);
    if (tx?.meta) {
      const keys = (tx.transaction.message.accountKeys as unknown as string[]).map(String);
      const i0 = keys.indexOf(t.address);
      if (i0 >= 0) spent = Number(tx.meta.preBalances[i0]) - Number(tx.meta.postBalances[i0]);
      else spent = 0;
    } else await new Promise((r) => setTimeout(r, 700));
  }
  if (spent == null) spent = 15_000; // not indexed yet: a typical fee
  if (spent <= 0) return;
  await sql()`insert into gas_ledger (user_id, lamports, kind, signature) values (${userId}, ${spent}, 'spent', ${signature})`;
  balCache = null;
}

/** Lamports this user still owes the tank. */
export async function gasOwed(userId: string): Promise<number> {
  const [r] = await sql()`select coalesce(sum(lamports), 0) as owed from gas_ledger where user_id = ${userId}`;
  return Math.max(0, Number(r?.owed ?? 0));
}

export async function gasTotals(userId: string): Promise<{ owedLamports: number; paidUsd: number }> {
  const [r] = await sql()`select coalesce(sum(lamports), 0) as owed, coalesce(sum(usd) filter (where kind = 'repaid'), 0) as paid from gas_ledger where user_id = ${userId}`;
  return { owedLamports: Math.max(0, Number(r?.owed ?? 0)), paidUsd: Number(r?.paid ?? 0) };
}

export function gasUserId(): string | null {
  return ctx.getStore()?.userId ?? null;
}
