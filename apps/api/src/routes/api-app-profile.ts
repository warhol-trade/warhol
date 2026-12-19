import { requireUser } from "../session";
import { sql } from "@warhol/core/db";
import { AVATARS } from "@warhol/core/avatar";
import { cleanName, setName } from "@warhol/core/users";

/** Pick a profile picture from Warhol's pop-art set, or set the name shown on the leaderboard. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const body = (await req.json().catch(() => ({}))) as { avatar?: string; name?: unknown };
  if ("name" in body) {
    const c = cleanName(body.name);
    if ("error" in c) return Response.json({ error: c.error }, { status: 400 });
    await setName(u, c.name);
    return Response.json({ ok: true, name: c.name });
  }
  const { avatar } = body;
  if (!avatar || !AVATARS.includes(avatar)) return Response.json({ error: "Pick one of the pictures shown." }, { status: 400 });
  await sql()`update users set avatar_url = ${avatar} where id = ${u}`;
  return Response.json({ ok: true, avatar });
}
