import type { NextConfig } from "next";

const config: NextConfig = {
  allowedDevOrigins: ["84.32.176.16", "localhost"],
  images: { remotePatterns: [{ hostname: "phoenixcdn.trade" }, { hostname: "coin-images.coingecko.com" }] },
  // fonts for SVG coin logos (lib/images.ts), wherever prepare_launch / set_launch_image run
  outputFileTracingIncludes: { "/mcp": ["./fonts/**"], "/api/**": ["./fonts/**"] },
  serverExternalPackages: ["@ellipsis-labs/rise", "@kamino-finance/klend-sdk", "@kamino-finance/kliquidity-sdk", "@kamino-finance/farms-sdk", "@kamino-finance/scope-sdk"],
  async rewrites() {
    return [
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/.well-known/oauth-protected-resource" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/.well-known/oauth-authorization-server" },
      { source: "/mcp/.well-known/:path*", destination: "/.well-known/oauth-protected-resource" },
      { source: "/.well-known/openid-configuration", destination: "/.well-known/oauth-authorization-server" },
    ];
  },
};
export default config;
