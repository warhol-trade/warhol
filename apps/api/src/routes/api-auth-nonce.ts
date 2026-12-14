import { newNonce, siwsMessage } from "@warhol/core/siws";
import { isAddress } from "@warhol/core/solana";

export async function POST(req: Request) {
  const { address } = (await req.json().catch(() => ({}))) as { address?: string };
  if (!address || !isAddress(address)) return Response.json({ error: "Not a Solana address" }, { status: 400 });
  const nonce = await newNonce();
  return Response.json({ message: siwsMessage(address, nonce, new Date().toISOString()) });
}
