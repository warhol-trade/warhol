"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "./Glyph";

/**
 * Add money, chain-neutral. Studied first: Insiders' bridge deposit (network, then token with its minimum, then the
 * address and a status that moves from detected to completed), Polymarket's deposit screen (one address per family
 * of chains, supported-asset list), anychain's searchable picker and honest end states, fomo's one balance and one
 * Deposit button. Ours: what you send → which network → your address, with a live "waiting… received".
 *
 * Whatever is sent arrives as sent, on that chain. On EVM chains the user may instead pick "USDC on Solana" (Relay),
 * which is what Solana trades spend today.
 */

export type ChainPub = { key: string; name: string; vm: "svm" | "evm"; chainId: number | null; logo: string; explorer: string; gas: { symbol: string; logo: string }; stables: string[]; exchangeNames: string[]; arrival: string };
export type Asset = { id: string; symbol: string; name: string; logo: string | null; networks: { chain: string; token: string | null; decimals: number | null }[] };
export type DepositBoot = {
  solana: { address: string; qr: string };
  evm: { address: string; qr: string } | null;
  chains: ChainPub[];
  assets: Asset[];
  toSolana: { address: string; qr: string } | null;
};

const SOL_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const api = (q: string) => fetch(`/api/app/deposit?${q}`, { credentials: "include", cache: "no-store" }).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`); return j; });

function useChains(d: DepositBoot) {
  return useMemo(() => new Map(d.chains.map((c) => [c.key, c])), [d.chains]);
}

/* ------------------------------------------------------------------ crypto */

export function DepositCrypto({ deposit, onReceived }: { deposit: DepositBoot; onReceived: () => void }) {
  const chains = useChains(deposit);
  const [asset, setAsset] = useState<Asset>(deposit.assets[0]);
  const [net, setNet] = useState<string>(deposit.assets[0].networks[0].chain);
  const pick = (a: Asset) => {
    setAsset(a);
    // keep the network when the new asset lives there too; else its first network
    if (!a.networks.some((n) => n.chain === net)) setNet(a.networks[0]?.chain ?? "solana");
  };
  const n = asset.networks.find((x) => x.chain === net) ?? asset.networks[0];

  return (
    <div className="dp-body">
      <Step n={1} t="What are you sending?" />
      <AssetPicker assets={deposit.assets} value={asset} onPick={pick} />

      <Step n={2} t="On which network?" />
      {asset.networks.length === 0 ? (
        <p className="dp-none">Warhol can't receive {asset.symbol} yet: it isn't on {deposit.chains.map((x) => x.name).join(", ")}. Swap it to USDC first, or pick another coin.</p>
      ) : (
        <div className="dp-nets" role="radiogroup" aria-label="Network">
          {asset.networks.map((x) => {
            const ch = chains.get(x.chain)!;
            return (
              <button key={x.chain} role="radio" aria-checked={net === x.chain} className={`dp-net ${n?.chain === x.chain ? "on" : ""}`} onClick={() => setNet(x.chain)}>
                <img src={ch.logo} alt="" />
                <span>{ch.name}</span>
                {LOW_FEE.has(x.chain) && <em>Low fee</em>}
              </button>
            );
          })}
        </div>
      )}
      {n && chains.get(n.chain) && <SendTo key={`${asset.id}:${n.chain}`} deposit={deposit} asset={asset} n={n} c={chains.get(n.chain)!} step={3} onReceived={onReceived} />}
    </div>
  );
}

const LOW_FEE = new Set(["solana", "bnb", "base", "arbitrum", "robinhood"]);

/** Chain first: pick where you are sending from, then the coin, then the address. */
const TAKES: Record<string, string[]> = {
  solana: ["usdc", "usdt", "usdg", "pyusd", "usd1", "sol"],
  bnb: ["usdt", "usdc", "usd1", "fdusd", "bnb"],
  robinhood: ["usdg", "usdc", "eth"],
  polygon: ["usdc", "usdt", "pol"],
  evm: ["usdc", "usdt", "eth"],
};
const STABLE_ORDER = ["USDC", "USDT", "USDG", "USD1", "FDUSD", "PYUSD", "DAI", "USDE"];

/**
 * Add money: pick the chain, get the one address. Anything sent lands as sent; Warhol moves it to where it is needed
 * later, so there is no coin to choose and no "convert on arrival" switch.
 */
export function DepositByChain({ deposit, onReceived }: { deposit: DepositBoot; onReceived: () => void }) {
  const chains = useChains(deposit);
  const [ck, setCk] = useState(deposit.chains.some((x) => x.key === "bnb") ? "bnb" : deposit.chains[0]?.key ?? "solana");
  const c = chains.get(ck) ?? deposit.chains[0];
  const coins = useMemo(() => {
    const on = deposit.assets.filter((a) => a.networks.some((x) => x.chain === c.key));
    const rank = (a: Asset) => { const i = STABLE_ORDER.indexOf(a.symbol); const native = a.networks.find((x) => x.chain === c.key)?.token === null; return i >= 0 ? i : native ? 20 : 30; };
    return on.sort((x, y) => rank(x) - rank(y));
  }, [deposit.assets, c.key]);
  // watch the dollar coins and the chain's own coin at the address; any of them arriving counts
  const watch = useMemo(() => coins.filter((a) => STABLE_ORDER.includes(a.symbol) || a.networks.find((x) => x.chain === c.key)?.token === null).slice(0, 4)
    .map((a) => ({ token: a.networks.find((x) => x.chain === c.key)!.token, symbol: a.symbol })), [coins, c.key]);
  const addr = c.vm === "svm" ? deposit.solana.address : deposit.evm?.address ?? "";
  const qr = c.vm === "svm" ? deposit.solana.qr : deposit.evm?.qr ?? "";
  const [copied, setCopied] = useState(false);
  // what this address takes, for the eye: the dollar coins people hold on that chain, then its own coin
  const shown = TAKES[c.key] ?? TAKES.evm;
  const nEvm = deposit.chains.filter((x) => x.vm === "evm").length;
  return (
    <div className="dp-body dq">
      <div className="dq-top">
        <ChainSelect chains={deposit.chains} value={c.key} onChange={setCk} />
        <div className="dq-takes">
          <span className="dq-stack">{shown.map((t) => <img key={t} src={`/tokens/${t}.png`} alt="" title={t.toUpperCase()} />)}</span>
          <span>Any token on {c.name}</span>
        </div>
      </div>
      <div className="dq-main">
        <div className="dq-qr">
          <div className="ap-qr" dangerouslySetInnerHTML={{ __html: qr }} />
          <span className="dq-badge"><img src="/brand/mark-light.svg" alt="" /></span>
        </div>
        <div className="dq-r">
          <span className="dq-lab">Your {c.vm === "svm" ? "Solana" : "EVM"} address</span>
          <div className="dq-addr-row">
            <span className="dq-addr num" title={addr}>{addr.slice(0, 10)}…{addr.slice(-8)}</span>
            <button className="dq-copy" onClick={async () => { try { await navigator.clipboard.writeText(addr); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* select by hand */ } }}>
              <Glyph name={copied ? "check" : "copy"} size={15} />{copied ? "Copied" : "Copy"}
            </button>
          </div>
          <ul className="dq-facts">
            <li>Lands in {c.arrival}, exactly as sent</li>
            <li>{c.vm === "evm" ? `Same address on all ${nEvm} EVM chains` : "SOL, USDC or any Solana token"}</li>
            <li>No {c.gas.symbol} needed: network fees come out of your dollars</li>
          </ul>
          <MultiWatcher key={`${c.key}:${addr}`} chain={c.key} chainName={c.name} coins={watch} onReceived={onReceived} />
        </div>
      </div>
    </div>
  );
}

/** Polls a few coins at the address and reports the first one that grows. */
function MultiWatcher({ chain, chainName, coins, onReceived }: { chain: string; chainName: string; coins: { token: string | null; symbol: string }[]; onReceived: () => void }) {
  const [got, setGot] = useState<{ amount: number; symbol: string } | null>(null);
  const [stopped, setStopped] = useState(false);
  const cb = useRef(onReceived);
  cb.current = onReceived;
  const list = JSON.stringify(coins);
  useEffect(() => {
    let alive = true;
    const base = new Map<string, number>();
    const started = Date.now();
    const cs = JSON.parse(list) as { token: string | null; symbol: string }[];
    const tick = async () => {
      if (!alive) return;
      if (Date.now() - started > 30 * 60_000) { setStopped(true); return; }
      if (document.visibilityState === "visible") {
        for (const x of cs) {
          const amt = Number((await api(`watch=${chain}&token=${x.token ?? "native"}`).catch(() => null))?.amount);
          if (!Number.isFinite(amt)) continue;
          const k = x.token ?? "native";
          if (!base.has(k)) base.set(k, amt);
          else if (amt > base.get(k)! + 1e-9) { if (!alive) return; setGot({ amount: amt - base.get(k)!, symbol: x.symbol }); cb.current(); return; }
        }
      }
      setTimeout(tick, 6000);
    };
    tick();
    return () => { alive = false; };
  }, [chain, list]);
  if (got) return <p className="dq-status got" role="status"><Glyph name="check" size={14} />Received {fmt(got.amount)} {got.symbol} on {chainName}</p>;
  if (stopped) return <p className="dq-status" role="status">Anything you send still lands. It shows in your wallet.</p>;
  return <p className="dq-status" role="status" aria-live="polite"><span className="dp-pulse" aria-hidden />Watching for your deposit</p>;
}

/** A dropdown of chains with their logos (button + listbox; arrows, Enter and Escape work). */
function ChainSelect({ chains: all, value, onChange }: { chains: ChainPub[]; value: string; onChange: (k: string) => void }) {
  // BNB Chain first: most new money arrives as USDT on BNB Chain
  const chains = useMemo(() => [...all.filter((c) => c.key === "bnb"), ...all.filter((c) => c.key !== "bnb")], [all]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const cur = chains.find((c) => c.key === value) ?? chains[0];
  useEffect(() => {
    if (!open) return;
    setHi(Math.max(0, chains.findIndex((c) => c.key === value)));
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [open, chains, value]);
  const choose = (k: string) => { onChange(k); setOpen(false); };
  return (
    <div className="csel" ref={box}>
      {/* logos load with the popup, so the list shows them the moment it opens */}
      <span hidden aria-hidden>{chains.map((c) => <img key={c.key} src={c.logo} alt="" loading="eager" />)}</span>
      <button type="button" className="csel-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) setOpen(true); else setHi((h) => (h + (e.key === "ArrowDown" ? 1 : chains.length - 1)) % chains.length); }
          else if (e.key === "Enter" && open) { e.preventDefault(); choose(chains[hi].key); }
        }}>
        <img src={cur.logo} alt="" />
        <span>{cur.name}</span>
        {LOW_FEE.has(cur.key) && <em>Low fee</em>}{cur.key === "ethereum" && <em className="fee">Fee needed</em>}
        <Glyph name="chevDown" size={15} />
      </button>
      {open && (
        <ul className="csel-list" role="listbox" aria-label="Chain">
          {chains.map((c, i) => (
            <li key={c.key} role="option" aria-selected={c.key === value} className={`${c.key === value ? "on" : ""} ${i === hi ? "hi" : ""}`} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); choose(c.key); }}>
              <img src={c.logo} alt="" />
              <span>{c.name}</span>
              {LOW_FEE.has(c.key) && <em>Low fee</em>}{c.key === "ethereum" && <em className="fee">Fee needed</em>}
              {c.key === value && <Glyph name="check" size={15} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Step 3 of either picker: the address for this coin on this chain, with QR, the facts and a live "received". */
function SendTo({ deposit, asset, n, c, step, onReceived }: { deposit: DepositBoot; asset: Asset; n: Asset["networks"][number]; c: ChainPub; step: number; onReceived: () => void }) {
  const [mode, setMode] = useState<"asis" | "solana">("asis");
  const isEvm = c.vm === "evm";
  // Relay takes the chain's own coin, USDC and USDT reliably; for anything else, keep "as sent"
  const relayable = isEvm && deposit.toSolana && (n.token === null || ["USDC", "USDT"].includes(asset.symbol));
  const toSol = relayable && mode === "solana";
  const addr = toSol ? deposit.toSolana!.address : c.vm === "svm" ? deposit.solana.address : deposit.evm?.address ?? "";
  const qr = toSol ? deposit.toSolana!.qr : c.vm === "svm" ? deposit.solana.qr : deposit.evm?.qr ?? "";
  // what to watch for "received": the asset at the user's address, or USDC on Solana when Relay delivers it
  const watch = toSol ? { chain: "solana", token: SOL_USDC, symbol: "USDC", chainName: "Solana" } : { chain: c.key, token: n.token, symbol: asset.symbol, chainName: c.name };
  return (
    <>
          {step > 0 && <Step n={step} t={`Send ${asset.symbol} to your address`} />}
          {relayable && (
            <div className="ap-seg dp-mode" role="radiogroup" aria-label="Arrives as">
              <button role="radio" aria-checked={!toSol} className={!toSol ? "on" : ""} onClick={() => setMode("asis")}>Keep on {c.name}</button>
              <button role="radio" aria-checked={Boolean(toSol)} className={toSol ? "on" : ""} onClick={() => setMode("solana")}><img src="/tokens/usdc.png" alt="" />USDC on Solana</button>
            </div>
          )}
          <div className="dp-addr">
            <div className="dp-qr">
              <div className="ap-qr" dangerouslySetInnerHTML={{ __html: qr }} />
              <span className="dp-qr-badge"><img src={c.logo} alt="" />{asset.logo && <img src={asset.logo} alt="" />}</span>
            </div>
            <div className="dp-r">
              <CopyRow value={addr} />
              <div className="dp-facts">
                <div><span>Network</span><b><img src={c.logo} alt="" />{c.name}</b></div>
                <div><span>You send</span><b>{asset.logo && <img src={asset.logo} alt="" />}{asset.symbol}</b></div>
                <div><span>Arrives as</span><b>{toSol ? <><img src="/tokens/usdc.png" alt="" />USDC on Solana</> : <>{asset.symbol} on {c.name}, as sent</>}</b></div>
                <div><span>Time</span><b>{toSol ? "about a minute" : c.arrival}</b></div>
                <div><span>Minimum</span><b>{toSol ? "$3, so the bridge fee stays small" : "None"}</b></div>
                {toSol && <div><span>Route</span><b><img src="/protocols/relay.png" alt="" />Relay</b></div>}
                {n.token && !toSol && !["USDC", "USDT"].includes(asset.symbol) && <div><span>Contract</span><b className="num ap-trunc" title={n.token}>{n.token.slice(0, 6)}…{n.token.slice(-4)}</b></div>}
              </div>
              <p className="dp-warn">
                <Glyph name="shield" size={14} />
                <span>
                  Only send {asset.symbol} on {c.name}{c.exchangeNames.some((x) => x !== c.name && x.length > 3) ? ` (exchanges may call it ${c.exchangeNames.filter((x) => x !== c.name).slice(0, 2).join(" or ")})` : ""}.
                  {isEvm && !toSol ? ` The same address works on all ${deposit.chains.filter((x) => x.vm === "evm").length} EVM chains. No ${c.gas.symbol} needed for fees.` : ""}
                  {c.vm === "svm" ? " No SOL needed for fees." : ""}
                  {isEvm && !toSol && relayable ? " To trade on Solana straight away, pick USDC on Solana above." : ""}
                </span>
              </p>
            </div>
          </div>
          {watch && <Watcher key={`${watch.chain}:${watch.token}:${addr}`} {...watch} onReceived={onReceived} />}
    </>
  );
}

function Step({ n, t }: { n: number; t: string }) {
  return <div className="dp-step"><span className="dp-n">{n}</span><span className="dp-t">{t}</span></div>;
}

/** The common coins as chips, and a search for any other token (CoinGecko), or a pasted contract or mint. */
function AssetPicker({ assets, value, onPick }: { assets: Asset[]; value: Asset; onPick: (a: Asset) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; symbol: string; name: string; logo: string | null }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setResults(null); setErr(null); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const j = await api(`q=${encodeURIComponent(s)}`);
        if (my === seq.current) { setResults(j.results); setErr(null); }
      } catch (e) { if (my === seq.current) setErr((e as Error).message); }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  const choose = async (id: string) => {
    const known = assets.find((a) => a.id === id);
    if (known) { onPick(known); setQ(""); setResults(null); return; }
    setBusy(id);
    try {
      const j = await api(`asset=${encodeURIComponent(id)}`);
      if (!j.asset) throw new Error("No such token.");
      onPick(j.asset as Asset); setQ(""); setResults(null); setErr(null);
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  };
  const custom = !assets.some((a) => a.id === value.id);
  return (
    <>
      <div className="dp-coins" role="radiogroup" aria-label="Coin">
        {assets.map((k) => (
          <button key={k.id} role="radio" aria-checked={value.id === k.id} className={`dp-coin ${value.id === k.id ? "on" : ""}`} onClick={() => onPick(k)}>
            {k.logo && <img src={k.logo} alt="" />}{k.symbol}
          </button>
        ))}
        {custom && (
          <button role="radio" aria-checked className="dp-coin on">{value.logo ? <img src={value.logo} alt="" /> : <span className="dp-tok">{value.symbol.slice(0, 2)}</span>}{value.symbol}</button>
        )}
      </div>
      <div className="dp-search">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search any token, or paste its address" aria-label="Search any token" />
        {q && <button onClick={() => { setQ(""); setResults(null); }} aria-label="Clear"><Glyph name="x" size={13} /></button>}
      </div>
      {err && <p className="dp-none">{err}</p>}
      {results && (
        <ul className="dp-results" role="listbox" aria-label="Tokens">
          {results.length === 0 ? <li className="dp-none">Nothing matches.</li> : results.map((r) => (
            <li key={r.id}>
              <button role="option" aria-selected={false} onClick={() => choose(r.id)} disabled={busy === r.id}>
                {r.logo ? <img src={r.logo} alt="" /> : <span className="dp-tok">{r.symbol.slice(0, 2)}</span>}
                <b>{r.symbol}</b><span>{r.name}</span>
                {busy === r.id && <em>Finding networks…</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Live status, polled while the page is open: the first reading is the baseline, a higher one is "received".
 * Stops after 30 minutes or once something arrived; pauses while the tab is hidden.
 */
function Watcher({ chain, token, symbol, chainName, onReceived }: { chain: string; token: string | null; symbol: string; chainName: string; onReceived: () => void }) {
  const [st, setSt] = useState<{ kind: "wait" | "got" | "err" | "stop"; amount?: number }>({ kind: "wait" });
  const base = useRef<number | null>(null);
  const cb = useRef(onReceived);
  cb.current = onReceived;
  useEffect(() => {
    let alive = true, n = 0;
    const started = Date.now();
    const tick = async () => {
      if (!alive) return;
      if (Date.now() - started > 30 * 60_000) { setSt({ kind: "stop" }); return; }
      if (document.visibilityState === "visible") {
        try {
          const j = await api(`watch=${chain}&token=${token ?? "native"}`);
          const amt = Number(j.amount);
          if (base.current == null) base.current = amt;
          else if (amt > base.current + 1e-9) {
            if (!alive) return;
            setSt({ kind: "got", amount: amt - base.current });
            cb.current();
            return;
          }
          if (alive) setSt({ kind: "wait" });
        } catch { if (alive && ++n > 2) setSt({ kind: "err" }); }
      }
      setTimeout(tick, 5000);
    };
    tick();
    return () => { alive = false; };
  }, [chain, token]);
  if (st.kind === "got") return (
    <div className="dp-watch got" role="status"><Glyph name="check" size={15} /><span><b>Received {fmt(st.amount!)} {symbol}</b> on {chainName}. It's in your wallet now.</span></div>
  );
  if (st.kind === "stop") return <div className="dp-watch" role="status"><Glyph name="clock" size={14} /><span>Stopped watching after 30 minutes. Anything sent still lands; it shows in your wallet.</span></div>;
  return (
    <div className="dp-watch" role="status" aria-live="polite">
      <span className="dp-pulse" aria-hidden />
      <span>{st.kind === "err" ? "Can't check right now; still trying. Anything sent still lands." : `Waiting for your ${symbol} on ${chainName}… this updates by itself.`}</span>
    </div>
  );
}
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 });

/* ------------------------------------------------------------------ from an exchange */

const EXCHANGES = ["Binance", "Coinbase", "OKX", "Bybit", "Kraken", "Other"] as const;

/** Step-by-step help for sending from an exchange: the network names they use, and the address for each. */
export function DepositFromExchange({ deposit, onReceived }: { deposit: DepositBoot; onReceived: () => void }) {
  const chains = useChains(deposit);
  const [ex, setEx] = useState<(typeof EXCHANGES)[number]>("Binance");
  const [net, setNet] = useState(chains.has("bnb") ? "bnb" : "solana");
  const c = chains.get(net)!;
  const addr = c.vm === "svm" ? deposit.solana.address : deposit.evm?.address ?? "";
  const usdc = deposit.assets.find((a) => a.id === "usdc")!.networks.find((x) => x.chain === net);
  const where = ex === "Coinbase" ? "Send" : ex === "Other" ? "Withdraw or Send" : "Withdraw";
  return (
    <div className="dp-body">
      <Step n={1} t="Your exchange" />
      <div className="dp-coins" role="radiogroup" aria-label="Exchange">
        {EXCHANGES.map((x) => <button key={x} role="radio" aria-checked={ex === x} className={`dp-coin plain ${ex === x ? "on" : ""}`} onClick={() => setEx(x)}>{x}</button>)}
      </div>
      <Step n={2} t="Pick a network both of you have" />
      <div className="dp-nets" role="radiogroup" aria-label="Network">
        {[...deposit.chains].sort((a, b) => Number(b.key === "bnb") - Number(a.key === "bnb")).map((x) => (
          <button key={x.key} role="radio" aria-checked={net === x.key} className={`dp-net ${net === x.key ? "on" : ""}`} onClick={() => setNet(x.key)}>
            <img src={x.logo} alt="" /><span>{x.name}</span>{(x.key === "solana" || x.key === "bnb") && <em>Low fee</em>}
          </button>
        ))}
      </div>
      <Step n={3} t={`In ${ex === "Other" ? "your exchange" : ex}`} />
      <ol className="dp-ex">
        <li>Open <b>{where}</b> and pick <b>USDC</b> (USDT works too). Stablecoins cost the least to move.</li>
        <li>For the network, choose <b>{c.exchangeNames[0]}</b>{c.exchangeNames.length > 1 ? <> (it may say {c.exchangeNames.slice(1).join(" or ")})</> : null}. It has to match, or the money can be lost.</li>
        <li>Paste your Warhol address for {c.name}:<CopyRow value={addr} /></li>
        <li>If the exchange asks for a memo or tag, leave it empty: wallets don't use one.</li>
        <li>First time? Send a few dollars as a test. It arrives in {c.arrival}, as {c.vm === "svm" ? "USDC on Solana" : `USDC on ${c.name}`}.</li>
      </ol>
      {usdc && <Watcher key={`${net}:${usdc.token}`} chain={net} token={usdc.token} symbol="USDC" chainName={c.name} onReceived={onReceived} />}
    </div>
  );
}

/* ------------------------------------------------------------------ shared */

export function CopyRow({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="ap-copy">
      <span className="num ap-trunc">{value}</span>
      <button onClick={async () => { try { await navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1500); } catch {} }}>{ok ? "Copied" : "Copy"}</button>
    </div>
  );
}
