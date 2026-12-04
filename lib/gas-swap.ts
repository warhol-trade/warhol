import "server-only";
import type { KeyPairSigner } from "@solana/kit";
import { GAS, USDT_MINT, gasTank, gasTotals, noteGasSwap, noteRepaid, noteSpend } from "./gas";
import { executeSwap, SOL_MINT, type Quote } from "./jupiter";
import { getBalances, sendInstructions, solTransferIx, tokenBalance, USDC_MINT } from "./solana";

const RENT_EXEMPT_SOL = 0.00089088;

async function exactOutQuote(inputMint: string, lamports: bigint): Promise<Quote | null> {
  const r = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${SOL_MINT}&amount=${lamports}&slippageBps=50&swapMode=ExactOut`, { cache: "no-store" });
  return r.ok ? ((await r.json()) as Quote) : null;
}

/** Pay the tank back whatever it is still owed, when the wallet has the SOL. */
async function repayTank(userId: string, signer: KeyPairSigner, tankAddress: string, lamports: number) {
  if (lamports <= 0) return;
  const sig = await sendInstructions(signer, [solTransferIx(signer, tankAddress, lamports / 1e9)], { computeUnits: 20_000, microLamports: 10_000 });
  await noteRepaid(userId, lamports, sig);
}

/**
 * Make sure the wallet holds `needSol` before a move. If it is short, swap just enough USDC
 * (or USDT) into SOL, plus a small buffer for the next few fees. The tank pays that swap's fee
 * and is paid back in SOL straight after. Throws when there is nothing to convert.
 */
export async function ensureSol(userId: string, signer: KeyPairSigner, needSol: number): Promise<void> {
  if (needSol <= 0) return;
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
    if (tank && bal.sol < GAS.feeSol) {
      const spent = await noteSpend(sig, userId).catch(() => 0);
      await repayTank(userId, signer, tank.address, spent).catch(() => {}); // stays on the ledger if this fails; retried next time
    }
    void sym;
    return;
  }
  throw new Error(`This needs ${needSol.toFixed(4)} SOL for network fees and the wallet has ${bal.sol.toFixed(4)}. Add a little USDC and Warhol turns it into SOL for fees.`);
}
