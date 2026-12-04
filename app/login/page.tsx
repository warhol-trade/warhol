import { redirect } from "next/navigation";
import { LoginScreen } from "@/components/LoginScreen";
import { sessionUserId } from "@/lib/session";
import { privyLogin } from "@/lib/privy";

export const metadata = { title: "Sign in" };

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
  if (await sessionUserId()) redirect(safe);
  return <LoginScreen next={safe} privy={await privyLogin()} />;
}
