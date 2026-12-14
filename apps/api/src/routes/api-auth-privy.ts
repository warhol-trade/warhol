import { claimReferral } from "@warhol/core/points";
import { bootFor } from "./api-app-boot";
import { verifyPrivyToken, privyProfile } from "@warhol/core/privy";
import { upsertUser, setProfile } from "@warhol/core/users";
import { setSession } from "../session";

/** Exchange a Privy access token (email, Google or Apple sign-in) for a Warhol session. */
export async function POST(req: Request) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  if (!token) return Response.json({ error: "Missing token" }, { status: 400 });
  const did = await verifyPrivyToken(token);
  if (!did) return Response.json({ error: "Sign-in could not be verified. Try again." }, { status: 401 });
  const userId = await upsertUser("privy", did);
  const p = await privyProfile(did);
  if (p.label || p.name || p.avatar) await setProfile(userId, p);
  await claimReferral(userId, /(?:^|;\s*)wref=([a-z0-9]{1,16})/i.exec(req.headers.get("cookie") ?? "")?.[1]);
  await setSession(userId);
  // the dashboard's data comes back with the sign-in, so /app draws at once (a slow part never blocks sign-in)
  const boot = await Promise.race([bootFor(userId).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
  return Response.json({ ok: true, boot }, { headers: { "cache-control": "private, no-store" } });
}
