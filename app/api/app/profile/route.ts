import { requireUser } from "@/lib/guard";
import { sql } from "@/lib/db";
import { AVATARS } from "@/lib/avatar";

/** Pick a profile picture from Warhol's pop-art set. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { avatar } = (await req.json().catch(() => ({}))) as { avatar?: string };
  if (!avatar || !AVATARS.includes(avatar)) return Response.json({ error: "Pick one of the pictures shown." }, { status: 400 });
  await sql()`update users set avatar_url = ${avatar} where id = ${u}`;
  return Response.json({ ok: true, avatar });
}
