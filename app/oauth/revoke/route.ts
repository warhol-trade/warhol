import { revoke } from "@/lib/oauth";

export async function POST(req: Request) {
  const f = new URLSearchParams(await req.text());
  const t = f.get("token");
  if (t) await revoke(t);
  return new Response(null, { status: 200, headers: { "access-control-allow-origin": "*" } });
}
