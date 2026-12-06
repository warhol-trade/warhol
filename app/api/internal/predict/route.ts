/**
 * Builds Jupiter Prediction orders from Frankfurt. Jupiter refuses buy orders from US IPs and
 * Warhol's other functions run in the US. Server-to-server only (shared key), and only the two
 * order-building calls are allowed through.
 */
export const preferredRegion = "fra1";
export const runtime = "edge"; // edge functions honour preferredRegion on every plan; Node ones ran in iad1
export const dynamic = "force-dynamic";

const ALLOWED = [/^POST \/orders$/, /^DELETE \/positions\/[1-9A-HJ-NP-Za-km-z]{32,44}$/];

function authorized(got: string | null): boolean {
  const want = process.env.INTERNAL_PROXY_KEY ?? "";
  if (!want || !got) return false;
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

export async function POST(req: Request) {
  if (!authorized(req.headers.get("x-internal-key"))) return Response.json({ error: "forbidden" }, { status: 403 });
  const { method, path, body } = (await req.json().catch(() => ({}))) as { method?: string; path?: string; body?: unknown };
  if (!method || !path || !ALLOWED.some((r) => r.test(`${method} ${path}`))) return Response.json({ error: "not allowed" }, { status: 400 });
  const r = await fetch(`https://api.jup.ag/prediction/v1${path}`, {
    method, cache: "no-store",
    headers: { "content-type": "application/json", accept: "application/json", "x-api-key": process.env.JUP_API_KEY ?? "" },
    body: JSON.stringify(body ?? {}),
  });
  const text = await r.text();
  return new Response(text, { status: r.status, headers: { "content-type": "application/json", "x-served-from": process.env.VERCEL_REGION ?? "local" } });
}
