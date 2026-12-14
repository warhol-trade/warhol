import { sql } from "@warhol/core/db";
import { id } from "@warhol/core/crypto";
import { backend } from "@warhol/core/signer";
import { requireUser, sessionAge } from "../session";

const headers = { "cache-control": "no-store, max-age=0", pragma: "no-cache" };
/** Export needs a sign-in from the last 10 minutes, so a stolen or long-lived session cannot take the keys. */
export const FRESH_SIGN_IN_SEC = 10 * 60;
const PER_DAY = 3;

/**
 * Show the user their own private key (Solana or EVM). Checks: signed in within 10 minutes, at most 6 exports a
 * day, then a one-time grant that only the signer can spend. Every export is a row in key_exports.
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return Response.json({ error: "Sign in again." }, { status: 401, headers });
  const { which, understood } = (await req.json().catch(() => ({}))) as { which?: string; understood?: boolean };
  if (which !== "solana" && which !== "evm") return Response.json({ error: "Pick the Solana key or the EVM key." }, { status: 400, headers });
  if (understood !== true) return Response.json({ error: "Tick the box first." }, { status: 400, headers });
  const age = await sessionAge();
  if (age == null || age > FRESH_SIGN_IN_SEC) return Response.json({ error: "For your safety, sign in again to show a private key.", reauth: true }, { status: 403, headers });
  const [{ n }] = await sql()`select count(*)::int as n from key_exports where user_id = ${u} and created_at > now() - interval '1 day'`;
  if (n >= PER_DAY) return Response.json({ error: "That is the limit of key exports for today. Try again tomorrow." }, { status: 429, headers });
  const grant = id("kex");
  await sql()`insert into key_exports (id, user_id, which) values (${grant}, ${u}, ${which})`;
  try {
    const key = await backend().exportKey(u, grant, which);
    return Response.json({ key, which }, { headers });
  } catch (e) {
    return Response.json({ error: (e as Error).message.replace(/^Signer: /, "") }, { status: 500, headers });
  }
}

/** Whether the session is fresh enough to export now (the page asks before showing the button). */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return Response.json({ error: "Sign in again." }, { status: 401, headers });
  const age = await sessionAge();
  return Response.json({ fresh: age != null && age <= FRESH_SIGN_IN_SEC }, { headers });
}
