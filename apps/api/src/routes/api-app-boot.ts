import QRCode from "qrcode";
import { appState } from "@warhol/core/appstate";
import { env } from "@warhol/core/env";
import { privyFiat, privyLogin } from "@warhol/core/privy";
import { evmDepositAddress } from "@warhol/core/relay";
import { depositInfo } from "@warhol/core/deposit";
import { ensureEvmAddress, getAccount } from "@warhol/core/users";
import { ensureSessionMarker, requireUser } from "../session";

const qr = (address: string) => QRCode.toString(address, { type: "svg", margin: 0, errorCorrectionLevel: "H", color: { dark: "#1e1e1e", light: "#ffffff" } });

/**
 * The user's own addresses (Solana, and one EVM address for every EVM chain), the chain list and the asset list.
 * toSolana: a Relay address that delivers anything sent on an EVM chain as USDC on Solana, offered next to "arrives as
 * sent" until one-balance routing (phase 2) can spend EVM money on Solana trades by itself.
 */
async function deposits(account: NonNullable<Awaited<ReturnType<typeof getAccount>>>) {
  const [info, relay] = await Promise.all([depositInfo(account), evmDepositAddress(account.userId, account.wallet).catch(() => null)]);
  return { ...info, toSolana: relay && { address: relay.address, qr: await qr(relay.address) } };
}

/** Everything the dashboard needs to draw, for one user (also returned by sign-in, so /app opens drawn). */
export async function bootFor(userId: string) {
  const account = await getAccount(userId);
  if (!account) return null;
  // users from before the EVM rails get their EVM address on their first visit
  account.evmAddress = await ensureEvmAddress(userId, account.evmAddress);
  const [state, deposit, login, fiat] = await Promise.all([
    appState(userId, account), deposits(account), privyLogin(), privyFiat(),
  ]);
  return { userId, state, deposit, privy: { ...login, fiat }, connectorUrl: env.publicUrl + "/mcp" };
}

export async function GET() {
  const userId = await requireUser();
  const headers = { "cache-control": "private, no-store" };
  if (userId instanceof Response) return Response.json({ error: "Sign in again." }, { status: 401, headers });
  ensureSessionMarker();
  const boot = await bootFor(userId);
  if (!boot) return Response.json({ error: "Sign in again." }, { status: 401, headers });
  return Response.json(boot, { headers });
}
