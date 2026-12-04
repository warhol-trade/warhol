import { verifyPrivyToken, privyUserLabel } from "@/lib/privy";
import { upsertUser, setLabel } from "@/lib/users";
import { setSession } from "@/lib/session";

/** Exchange a Privy access token (email, Google or Apple sign-in) for a Warhol session. */
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!token) return Response.json({ error: "Missing token" }, { status: 400 });
  const did = await verifyPrivyToken(token);
  if (!did) return Response.json({ error: "Sign-in could not be verified. Try again." }, { status: 401 });
  const userId = await upsertUser("privy", did);
  const label = await privyUserLabel(did);
  if (label) await setLabel(userId, label);
  await setSession(userId);
  return Response.json({ ok: true });
}
