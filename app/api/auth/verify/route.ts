import { verifySiws } from "@/lib/siws";
import { upsertUser } from "@/lib/users";
import { setSession } from "@/lib/session";
import { isAddress } from "@/lib/solana";

export async function POST(req: Request) {
  const { address, message, signature } = (await req.json().catch(() => ({}))) as Record<string, string>;
  if (!address || !isAddress(address) || !message || !signature) return Response.json({ error: "Missing fields" }, { status: 400 });
  if (!(await verifySiws(address, message, signature))) return Response.json({ error: "Signature did not check out. Try again." }, { status: 401 });
  const userId = await upsertUser("solana", address);
  await setSession(userId);
  return Response.json({ ok: true });
}
