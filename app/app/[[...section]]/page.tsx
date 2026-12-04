import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { sessionUserId } from "@/lib/session";
import { appState } from "@/lib/appstate";
import { env } from "@/lib/env";
import { evmDepositAddress, RELAY_OPTIONS } from "@/lib/relay";
import { getAccount } from "@/lib/users";
import { AppShell } from "@/components/app/AppShell";
import { SECTIONS, type Section } from "@/lib/sections";
import { privyFiat, privyLogin } from "@/lib/privy";

export const metadata = { title: "Wallet" };
export const dynamic = "force-dynamic";

const qr = (v: string) => QRCode.toString(v, { type: "svg", margin: 0, errorCorrectionLevel: "H", color: { dark: "#1e1e1e", light: "#ffffff" } });

export default async function AppPage({ params, searchParams }: { params: Promise<{ section?: string[] }>; searchParams: Promise<{ intent?: string }> }) {
  const userId = await sessionUserId();
  if (!userId) redirect("/login");
  const { section } = await params;
  const name = (section?.[0] ?? "home") as Section;
  if (!SECTIONS.includes(name) || (section?.length ?? 0) > 1) notFound();
  const [state, acct] = await Promise.all([appState(userId), getAccount(userId)]);
  if (!state || !acct) redirect("/login");
  const evm = await evmDepositAddress(userId, acct.wallet).catch(() => null);
  const [solQr, evmQr] = await Promise.all([qr(`solana:${state.wallet}`), evm ? qr(evm.address) : Promise.resolve(null)]);
  const { intent } = await searchParams;
  const [pl, fiat] = await Promise.all([privyLogin(), privyFiat()]);
  return (
    <AppShell
      section={name}
      initial={state}
      connectorUrl={`${env.publicUrl}/mcp`}
      deposit={{ solana: { address: state.wallet, qr: solQr }, evm: evm && evmQr ? { address: evm.address, qr: evmQr, chains: evm.chains, options: RELAY_OPTIONS } : null }}
      focusIntent={intent ?? null}
      privy={{ ...pl, fiat }}
    />
  );
}
