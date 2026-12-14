"use client";

import { useState } from "react";
import { PrivyProvider, useAddFunds } from "@privy-io/react-auth";
import { Glyph } from "./Glyph";

const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const APPLE = "M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 4.9c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export function BuyCard({ appId, address, toast }: { appId: string; address: string; toast: (t: string, bad?: boolean) => void }) {
  return (
    <PrivyProvider appId={appId} config={{ appearance: { theme: "light", accentColor: "#ffc800" }, embeddedWallets: { ethereum: { createOnLogin: "off" }, solana: { createOnLogin: "off" } } }}>
      <BuyWithCard address={address} toast={toast} />
    </PrivyProvider>
  );
}

function BuyWithCard({ address, toast }: { address: string; toast: (t: string, bad?: boolean) => void }) {
  const { addFunds } = useAddFunds();
  const [amount, setAmount] = useState("50");
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (method: "APPLE_PAY" | "CREDIT_DEBIT_CARD") => {
    setBusy(method);
    try {
      const r = await addFunds({ destination: { address, chain: SOLANA_MAINNET, asset: USDC }, fiat: { defaultAmount: amount || "50", preferredPaymentMethod: method, source: { defaultAsset: "usd" as never } } });
      toast(r.status === "confirmed" || r.status === "completed" ? "Payment done. USDC is on its way to your wallet." : "Payment sent. USDC usually lands within a few minutes.");
    } catch (e) {
      const m = String((e as Error)?.message ?? e);
      if (/not.*enabled|disabled|onramp|fiat|configur/i.test(m)) toast("Card payments are still being switched on. Send crypto for now.", true);
      else if (!/exit|clos|cancel/i.test(m)) toast(m, true);
    }
    setBusy(null);
  };
  const amt = Number(amount) || 0;
  return (
    <div className="buy">
      <div className="buy-top">
        <span className="buy-k">Buy USDC</span>
        <label className="buy-amt" htmlFor="buy-amt">
          <span>$</span>
          <input id="buy-amt" inputMode="decimal" value={amount} size={Math.max(2, amount.length)} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, "").slice(0, 7))} aria-label="Amount in US dollars" />
        </label>
        <span className="buy-get"><img src="/tokens/usdc.png" alt="" />≈ {amt.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC on Solana</span>
        <div className="buy-chips">
          {["20", "50", "100", "250"].map((v) => (
            <button key={v} className={amount === v ? "on" : ""} onClick={() => setAmount(v)}>${v}</button>
          ))}
        </div>
      </div>
      <div className="buy-btns">
        <button className="buy-apple" disabled={!!busy || amt < 1} onClick={() => go("APPLE_PAY")} aria-label="Buy with Apple Pay">
          {busy === "APPLE_PAY" ? "Opening…" : <><svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={APPLE} /></svg>Pay</>}
        </button>
        <button className="buy-card" disabled={!!busy || amt < 1} onClick={() => go("CREDIT_DEBIT_CARD")}>
          <Glyph name="card" size={17} />{busy === "CREDIT_DEBIT_CARD" ? "Opening…" : "Pay with debit or credit card"}
        </button>
      </div>
      <div className="buy-foot">
        <span><Glyph name="shield" size={13} />Paid to MoonPay through Privy. Warhol never sees your card.</span>
        <span>Their fee is shown before you pay. Availability depends on your country.</span>
      </div>
    </div>
  );
}
