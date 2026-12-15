import type { WalletSigner } from "./signer";
import { GAS, USDT_MINT, gasTank, gasTotals, noteGasSwap, noteRepaid, noteSpend, safeSol } from "./gas";
import { executeSwap, SOL_MINT, JUP, jupHeaders, type Quote } from "./jupiter";
import { getBalances, sendInstructions, solTransferIx, solscanTx, tokenBalance, USDC_MINT } from "./solana";
import { sql } from "./db";
import { CASH_MINT } from "./world";
import { id } from "./crypto";

const RENT_EXEMPT_SOL = 0.00089088;

async function exactOutQuote(inputMint: string, lamports: bigint): Promise<Quote | null> {
  const r = await fetch(`${JUP}/swap/v1/quote?inputMint=${inputMint}&outputMint=${SOL_MINT}&amount=${lamports}&slippageBps=50&swapMode=ExactOut`, { signal: AbortSignal.timeout(12_000), cache: "no-store", headers: jupHeaders() });
  return r.ok ? ((await r.json()) as Quote) : null;
}

/**
 * Jupiter has no exact-output route from CASH to SOL, only exact-input. Price the SOL off a USDC
 * exact-output quote (CASH is 1:1), spend 2% more CASH, and keep the quote only if it really delivers `lamports`.
 */
export async function cashToSolQuote(lamports: bigint): Promise<Quote | null> {
  const ref = await exactOutQuote(USDC_MINT, lamports);
  if (!ref) return null;
  const cashIn = BigInt(Math.ceil(Number(ref.otherAmountThreshold ?? ref.inAmount) * 1.02));
  const r = await fetch(`${JUP}/swap/v1/quote?inputMint=${CASH_MINT}&outputMint=${SOL_MINT}&amount=${cashIn}&slippageBps=50`, { signal: AbortSignal.timeout(12_000), cache: "no-store", headers: jupHeaders() });
  if (!r.ok) return null;
  const q = (await r.json()) as Quote;
  return BigInt(q.otherAmountThreshold ?? q.outAmount) >= lamports ? q : null;
}

/** Pay the tank back whatever it is still owed, when the wallet has the SOL. */
async function repayTank(userId: string, signer: WalletSigner, tankAddress: string, lamports: number) {
  if (lamports <= 0) return;
  const sig = await sendInstructions(signer, [solTransferIx(signer, tankAddress, lamports / 1e9)], { computeUnits: 20_000, microLamports: 10_000 });
  await noteRepaid(userId, lamports, sig);
}

export type Parent = { id: string; title: string };

/** Every automatic conversion is written to Activity as its own row, linked to the move it served. */
export async function recordConversion(userId: string, c: { from: string; to: string; inAmount: number; outAmount: number; usd: number; why: string; signature: string; parent?: Parent }) {
  await sql()`insert into intents (id, user_id, kind, params, quote, usd, status, reason, agent, signature, expires_at)
    values (${id("int")}, ${userId}, 'convert', ${JSON.stringify({ parentId: c.parent?.id ?? null })},
      ${JSON.stringify({ ...c, parentTitle: c.parent?.title ?? null, explorer: solscanTx(c.signature), asOf: new Date().toISOString() })},
      ${c.usd}, 'done', ${c.why}, 'Warhol', ${c.signature}, now())`;
}

/**
 * Make sure the wallet holds `needSol` before a move. If it is short, swap just enough USDC
 * (or USDT) into SOL, plus a small buffer for the next few fees. The tank pays that swap's fee
 * and is paid back in SOL straight after. Throws when there is nothing to convert.
 */
