import { requireUser } from "@/lib/guard";
import { confirmIntent, prepareWithdraw } from "@/lib/intents";

export const maxDuration = 120;

/** Send from the website: to a saved address only, through the same checks as the AI. You are signed in, so this confirms. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { asset, amount, addressId } = (await req.json().catch(() => ({}))) as { asset?: "USDC" | "SOL"; amount?: number; addressId?: string };
  if ((asset !== "USDC" && asset !== "SOL") || !amount || amount <= 0 || !addressId) return Response.json({ error: "Pick an address, a token and an amount." }, { status: 400 });
  const { intent } = await prepareWithdraw(u, { asset, amount, addressId }, "Warhol website");
  if (intent.status !== "needs_confirmation") return Response.json({ intent });
  return Response.json({ intent: await confirmIntent(u, intent.id, { signedInOnWarhol: true }) });
}
