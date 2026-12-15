// EVM rails and the deposit flow, end to end against a stack: BASE=https://preview.warhol.trade npx tsx scripts/e2e-evm.ts
// Signs in as a fresh test wallet (client "claude e2e", left out of metrics). Prepares only: nothing is confirmed or sent.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash, randomBytes } from "node:crypto";
const U = process.env.BASE!;
const j = (r: Response) => r.json();
const b58 = (b: Buffer) => { const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"; let n = BigInt("0x" + b.toString("hex")); let s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x === 0) s = "1" + s; else break; } return s; };

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const addr = b58(Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url"));

const reg = await j(await fetch(`${U}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "claude e2e", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }) }));
console.log("register", reg.client_id ? "ok" : reg);

const { message } = await j(await fetch(`${U}/api/auth/nonce`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: addr }) }));
const signature = sign(null, Buffer.from(message), privateKey).toString("base64");
const v = await fetch(`${U}/api/auth/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: addr, message, signature }) });
const cookie = (v.headers.get("set-cookie") ?? "").split(";")[0];
console.log("signin", v.status, cookie ? "cookie" : "no cookie");

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: challenge, code_challenge_method: "S256", state: "xyz", scope: "warhol", resource: `${U}/mcp` });
const page = await fetch(`${U}/oauth/authorize?${q}`, { headers: { cookie } });
const html = await page.text();
console.log("consent", page.status, html.includes("Allow Claude") ? "shows Allow Claude" : html.slice(0, 200));

const form = new URLSearchParams({ client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", state: "xyz", code_challenge: challenge, scope: "warhol", resource: `${U}/mcp`, decision: "allow" });
const dec = await fetch(`${U}/oauth/authorize/decision`, { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: form, redirect: "manual" });
const loc = new URL(dec.headers.get("location")!);
console.log("decision", dec.status, loc.searchParams.get("state"), loc.searchParams.get("code") ? "code" : loc.search);

const tok = await j(await fetch(`${U}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: loc.searchParams.get("code")!, code_verifier: verifier, client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback" }) }));
console.log("token", tok.access_token ? "ok" : tok);

let id = 1;
const rpc = async (method: string, params: unknown = {}) => {
  const r = await fetch(`${U}/mcp`, { method: "POST", headers: { authorization: `Bearer ${tok.access_token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) });
  const t = await r.text();
  const line = t.split("\n").find((l) => l.startsWith("data:"));
  return JSON.parse(line ? line.slice(5) : t);
};
const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } }, clientInfo: { name: "e2e", version: "1" } });
console.log("init", init.result?.serverInfo, (init.result?.instructions ?? "").slice(0, 60));
{ const t0 = Date.now(); const lst = await rpc("resources/list"); const cardUri = (lst.result?.resources ?? []).map((x: { uri: string }) => x.uri).find((u: string) => u.startsWith("ui://warhol/card")) ?? "ui://warhol/card.html"; const res = await rpc("resources/read", { uri: cardUri }); const html: string = res.result?.contents?.[0]?.text ?? "";
  console.log(`CARD html ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, gzip ${((await import("node:zlib")).gzipSync(html).length / 1024).toFixed(1)} KB, read in ${Date.now() - t0} ms, external <script src>: ${(html.match(/<script[^>]+src=/g) ?? []).length}, external css: ${(html.match(/<link[^>]+stylesheet/g) ?? []).length}, images/fonts by URL: ${(html.match(/url\(https?:|src="https?:/g) ?? []).length}`); }
const tools = await rpc("tools/list");
console.log("tools", tools.result?.tools?.map((t: { name: string; _meta?: { ui?: { visibility?: string[] } } }) => t.name + (t._meta?.ui?.visibility ? `[${t._meta.ui.visibility}]` : "")).join(", "));
const TIMES: [string, number][] = [];
const call = async (name: string, args: unknown = {}) => { const t0 = Date.now(); const r = await rpc("tools/call", { name, arguments: args }); TIMES.push([name, Date.now() - t0]); return r.result ?? r.error; };
process.on("exit", () => { if (!process.env.E2E_TIMES) return; const by = new Map<string, number[]>(); for (const [n, ms] of TIMES) by.set(n, [...(by.get(n) ?? []), ms]);
  const rows = [...by].map(([n, a]) => { const s = [...a].sort((x, y) => x - y); return [n, a.length, s[Math.floor(s.length / 2)], s[s.length - 1]] as const; }).sort((x, y) => y[3] - x[3]);
  console.log("\nTIMES tool calls median_ms max_ms"); for (const r of rows) console.log("TIMES", ...r); });

let fails = 0;
// the lanes below are independent: each runs as its own task, all awaited before the count
const LANES: Promise<void>[] = [];
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => { console.log(`\n${cond ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); if (!cond) fails++; else passes++; };
const api = async (path: string) => { const r = await fetch(`${U}${path}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => ({})) } as { status: number; body: any }; };

// wallet: an EVM address, the same on every EVM chain
const w = await call("wallet");
const evm = w.structuredContent?.evm;
ok("wallet has an EVM address", /^0x[0-9a-fA-F]{40}$/.test(evm?.address ?? ""), evm?.address);
ok("wallet lists the EVM chains", (evm?.chains ?? []).includes("BNB Chain") && (evm?.chains ?? []).includes("Robinhood Chain"), (evm?.chains ?? []).join(", "));

// deposit tool: Solana + EVM addresses, both with QR codes
const d = await call("deposit");
ok("deposit: Solana address and QR", d.structuredContent?.address === w.structuredContent?.address && String(d.structuredContent?.qrSvg).startsWith("<svg"));
ok("deposit: EVM address is the wallet's", d.structuredContent?.evm?.address === evm?.address && String(d.structuredContent?.evm?.qrSvg).startsWith("<svg"));
ok("deposit text says arrives as sent", /arrive as sent/i.test(d.content?.[0]?.text ?? ""));

// dashboard boot carries the new deposit shape
const boot = await api("/api/app/boot");
ok("boot 200", boot.status === 200, String(boot.status));
ok("boot deposit: chains + assets + evm", boot.body.deposit?.chains?.length >= 8 && boot.body.deposit?.assets?.some((a: { id: string }) => a.id === "usdg") && boot.body.deposit?.evm?.address === evm?.address);
ok("boot state.evm", boot.body.state?.evm?.address === evm?.address);

