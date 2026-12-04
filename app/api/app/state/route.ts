import { requireUser } from "@/lib/guard";
import { appState } from "@/lib/appstate";

export const dynamic = "force-dynamic";
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await appState(u));
}
