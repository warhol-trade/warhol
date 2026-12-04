import "server-only";
import type { KeyPairSigner } from "@solana/kit";
import { sql } from "./db";
import { gasOwed, gasTank, noteSpend } from "./gas";
import { getBalances, sendInstructions, solTransferIx, usdcTransferIxs } from "./solana";
import { prices } from "./coingecko";

/** Settle when the debt is worth at least this much; smaller amounts ride along to the next one. */
const MIN_SETTLE_USD = 0.01;
/** A wallet holding SOL must keep this much (Solana's rent-exempt minimum for a plain account). */
const RENT_EXEMPT_SOL = 0.00089088;

/**
 * Pay the gas tank back for what it fronted on this user's transactions, from their USDC,
 * or from SOL when they hold no USDC. Runs after each confirmed intent; never throws.
 */
export async function settleGas(userId: string, signer: KeyPairSigner): Promise<void> {
  try {
    const tank = await gasTank();
    if (!tank) return;
    const owed = await gasOwed(userId);
    if (owed <= 0) return;
    const sol = await prices(["solana"]).then((p) => p.prices.solana?.usd ?? null).catch(() => null);
    if (!sol) return;
    const usd = (owed / 1e9) * sol;
    if (usd < MIN_SETTLE_USD) return;
    const bal = await getBalances(signer.address);
    const usdAtoms = Math.ceil(usd * 1e6) / 1e6;
    let sig: string | null = null, kind: "usdc" | "sol" = "usdc";
    if (bal.usdc >= usdAtoms) {
      sig = await sendInstructions(signer, await usdcTransferIxs(signer, tank.address, usdAtoms, tank), { computeUnits: 60_000, microLamports: 20_000 });
    } else if (bal.sol - owed / 1e9 >= RENT_EXEMPT_SOL) {
      kind = "sol";
      sig = await sendInstructions(signer, [solTransferIx(signer, tank.address, owed / 1e9)], { computeUnits: 20_000, microLamports: 20_000 });
    }
    if (!sig) return; // nothing to take it from yet; it stays owed
    await sql()`insert into gas_ledger (user_id, lamports, kind, usd, signature) values (${userId}, ${-owed}, 'repaid', ${kind === "usdc" ? usdAtoms : usd}, ${sig})`;
    await noteSpend(sig, userId); // the repayment's own fee rides to the next settle
  } catch {
    /* stays owed; settled after a later intent */
  }
}
