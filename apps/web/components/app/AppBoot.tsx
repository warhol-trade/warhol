"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ComponentProps } from "react";
import type { Section } from "@warhol/core/sections";
import { BOOT_KEY, clearBoot, sessionMarker } from "./boot-cache";

const AppShell = dynamic(() => import("./AppShell").then((m) => m.AppShell), { loading: Skeleton });
type Props = ComponentProps<typeof AppShell>;
type Boot = Pick<Props, "privy" | "deposit" | "connectorUrl"> & { userId: string; state: Props["initial"] };

// The last boot stays in memory while the tab is open: moving between dashboard sections (each its own page)
// shows the next one at once instead of "Loading your dashboard…", and refreshes in the background.
let memory: { marker: string; boot: Boot } | null = null;

function Skeleton() {
  return <main aria-busy="true" style={{ padding: "8vh 8vw" }}><h1>Wallet</h1><p role="status">Loading your dashboard…</p></main>;
}

export function AppBoot({ section }: { section: Section }) {
  const [boot, setBootState] = useState<Boot | null>(() => (memory && typeof document !== "undefined" && memory.marker === sessionMarker() ? memory.boot : null));
  const setBoot = (b: Boot | null) => { const m = typeof document !== "undefined" ? sessionMarker() : undefined; memory = b && m ? { marker: m, boot: b } : null; setBootState(b); };
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const marker = sessionMarker();
    const login = () => { clearBoot(); location.replace("/login"); };
    if (!marker) { login(); return; }
    const controller = new AbortController();
    let cached: Boot | null = memory && memory.marker === marker ? memory.boot : null;
    try {
      const item = JSON.parse(localStorage.getItem(BOOT_KEY) || "null");
      if (cached) { /* already on screen from memory */ }
      else if (marker !== "1" && item?.marker === marker && item.boot?.state?.wallet && item.boot?.deposit?.solana) {
        cached = item.boot;
        setBoot(cached);
      } else clearBoot();
    } catch { clearBoot(); }
    const checkSession = () => {
      if (sessionMarker() !== marker) { controller.abort(); setBoot(null); location.reload(); }
    };
    void import("./AppShell");
    async function refresh() {
      try {
        // a request that stalls on the way (it happens between Cloudflare and the server) is cut after 12 s and
        // sent again, up to three times, instead of leaving the page on "Loading" for ever
        let res: Response | null = null;
        for (let n = 0; n < 3 && !res; n++) {
          const one = new AbortController(), stop = () => one.abort();
          controller.signal.addEventListener("abort", stop);
          const t = setTimeout(stop, 12000);
          try { res = await fetch("/api/app/boot", { cache: "no-store", signal: one.signal }); }
          catch (e) { if (controller.signal.aborted || n === 2) throw e; }
          finally { clearTimeout(t); controller.signal.removeEventListener("abort", stop); }
        }
        if (!res) throw new Error();
        if (res.status === 401) { login(); return; }
        if (!res.ok) throw new Error();
        const fresh: Boot = await res.json();
        if (controller.signal.aborted) return;
        if (sessionMarker() !== marker) { checkSession(); return; }
        if (cached && cached.userId !== fresh.userId) clearBoot();
        if (marker !== "1") {
          try { localStorage.setItem(BOOT_KEY, JSON.stringify({ marker, boot: fresh })); } catch { clearBoot(); }
        }
        setBoot(fresh);
      } catch { if (!controller.signal.aborted) setFailed(true); }
    }
    void refresh();
    window.addEventListener("focus", checkSession);
    window.addEventListener("pageshow", checkSession);
    window.addEventListener("storage", checkSession);
    return () => {
      controller.abort();
      window.removeEventListener("focus", checkSession);
      window.removeEventListener("pageshow", checkSession);
      window.removeEventListener("storage", checkSession);
    };
  }, [attempt]);
  const focusIntent = boot ? new URLSearchParams(location.search).get("intent") : null;
  if (boot) return <AppShell key={boot.userId} section={focusIntent && section === "home" ? "approvals" : section} initial={boot.state} deposit={boot.deposit} privy={boot.privy} connectorUrl={boot.connectorUrl} focusIntent={focusIntent} />;
  if (failed) return <main role="alert">Your dashboard couldn’t load. <button onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try again</button></main>;
  return <Skeleton />;
}