// search, networks, watch
const s = await api("/api/app/deposit?q=pepe");
ok("search pepe", s.status === 200 && s.body.results?.some((r: { symbol: string }) => r.symbol === "PEPE"), s.body.results?.slice(0, 3).map((r: { id: string }) => r.id).join(", "));
const pepe = s.body.results?.find((r: { symbol: string; id: string }) => r.symbol === "PEPE" && r.id.startsWith("cg:"));
if (pepe) {
  const n = await api(`/api/app/deposit?asset=${encodeURIComponent(pepe.id)}`);
  ok("PEPE networks include Ethereum", n.body.asset?.networks?.some((x: { chain: string }) => x.chain === "ethereum"), n.body.asset?.networks?.map((x: { chain: string }) => x.chain).join(", "));
}
const usdcBnb = "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d";
const wa = await api(`/api/app/deposit?watch=bnb&token=${usdcBnb}`);
ok("watch USDC on BNB", wa.status === 200 && wa.body.amount === 0, JSON.stringify(wa.body));
const wn = await api("/api/app/deposit?watch=robinhood&token=native");
ok("watch ETH on Robinhood Chain", wn.status === 200 && typeof wn.body.amount === "number", JSON.stringify(wn.body));
const ws = await api("/api/app/deposit?watch=solana&token=native");
ok("watch SOL", ws.status === 200 && ws.body.amount === 0, JSON.stringify(ws.body));
const bad = await api("/api/app/deposit?watch=bnb&token=notanaddress");
ok("watch refuses a bad token", bad.status === 400, JSON.stringify(bad.body));

// EVM sends: checks run, nothing can go out of an empty wallet
const friend = "0x000000000000000000000000000000000000dEaD";
const s1 = await call("prepare_withdraw", { asset: "USDT", amount: 1, to: friend, chain: "bnb" });
const i1 = s1.structuredContent?.intent;
ok("send USDT on BNB: blocked on balance", i1?.status === "blocked" && i1?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok), `${i1?.status} ${i1?.reason}`);
ok("send card names the chain", i1?.quote?.chainName === "BNB Chain" && i1?.quote?.chainId === 56);
const s2 = await call("prepare_withdraw", { asset: "USDC", amount: 1, to: usdcBnb, chain: "bnb" });
ok("send to a token contract is refused", s2.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean; detail: string }) => c.name === "Recipient" && !c.ok && /token/.test(c.detail)));
const s3 = await call("prepare_withdraw", { asset: "USDC", amount: 1, to: friend });
ok("0x address without a chain asks which network", /Which network/i.test(s3.content?.[0]?.text ?? ""), s3.content?.[0]?.text?.slice(0, 100));
const s4 = await call("prepare_withdraw", { asset: "BNB", amount: 0.01, to: friend });
ok("BNB implies BNB Chain", s4.structuredContent?.intent?.quote?.chain === "bnb");
const s5 = await call("prepare_withdraw", { asset: "USDG", amount: 1, to: friend, chain: "robinhood" });
ok("USDG on Robinhood Chain prepares", s5.structuredContent?.intent?.quote?.chain === "robinhood", s5.structuredContent?.intent?.status);
const s6 = await call("prepare_withdraw", { asset: "USDC", amount: 1, to: evm?.address, chain: "base" });
ok("send to own address is refused", s6.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Recipient" && !c.ok));

// swaps and bridges through Relay (prepare only: the wallet is empty, so the card is blocked on balance)
const sw1 = await call("prepare_swap", { from: "USDT", to: "CAKE", amount: 5, chain: "bnb" });
const q1 = sw1.structuredContent?.intent?.quote;
ok("swap USDT to CAKE on BNB: Relay quote", q1?.venue === "Relay" && q1?.chainId === 56 && q1?.outAmount > 0 && q1?.minOut > 0, `${q1?.outAmount} ${q1?.outSymbol}, status ${sw1.structuredContent?.intent?.status}`);
const sw2 = await call("prepare_swap", { from: "USDC", to: "USDC", amount: 5, chain: "base", to_chain: "solana" });
const q2 = sw2.structuredContent?.intent?.quote;
ok("bridge USDC Base to Solana: Relay quote", q2?.bridge === true && q2?.toChain === "solana" && q2?.recipient === w.structuredContent?.address, `${q2?.outAmount} on ${q2?.toChainName}`);
const sw3 = await call("prepare_swap", { from: "ETH", to: "USDC", amount: 2, amount_in: "usd", chain: "base" });
ok("swap $2 of ETH on Base", sw3.structuredContent?.intent?.quote?.venue === "Relay", sw3.content?.[0]?.text?.slice(0, 120));
const sw4 = await call("prepare_swap", { from: "USDC", to: "BONK", amount: 5, amount_in: "usd" });
ok("Solana swap still on Jupiter", sw4.structuredContent?.intent?.quote?.venue === "Jupiter");

// Aave
const lr = await call("lending_rates");
ok("lending_rates includes Aave", (lr.structuredContent?.aave ?? []).some((m: { chain: string }) => m.chain === "base"), (lr.structuredContent?.aave ?? []).slice(0, 3).map((m: { chainName: string; symbol: string; supplyApyPct: number }) => `${m.symbol} ${m.chainName} ${m.supplyApyPct.toFixed(2)}%`).join(", "));
const ld = await call("prepare_lend", { symbol: "USDC", amount: 10, chain: "base" });
const lq = ld.structuredContent?.intent?.quote;
ok("Aave lend card on Base", lq?.venue === "Aave" && lq?.chainId === 8453 && lq?.supplyApyPct > 0, `${ld.structuredContent?.intent?.status}: ${ld.structuredContent?.intent?.reason}`);
const vd = await call("prepare_lend", { symbol: "USDT", amount: 5, venue: "venus" });
const vq = vd.structuredContent?.intent?.quote;
ok("Venus lend card on BNB Chain", vq?.venue === "Venus" && vq?.chainId === 56 && vq?.supplyApyPct > 0 && /Venus/.test(vd.content?.[0]?.text ?? ""), `${vq?.supplyApyPct}% ${vd.structuredContent?.intent?.status ?? vd.content?.[0]?.text?.slice(0, 120)}`);
const vr = await call("lending_rates", {});
ok("lending_rates includes Venus", (vr.structuredContent?.aave ?? []).some((x: { venue?: string }) => x.venue === "Venus"));
await new Promise((r) => setTimeout(r, 2500));
const so = await call("prepare_swap", { from: "USDC", to: "USDT", amount: 5, to_chain: "bnb" });
const sq = so.structuredContent?.intent?.quote;
ok("Solana to BNB Chain: Relay card", sq?.fromSolana === true && sq?.toChain === "bnb" && sq?.recipient === w.structuredContent?.evm?.address, `${sq?.outAmount ?? so.content?.[0]?.text?.slice(0, 160)}`);

// YZi Labs portfolio without keys: Pendle and Ethena data, Lista staking as a swap
const pe = await call("partner_markets", { app: "pendle" });
ok("Pendle fixed yields", (pe.structuredContent?.rows ?? []).length > 0 && /%/.test(pe.structuredContent?.rows?.[0]?.right ?? ""), pe.structuredContent?.rows?.[0] ? `${pe.structuredContent.rows[0].title} ${pe.structuredContent.rows[0].right}` : pe.content?.[0]?.text?.slice(0, 120));
const et = await call("partner_markets", { app: "ethena" });
ok("Ethena sUSDe yield", /%/.test(et.structuredContent?.rows?.[0]?.right ?? ""), et.structuredContent?.rows?.[0]?.right);
await new Promise((r) => setTimeout(r, 2500));
const ls = await call("prepare_swap", { from: "BNB", to: "slisBNB", amount: 0.01, chain: "bnb" });
const lsq = ls.structuredContent?.intent?.quote;
ok("Lista: BNB to slisBNB card", lsq?.venue === "Relay" && /slisBNB/i.test(lsq?.outSymbol ?? ""), `${lsq?.outAmount ?? ls.content?.[0]?.text?.slice(0, 160)}`);

const pfl = await call("partner_markets", { app: "predict" });
const pfRow = pfl.structuredContent?.rows?.[0];
ok("predict.fun markets", Boolean(pfRow?.title) && /market \d+/.test(pfRow?.sub ?? ""), `${pfRow?.title?.slice(0, 60)} ${pfRow?.right}`);
// the first market's book can be empty (a match about to end): try the next few
let pfb: any, pfq: any;
for (const row of (pfl.structuredContent?.rows ?? []).slice(0, 5)) {
  const pfId = /market (\d+)/.exec(row?.sub ?? "")?.[1];
  pfb = await call("prepare_bet", { venue: "predict.fun", market_id: pfId, side: "yes", usd: 2 });
  pfq = pfb.structuredContent?.intent;
  if (pfq?.quote?.price > 0) break;
}
ok("predict.fun bet card", pfq?.quote?.venue === "predict.fun" && pfq?.quote?.price > 0, `${pfq?.status} at ${pfq?.quote?.price} (${pfq?.checks?.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string }) => c.name).join(", ") || pfb.content?.[0]?.text?.slice(0, 140)})`);

// Lista Lending vaults, yields, BNB project lookup (14 Dec 2026)
const li = await call("prepare_lend", { symbol: "USDT", amount: 5, venue: "lista" });
const liq = li.structuredContent?.intent?.quote;
ok("Lista lend card: USDT vault on BNB Chain", liq?.venue === "Lista" && liq?.chainId === 56 && /^0x/.test(liq?.vault ?? "") && liq?.supplyApyPct >= 0, `${liq?.vaultName} ${liq?.supplyApyPct}% +${liq?.rewardApyPct}% ${li.structuredContent?.intent?.status ?? li.content?.[0]?.text?.slice(0, 120)}`);
ok("Lista lend: blocked on balance (empty wallet)", li.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok));
const lb = await call("prepare_lend", { symbol: "BNB", amount: 0.01, venue: "lista" });
ok("Lista lend card: BNB in as BNB", lb.structuredContent?.intent?.quote?.native === true && lb.structuredContent?.intent?.quote?.symbol === "BNB" && /Lista Lending/.test(lb.content?.[0]?.text ?? "") && !/Kamino/.test(lb.content?.[0]?.text ?? ""), lb.content?.[0]?.text?.slice(0, 120));
const lnv = await call("prepare_lend", { symbol: "BNB", amount: 0.01 });
ok("lend BNB with no venue goes to Lista, not Kamino", lnv.structuredContent?.intent?.quote?.venue === "Lista", lnv.content?.[0]?.text?.slice(0, 100));
const lrl = await call("lending_rates", {});
ok("lending_rates includes Lista", (lrl.structuredContent?.aave ?? []).some((x: { venue?: string }) => x.venue === "Lista"));
const fy = await call("find_yields", { chain: "bnb", token: "USDT" });
const fyr = fy.structuredContent?.yields ?? [];
ok("find_yields: USDT on BNB, with Warhol actions", fyr.length > 3 && fyr.some((y: { inWarhol?: unknown }) => y.inWarhol) && fy.structuredContent?.view === "list", fyr.slice(0, 3).map((y: { project: string; apyPct: number }) => `${y.project} ${y.apyPct?.toFixed?.(2)}%`).join(", "));
const fyb = await call("find_yields", { chain: "base", stablecoins_only: true, limit: 5 });
ok("find_yields: Base stablecoins", (fyb.structuredContent?.yields ?? []).length === 5);
const bp = await call("bnb_projects", { query: "venus" });
ok("bnb_projects: Venus", (bp.structuredContent?.projects ?? []).some((x: { name: string }) => /Venus/.test(x.name)) && bp.structuredContent?.rows?.length > 0, bp.structuredContent?.projects?.[0]?.name);
const bn = await call("bnb_projects", { newest: true, limit: 5 });
ok("bnb_projects: newest", (bn.structuredContent?.projects ?? []).length === 5);
const bz = await call("bnb_projects", { query: "zzzznotaproject" });
ok("bnb_projects: unknown name says so", /No BNB Chain project/.test(bz.content?.[0]?.text ?? ""));
await new Promise((r) => setTimeout(r, 2500));
const ak = await call("prepare_swap", { from: "BNB", to: "ankrBNB", amount: 0.01, chain: "bnb" });
ok("BNB to ankrBNB by name", ak.structuredContent?.intent?.quote?.venue === "Relay" && /ankrBNB/i.test(ak.structuredContent?.intent?.quote?.outSymbol ?? ""), ak.content?.[0]?.text?.slice(0, 120));

