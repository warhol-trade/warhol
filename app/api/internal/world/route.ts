/**
 * Builds World prediction-market orders from Frankfurt:
 * prediction venues limit some regions and Warhol's other functions run in the US.
 * Server-to-server only (shared key); only GET /order on World's Order API goes through.
 */
export const preferredRegion = "fra1";
export const runtime = "edge"; // edge functions honour preferredRegion on every plan
export const dynamic = "force-dynamic";

function authorized(got: string | null): boolean {
  const want = process.env.INTERNAL_PROXY_KEY ?? "";
  if (!want || !got || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

const ALLOWED = new Set(["inputMint", "outputMint", "amount", "userPublicKey", "slippageBps", "dynamicComputeUnitLimit", "transactionVersion"]);

export async function POST(req: Request) {
  if (!authorized(req.headers.get("x-internal-key"))) return Response.json({ error: "forbidden" }, { status: 403 });
  const { op, qs } = (await req.json().catch(() => ({}))) as { op?: string; qs?: string };
  if (op !== "order" || typeof qs !== "string") return Response.json({ error: "not allowed" }, { status: 400 });
  const params = new URLSearchParams(qs);
  for (const k of params.keys()) if (!ALLOWED.has(k)) return Response.json({ error: `param ${k} not allowed` }, { status: 400 });
  const r = await fetch(`https://quote-api.world.xyz/order?${params.toString()}`, {
    cache: "no-store", headers: { accept: "application/json", "x-api-key": process.env.WORLD_API_KEY ?? "" },
  });
  const text = await r.text();
  return new Response(text, { status: r.status, headers: { "content-type": "application/json", "x-served-from": process.env.VERCEL_REGION ?? "local" } });
}
