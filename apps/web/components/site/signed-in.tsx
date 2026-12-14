"use client";

import { useEffect, useState } from "react";

/** Readable marker set next to the (httpOnly) session, so cached public pages can show "Open your wallet" in the browser. */
export const SIGNED_IN_COOKIE = "warhol_in";

export function useSignedIn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(document.cookie.split("; ").some((c) => c.startsWith(`${SIGNED_IN_COOKIE}=`)));
  }, []);
  return on;
}

/** A link to the wallet: /app when signed in, else /login; `signedInLabel` replaces the label for signed-in visitors. */
export function WalletLink({ className, label, signedInLabel, children }: { className?: string; label: React.ReactNode; signedInLabel?: React.ReactNode; children?: React.ReactNode }) {
  const signedIn = useSignedIn();
  return (
    // a plain link: a full load gets the page from the Cloudflare edge copy instead of the server
    <a href={signedIn ? "/app" : "/login"} className={className}>
      {signedIn && signedInLabel !== undefined ? signedInLabel : label}
      {children}
    </a>
  );
}
