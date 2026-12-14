import { address, type Address } from "@solana/kit";
import { backend, walletSigner, type SignScope, type WalletSigner } from "./signer";
import { solanaRpc } from "./rpc";
import { sql } from "./db";

/**
 * Gas without SOL. Users hold USDC (or USDT); when a move needs SOL for network fees, rent or a
 * pump.fun dev buy, Warhol swaps just enough of their stablecoin into SOL through Jupiter
 * (lib/gas-swap.ts). That one swap is paid for by Warhol's "gas tank" wallet, because the user
 * has no SOL yet; the user pays the tank back in SOL from the swap right after. Every other
 * transaction is paid by the user's own SOL, as usual.
 */
/** Every SOL estimate gets this margin: rent and fees change under us (Phoenix sign-up rent rose past our number on 6 Dec 2026). */
export const safeSol = (needSol: number) => (needSol > 0 ? needSol * 1.25 + 0.003 : 0);

export const GAS = {
  /** Extra SOL bought on top of what the move needs, so the next few moves need no swap. */
  bufferSol: 0.006,
  /** Below this the tank cannot pay for a gas swap; users then need a little SOL. */
  tankMinSol: 0.005,
  /** SOL a plain move needs for its fee (priority fee included). */
  feeSol: 0.002,
  /** First Phoenix trade: trader account set-up. */
  phoenixSetupSol: 0.032, // trader account rent was 0.0279 SOL on 6 Dec 2026, plus fees
  /** New token account a swap or a USDC withdrawal may open. */
  ataRentSol: 0.0021,
  /** pump.fun / PumpSwap buy: the per-user volume account pump opens on a first buy. */
  pumpUserRentSol: 0.0018,
  /** pump.fun create: mint, bonding curve and metadata rent. */
  launchRentSol: 0.025,
  /** Kamino first deposit: user metadata + obligation rent. */
  kaminoFirstRentSol: 0.035,
};

export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

const rpc = solanaRpc;

let balCache: { at: number; sol: number } | null = null;

/** The tank's address (its key lives with the signer), or null when no tank is configured. */
async function tankAddress(): Promise<Address | null> {
  return backend().addressOf({ tank: true }).catch(() => null);
}

/** The tank as a signer for one executing intent; read scope (no scope given) cannot sign transactions. */
async function tankSigner(scope: SignScope = { read: true }): Promise<WalletSigner | null> {
  const a = await tankAddress();
  return a ? walletSigner(a, { tank: true }, scope) : null;
}

export async function tankBalanceSol(): Promise<number | null> {
  const t = await tankSigner();
  if (!t) return null;
  if (balCache && Date.now() - balCache.at < 20_000) return balCache.sol;
  const { value } = await rpc().getBalance(address(t.address), { commitment: "confirmed" }).send();
  balCache = { at: Date.now(), sol: Number(value) / 1e9 };
  return balCache.sol;
}

/** The tank, when it is configured and can pay for a gas swap. Pass the executing intent's scope to sign with it. */
export async function gasTank(scope?: SignScope): Promise<WalletSigner | null> {
  const t = await tankSigner(scope);
  if (!t) return null;
  const sol = await tankBalanceSol().catch(() => null);
  return sol != null && sol >= GAS.tankMinSol ? t : null;
}

export async function gasStatus() {
  const t = await tankSigner();
  const sol = t ? await tankBalanceSol().catch(() => null) : null;
  return { configured: Boolean(t), address: t?.address ?? null, sol, on: sol != null && sol >= GAS.tankMinSol };
}

/** What the tank spent on a transaction it paid for (its balance change as fee payer), owed by the user. */
export async function noteSpend(signature: string, userId: string): Promise<number> {
  const t = await tankSigner();
  if (!t) return 0;
  let spent: number | null = null;
  for (let i = 0; i < 8 && spent == null; i++) {
    const tx = await rpc().getTransaction(signature as never, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }).send().catch(() => null);
    if (tx?.meta) {
      const keys = (tx.transaction.message.accountKeys as unknown as string[]).map(String);
      const i0 = keys.indexOf(t.address);
      spent = i0 >= 0 ? Number(tx.meta.preBalances[i0]) - Number(tx.meta.postBalances[i0]) : 0;
    } else await new Promise((r) => setTimeout(r, 700));
  }
  if (spent == null) spent = 2_200_000; // not indexed yet: fee + a temporary wrapped-SOL account, the most a gas swap costs
  balCache = null;
  if (spent <= 0) return 0;
  await sql()`insert into gas_ledger (user_id, lamports, kind, signature) values (${userId}, ${spent}, 'spent', ${signature})`;
  return spent;
}

export async function noteRepaid(userId: string, lamports: number, signature: string) {
  await sql()`insert into gas_ledger (user_id, lamports, kind, signature) values (${userId}, ${-lamports}, 'repaid', ${signature})`;
  balCache = null;
}

export async function noteGasSwap(userId: string, usd: number, lamports: number, signature: string) {
  await sql()`insert into gas_ledger (user_id, lamports, kind, usd, signature) values (${userId}, ${0}, 'gas_swap', ${usd}, ${signature})`;
  void lamports;
}

/** Lamports the user still owes the tank (a repayment that failed), and USD of stablecoin turned into gas so far. */
export async function gasTotals(userId: string): Promise<{ owedLamports: number; swappedUsd: number; swaps: number }> {
  const [r] = await sql()`select coalesce(sum(lamports), 0) as owed, coalesce(sum(usd) filter (where kind = 'gas_swap'), 0) as usd,
    count(*) filter (where kind = 'gas_swap') as n from gas_ledger where user_id = ${userId}`;
  return { owedLamports: Math.max(0, Number(r?.owed ?? 0)), swappedUsd: Number(r?.usd ?? 0), swaps: Number(r?.n ?? 0) };
}
