import { isEvmLogin, newNonce, siweMessage, siwsMessage } from "@warhol/core/siws";
import { isAddress } from "@warhol/core/solana";

/** The message to sign: Sign-In with Solana for a Solana address, Sign-In with Ethereum for a 0x address. */
export async function POST(req: Request) {
  const { address, chain } = (await req.json().catch(() => ({}))) as { address?: string; chain?: string };
  const evm = chain === "evm";
  if (!address || (evm ? !isEvmLogin(address) : !isAddress(address))) return Response.json({ error: evm ? "Not an EVM address" : "Not a Solana address" }, { status: 400 });
  const nonce = await newNonce();
  const at = new Date().toISOString();
  return Response.json({ message: evm ? siweMessage(address, nonce, at) : siwsMessage(address, nonce, at) });
}
