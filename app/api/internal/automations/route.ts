import { runDue } from "@/lib/automations";

/**
 * Scheduler tick for automations. Called every 5 minutes by a timer (POST, x-internal-key) and once a day
 * by Vercel cron as a fallback (GET, Bearer CRON_SECRET). Nobody else can trigger rounds.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function ok(req: Request) {
  const key = req.headers.get("x-internal-key") ?? "";
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  return same(key, process.env.INTERNAL_PROXY_KEY ?? "") || same(bearer, process.env.CRON_SECRET ?? "");
}

async function tick(req: Request) {
  if (!ok(req)) return new Response("Not found", { status: 404 });
  const ran = await runDue(4);
  return Response.json({ at: new Date().toISOString(), ran: ran.map((r) => ({ id: r.id, status: r.result.status, reason: r.result.reason })) });
}

export const GET = tick;
export const POST = tick;
