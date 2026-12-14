import { requireUser } from "../session";
import { confirmIntent, prepareWithdraw } from "@warhol/core/intents";


/** Send from the website: to a saved address only, through the same checks as the AI. You are signed in, so this confirms. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { asset, amount, addressId, chain, mint } = (await req.json().catch(() => ({}))) as { asset?: string; amount?: number; addressId?: string; chain?: string; mint?: string };
  if (!asset || asset.length > 64 || !amount || amount <= 0 || !addressId) return Response.json({ error: "Pick an address, a coin and an amount." }, { status: 400 });
  const { intent } = await prepareWithdraw(u, { asset, amount, addressId, ...(chain && chain !== "solana" ? { chain } : {}), ...(mint ? { mint } : {}) }, "Warhol website");
  if (intent.status !== "needs_confirmation") return Response.json({ intent });
  return Response.json({ intent: await confirmIntent(u, intent.id, { signedInOnWarhol: true }) });
}
