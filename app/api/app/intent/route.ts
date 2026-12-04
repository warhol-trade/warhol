import { requireUser } from "@/lib/guard";
import { confirmIntent, preparePerpClose, rejectIntent } from "@/lib/intents";

export const maxDuration = 300;

/**
 * The website side of moves: the signed-in owner confirms or cancels what their AI prepared,
 * or closes an open Phoenix position straight from the dashboard (prepared and confirmed here,
 * since the owner is pressing the button themselves).
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id, action, symbol } = (await req.json().catch(() => ({}))) as { id?: string; action?: "confirm" | "cancel" | "close"; symbol?: string };
  try {
    if (action === "close") {
      if (!symbol) return Response.json({ error: "Missing market" }, { status: 400 });
      const { intent } = await preparePerpClose(u, { symbol }, "Warhol app");
      if (intent.status !== "needs_confirmation") return Response.json({ intent });
      return Response.json({ intent: await confirmIntent(u, intent.id, { signedInOnWarhol: true }) });
    }
    if (!id) return Response.json({ error: "Missing intent" }, { status: 400 });
    const it = action === "cancel" ? await rejectIntent(u, id) : await confirmIntent(u, id, { signedInOnWarhol: true });
    return Response.json({ intent: it });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