// preferences and yields for what the wallet holds
const pr0 = await call("preferences", {});
ok("preferences: read", /preferences/.test(pr0.content?.[0]?.text ?? ""), pr0.content?.[0]?.text?.slice(0, 100));
const pr1 = await call("preferences", { chains: ["solana"], other_chains: "no", risk: "safe" });
ok("preferences: save", /Saved/.test(pr1.content?.[0]?.text ?? "") && /"risk":"safe"/.test(pr1.content?.[0]?.text ?? ""), pr1.content?.[0]?.text?.slice(0, 120));
const wy = await call("find_yields", {});
const wg = wy.structuredContent?.groups ?? [];
ok("find_yields for an empty wallet follows saved chains (Solana only)", wg.length > 0 && wg.every((g: { chain: string }) => g.chain === "solana"), wg.map((g: { chain: string; rows: unknown[] }) => `${g.chain}:${g.rows.length}`).join(", "));
await call("preferences", { chains: ["solana", "bnb"], other_chains: "ask", risk: "balanced" });

// memecoins on BNB Chain bonding curves (Four.meme, Flap): coins graduate, so pass fresh ones with FOUR_COIN / FLAP_COIN
for (const [venue, coin] of [["Four.meme", process.env.FOUR_COIN], ["Flap", process.env.FLAP_COIN]] as const) {
  if (!coin) { console.log(`SKIP ${venue} curve buy: set ${venue === "Flap" ? "FLAP_COIN" : "FOUR_COIN"}`); continue; }
  await new Promise((r) => setTimeout(r, 1500));
  const cb = await call("prepare_swap", { from: "BNB", to: coin, amount: 0.01, chain: "bnb" });
  const cq = cb.structuredContent?.intent?.quote;
  ok(`${venue}: curve buy card`, cq?.venue === venue && cq?.curve?.buy === true && cq?.minOut > 0 && cq?.chainId === 56 && (cb.content?.[0]?.text ?? "").includes(`${venue}'s bonding curve`), `${cq?.outAmount} ${cq?.outSymbol}, ${cb.structuredContent?.intent?.status ?? cb.content?.[0]?.text?.slice(0, 160)}`);
  const big = await call("prepare_swap", { from: "BNB", to: coin, amount: 1, chain: "bnb" });
  ok(`${venue}: over $25 is blocked as too risky`, big.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Token" && !c.ok));
  const cs = await call("prepare_swap", { from: coin, to: "BNB", amount: 1000, chain: "bnb" });
  const csq = cs.structuredContent?.intent?.quote;
  ok(`${venue}: curve sell card`, csq?.venue === venue && csq?.curve?.buy === false && csq?.outAmount > 0, `${csq?.outAmount} BNB ${cs.structuredContent?.intent?.status ?? cs.content?.[0]?.text?.slice(0, 160)}`);
}

// launches on BNB Chain launchpads: card only (a fresh wallet has no BNB, so the first buy is blocked on Balance)
for (const [pad, venue] of [["four.meme", "Four.meme"], ["flap", "Flap"]] as const) {
  const l0 = await call("prepare_launch", { name: "E2E Banana", ticker: "E2EB", launchpad: pad, dev_buy_bnb: 0 });
  const q0 = l0.structuredContent?.intent?.quote, c0 = l0.structuredContent?.intent?.checks ?? [];
  ok(`${venue}: launch card, no first buy`, q0?.venue === venue && q0?.unit === "BNB" && q0?.chainId === 56 && !c0.some((c: { name: string; ok: boolean }) => c.name === "Launchpad" && !c.ok), `${l0.structuredContent?.intent?.status ?? l0.content?.[0]?.text?.slice(0, 160)} ${c0.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string; detail: string }) => c.name + ": " + c.detail).join("; ")}`);
  const l1 = await call("prepare_launch", { name: "E2E Banana", ticker: "E2EB", launchpad: pad, dev_buy_bnb: 0.01 });
  const c1 = l1.structuredContent?.intent?.checks ?? [];
  ok(`${venue}: first buy blocked on Balance in an empty wallet`, c1.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok) && Number(l1.structuredContent?.intent?.quote?.costSol) >= 0.01, c1.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string }) => c.name).join(", "));
}
const lp = await call("prepare_launch", { name: "E2E Banana", ticker: "E2EB" });
ok("pump.fun stays the default launchpad", lp.structuredContent?.intent?.quote?.venue === "pump.fun");

