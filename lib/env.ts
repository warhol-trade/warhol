import "server-only";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export const env = {
  get databaseUrl() { return req("DATABASE_URL"); },
  get walletMasterKey() { return Buffer.from(req("WALLET_MASTER_KEY"), "base64"); },
  get sessionSecret() { return new TextEncoder().encode(req("SESSION_SECRET")); },
  get publicUrl() { return (process.env.PUBLIC_URL || "http://localhost:4410").replace(/\/$/, ""); },
  get rpcUrl() { return process.env.SOLANA_RPC_URL || "https://solana-rpc.publicnode.com"; },
  get coingeckoKey() { return process.env.COINGECKO_API_KEY || ""; },
  get coingeckoPlan() { return (process.env.COINGECKO_PLAN || "demo") as "demo" | "pro"; },
};
