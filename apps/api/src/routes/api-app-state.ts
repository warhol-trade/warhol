import { requireUser } from "../session";
import { appState } from "@warhol/core/appstate";

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await appState(u));
}
