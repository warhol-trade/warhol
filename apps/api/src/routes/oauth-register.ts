import { registerClient } from "@warhol/core/oauth";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const c = await registerClient(body);
    return Response.json(
      { client_id: c.clientId, client_name: c.name, redirect_uris: c.redirectUris, grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"], token_endpoint_auth_method: "none", client_id_issued_at: Math.floor(Date.now() / 1000) },
      { status: 201, headers: cors },
    );
  } catch (e) {
    return Response.json({ error: "invalid_client_metadata", error_description: (e as Error).message }, { status: 400, headers: cors });
  }
}
export function OPTIONS() { return new Response(null, { headers: cors }); }
