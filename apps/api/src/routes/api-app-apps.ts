import { requireUser } from "../session";
import { APP_KEYS, setApp, type AppKey } from "@warhol/core/users";

export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { key, on } = (await req.json().catch(() => ({}))) as { key?: string; on?: boolean };
  if (!key || !APP_KEYS.includes(key as AppKey) || typeof on !== "boolean") return Response.json({ error: "Unknown app" }, { status: 400 });
  await setApp(u, key as AppKey, on);
  return Response.json({ ok: true });
}
