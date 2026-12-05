"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { PrivyProvider, useLoginWithEmail, useLoginWithOAuth, usePrivy } from "@privy-io/react-auth";

/**
 * Sign in, as Ryan's demo designed it: the form on the left (Google, X, email, or a wallet),
 * the pop-art banana film on the right. Privy handles Google, X and the email code;
 * a Solana wallet signs a free message. Either way the Warhol wallet exists the moment you're in.
 */
export type PrivyFlags = { enabled: boolean; appId: string; email: boolean; google: boolean; apple: boolean; twitter: boolean };

type ConnectFeature = { connect: () => Promise<{ accounts: readonly WalletAccount[] }> };
type SignFeature = { signMessage: (...i: { account: WalletAccount; message: Uint8Array }[]) => Promise<{ signature: Uint8Array }[]> };

const solanaWallets = (all: readonly Wallet[]) =>
  all.filter((w) => w.chains.some((c) => c.startsWith("solana:")) && "standard:connect" in w.features && "solana:signMessage" in w.features);

type Step = "home" | "email" | "code" | "wallets" | "sign" | "wait" | "setup";
type Handlers = { google?: () => Promise<void>; twitter?: () => Promise<void>; sendCode?: (e: string) => Promise<void>; verify?: (c: string) => Promise<void> };

export function LoginScreen({ next = "/app", title, privy }: { next?: string; title?: string; privy?: PrivyFlags }) {
  if (privy?.enabled && privy.appId) {
    return (
      <PrivyProvider appId={privy.appId} config={{ appearance: { theme: "light", accentColor: "#ffc800" }, embeddedWallets: { ethereum: { createOnLogin: "off" }, solana: { createOnLogin: "off" } } }}>
        <WithPrivy next={next} title={title} flags={privy} />
      </PrivyProvider>
    );
  }
  return <Login next={next} title={title} handlers={{}} />;
}

