"use client";

import { useState } from "react";

/** Allow / Cancel on the consent page: the tapped button reacts at once while the browser posts the form. */
export function ConsentButtons({ label }: { label: string }) {
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  return (
    <>
      <button name="decision" value="deny" className="ap-btn az-btn" aria-disabled={busy !== null}
        onClick={(e) => { if (busy) e.preventDefault(); else setBusy("deny"); }}>{busy === "deny" ? "Cancelling…" : "Cancel"}</button>
      <button name="decision" value="allow" className="ap-btn pri az-btn grow" aria-disabled={busy !== null} aria-busy={busy === "allow"}
        onClick={(e) => { if (busy) e.preventDefault(); else setBusy("allow"); }}>{busy === "allow" ? `Connecting ${label}…` : `Allow ${label}`}</button>
    </>
  );
}
