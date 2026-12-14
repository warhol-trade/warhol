import { requireUser } from "../session";
import { revokeClientForUser } from "@warhol/core/oauth";

export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const cid = new URL(req.url).searchParams.get("client_id") ?? "";
  await revokeClientForUser(u, cid);
  return Response.json({ ok: true });
}
