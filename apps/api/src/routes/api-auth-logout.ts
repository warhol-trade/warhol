import { clearSession } from "../session";

export async function POST() {
  await clearSession();
  return Response.json({ ok: true });
}
