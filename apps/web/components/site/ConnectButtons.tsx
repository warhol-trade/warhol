"use client";


/**
 * "Add to Claude" / "Add to ChatGPT" under the connector box. One tap copies the connector URL
 * and opens the right page (Claude's add-connector dialog comes pre-filled).
 */
type Host = "claude" | "chatgpt";

const CLAUDE_ADD = (url: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Warhol&connectorUrl=${encodeURIComponent(url)}`;
const CHATGPT_SETTINGS = "https://chatgpt.com/plugins";

export function ConnectButtons({ url }: { url: string }) {
  const go = (h: Host) => {
    // open in the same tap so browsers do not block the new tab, then copy the address
    window.open(h === "claude" ? CLAUDE_ADD(url) : CHATGPT_SETTINGS, "_blank", "noopener");
    navigator.clipboard?.writeText(url).catch(() => {});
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
    </div>
  );
}