export async function ensureSol(userId: string, signer: WalletSigner, rawNeedSol: number, parent?: Parent): Promise<void> {
  if (rawNeedSol <= 0) return;
  const needSol = safeSol(rawNeedSol);
  let bal = await getBalances(signer.address);
  const tank = await gasTank(signer.scope); // pays this swap's fee, only for the intent being executed

  // an earlier repayment that did not go through comes first
  if (tank) {
    const { owedLamports } = await gasTotals(userId);
    if (owedLamports > 0 && bal.sol - owedLamports / 1e9 >= Math.max(needSol, RENT_EXEMPT_SOL)) {
      await repayTank(userId, signer, tank.address, owedLamports).catch(() => {});
      bal = await getBalances(signer.address);
    }
  }
  if (bal.sol >= needSol) return;

  const want = BigInt(Math.ceil((needSol - bal.sol + GAS.bufferSol) * 1e9));
  const [usdt, cash] = await Promise.all([tokenBalance(signer.address, USDT_MINT).catch(() => 0), tokenBalance(signer.address, CASH_MINT).catch(() => 0)]);
  for (const [mint, have, sym] of [[USDC_MINT, bal.usdc, "USDC"], [CASH_MINT, cash, "CASH"], [USDT_MINT, usdt, "USDT"]] as const) {
    if (have <= 0) continue;
    const q = mint === CASH_MINT ? await cashToSolQuote(want) : await exactOutQuote(mint, want);
    if (!q) continue;
    const maxIn = (mint === CASH_MINT ? Number(q.inAmount) : Number(q.otherAmountThreshold ?? q.inAmount)) / 1e6; // CASH quotes are exact-input
    if (have < maxIn) continue;
    // no SOL in the wallet yet, so the tank pays this swap's fee; without a tank the user's own SOL must cover it
    const sig = await executeSwap(signer, q, tank && bal.sol < GAS.feeSol ? { payer: tank } : undefined);
    await noteGasSwap(userId, Number(q.inAmount) / 1e6, Number(want), sig).catch(() => {});
    await recordConversion(userId, { from: sym, to: "SOL", inAmount: Number(q.inAmount) / 1e6, outAmount: Number(want) / 1e9, usd: Number(q.inAmount) / 1e6, why: "SOL for network fees", signature: sig, parent }).catch(() => {});
    if (tank && bal.sol < GAS.feeSol) {
      const spent = await noteSpend(sig, userId).catch(() => 0);
      await repayTank(userId, signer, tank.address, spent).catch(() => {}); // stays on the ledger if this fails; retried next time
    }
    return;
  }
  throw new Error(`This needs ${needSol.toFixed(4)} SOL for network fees and the wallet has ${bal.sol.toFixed(4)}. Add a little USDC and Warhol turns it into SOL for fees.`);
}

/** SOL left untouched when Warhol turns SOL into USDC: a few fees plus a new token account. */
export const SOL_FLOOR = GAS.feeSol * 3 + GAS.ataRentSol;

/**
 * Make sure the wallet holds `needUsd` of USDC before a move. If it is short, swap just enough SOL
 * into USDC (Jupiter, exact output), keeping SOL_FLOOR for fees, and log the conversion.
 */
export async function ensureUsdc(userId: string, signer: WalletSigner, needUsd: number, parent?: Parent): Promise<void> {
  let bal = await getBalances(signer.address);
  if (bal.usdc >= needUsd) return;
  // CASH first: World winnings, 1:1 with USDC, so no SOL is sold while CASH sits idle
  const cash = await tokenBalance(signer.address, CASH_MINT).catch(() => 0);
  if (cash > 0.01) {
    const want = Math.min(cash, (needUsd - bal.usdc) * 1.003 + 0.001);
    const r = await fetch(`${JUP}/swap/v1/quote?inputMint=${CASH_MINT}&outputMint=${USDC_MINT}&amount=${BigInt(Math.floor(want * 1e6))}&slippageBps=30`, { signal: AbortSignal.timeout(12_000), cache: "no-store", headers: jupHeaders() });
    if (r.ok) {
      const q = (await r.json()) as Quote;
      const sig = await executeSwap(signer, q);
      await recordConversion(userId, { from: "CASH", to: "USDC", inAmount: Number(q.inAmount) / 1e6, outAmount: Number(q.outAmount) / 1e6, usd: Number(q.outAmount) / 1e6, why: "USDC for this move, from World winnings (CASH)", signature: sig, parent }).catch(() => {});
      bal = await getBalances(signer.address);
      if (bal.usdc >= needUsd) return;
    }
  }
  const atoms = BigInt(Math.ceil((needUsd - bal.usdc) * 1.005 * 1e6));
  const r = await fetch(`${JUP}/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MINT}&amount=${atoms}&slippageBps=50&swapMode=ExactOut`, { signal: AbortSignal.timeout(12_000), cache: "no-store", headers: jupHeaders() });
  if (!r.ok) throw new Error("Could not turn SOL into USDC right now. Try again in a moment.");
  const q = (await r.json()) as Quote;
  const maxSol = Number(q.otherAmountThreshold ?? q.inAmount) / 1e9;
  if (bal.sol - maxSol < SOL_FLOOR) throw new Error(`Not enough SOL to turn into USDC: ${maxSol.toFixed(4)} SOL needed plus ${SOL_FLOOR.toFixed(4)} kept for fees, ${bal.sol.toFixed(4)} in the wallet.`);
  const sig = await executeSwap(signer, q);
  await recordConversion(userId, { from: "SOL", to: "USDC", inAmount: Number(q.inAmount) / 1e9, outAmount: Number(atoms) / 1e6, usd: Number(atoms) / 1e6, why: "USDC for this move", signature: sig, parent }).catch(() => {});
}
