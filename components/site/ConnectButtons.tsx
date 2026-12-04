"use client";

import { useState } from "react";

/**
 * "Add to Claude" / "Add to ChatGPT" under the connector box. One tap copies the connector URL,
 * opens the right settings page (Claude's add-connector dialog comes pre-filled), and shows a
 * short illustrated guide for the last steps.
 */
type Host = "claude" | "chatgpt";

const CLAUDE_ADD = (url: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Warhol&connectorUrl=${encodeURIComponent(url)}`;
const CHATGPT_SETTINGS = "https://chatgpt.com/#settings/Connectors";

const STEPS: Record<Host, { title: string; body: string; mock: "dialog" | "signin" | "chat" | "toggle" | "create" }[]> = {
  claude: [
    { title: "Press Add", body: "Claude opens with Warhol's name and address already filled in.", mock: "dialog" },
    { title: "Sign in to Warhol", body: "Google, X, email or a Solana wallet. Your wallet is made for you.", mock: "signin" },
    { title: "Ask anything", body: "\"What's trending?\" or \"Long SOL with $10 at 3x\".", mock: "chat" },
  ],
  chatgpt: [
    { title: "Turn on developer mode", body: "Settings, Apps, Advanced settings, Developer mode.", mock: "toggle" },
    { title: "Create an app", body: "Name it Warhol and paste the address. It is already copied.", mock: "create" },
    { title: "Sign in and ask", body: "Pick Warhol from the + menu in a chat, then ask away.", mock: "chat" },
  ],
};

function Mock({ kind, url }: { kind: string; url: string }) {
  if (kind === "dialog" || kind === "create")
    return (
      <div className="cb-mock">
        <div className="cb-mh">{kind === "dialog" ? "Add custom connector" : "New app"}</div>
        <div className="cb-field"><span>Name</span><b>Warhol</b></div>
        <div className="cb-field"><span>URL</span><b className="mono">{url.replace("https://", "")}</b></div>
        <div className="cb-mbtn">{kind === "dialog" ? "Add" : "Create"}</div>
      </div>
    );
  if (kind === "signin")
    return (
      <div className="cb-mock">
        <div className="cb-mh"><img src="/brand/mark-light.svg" alt="" />Sign in to Warhol</div>
        <div className="cb-pill">Continue with Google</div>
        <div className="cb-pill">Continue with X</div>
        <div className="cb-mbtn">Allow</div>
      </div>
    );
  if (kind === "toggle")
    return (
      <div className="cb-mock">
        <div className="cb-mh">Advanced settings</div>
        <div className="cb-field row"><span>Developer mode</span><i className="cb-sw" /></div>
        <div className="cb-field row muted"><span>Create app</span><b>+</b></div>
      </div>
    );
  return (
    <div className="cb-mock">
      <div className="cb-bub">What&apos;s trending on Solana?</div>
      <div className="cb-card"><img src="/brand/mark-light.svg" alt="" /><span>Warhol · Trending</span></div>
      <div className="cb-line" /><div className="cb-line short" />
    </div>
  );
}

export function ConnectButtons({ url }: { url: string }) {
  const [host, setHost] = useState<Host | null>(null);
  const [copied, setCopied] = useState(false);
  const go = (h: Host) => {
    // open in the same tap so browsers do not block the new tab, then copy
    window.open(h === "claude" ? CLAUDE_ADD(url) : CHATGPT_SETTINGS, "_blank", "noopener");
    navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => {});
    setHost(h);
  };
  return (
    <div className="cb">
      <div className="cb-btns">
        <button className="cb-btn" onClick={() => go("claude")}>
          <img src="/ai/claude.svg" alt="" />Add to Claude
        </button>
        <button className="cb-btn" onClick={() => go("chatgpt")}>
          <img src="/ai/chatgpt.svg" alt="" className="inv" />Add to ChatGPT
        </button>
      </div>
      {host && (
        <div className="cb-guide" role="region" aria-label={`How to add Warhol to ${host === "claude" ? "Claude" : "ChatGPT"}`}>
          <div className="cb-gh">
            <span>{copied ? "Address copied. " : ""}{host === "claude" ? "Claude is opening in a new tab." : "ChatGPT settings are opening in a new tab."}</span>
            <button onClick={() => setHost(null)} aria-label="Close guide">×</button>
          </div>
          <ol className="cb-steps">
            {STEPS[host].map((s, i) => (
              <li key={s.title}>
                <Mock kind={s.mock} url={url} />
                <div className="cb-st"><em>{i + 1}</em><b>{s.title}</b></div>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
          {host === "claude" && (
            <p className="cb-foot">Didn&apos;t open? In Claude go to Customize, Connectors, then + and Add custom connector, and paste the address.</p>
          )}
        </div>
      )}
    </div>
  );
}
