import { env } from "@warhol/core/env";
import { resourceUrl, SCOPE } from "@warhol/core/oauth";

export function GET() {
  return Response.json(
    { resource: resourceUrl(), authorization_servers: [env.publicUrl], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "Warhol" },
    { headers: { "access-control-allow-origin": "*" } },
  );
}
export function OPTIONS() {
  return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
}
