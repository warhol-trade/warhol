import { verifyPrivyToken, privyProfile } from "@/lib/privy";
import { upsertUser, setProfile } from "@/lib/users";
import { setSession } from "@/lib/session";

/** Exchange a Privy access token (email, Google or Apple sign-in) for a Warhol session. */
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!token) return Response.json({ error: "Missing token" }, { status: 400 });
  const did = await verifyPrivyToken(token);
  if (!did) return Response.json({ error: "Sign-in could not be verified. Try again." }, { status: 401 });
  const userId = await upsertUser("privy", did);
  const p = await privyProfile(did);
  if (p.label || p.name || p.avatar) await setProfile(userId, p);
  await setSession(userId);
  return Response.json({ ok: true });
}