// any token by name: famous BNB Chain tokens outside Warhol's own list, and the big yield tokens
for (const [name, sym] of [["TWT", "TWT"], ["THE", "THE"], ["sUSD1+", "sUSD1+"], ["asUSDF", "asUSDF"]] as const) {
  await new Promise((r) => setTimeout(r, 1200));
  const t = await call("prepare_swap", { from: "BNB", to: name, amount: 0.01, chain: "bnb" });
  const tq = t.structuredContent?.intent?.quote;
  ok(`swap BNB to ${name} by name`, tq?.outSymbol === sym && tq?.outAmount > 0, `${tq?.outAmount} ${tq?.outSymbol} ${t.structuredContent?.intent?.status ?? t.content?.[0]?.text?.slice(0, 140)}`);
}

// ---- lane A: 42, Myriad, Probable prediction markets on BNB Chain (15 Dec 2026) ----
const noBal = (i: { checks?: { name: string; ok: boolean }[] } | undefined) => Boolean(i?.checks?.some((c) => c.name === "Balance" && !c.ok));
const failed = (i: { checks?: { name: string; ok: boolean }[] } | undefined) => i?.checks?.filter((c) => !c.ok).map((c) => c.name).join(", ");
const ftl = await call("partner_markets", { app: "42" });
const ftText: string = ftl.content?.[0]?.text ?? "";
const ftId = /market_id (0x[0-9a-fA-F]{40})/.exec(ftText)?.[1];
const ftOutcome = new RegExp(`market_id ${ftId}[^\\]]*\\]: ([^;]+?) [\\d.]+¢`).exec(ftText)?.[1];
ok("42 markets", Boolean(ftl.structuredContent?.rows?.length) && Boolean(ftId) && Boolean(ftOutcome), `${ftl.structuredContent?.rows?.[0]?.title?.slice(0, 60)} (${ftOutcome})`);
const ftb = await call("prepare_bet", { venue: "42", market_id: ftId, outcome: ftOutcome, side: "yes", usd: 2 });
const ftq = ftb.structuredContent?.intent;
ok("42 bet card blocked on Balance (empty wallet)", ftq?.quote?.venue === "42" && Number(ftq?.quote?.contracts) > 0 && noBal(ftq), `${ftq?.status} ${ftq?.quote?.contracts} tokens, pays ${ftq?.quote?.payoutIfWinUsd} (${failed(ftq) || ftb.content?.[0]?.text?.slice(0, 140)})`);
const fts = await call("prepare_sell_bet", { venue: "42", market_id: ftId, outcome: ftOutcome });
ok("42 sell: empty wallet holds nothing", fts.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Holding" && !c.ok) ?? /hold no/i.test(fts.content?.[0]?.text ?? ""), fts.content?.[0]?.text?.slice(0, 120));
const myl = await call("partner_markets", { app: "myriad" });
const myText: string = myl.content?.[0]?.text ?? "";
const myM = /market_id (\d+), AMM[^\]]*\]: (.+?) [\d.]+¢/.exec(myText);
ok("Myriad markets", Boolean(myl.structuredContent?.rows?.length) && Boolean(myM), `${myl.structuredContent?.rows?.[0]?.title?.slice(0, 60)} (${myM?.[1]} ${myM?.[2]})`);
const myb = await call("prepare_bet", { venue: "myriad", market_id: myM?.[1], outcome: myM?.[2], side: "yes", usd: 2 });
const myq = myb.structuredContent?.intent;
ok("Myriad bet card blocked on Balance (empty wallet)", myq?.quote?.venue === "Myriad" && Number(myq?.quote?.contracts) > 0 && noBal(myq), `${myq?.status} ${myq?.quote?.contracts} shares (${failed(myq) || myb.content?.[0]?.text?.slice(0, 140)})`);
const pbl = await call("partner_markets", { app: "probable" });
const pbId = /\[market_id (\d+)\]/.exec(pbl.content?.[0]?.text ?? "")?.[1];
ok("Probable markets with ids", Boolean(pbl.structuredContent?.rows?.length) && Boolean(pbId) && /probable\.markets\/event\//.test(pbl.structuredContent?.rows?.[0]?.href ?? ""), `${pbl.structuredContent?.rows?.[0]?.title?.slice(0, 60)} (${pbId})`);
for (const side of ["yes", "no"] as const) {
  const pbb = await call("prepare_bet", { venue: "probable", market_id: pbId, side, usd: 2 });
  const pbq = pbb.structuredContent?.intent, pbc = pbq?.checks ?? [];
  const thin = pbc.find((c: { name: string; ok: boolean }) => c.name === "Order book" && !c.ok);
  ok(`Probable ${side.toUpperCase()} card blocked on Balance (empty wallet)`, pbq?.quote?.venue === "Probable" && pbq?.quote?.chainId === 56 && noBal(pbq) && (Number(pbq?.quote?.contracts) > 0 || /Nobody is selling|Only about/.test(thin?.detail ?? "")) && pbc.some((c: { name: string }) => c.name === "Region"), `${pbq?.status} ${pbq?.quote?.contracts} shares at ${pbq?.quote?.price} (${failed(pbq) || pbb.content?.[0]?.text?.slice(0, 140)})`);
}
const pbs = await call("prepare_sell_bet", { venue: "probable", market_id: pbId, side: "yes" });
ok("Probable sell: empty wallet holds nothing", pbs.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Holding" && !c.ok) ?? /hold no/i.test(pbs.content?.[0]?.text ?? ""), pbs.content?.[0]?.text?.slice(0, 120));
const ppb = await call("partners", { name: "Probable" });
ok("partners: Probable is live", ppb.structuredContent?.partner?.id === "probable" && ppb.structuredContent?.partner?.status === "live");
const p42 = await call("partners", { name: "42.space" });
ok("partners: 42 is live", p42.structuredContent?.partner?.id === "42" && p42.structuredContent?.partner?.status === "live");
// ---- end lane A ----
// ---- lane B: BNB Chain perps (HertzFlow). Prepare only: a fresh wallet is blocked on Balance; nothing is sent.
LANES.push((async () => {
  const hm = await call("perp_markets", { venue: "hertzflow" });
  const ms = hm.structuredContent?.markets ?? [];
  const btc = ms.find((m: { symbol: string }) => m.symbol === "BTC");
  ok("HertzFlow: markets with price, leverage and fee", hm.structuredContent?.venue === "HertzFlow" && btc?.markPrice > 0 && btc?.maxLeverage >= 2 && btc?.maxLeverage <= 25 && btc?.takerFeePct > 0, ms.map((m: { symbol: string; markPrice: number }) => `${m.symbol} ${m.markPrice}`).join(", "));
  const ho = await call("prepare_perp_order", { venue: "hertzflow", symbol: "BTC", side: "long", margin_usd: 10, leverage: 2 });
  const hi = ho.structuredContent?.intent, hq = hi?.quote, hc = hi?.checks ?? [];
  ok("HertzFlow: open card on BNB Chain with the keeper fee", hi?.kind === "perp_open" && hq?.venue === "HertzFlow" && hq?.chainId === 56 && hq?.notionalUsd === 20 && Number(hq?.executionFeeBnb) > 0 && hq?.estLiquidationPrice > 0, `${hi?.status} ${hq?.market} mark ${hq?.markPrice} keeper $${Number(hq?.executionFeeUsd ?? 0).toFixed(2)} ${ho.content?.[0]?.text?.slice(0, 120) ?? ""}`);
  ok("HertzFlow: empty wallet is blocked on Balance", hi?.status === "blocked" && hc.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok) && !hc.some((c: { name: string; ok: boolean }) => (c.name === "Market" || c.name === "Price check") && !c.ok), hc.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string; detail: string }) => `${c.name}: ${c.detail}`).join("; "));
  const hl = await call("prepare_perp_order", { venue: "hertzflow", symbol: "ETH", side: "short", margin_usd: 10, leverage: 40 });
  ok("HertzFlow: leverage over the cap is blocked", (hl.structuredContent?.intent?.checks ?? []).some((c: { name: string; ok: boolean }) => c.name === "Leverage" && !c.ok));
  const hx = await call("prepare_close_position", { venue: "hertzflow", symbol: "BTC" });
  const xc = hx.structuredContent?.intent;
  ok("HertzFlow: close card, no position in an empty wallet", xc?.kind === "perp_close" && xc?.quote?.venue === "HertzFlow" && xc?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Position" && !c.ok), xc?.reason ?? hx.content?.[0]?.text?.slice(0, 120));
  const hp = await call("positions");
  ok("positions: works with BNB perps included", hp.structuredContent?.view === "positions" && Array.isArray(hp.structuredContent?.positions), hp.content?.[0]?.text?.slice(0, 120));
  const hz = await call("partners", { name: "hertzflow" });
  ok("partners: HertzFlow is live", hz.structuredContent?.partner?.status === "live");
})());
// ---- end lane B
// ---- lane C: ERC-4626 vaults, native BNB staking, Saturn by name (15 Dec 2026) ----
const blockedOnBalance = (r: any) => r?.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok);
const vh = await call("prepare_lend", { symbol: "USDT", amount: 5, venue: "vault" });
const vhq = vh.structuredContent?.intent?.quote;
ok("vault: USDT goes to the Venus Liquidity Hub, blocked on Balance", vhq?.venue === "Vault" && vhq?.chainId === 56 && /Liquidity Hub/.test(vhq?.vaultName ?? "") && Number(vhq?.shares) > 0 && blockedOnBalance(vh), `${vhq?.vaultName} ${vhq?.supplyApyPct}% ${vh.structuredContent?.intent?.status ?? vh.content?.[0]?.text?.slice(0, 140)}`);
const vf = await call("prepare_lend", { symbol: "USDC", amount: 5, venue: "vault", vault: "Venus Flux" });
ok("vault: Venus Flux USDC by name", /Flux/.test(vf.structuredContent?.intent?.quote?.vaultName ?? "") && blockedOnBalance(vf), vf.content?.[0]?.text?.slice(0, 140));
const vu = await call("prepare_lend", { symbol: "sUSDu", amount: 5 });
ok("vault: sUSDu deposit card (7-day exit said)", vu.structuredContent?.intent?.quote?.shareSymbol === "sUSDu" && /cooldown/.test(vu.content?.[0]?.text ?? "") && blockedOnBalance(vu), vu.content?.[0]?.text?.slice(0, 160));
const vw = await call("prepare_lend", { symbol: "USDT", amount: "all", withdraw: true, venue: "vault" });
ok("vault: withdraw card blocked (nothing deposited)", vw.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Deposited" && !c.ok), vw.structuredContent?.intent?.reason);
const vx = await call("prepare_lend", { symbol: "USDT", amount: 5, venue: "vault", vault: "0x000000000000000000000000000000000000dEaD" });
ok("vault: unlisted address refused", /not on Warhol's checked list/.test(vx.content?.[0]?.text ?? ""), vx.content?.[0]?.text?.slice(0, 100));
const fyv = await call("find_yields", { chain: "bnb", stablecoins_only: true, in_warhol_only: true, min_tvl_usd: 100000, limit: 25 });
ok("find_yields: vaults point at prepare_lend venue vault", (fyv.structuredContent?.yields ?? []).some((y: { inWarhol?: { args?: { venue?: string } } }) => y.inWarhol?.args?.venue === "vault"));
const bs = await call("prepare_bnb_stake", { action: "delegate", amount: 1 });
const bsq = bs.structuredContent?.intent?.quote;
ok("BNB staking: 1 BNB with BitLV, blocked on Balance", bsq?.venue === "BNB staking" && bsq?.validator === "BitLV" && bsq?.unbondingDays === 7 && blockedOnBalance(bs), bs.content?.[0]?.text?.slice(0, 160));
const bs2 = await call("prepare_bnb_stake", { action: "delegate", amount: 0.5 });
ok("BNB staking: under 1 BNB refused", bs2.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Minimum" && !c.ok));
const bu = await call("prepare_bnb_stake", { action: "undelegate", amount: "all" });
ok("BNB staking: unstake card blocked (nothing staked)", bu.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Staked" && !c.ok), bu.content?.[0]?.text?.slice(0, 120));
const bl = await call("bnb_staking", {});
ok("bnb_staking: validators listed, BitLV first", bl.structuredContent?.validators?.[0]?.name === "BitLV" && (bl.structuredContent?.validators ?? []).length >= 5);
const fyb2 = await call("find_yields", { chain: "bnb", token: "BNB" });
ok("find_yields: BNB shows native staking", (fyb2.structuredContent?.yields ?? []).some((y: { inWarhol?: { tool?: string } }) => y.inWarhol?.tool === "prepare_bnb_stake"));
for (const name of ["sUSDat", "USDat"]) {
  await new Promise((r) => setTimeout(r, 1200));
  const t = await call("prepare_swap", { from: "USDT", to: name, amount: 5, chain: "bnb" });
  ok(`swap USDT to ${name} by name (Saturn)`, t.structuredContent?.intent?.quote?.outSymbol === name && t.structuredContent?.intent?.quote?.outAmount > 4, `${t.structuredContent?.intent?.quote?.outAmount} ${t.content?.[0]?.text?.slice(0, 120)}`);
}
// ---- lane E: Trust Wallet send links on the deposit tool (prepare-only, nothing sent) ----
LANES.push((async () => {
  const dt = await call("deposit");
  const tw = dt.structuredContent?.trustWallet;
  const e0 = tw?.evm?.[0]?.url ?? "";
  ok("deposit: Trust Wallet link for USDT on BNB Chain", e0.startsWith("https://link.trustwallet.com/send?") && e0.includes("c20000714_t0x55d398326f99059fF775485246999027B3197955") && e0.toLowerCase().includes((dt.structuredContent?.evm?.address ?? "?").toLowerCase()), e0);
  ok("deposit: Trust Wallet link for Solana", (tw?.solana?.[0]?.url ?? "").includes("c501_tEPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v") && (tw?.solana?.[0]?.url ?? "").includes(dt.structuredContent?.address ?? "?"));
  ok("deposit: text mentions Trust Wallet", /Trust Wallet/.test(dt.content?.[0]?.text ?? ""));
})());
LANES.push((async () => {
  const ai = await call("agent_identity", { agent_id: "1" });
  ok("agent_identity: ERC-8004 agent 1 on BNB Chain", ai.structuredContent?.found === true && /^0x[0-9a-fA-F]{40}$/.test(ai.structuredContent?.owner ?? ""), ai.content?.[0]?.text?.slice(0, 120));
  const an = await call("agent_identity", { agent_id: "999999999999" });
  ok("agent_identity: unknown id says so", an.structuredContent?.found === false);
})());
// ---- lane D: the whole BNB Chain map, Aave v3 forks (Kinza), tokens and US stocks by name ----
LANES.push((async () => {
  type Bp = { name: string; warhol?: string; warholActions?: string[] };
  const bw = await call("bnb_projects", { warhol_only: true, limit: 25 });
  const bwl: Bp[] = bw.structuredContent?.projects ?? [];
  ok("bnb_projects: 25 projects Warhol can act on", bwl.length === 25 && bwl.every((p) => p.warhol && p.warholActions?.some((a) => a !== "read only")), bwl.slice(0, 6).map((p) => `${p.name}: ${p.warholActions?.join("/")}`).join("; "));
  ok("bnb_projects: matches many projects with an action", Number(bw.structuredContent?.matched) >= 60, `matched ${bw.structuredContent?.matched}`);
  const ball = await call("bnb_projects", { group: "Exchanges (CEX)", limit: 5 });
  const bal: Bp[] = ball.structuredContent?.projects ?? [];
  ok("bnb_projects: read-only entries say why", bal.length > 0 && bal.every((p) => typeof p.warhol === "string" && p.warhol.length > 10), bal[0]?.warhol ?? "");
  const bv = await call("bnb_projects", { query: "Venus Core Pool", limit: 1 });
  ok("bnb_projects: Venus says lend", (bv.structuredContent?.projects?.[0]?.warholActions ?? []).includes("lend"), bv.structuredContent?.projects?.[0]?.warhol);

  // Kinza Finance (Aave v3 fork): an empty wallet's card is blocked on Balance; Kinza's frozen markets block deposits too
  const kz = await call("prepare_lend", { symbol: "USDT", amount: 5, venue: "kinza" });
  const kzq = kz.structuredContent?.intent?.quote, kzc = kz.structuredContent?.intent?.checks ?? [];
  ok("Kinza: lend card, blocked on Balance", kzq?.venue === "Kinza" && kzq?.chainId === 56 && /^0x/i.test(kzq?.aavePool ?? "") && kzc.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok), `${kz.structuredContent?.intent?.status ?? kz.content?.[0]?.text?.slice(0, 160)} ${kzc.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string; detail: string }) => c.name + ": " + c.detail).join("; ")}`);
  const kw = await call("prepare_lend", { symbol: "USDT", amount: "all", withdraw: true, venue: "kinza" });
  ok("Kinza: withdraw card, nothing supplied", kw.structuredContent?.intent?.checks?.some((c: { name: string; ok: boolean }) => c.name === "Supplied" && !c.ok), kw.structuredContent?.intent?.status ?? kw.content?.[0]?.text?.slice(0, 160));

  // tokens by name that resolved wrong before (short tickers, shared tickers), and US stocks as tokens
  for (const [name, sym] of [["ID", "ID"], ["Four", "FORM"], ["NVDA stock", "NVDAB"], ["Tesla stock", "TSLAB"]] as const) {
    await new Promise((r) => setTimeout(r, 1500));
    const t = await call("prepare_swap", { from: "USDT", to: name, amount: 5, chain: "bnb" });
    const tq = t.structuredContent?.intent?.quote;
    ok(`swap USDT to ${name} by name`, tq?.outSymbol?.toUpperCase() === sym.toUpperCase() && tq?.outAmount > 0 && (!name.includes("stock") || Boolean(tq?.stock)), `${tq?.outAmount} ${tq?.outSymbol} ${tq?.stock ?? ""} ${t.structuredContent?.intent?.status ?? t.content?.[0]?.text?.slice(0, 140)}`);
  }
})());

// ---- lane F: crypto news, Telegram public channels, one X post (read only, 15 Dec 2026) ----
LANES.push((async () => {
  const n = await call("news", { limit: 20 });
  const it = (n.structuredContent?.items ?? []) as { title: string; url: string; source: string; publishedAt: string }[];
  ok("news: at least 10 headlines with title, link, source and time", it.length >= 10 && it.every((i) => i.title && /^https?:\/\//.test(i.url) && i.source && !Number.isNaN(Date.parse(i.publishedAt))), `${it.length} items, failed: ${JSON.stringify(n.structuredContent?.failed ?? [])}`);
  ok("news: list card rows", n.structuredContent?.view === "list" && (n.structuredContent?.rows ?? []).length === it.length);
  const b = await call("news", { coin: "BNB", limit: 8 });
  const bi = (b.structuredContent?.items ?? []) as { title: string; summary?: string; source: string }[];
  ok("news: BNB items mention BNB", bi.length > 0 && bi.every((i) => /bnb|bsc/i.test(`${i.title} ${i.summary ?? ""}`) || /binance|bnb/i.test(i.source)), bi.map((i) => i.title).slice(0, 3).join(" | "));
  const tg = await call("read_post", { link: "https://t.me/binance_announcements", limit: 3 });
  const posts = (tg.structuredContent?.posts ?? []) as { url: string; text: string; publishedAt: string }[];
  ok("read_post: Telegram channel returns posts", posts.length > 0 && posts.every((p) => /^https:\/\/t\.me\/binance_announcements\/\d+$/.test(p.url) && p.publishedAt), posts[0]?.url);
  const tn = await call("news", { source: "telegram", limit: 5 });
  ok("news: telegram source", (tn.structuredContent?.items ?? []).length > 0 && (tn.structuredContent?.items ?? []).every((i: { source: string }) => i.source.startsWith("Telegram @")));
  const x = await call("read_post", { link: "https://x.com/jack/status/20" });
  ok("read_post: public X post text", x.structuredContent?.post?.text === "just setting up my twttr" && x.structuredContent?.post?.handle === "@jack", x.content?.[0]?.text?.slice(0, 80));
  const u = await call("news", { source: "nosuchsite" });
  ok("news: unknown source says so", u.isError === true && /Unknown news source/.test(u.content?.[0]?.text ?? ""), u.content?.[0]?.text?.slice(0, 60));
})());
// ---- end lane F ----

// ---- lane G: 42 dataGuess buys, positions, claim, categories, leaderboard (prepare-only, 15 Dec 2026) ----
LANES.push((async () => {
  type Ck = { name: string; ok: boolean; detail?: string };
  const gChecks = (r: any): Ck[] => r?.structuredContent?.intent?.checks ?? [];
  const gCats = await call("partner_markets", { app: "42", query: "categories" });
  ok("42 categories list", (gCats.structuredContent?.rows?.length ?? 0) > 0 && /categories with live markets/i.test(gCats.content?.[0]?.text ?? ""), gCats.content?.[0]?.text?.slice(0, 120));
  const gCat = gCats.structuredContent?.rows?.[0]?.title as string | undefined;
  const gIn = await call("partner_markets", { app: "42", category: gCat });
  ok("42 markets in a category, with 24h moves", (gIn.structuredContent?.rows?.length ?? 0) > 0 && /Category /.test(gIn.content?.[0]?.text ?? ""), `${gCat}: ${gIn.structuredContent?.rows?.[0]?.rightSub}`);
  const gLb = await call("partner_markets", { app: "42", query: "leaderboard" });
  ok("42 leaderboard (7d PnL)", (gLb.structuredContent?.rows?.length ?? 0) > 0 && /Top 42 traders/.test(gLb.content?.[0]?.text ?? ""), gLb.structuredContent?.rows?.[0]?.title);
  const gPos = await call("positions", {});
  ok("42 positions: empty wallet has none", !gPos.isError && Array.isArray(gPos.structuredContent?.ft) && gPos.structuredContent.ft.length === 0 && !/42 positions/.test(gPos.content?.[0]?.text ?? ""), gPos.content?.[0]?.text?.slice(0, 100));
  const gFin = await fetch("https://rest.ft.42.space/api/v1/markets?status=finalised&limit=1").then((r) => r.json()).catch(() => null) as { data?: { address: string }[] } | null;
  const gFinId = gFin?.data?.[0]?.address;
  const gClaim = await call("prepare_sell_bet", { venue: "42", market_id: gFinId });
  const gHold = gChecks(gClaim).find((c) => c.name === "Holding");
  ok("42 claim: wallet holds no winning tokens, blocked with the reason", gClaim.structuredContent?.intent?.quote?.claim === true && gHold?.ok === false && /no winning|lost|nothing to claim/i.test(gHold?.detail ?? ""), `${gFinId}: ${gHold?.detail ?? gClaim.content?.[0]?.text?.slice(0, 120)}`);
  const gList = await call("partner_markets", { app: "42" });
  const gText: string = gList.content?.[0]?.text ?? "";
  const gId = /market_id (0x[0-9a-fA-F]{40})/.exec(gText)?.[1];
  const gOut = new RegExp(`market_id ${gId}[^\\]]*\\]: ([^;]+?) [\\d.]+¢`).exec(gText)?.[1];
  const gBuy = await call("prepare_bet", { venue: "42", market_id: gId, outcome: gOut, side: "yes", usd: 2 });
  const gBq = gBuy.structuredContent?.intent;
  ok("42 buy with dataGuess still prepares (blocked on Balance)", gBq?.quote?.venue === "42" && Number(gBq?.quote?.contracts) > 0 && gChecks(gBuy).some((c) => c.name === "Balance" && !c.ok) && !gChecks(gBuy).some((c) => c.name === "Quote" && !c.ok), `${gOut}: ${gBq?.quote?.contracts} tokens; failing ${gChecks(gBuy).filter((c) => !c.ok).map((c) => c.name).join(", ")}`);
})());
// ---- end lane G ----

// ---- lane R: Warhol Router flag (prepare-only, 15 Dec 2026) ----
// With WARHOL_ROUTER_BNB unset on the server, BNB Chain cards prepare exactly as before: no router on the card.
// Set WARHOL_E2E_ROUTER=1 when the server under test has the router configured: then the cards must carry it.
LANES.push((async () => {
  const rOn = process.env.WARHOL_E2E_ROUTER === "1";
  const rCases: [string, string, Record<string, unknown>][] = [
    ["send USDT on BNB Chain", "prepare_withdraw", { asset: "USDT", amount: 1, to: friend, chain: "bnb" }],
    ["send BNB", "prepare_withdraw", { asset: "BNB", amount: 0.01, to: friend, chain: "bnb" }],
    ["swap USDT to CAKE on BNB Chain", "prepare_swap", { from: "USDT", to: "CAKE", amount: 5, chain: "bnb" }],
    ["Venus supply USDT", "prepare_lend", { symbol: "USDT", amount: 5, venue: "venus" }],
    ["Lista deposit USDT", "prepare_lend", { symbol: "USDT", amount: 5, venue: "lista" }],
    ["Lista deposit BNB", "prepare_lend", { symbol: "BNB", amount: 0.01, venue: "lista" }],
    ["Aave supply USDT on BNB Chain", "prepare_lend", { symbol: "USDT", amount: 5, chain: "bnb" }],
    ["vault deposit USDT", "prepare_lend", { symbol: "USDT", amount: 5, venue: "vault" }],
  ];
  for (const [label, tool, args] of rCases) {
    const r = await call(tool, args);
    const it = r?.structuredContent?.intent;
    const checks: { name: string; ok: boolean }[] = it?.checks ?? [];
    const routed = Boolean(it?.quote?.router);
    // a swap may still pick Relay with the router on (PancakeSwap only within 0.3% of Relay), so only "off" is strict there
    const routeOk = rOn ? (routed || tool === "prepare_swap") : !routed;
    ok(`router ${rOn ? "on" : "off"}: ${label} prepares${rOn ? "" : " with no router"}`, Boolean(it?.id) && routeOk && checks.some((c) => c.name === "Balance" && !c.ok),
      `${it?.quote?.venue ?? r?.content?.[0]?.text?.slice(0, 80)}${routed ? " via Warhol Router" : ""}; failing ${checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}`);
  }
})());
// ---- end lane R ----

// ---- lane S: Aster perps on the user's own Aster account. Prepare only: nothing is confirmed, signed or sent.
LANES.push((async () => {
  const am = await call("perp_markets", { venue: "aster", symbols: ["BTC", "ETH"] });
  const amc = am.structuredContent;
  const abtc = (amc?.markets ?? []).find((m: { symbol: string }) => m.symbol === "BTC");
  ok("Aster: markets with mark price and the 5 USDT minimum", amc?.venue === "Aster" && abtc?.markPrice > 0 && abtc?.minNotionalUsd === 5, `trading ${amc?.trading}, BTC ${abtc?.markPrice}`);
  const ao = await call("prepare_perp_order", { venue: "aster", symbol: "BTC", side: "long", margin_usd: 12, leverage: 5 });
  if (amc?.trading) {
    const ai = ao.structuredContent?.intent, aq = ai?.quote ?? {}, ac = ai?.checks ?? [];
    const rows = (aq.asterRows ?? []).map((r: string[]) => r.join(": ")).join(" | ");
    ok("Aster: one trade card, venue Aster on BNB Chain, about $60 position", ai?.kind === "perp_open" && aq.venue === "Aster" && aq.chainId === 56 && aq.notionalUsd >= 40 && aq.notionalUsd <= 61 && aq.estLiquidationPrice > 0, `${ai?.status} qty ${aq.qty} mark ${aq.markPrice}`);
    ok("Aster: first card plans the deposit without extra rows", !/First Aster trade|cannot withdraw/.test(rows) && Number(aq.depositUsdt) >= Number(aq.marginUsd) && Math.abs(Number(aq.marginUsd) - Number(aq.notionalUsd) / Number(aq.leverage)) < 0.02, rows);
    ok("Aster: empty wallet is blocked on Balance", ai?.status === "blocked" && ac.some((c: { name: string; ok: boolean }) => c.name === "Balance" && !c.ok) && !ac.some((c: { name: string; ok: boolean }) => (c.name === "Market" || c.name === "Price check" || c.name === "Size" || c.name === "Aster setup") && !c.ok), ac.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string; detail: string }) => `${c.name}: ${c.detail}`).join("; "));
    const al = await call("prepare_perp_order", { venue: "aster", symbol: "ETH", side: "short", margin_usd: 5, leverage: 40 });
    ok("Aster: leverage over the cap is blocked", (al.structuredContent?.intent?.checks ?? []).some((c: { name: string; ok: boolean }) => c.name === "Leverage" && !c.ok));
    const as = await call("prepare_perp_order", { venue: "aster", symbol: "BTC", side: "long", margin_usd: 1, leverage: 2 });
    ok("Aster: under the 5 USDT minimum is blocked", (as.structuredContent?.intent?.checks ?? []).some((c: { name: string; ok: boolean }) => c.name === "Size" && !c.ok));
    const ax = await call("prepare_close_position", { venue: "aster", symbol: "BTC" });
    ok("Aster: close card, no position on an empty account", ax.structuredContent?.intent?.quote?.venue === "Aster" && (ax.structuredContent?.intent?.checks ?? []).some((c: { name: string; ok: boolean }) => c.name === "Position" && !c.ok), ax.structuredContent?.intent?.reason ?? ax.content?.[0]?.text?.slice(0, 120));
    const aw = await call("prepare_aster_withdraw", { amount: 10 });
    ok("Aster: withdraw card blocked with no Aster account", aw.structuredContent?.intent?.kind === "lend_withdraw" && aw.structuredContent?.intent?.status === "blocked", aw.structuredContent?.intent?.reason ?? aw.content?.[0]?.text?.slice(0, 120));
  } else {
    ok("Aster: trading off, the order is refused and nothing is prepared", !ao.structuredContent?.intent && /not on/i.test(ao.content?.[0]?.text ?? ""), ao.content?.[0]?.text?.slice(0, 120));
  }
})());

// partners and points
const pr =await call("partners", { name: "renaiss" });
ok("partners: Renaiss card", pr.structuredContent?.view === "partner" && pr.structuredContent?.partner?.id === "renaiss");
const pa = await call("partners", {});
ok("partners: list", (pa.structuredContent?.partners ?? []).length >= 10);
const pt = await call("points");
ok("points: code and invite link", /\?ref=[a-z0-9]+$/.test(pt.structuredContent?.inviteUrl ?? ""), pt.content?.[0]?.text?.slice(0, 120));
const pp = await api("/api/app/points");
ok("points page API", pp.status === 200 && typeof pp.body.me?.total === "number" && Array.isArray(pp.body.board), JSON.stringify(pp.body.me?.split));
ok("instructions mention partners", /Renaiss/.test(init.result?.instructions ?? ""));

await Promise.all(LANES);
console.log(`\nTOTAL ${passes} passed, ${fails} failed`);
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
