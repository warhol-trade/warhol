import type { NextConfig } from "next";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "../..");

const config: NextConfig = {
  allowedDevOrigins: ["84.32.176.16", "localhost"],
  images: { remotePatterns: [{ hostname: "phoenixcdn.trade" }, { hostname: "coin-images.coingecko.com" }] },
  // monorepo: the shared backend code lives in packages/core (TypeScript source, compiled by Next)
  transpilePackages: ["@warhol/core"],
  turbopack: { root },
  outputFileTracingRoot: root,
  serverExternalPackages: ["@ellipsis-labs/rise", "@kamino-finance/klend-sdk", "@kamino-finance/kliquidity-sdk", "@kamino-finance/farms-sdk", "@kamino-finance/scope-sdk"],
};
export default config;
