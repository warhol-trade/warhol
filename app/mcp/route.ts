import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { registerWarhol, SERVER_INSTRUCTIONS } from "@/lib/mcp";
import { verifyAccess, resourceUrl, SCOPE } from "@/lib/oauth";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 300;

const handler = createMcpHandler((server) => registerWarhol(server as never), {
  serverInfo: { name: "warhol", version: "0.1.0" },
  instructions: SERVER_INSTRUCTIONS,
} as never);

const authed = withMcpAuth(
  handler,
  async (_req, bearer) => {
    if (!bearer) return undefined;
    const c = await verifyAccess(bearer);
    if (!c) return undefined;
    const link = await sql()`select client_name from agent_links where user_id = ${c.userId} and client_id = ${c.clientId}`;
    return { token: bearer, clientId: c.clientId, scopes: [c.scope], extra: { userId: c.userId, agent: link[0]?.client_name ?? "AI app" } };
  },
  { required: true, requiredScopes: [SCOPE], resourceMetadataPath: "/.well-known/oauth-protected-resource", resourceUrl: resourceUrl() },
);

export { authed as GET, authed as POST, authed as DELETE };
