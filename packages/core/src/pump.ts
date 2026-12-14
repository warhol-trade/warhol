import type { WalletSigner } from "./signer";
import { Connection, Keypair, PublicKey, ComputeBudgetProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import BN from "bn.js";
import { env } from "./env";
import { rpcUrlFor } from "./rpc";

/**
 * Launch a coin on pump.fun with pump's own SDK (no third-party API, no extra fee).
 * Metadata JSON is served by Warhol itself, so nothing depends on an upload service.
 */
const NATIVE_MINT = new PublicKey("So11111111111111111111111111111111111111112");
/** Create + first buy needs rent for the mint, curve and token accounts, plus fees. */
export const LAUNCH_SOL_OVERHEAD = 0.03;

let _conn: Connection | null = null;
const conn = () => (_conn ??= new Connection(rpcUrlFor(1), "confirmed"));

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

/**
 * What a new coin can be priced against (pump.fun "custom pairs"): SOL by default, or any quote
 * asset pump.fun has whitelisted, e.g. tokenized stocks (NVDAx, TSLAx, SPYx), USDC, majors.
 * Pump coins as quotes are left out: they need the quote coin's own curve accounts.
 */
export type QuoteAsset = { mint: string; symbol: string; name: string; tokenProgram: string };
let quoteCache: { at: number; v: QuoteAsset[] } | null = null;
export async function quoteAssets(): Promise<QuoteAsset[]> {
  if (quoteCache && Date.now() - quoteCache.at < 3_600_000) return quoteCache.v;
  const { OnlinePumpSdk } = await import("@pump-fun/pump-sdk");
  const online = new OnlinePumpSdk(conn());
  const mints = (await online.fetchSupportedQuoteMints()).map((m) => m.mint.toBase58()).filter((m) => !m.endsWith("pump"));
  const { tokensByMint } = await import("./jupiter");
  const meta: Record<string, { symbol: string; name: string }> = {};
  for (let i = 0; i < mints.length; i += 50) Object.assign(meta, await tokensByMint(mints.slice(i, i + 50)).catch(() => ({})));
  const infos = await conn().getMultipleAccountsInfo(mints.map((m) => new PublicKey(m)));
  const v = mints.flatMap((m, i) => (meta[m] && infos[i] ? [{ mint: m, symbol: meta[m].symbol, name: meta[m].name, tokenProgram: infos[i]!.owner.toBase58() }] : []));
  quoteCache = { at: Date.now(), v };
  return v;
}
/** "NVDA", "nvdax", "Nvidia", "USDC" or a mint -> the quote asset, or null. */
export async function findQuoteAsset(q: string): Promise<QuoteAsset | null> {
  const k = q.trim().toLowerCase().replace(/^\$/, "");
  if (!k || k === "sol" || k === "wsol") return null;
  const list = await quoteAssets();
  return list.find((a) => a.mint.toLowerCase() === k) ?? list.find((a) => a.symbol.toLowerCase() === k) ?? list.find((a) => a.symbol.toLowerCase() === `${k}x`)
    ?? list.find((a) => a.name.toLowerCase() === k) ?? list.find((a) => a.name.toLowerCase().startsWith(k + " ")) ?? null;
}

/** Build, sign (wallet + fresh mint key) and send the create (+ optional dev buy). Returns mint and signature. */
export async function launchCoin(p: {
  signer: WalletSigner; name: string; symbol: string; uri: string; devBuySol: number; quote?: QuoteAsset | null;
}): Promise<{ mint: string; signature: string }> {
  // loaded on demand: the SDK pulls in Anchor, which only launches need
  const { OnlinePumpSdk, PUMP_SDK, getBuyTokenAmountFromSolAmount } = await import("@pump-fun/pump-sdk");
  const user = { publicKey: new PublicKey(p.signer.address) }; // signs through the signer, never holds the key
  const mint = Keypair.generate();
  const online = new OnlinePumpSdk(conn());
  const global = await online.fetchGlobal();
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 })];
  if (p.quote) {
    // paired launch: the curve is priced in the quote asset; no dev buy (it would be paid in that asset)
    ixs.push(await PUMP_SDK.createV2Instruction({
      mint: mint.publicKey, name: p.name, symbol: p.symbol, uri: p.uri, creator: user.publicKey, user: user.publicKey, mayhemMode: false,
      quoteMint: new PublicKey(p.quote.mint), quoteTokenProgram: new PublicKey(p.quote.tokenProgram),
    }));
  } else if (p.devBuySol > 0) {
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
  const msg = new TransactionMessage({ payerKey: user.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([mint]);
  tx.addSignature(user.publicKey, await p.signer.signMessageBytes(tx.message.serialize()));
  const signature = await conn().sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
  const res = await conn().confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`Launch failed on chain: ${JSON.stringify(res.value.err)}`);
  return { mint: mint.publicKey.toBase58(), signature };
}
