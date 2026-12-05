"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { LoginScreen, type PrivyFlags } from "../LoginScreen";

/** The pre-built sign-in page: reads ?next= and sends people who are already signed in straight on. */
export function LoginEntry({ privy }: { privy: PrivyFlags }) {
  const sp = useSearchParams();
  const raw = sp.get("next");
  const next = raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/app";
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { signedIn?: boolean }) => { if (j.signedIn) window.location.replace(next); })
      .catch(() => {});
  }, [next]);
  return <LoginScreen next={next} privy={privy} />;
}
