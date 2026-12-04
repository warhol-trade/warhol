import { requireUser } from "@/lib/guard";
import { confirmIntent, rejectIntent } from "@/lib/intents";

export const maxDuration = 300;

/** The website fallback for hosts that show no card: the signed-in owner confirms here. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id, action } = (await req.json().catch(() => ({}))) as { id?: string; action?: "confirm" | "cancel" };
  if (!id) return Response.json({ error: "Missing intent" }, { status: 400 });
  try {
    const it = action === "cancel" ? await rejectIntent(u, id) : await confirmIntent(u, id, { signedInOnWarhol: true });
    return Response.json({ intent: it });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
