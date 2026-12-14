"use client";

import { useEffect } from "react";
import { PrivyProvider, useLoginWithEmail, useLoginWithOAuth, usePrivy } from "@privy-io/react-auth";
import type { Handlers, PrivyFlags, Step } from "../LoginScreen";
import { saveBoot } from "../app/boot-cache";

/**
 * Google, X and email sign-in through Privy. Loaded after the sign-in page has drawn, so the page
 * itself never waits for this library. Hands its handlers back through onReady.
 */
type Ctl = React.MutableRefObject<{ setStep: (s: Step) => void; setErr: (m: string | null) => void } | null>;

export function PrivyBridge({ appId, flags, next, ctl, onReady }: { appId: string; flags: PrivyFlags; next: string; ctl: Ctl; onReady: (h: Handlers) => void }) {
  return (
    <PrivyProvider appId={appId} config={{ appearance: { theme: "light", accentColor: "#ffc800" }, embeddedWallets: { ethereum: { createOnLogin: "off" }, solana: { createOnLogin: "off" } } }}>
      <Bridge flags={flags} next={next} ctl={ctl} onReady={onReady} />
    </PrivyProvider>
  );
}

function Bridge({ flags, next, ctl, onReady }: { flags: PrivyFlags; next: string; ctl: Ctl; onReady: (h: Handlers) => void }) {
  const { getAccessToken, ready, authenticated, logout } = usePrivy();
  // Signing out of Warhol leaves Privy's own session in this browser. Privy then reports that old session as a
  // finished sign-in the moment it loads, which signed people straight back in. Only a tap on this page counts,
  // and a leftover Privy session is cleared once Privy is ready.
  useEffect(() => { if (ready && authenticated) void logout(); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = async () => {
    try {
      ctl.current?.setStep("setup");
      const token = await getAccessToken();
      if (!token) throw new Error("Sign-in did not finish. Try again.");
      const r = await fetch("/api/auth/privy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Sign-in failed.");
      saveBoot(b.boot);
      window.location.assign(next);
    } catch (e) {
      ctl.current?.setErr((e as Error).message);
      ctl.current?.setStep("home");
    }
  };
  const fail = (e: unknown) => {
    const m = String((e as Error)?.message ?? e);
    ctl.current?.setErr(/cancel|closed|denied/i.test(m) ? "Sign-in cancelled. Nothing happened." : m);
    ctl.current?.setStep("home");
  };
  const done = (p?: { wasAlreadyAuthenticated?: boolean }) => { if (!p?.wasAlreadyAuthenticated) void finish(); };
  const oauth = useLoginWithOAuth({ onComplete: done, onError: fail });
  const mail = useLoginWithEmail({ onComplete: done, onError: fail });
  useEffect(() => {
    onReady({
      google: flags.google ? () => oauth.initOAuth({ provider: "google" }) : undefined,
      twitter: flags.twitter ? () => oauth.initOAuth({ provider: "twitter" }) : undefined,
      sendCode: flags.email ? (email) => mail.sendCode({ email }) : undefined,
      verify: flags.email ? (code) => mail.loginWithCode({ code }) : undefined,
    });
    // the handlers only need to be handed over once Privy is mounted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
