// End to end as an MCP client would: DCR -> wallet sign-in -> consent -> token -> MCP tools.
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
const w = await call("wallet"); console.log("wallet", w.content?.[0]?.text?.slice(0, 160));
const pm = await call("perp_markets", { symbols: ["SOL", "BONK"] }); console.log("perp_markets", pm.content?.[0]?.text?.slice(0, 220));
const tr = await call("trending", { network: "solana", limit: 3 }); console.log("trending", tr.isError ? tr.content[0].text : tr.content?.[0]?.text?.slice(0, 200));
const tk = await call("token_research", { query: "bonk" }); console.log("token_research", tk.content?.[0]?.text?.slice(0, 200));
const po = await call("prepare_perp_order", { symbol: "SOL", side: "long", margin_usd: 2, leverage: 3 });
console.log("perp", po.structuredContent?.intent?.status, "|", po.content?.[0]?.text?.slice(0, 420));
const f = po.structuredContent?.intent?.quote?.funding; console.log("funding", f?.totalUsd, f?.solana?.send, "anyChain", f?.anyChain?.address, f?.anyChain?.chains?.length, "qr", !!f?.solana?.qrSvg);
const sw = await call("prepare_swap", { from: "USDC", to: "BONK", amount: 5, amount_in: "usd" });
console.log("swap", sw.structuredContent?.intent?.status, "|", sw.content?.[0]?.text?.slice(0, 300));
console.log("swap checks", JSON.stringify(sw.structuredContent?.intent?.checks?.map((c: {name:string;ok:boolean;detail:string}) => c.name + ":" + c.ok + ":" + c.detail)));
const st = await call("prepare_stake", { sol_amount: 0.1 });
console.log("stake", st.structuredContent?.intent?.status, "|", st.content?.[0]?.text?.slice(0, 200));
const junk = await call("prepare_swap", { from: "USDC", to: "zzqqxxnotatoken", amount: 5 }); console.log("junk", junk.content?.[0]?.text?.slice(0, 120));
const rc = await call("recheck_intent", { intent_id: po.structuredContent.intent.id }); console.log("recheck", rc.structuredContent?.intent?.status, rc.structuredContent?.intent?.id !== po.structuredContent.intent.id);
const dep = await call("deposit"); console.log("deposit", dep.content?.[0]?.text?.slice(0, 260));
const w2 = await call("wallet"); console.log("wallet", w2.content?.[0]?.text?.slice(0, 160));
const ln = await call("prepare_launch", { name: "Warhol Test", ticker: "WTEST", description: "test", dev_buy_sol: 0.01 });
console.log("launch", ln.structuredContent?.intent?.status, "|", ln.content?.[0]?.text?.slice(0, 260));
const lnBad = await call("prepare_launch", { name: "x", ticker: "TOO LONG TICKER" }); console.log("launch bad", lnBad.content?.[0]?.text?.slice(0, 120));
const ch = await call("chart", { coin: "SOL", interval: "1h", bars: 60, indicators: ["ema:20", "bb:20", "rsi:14", "macd"] });
console.log("chart", ch.isError ? ch.content[0].text : ch.content?.[0]?.text?.slice(0, 300), "overlays", ch.structuredContent?.overlays?.length, "panes", ch.structuredContent?.panes?.length);
const lr = await call("lending_rates", { symbols: ["USDC", "SOL", "JITOSOL"] }); console.log("lending", lr.content?.[0]?.text?.slice(0, 300));
const pl = await call("prepare_lend", { symbol: "USDC", amount: 5 }); console.log("lend", pl.structuredContent?.intent?.status, "|", pl.content?.[0]?.text?.slice(0, 200));
