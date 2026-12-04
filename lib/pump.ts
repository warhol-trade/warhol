import "server-only";
import { Connection, Keypair, PublicKey, ComputeBudgetProgram, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import BN from "bn.js";
import { env } from "./env";

/**
 * Launch a coin on pump.fun with pump's own SDK (no third-party API, no extra fee).
 * Metadata JSON is served by Warhol itself, so nothing depends on an upload service.
 */
const NATIVE_MINT = new PublicKey("So11111111111111111111111111111111111111112");
/** Create + first buy needs rent for the mint, curve and token accounts, plus fees. */
export const LAUNCH_SOL_OVERHEAD = 0.03;

let _conn: Connection | null = null;
const conn = () => (_conn ??= new Connection(env.rpcUrl, "confirmed"));

export function validateLaunch(name: string, symbol: string): string | null {
  if (!name.trim() || name.trim().length > 32) return "Name must be 1 to 32 characters.";
  if (!/^[A-Za-z0-9$._-]{1,10}$/.test(symbol.trim())) return "Ticker must be 1 to 10 letters or digits.";
  return null;
}

/** Make sure an image URL really is an image we can point the coin at. */
export async function checkImage(url: string): Promise<string | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return "Image must be an https link.";
    const r = await fetch(url, { method: "GET", headers: { range: "bytes=0-1024" }, signal: AbortSignal.timeout(8000) });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok && r.status !== 206) return `Image link answered ${r.status}.`;
    if (!type.startsWith("image/")) return "That link is not an image.";
    return null;
  } catch {
    return "Could not load the image link.";
  }
}

export const pumpCoinUrl = (mint: string) => `https://pump.fun/coin/${mint}`;

/** Build, sign (wallet + fresh mint key) and send the create (+ optional dev buy). Returns mint and signature. */
export async function launchCoin(p: {
  secretKey: Uint8Array; name: string; symbol: string; uri: string; devBuySol: number;
  /** Gas tank: pays the fee and adds the missing rent to the creator inside the same transaction. */
  tank?: { secretKey: Uint8Array; topUpLamports: number } | null;
}): Promise<{ mint: string; signature: string }> {
  // loaded on demand: the SDK pulls in Anchor, which only launches need
  const { OnlinePumpSdk, PUMP_SDK, getBuyTokenAmountFromSolAmount } = await import("@pump-fun/pump-sdk");
  const user = Keypair.fromSecretKey(p.secretKey);
  const mint = Keypair.generate();
  const online = new OnlinePumpSdk(conn());
  const global = await online.fetchGlobal();
  const tank = p.tank ? Keypair.fromSecretKey(p.tank.secretKey) : null;
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 })];
  if (tank && p.tank!.topUpLamports > 0) ixs.push(SystemProgram.transfer({ fromPubkey: tank.publicKey, toPubkey: user.publicKey, lamports: p.tank!.topUpLamports }));
  if (p.devBuySol > 0) {
    const feeConfig = await online.fetchFeeConfig().catch(() => null);
    const solAmount = new BN(Math.floor(p.devBuySol * 1e9));
    const amount = getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: solAmount, quoteMint: NATIVE_MINT });
    ixs.push(...(await PUMP_SDK.createV2AndBuyInstructions({
      global, mint: mint.publicKey, name: p.name, symbol: p.symbol, uri: p.uri,
      creator: user.publicKey, user: user.publicKey, amount, solAmount, mayhemMode: false,
    })));
  } else {
    ixs.push(await PUMP_SDK.createV2Instruction({
      mint: mint.publicKey, name: p.name, symbol: p.symbol, uri: p.uri, creator: user.publicKey, user: user.publicKey, mayhemMode: false,
    }));
  }
  const { blockhash, lastValidBlockHeight } = await conn().getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: (tank ?? user).publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign(tank ? [tank, user, mint] : [user, mint]);
  const signature = await conn().sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
  const res = await conn().confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`Launch failed on chain: ${JSON.stringify(res.value.err)}`);
  user.secretKey.fill(0);
  tank?.secretKey.fill(0);
  return { mint: mint.publicKey.toBase58(), signature };
}
