import { depositNetworks, depositSearch, depositWatch } from "@warhol/core/deposit";
import { getAccount } from "@warhol/core/users";
import { requireUser } from "../session";

const headers = { "cache-control": "private, no-store" };

/**
 * The deposit screen's three questions:
 *   ?q=pepe                       → tokens matching a search
 *   ?asset=cg:pepe                → the networks Warhol receives that token on
 *   ?watch=bnb&token=0x…|native   → the balance at the user's address right now (polled for "received")
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return Response.json({ error: "Sign in again." }, { status: 401, headers });
  const p = new URL(req.url).searchParams;
  try {
    if (p.has("q")) return Response.json({ results: await depositSearch(String(p.get("q")).slice(0, 80)) }, { headers });
    if (p.has("asset")) return Response.json({ asset: await depositNetworks(String(p.get("asset")).slice(0, 120)) }, { headers });
    if (p.has("watch")) {
      const acct = await getAccount(u);
      if (!acct) return Response.json({ error: "Sign in again." }, { status: 401, headers });
      const t = p.get("token");
      return Response.json(await depositWatch(acct, String(p.get("watch")), !t || t === "native" ? null : t.slice(0, 64)), { headers });
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message.slice(0, 200) }, { status: 400, headers });
  }
  return Response.json({ error: "Ask for q, asset or watch." }, { status: 400, headers });
}
