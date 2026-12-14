import { revoke } from "@warhol/core/oauth";

export async function POST(req: Request) {
  const f = new URLSearchParams(await req.text());
  const t = f.get("token");
  if (t) await revoke(t);
  return new Response(null, { status: 200, headers: { "access-control-allow-origin": "*" } });
}
