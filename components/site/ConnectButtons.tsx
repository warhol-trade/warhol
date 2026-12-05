"use client";

import { useEffect, useState } from "react";

/**
 * "Add to Claude" / "Add to ChatGPT" under the connector box. One tap copies the connector URL,
 * opens the right settings page (Claude's add-connector dialog comes pre-filled), and shows a
 * short illustrated guide for the last steps.
 */
type Host = "claude" | "chatgpt";

const CLAUDE_ADD = (url: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Warhol&connectorUrl=${encodeURIComponent(url)}`;
const CHATGPT_SETTINGS = "https://chatgpt.com/plugins";

const STEPS: Record<Host, { title: string; body: string; mock: "dialog" | "signin" | "chat" | "toggle" | "create" }[]> = {
  claude: [
    { title: "Press Add", body: "Claude opens with Warhol's name and address already filled in.", mock: "dialog" },
    { title: "Sign in to Warhol", body: "Google, X, email or a Solana wallet. Your wallet is made for you.", mock: "signin" },
    { title: "Ask anything", body: "\"What's trending?\" or \"Long SOL with $10 at 3x\".", mock: "chat" },
  ],
  chatgpt: [
    { title: "Add a custom MCP server", body: "On the Plugins page, press + and choose Add custom MCP server.", mock: "toggle" },
    { title: "Paste and create", body: "Name it Warhol, paste the address (already copied), pick OAuth, tick I understand, then Create as a plugin.", mock: "create" },
    { title: "Type @Warhol in a chat", body: "Pick Warhol, sign in once, then ask away.", mock: "chat" },
  ],
};

function Mock({ kind, url }: { kind: string; url: string }) {
  if (kind === "dialog" || kind === "create")
    return (
      <div className="cb-mock">
        <div className="cb-mh">{kind === "dialog" ? "Add custom connector" : "Custom MCP server"}</div>
        <div className="cb-field"><span>Name</span><b>Warhol</b></div>
        <div className="cb-field"><span>URL</span><b className="mono">{url.replace("https://", "")}</b></div>
        {kind === "create" && <div className="cb-field row"><span>Authentication</span><b>OAuth</b></div>}
        <div className="cb-mbtn">{kind === "dialog" ? "Add" : "Create as a plugin"}</div>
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
        <div className="cb-mh">Plugins<b className="cb-plus">+</b></div>
        <div className="cb-field row"><span>Add custom MCP server</span><b>›</b></div>
        <div className="cb-field row muted"><span>Browse plugins</span><b>›</b></div>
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
  // copying the address from the connect box opens the same guide, without opening a tab
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === url) { setCopied(true); setHost((h) => h ?? "claude"); } };
    window.addEventListener("warhol:copied", on);
    return () => window.removeEventListener("warhol:copied", on);
  }, [url]);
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
            <span className="cb-tabs">
              <button className={host === "claude" ? "on" : ""} onClick={() => setHost("claude")}><img src="/ai/claude.svg" alt="" />Claude</button>
              <button className={host === "chatgpt" ? "on" : ""} onClick={() => setHost("chatgpt")}><img src="/ai/chatgpt.svg" alt="" />ChatGPT</button>
            </span>
            <span className="cb-ok">{copied ? "Address copied" : ""}</span>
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
          <a className="cb-open" href={host === "claude" ? CLAUDE_ADD(url) : CHATGPT_SETTINGS} target="_blank" rel="noreferrer">{host === "claude" ? "Open Claude" : "Open ChatGPT Plugins"} ↗</a>
          {host === "claude" ? (
            <p className="cb-foot">Didn&apos;t open? In Claude go to Customize, Connectors, then + and Add custom connector, and paste the address.</p>
          ) : (
            <p className="cb-foot">ChatGPT allows custom MCP servers on Business, Enterprise and Edu plans; on Pro only read tools work, and Plus and Free cannot add them yet. On those plans, use Claude.</p>
          )}
        </div>
      )}
    </div>
  );
}
