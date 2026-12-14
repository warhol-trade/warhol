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
const tools = await rpc("tools/list");
console.log("tools", tools.result?.tools?.map((t: { name: string; _meta?: { ui?: { visibility?: string[] } } }) => t.name + (t._meta?.ui?.visibility ? `[${t._meta.ui.visibility}]` : "")).join(", "));
const call = async (name: string, args: unknown = {}) => { const r = await rpc("tools/call", { name, arguments: args }); return r.result ?? r.error; };

let fails = 0;
const ok = (name: string, cond: boolean, detail = "") => { console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); if (!cond) fails++; };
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
ok("Venus lend card on BNB Chain", vq?.venue === "Venus" && vq?.chainId === 56 && vq?.supplyApyPct > 0, `${vq?.supplyApyPct}% ${vd.structuredContent?.intent?.status ?? vd.content?.[0]?.text?.slice(0, 120)}`);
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
const pfId = /market (\d+)/.exec(pfRow?.sub ?? "")?.[1];
const pfb = await call("prepare_bet", { venue: "predict.fun", market_id: pfId, side: "yes", usd: 2 });
const pfq = pfb.structuredContent?.intent;
ok("predict.fun bet card", pfq?.quote?.venue === "predict.fun" && pfq?.quote?.price > 0, `${pfq?.status} at ${pfq?.quote?.price} (${pfq?.checks?.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string }) => c.name).join(", ") || pfb.content?.[0]?.text?.slice(0, 140)})`);

// partners and points
const pr = await call("partners", { name: "renaiss" });
ok("partners: Renaiss card", pr.structuredContent?.view === "partner" && pr.structuredContent?.partner?.id === "renaiss");
const pa = await call("partners", {});
ok("partners: list", (pa.structuredContent?.partners ?? []).length >= 10);
const pt = await call("points");
ok("points: code and invite link", /\?ref=[a-z0-9]+$/.test(pt.structuredContent?.inviteUrl ?? ""), pt.content?.[0]?.text?.slice(0, 120));
const pp = await api("/api/app/points");
ok("points page API", pp.status === 200 && typeof pp.body.me?.total === "number" && Array.isArray(pp.body.board), JSON.stringify(pp.body.me?.split));
ok("instructions mention partners", /Renaiss/.test(init.result?.instructions ?? ""));

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
