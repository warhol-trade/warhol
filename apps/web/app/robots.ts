import type { MetadataRoute } from "next";

/** Let every crawler in, including the link-preview bots (X, LinkedIn, Slack, Discord). */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/oauth/"] }], host: "https://warhol.trade" };
}
