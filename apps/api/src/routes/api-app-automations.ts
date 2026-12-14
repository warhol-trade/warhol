import { requireUser } from "../session";
import { stopAutomation } from "@warhol/core/automations";

/** Stop button on the website's Automations list. Stopping only ever stops spending. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  try {
    const r = await stopAutomation(u, String(id ?? ""));
    return Response.json({ ok: true, label: r.label });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
