import { claimReferral } from "@warhol/core/points";
import { bootFor } from "./api-app-boot";
import { isEvmLogin, verifySiwe, verifySiws } from "@warhol/core/siws";
import { upsertUser } from "@warhol/core/users";
import { setSession } from "../session";
import { isAddress } from "@warhol/core/solana";

export async function POST(req: Request) {
  const { address, message, signature, chain } = (await req.json().catch(() => ({}))) as Record<string, string>;
  const evm = chain === "evm";
  if (!address || (evm ? !isEvmLogin(address) : !isAddress(address)) || !message || !signature) return Response.json({ error: "Missing fields" }, { status: 400 });
  const ok = evm ? await verifySiwe(address, message, signature) : await verifySiws(address, message, signature);
  if (!ok) return Response.json({ error: "Signature did not check out. Try again." }, { status: 401 });
  // one EVM account = one login on every EVM chain; stored lowercase so checksum case never makes a second account
  const userId = evm ? await upsertUser("evm", address.toLowerCase()) : await upsertUser("solana", address);
  await claimReferral(userId, /(?:^|;\s*)wref=([a-z0-9]{1,16})/i.exec(req.headers.get("cookie") ?? "")?.[1]);
  await setSession(userId);
  // the dashboard's data comes back with the sign-in, so /app draws at once (a slow part never blocks sign-in)
  const boot = await Promise.race([bootFor(userId).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
  return Response.json({ ok: true, boot }, { headers: { "cache-control": "private, no-store" } });
}
