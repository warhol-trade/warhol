// Collects real tool results for warhol.trade/cards and the tool list for warhol.trade/features: BASE=https://preview.warhol.trade npx tsx scripts/card-samples.ts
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

import { writeFileSync } from "node:fs";
const toolList = (tools.result?.tools ?? []).map((t: any) => ({ name: t.name, title: t.title ?? t.annotations?.title ?? t.name, description: t.description, inputSchema: t.inputSchema, readOnly: Boolean(t.annotations?.readOnlyHint), appOnly: (t._meta?.ui?.visibility ?? []).length === 1 && t._meta.ui.visibility[0] === "app" }));
writeFileSync("apps/web/lib/warhol-tools.json", JSON.stringify({ asOf: new Date().toISOString(), instructions: init.result?.instructions ?? "", tools: toolList }, null, 1));
console.log("tools", toolList.length);
if (process.argv[2] === "--tools") process.exit(0);

const w: any = await call("wallet");
const evm = w?.structuredContent?.evm;
type S = { key: string; group: string; title: string; ask: string; tool: string; args: Record<string, unknown> };
const S: S[] = JSON.parse((await import("node:fs")).readFileSync("scripts/card-samples.list.json", "utf8"));
const out: any[] = [];
for (const s of S) {
  await new Promise((r) => setTimeout(r, 1200));
  const r: any = await call(s.tool, s.args);
  const sc = r?.structuredContent;
  if (!sc?.view) { console.log("NO CARD", s.key, JSON.stringify(r).slice(0, 200)); continue; }
  // intent cards come back blocked (the test wallet is empty): shown as a funded wallet sees them, marked sample
  if (sc.view === "intent" && sc.intent) {
    sc.intent.checks = (sc.intent.checks ?? []).map((c: any) => (["Balance", "Fees"].includes(c.name) && !c.ok ? { ...c, ok: true, detail: "Sample: a funded wallet passes this check" } : c));
    if (sc.intent.checks.every((c: any) => c.ok)) { sc.intent.status = "needs_confirmation"; sc.intent.reason = null; }
    sc.intent.expiresAt = null;
  }
  out.push({ ...s, result: { structuredContent: sc, content: (r.content ?? []).slice(0, 1) } });
  console.log("ok", s.key, sc.view, sc.intent?.status ?? "");
}
// the test wallet's own addresses become text that cannot receive money, so no one sends to them from the site
let txt = JSON.stringify({ asOf: new Date().toISOString(), samples: out });
const solA = w.structuredContent?.address as string | undefined, evmA = evm?.address as string | undefined;
if (solA) txt = txt.split(solA).join("Your-Solana-address");
if (evmA) txt = txt.split(evmA).join("Your-EVM-address").split(evmA.toLowerCase()).join("Your-EVM-address");
writeFileSync("apps/web/lib/card-samples.json", txt);
console.log("samples", out.length, "of", S.length);
