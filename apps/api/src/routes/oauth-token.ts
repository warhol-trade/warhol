import { exchangeCode, refresh, OAuthError } from "@warhol/core/oauth";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS", "cache-control": "no-store" };
export async function POST(req: Request) {
  const ct = req.headers.get("content-type") ?? "";
  const f = ct.includes("json") ? new URLSearchParams(Object.entries(await req.json()).map(([k, v]) => [k, String(v)])) : new URLSearchParams(await req.text());
  try {
    const grant = f.get("grant_type");
    const out = grant === "authorization_code" ? await exchangeCode(f) : grant === "refresh_token" ? await refresh(f) : null;
    if (!out) return Response.json({ error: "unsupported_grant_type" }, { status: 400, headers: cors });
    return Response.json(out, { headers: cors });
  } catch (e) {
    const code = e instanceof OAuthError ? e.code : "server_error";
    return Response.json({ error: code, error_description: (e as Error).message }, { status: code === "server_error" ? 500 : 400, headers: cors });
  }
}
export function OPTIONS() { return new Response(null, { headers: cors }); }
