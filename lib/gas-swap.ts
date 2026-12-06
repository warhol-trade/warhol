import "server-only";
import type { KeyPairSigner } from "@solana/kit";
import { GAS, USDT_MINT, gasTank, gasTotals, noteGasSwap, noteRepaid, noteSpend, safeSol } from "./gas";
import { executeSwap, SOL_MINT, JUP, jupHeaders, type Quote } from "./jupiter";
import { getBalances, sendInstructions, solTransferIx, solscanTx, tokenBalance, USDC_MINT } from "./solana";
import { sql } from "./db";
import { id } from "./crypto";

const RENT_EXEMPT_SOL = 0.00089088;

async function exactOutQuote(inputMint: string, lamports: bigint): Promise<Quote | null> {
  const r = await fetch(`${JUP}/swap/v1/quote?inputMint=${inputMint}&outputMint=${SOL_MINT}&amount=${lamports}&slippageBps=50&swapMode=ExactOut`, { cache: "no-store", headers: jupHeaders() });
  return r.ok ? ((await r.json()) as Quote) : null;
}

/** Pay the tank back whatever it is still owed, when the wallet has the SOL. */
async function repayTank(userId: string, signer: KeyPairSigner, tankAddress: string, lamports: number) {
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
export async function ensureSol(userId: string, signer: KeyPairSigner, rawNeedSol: number, parent?: Parent): Promise<void> {
  if (rawNeedSol <= 0) return;
  const needSol = safeSol(rawNeedSol);
  let bal = await getBalances(signer.address);
  const tank = await gasTank();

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
  const usdt = await tokenBalance(signer.address, USDT_MINT).catch(() => 0);
  for (const [mint, have, sym] of [[USDC_MINT, bal.usdc, "USDC"], [USDT_MINT, usdt, "USDT"]] as const) {
    if (have <= 0) continue;
    const q = await exactOutQuote(mint, want);
    if (!q) continue;
    const maxIn = Number(q.otherAmountThreshold ?? q.inAmount) / 1e6;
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
export async function ensureUsdc(userId: string, signer: KeyPairSigner, needUsd: number, parent?: Parent): Promise<void> {
  const bal = await getBalances(signer.address);
  if (bal.usdc >= needUsd) return;
  const atoms = BigInt(Math.ceil((needUsd - bal.usdc) * 1.005 * 1e6));
  const r = await fetch(`${JUP}/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MINT}&amount=${atoms}&slippageBps=50&swapMode=ExactOut`, { cache: "no-store", headers: jupHeaders() });
  if (!r.ok) throw new Error("Could not turn SOL into USDC right now. Try again in a moment.");
  const q = (await r.json()) as Quote;
  const maxSol = Number(q.otherAmountThreshold ?? q.inAmount) / 1e9;
  if (bal.sol - maxSol < SOL_FLOOR) throw new Error(`Not enough SOL to turn into USDC: ${maxSol.toFixed(4)} SOL needed plus ${SOL_FLOOR.toFixed(4)} kept for fees, ${bal.sol.toFixed(4)} in the wallet.`);
  const sig = await executeSwap(signer, q);
  await recordConversion(userId, { from: "SOL", to: "USDC", inAmount: Number(q.inAmount) / 1e9, outAmount: Number(atoms) / 1e6, usd: Number(atoms) / 1e6, why: "USDC for this move", signature: sig, parent }).catch(() => {});
}
