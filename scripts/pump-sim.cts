const { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram } = require("@solana/web3.js");
const BN = require("bn.js");
const { OnlinePumpSdk, PUMP_SDK, getBuyTokenAmountFromSolAmount } = require("@pump-fun/pump-sdk");
const conn = new Connection(process.env.SOLANA_RPC_URL!, "confirmed");
const { VersionedTransaction, TransactionMessage } = require("@solana/web3.js");
const user = { publicKey: new PublicKey("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM") }, mint = Keypair.generate();
(async () => {
const online = new OnlinePumpSdk(conn);
const global = await online.fetchGlobal();
const feeConfig = await online.fetchFeeConfig().catch(() => null);
const solAmount = new BN(0.01 * 1e9);
const amount = getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: solAmount, quoteMint: new PublicKey("So11111111111111111111111111111111111111112") });
const ixs = await PUMP_SDK.createV2AndBuyInstructions({ global, mint: mint.publicKey, name: "Warhol Test", symbol: "WTEST", uri: "https://warhol.trade/api/token-meta/x", creator: user.publicKey, user: user.publicKey, amount, solAmount, mayhemMode: false });
console.log("ixs", ixs.length, "tokens for 0.01 SOL", amount.toString());
const { blockhash } = await conn.getLatestBlockhash();
const msg = new TransactionMessage({ payerKey: user.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ...ixs] }).compileToV0Message();
const vtx = new VersionedTransaction(msg); vtx.sign([mint]);
const sim = await conn.simulateTransaction(vtx, { sigVerify: false, replaceRecentBlockhash: true });
console.log("sim err", JSON.stringify(sim.value.err), (sim.value.logs ?? []).slice(-4).join(" | ").slice(0, 400));

})();