function WithPrivy({ next, title, flags }: { next: string; title?: string; flags: PrivyFlags }) {
  const { getAccessToken } = usePrivy();
  const ctl = useRef<{ setStep: (s: Step) => void; setErr: (m: string | null) => void } | null>(null);
  const finish = async () => {
    try {
      ctl.current?.setStep("setup");
      const token = await getAccessToken();
      if (!token) throw new Error("Sign-in did not finish. Try again.");
      const r = await fetch("/api/auth/privy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Sign-in failed.");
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
  const oauth = useLoginWithOAuth({ onComplete: finish, onError: fail });
  const mail = useLoginWithEmail({ onComplete: finish, onError: fail });
  const handlers: Handlers = {
    google: flags.google ? () => oauth.initOAuth({ provider: "google" }) : undefined,
    twitter: flags.twitter ? () => oauth.initOAuth({ provider: "twitter" }) : undefined,
    sendCode: flags.email ? (email) => mail.sendCode({ email }) : undefined,
    verify: flags.email ? (code) => mail.loginWithCode({ code }) : undefined,
  };
  return <Login next={next} title={title} handlers={handlers} ctl={ctl} />;
}

function Login({ next, title, handlers, ctl }: { next: string; title?: string; handlers: Handlers; ctl?: React.MutableRefObject<{ setStep: (s: Step) => void; setErr: (m: string | null) => void } | null> }) {
  const [step, setStep] = useState<Step>("home");
  const [err, setErr] = useState<string | null>(null);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [picked, setPicked] = useState<{ w: Wallet; account: WalletAccount; message: string } | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [waitLabel, setWaitLabel] = useState("");
  const [paused, setPaused] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ctl) ctl.current = { setStep, setErr };
  }, [ctl]);

  useEffect(() => {
    const api = getWallets();
    const sync = () => setWallets(solanaWallets(api.get()));
    sync();
    const a = api.on("register", sync), b = api.on("unregister", sync);
    return () => { a(); b(); };
  }, []);

  const deepLinks = useMemo(() => {
    if (typeof window === "undefined") return null;
    const here = encodeURIComponent(window.location.href), origin = encodeURIComponent(window.location.origin);
    return { phantom: `https://phantom.app/ul/browse/${here}?ref=${origin}`, solflare: `https://solflare.com/ul/v1/browse/${here}?ref=${origin}` };
  }, []);

  const oops = (e: unknown, back: Step = "home") => {
    const m = String((e as Error)?.message ?? e);
    setErr(/reject|denied|cancel/i.test(m) ? "You cancelled. Nothing happened." : m);
    setStep(back);
  };

  async function oauth(kind: "google" | "twitter") {
    const fn = handlers[kind];
    if (!fn) return;
    setErr(null);
    setWaitLabel(kind === "google" ? "Signing in with Google" : "Signing in with X");
    setStep("wait");
    try { await fn(); } catch (e) { oops(e); }
  }

  async function pickWallet(w: Wallet) {
    setErr(null);
    setWaitLabel(`Opening ${w.name}`);
    setStep("wait");
    try {
      const { accounts } = await (w.features["standard:connect"] as unknown as ConnectFeature).connect();
      const account = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0];
      if (!account) throw new Error("The wallet shared no account.");
      const n = await fetch("/api/auth/nonce", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: account.address }) });
      const { message, error } = await n.json();
      if (!n.ok) throw new Error(error ?? "Could not start sign-in.");
      setPicked({ w, account, message });
      setStep("sign");
    } catch (e) { oops(e, "wallets"); }
  }

  async function signMessage() {
    if (!picked) return;
    setErr(null);
    try {
      const [out] = await (picked.w.features["solana:signMessage"] as unknown as SignFeature).signMessage({ account: picked.account, message: new TextEncoder().encode(picked.message) });
      setStep("setup");
      const signature = btoa(String.fromCharCode(...out.signature));
      const v = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: picked.account.address, message: picked.message, signature }) });
      const body = await v.json();
      if (!v.ok) throw new Error(body.error ?? "Sign-in failed.");
      window.location.assign(next);
    } catch (e) { oops(e, "sign"); }
  }

  const back = <button className="lg-back" onClick={() => { setErr(null); setStep("home"); }}>← Back</button>;

  let body: React.ReactNode;
  if (step === "home") {
    body = (
      <>
        <img src="/brand/mark-light.svg" alt="" className="lg-logo" />
        <h1 className="lg-h">{title ?? "Sign in to Warhol"}</h1>
        <p className="lg-mute">Your wallet is created the moment you sign in.</p>
        <div className="lg-stack">
          {handlers.google && <Btn primary icon={<GoogleIcon />} onClick={() => oauth("google")}>Continue with Google</Btn>}
          {handlers.twitter && <Btn primary={!handlers.google} icon={<XIcon />} onClick={() => oauth("twitter")}>Continue with X</Btn>}
          {handlers.sendCode && <Btn icon={<MailIcon />} onClick={() => { setErr(null); setStep("email"); }}>Continue with email</Btn>}
          {(handlers.google || handlers.twitter || handlers.sendCode) && <div className="lg-or">or</div>}
          <button className="lg-btn lg-sf" onClick={() => { setErr(null); const sf = wallets.find((w) => /solflare/i.test(w.name)); if (sf) void pickWallet(sf); else if (/android|iphone|ipad/i.test(navigator.userAgent) && deepLinks) window.location.href = deepLinks.solflare; else window.open("https://solflare.com/download", "_blank", "noopener"); }}>
            <i className="lg-ic"><img src="/wallets/solflare.png" alt="" className="h-5 w-5 rounded-[5px]" /></i>
            <span>Solflare</span>
            <em className="lg-pref">Preferred</em>
          </button>
          <button className={`lg-btn lg-ow ${!handlers.google && !handlers.twitter && !handlers.sendCode ? "lg-pri" : ""}`} onClick={() => { setErr(null); setStep("wallets"); }}>
            <span className="lg-wstack" aria-hidden>
              {["phantom.svg", "backpack.png", "okx.svg", "bitget.png", "coinbase.svg"].map((f) => <i key={f}><img src={`/wallets/${f}`} alt="" /></i>)}
            </span>
            <span>Other wallets</span>
          </button>
        </div>
      </>
    );
  } else if (step === "email" || step === "code") {
    body = (
      <>
        {back}
        <div className="lg-big"><MailIcon size={28} /></div>
        <h1 className="lg-h">{step === "email" ? "Sign in with email" : "Check your email"}</h1>
        <p className="lg-mute">{step === "email" ? "We will send a 6-digit code." : `Enter the code we sent to ${email}.`}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            try {
              if (step === "email") { await handlers.sendCode!(email.trim()); setStep("code"); }
              else { setWaitLabel("Checking the code"); setStep("wait"); await handlers.verify!(code.trim()); }
            } catch (x) { oops(x, step); }
          }}
        >
          {step === "email" ? (
            <input id="lg-email" className="lg-inp" type="email" required autoFocus placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          ) : (
            <input id="lg-code" className="lg-inp lg-code" inputMode="numeric" required autoFocus placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          )}
          <button type="submit" className="lg-btn lg-pri lg-center">{step === "email" ? "Send code" : "Sign in"}</button>
        </form>
      </>
    );
  } else if (step === "wallets") {
    body = (
      <>
        {back}
        <div className="lg-big"><img src="/3d/wallet.png" alt="" className="h-9 w-9" /></div>
        <h1 className="lg-h">Connect a wallet</h1>
        <p className="lg-mute">{wallets.length ? "Pick a Solana wallet." : "No Solana wallet in this browser."}</p>
        <div className="lg-stack">
          {[...wallets].sort((a, b) => Number(/solflare/i.test(b.name)) - Number(/solflare/i.test(a.name))).map((w) => (
            <Btn key={w.name} icon={<img src={w.icon} alt="" className="h-5 w-5 rounded-[5px]" />} onClick={() => pickWallet(w)}>{w.name}{/solflare/i.test(w.name) && <em className="lg-pref">Preferred</em>}</Btn>
          ))}
          {wallets.length > 0 && !wallets.some((w) => /solflare/i.test(w.name)) && deepLinks && (
            <a className="lg-btn" href="https://solflare.com/download" target="_blank" rel="noreferrer"><img src="/wallets/solflare.png" alt="" className="h-5 w-5 rounded-[5px]" /><span>Get Solflare</span></a>
          )}
          {!wallets.length && deepLinks && (
            <>
              <p className="lg-mute" style={{ marginTop: 4 }}>On a phone, open this page in your wallet app. On a computer, install Phantom or Solflare and reload.</p>
              <a className="lg-btn" href={deepLinks.solflare}><img src="/wallets/solflare.png" alt="" className="h-5 w-5 rounded-[5px]" /><span>Open in Solflare</span></a>
              <a className="lg-btn" href={deepLinks.phantom}><span>Open in Phantom</span></a>
            </>
          )}
        </div>
      </>
    );
  } else if (step === "sign" && picked) {
    body = (
      <>
        <button className="lg-back" onClick={() => setStep("wallets")}>← Back</button>
        <div className="lg-big"><WalletIcon size={28} /></div>
        <h1 className="lg-h">Sign to prove it is yours</h1>
        <p className="lg-mute">{picked.w.name} asks you to sign a message. It costs nothing.</p>
        <div className="lg-msg">{picked.message.split("\n").filter(Boolean).slice(0, 4).map((l, i) => <div key={i}>{l}</div>)}</div>
        <button className="lg-btn lg-pri lg-center" onClick={signMessage}>Sign message</button>
      </>
    );
  } else if (step === "wait") {
    body = (
      <>
        <div className="lg-big"><span className="lg-spin" /></div>
        <h1 className="lg-h">{waitLabel}</h1>
        <p className="lg-mute">One moment.</p>
      </>
    );
  } else {
    body = (
      <>
        <div className="lg-big"><img src="/brand/mark-light.svg" alt="" className="h-9 w-9" /></div>
        <h1 className="lg-h">Setting up your wallet</h1>
        <div className="lg-ticks">
          <div className="ok"><Tick />Signed in</div>
          <div><span className="lg-spin sm" />Solana wallet ready</div>
          <div><span className="lg-spin sm" />Limits set to $200 a trade</div>
        </div>
      </>
    );
  }

  return (
    <div className="lg-root">
      <div className="lg-left">
        <div className="lg-col">
          {body}
          {err && <p role="alert" className="lg-err">{err}</p>}
          {step === "home" && (
            <p className="lg-fine">
              By continuing you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy</Link>.
            </p>
          )}
        </div>
      </div>
      <div className="lg-art">
        <video ref={video} src="/login-art.mp4" poster="/login-art.jpg" muted loop playsInline autoPlay />
        <button
          className="lg-vp"
          aria-label={paused ? "Play" : "Pause"}
          onClick={() => {
            const v = video.current;
            if (!v) return;
            if (v.paused) { v.play(); setPaused(false); } else { v.pause(); setPaused(true); }
          }}
        >
          {paused ? <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg> : <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3v14H7zM14 5h3v14h-3z" /></svg>}
        </button>
      </div>
    </div>
  );
}

function Btn({ children, icon, onClick, primary = false }: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <button className={`lg-btn ${primary ? "lg-pri" : ""}`} onClick={onClick}>
      <i className="lg-ic">{icon}</i>
      <span>{children}</span>
    </button>
  );
}

const Tick = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>;
const GoogleIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 01-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0012 23z" /><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 010-4.2V7.1H2.1a11 11 0 000 9.8l3.7-2.8z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0012 1 11 11 0 002.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z" /></svg>
);
const XIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M18.9 2H22l-6.8 7.8L23 22h-6.2l-4.9-6.4L6.3 22H3.2l7.3-8.3L1 2h6.3l4.4 5.9zm-1.1 18.2h1.7L6.3 3.7H4.5z" /></svg>
);
const MailIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
);
const WalletIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M16 14.5h2" /></svg>
);
