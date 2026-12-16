// A live MCP session as the QA wallet, the way an AI app connects: sign in, OAuth register/authorize/token, then MCP calls.
// BASE=https://warhol.trade npx tsx scripts/qa-live-session.ts. Key: ~/.config/warhol/qa-wallet-ed25519.pem (read, never printed).
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash, randomBytes } from "node:crypto";
const U = process.env.BASE!;
const j = (r: Response) => r.json();
const b58 = (b: Buffer) => { const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"; let n = BigInt("0x" + b.toString("hex")); let s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x === 0) s = "1" + s; else break; } return s; };

import { createPrivateKey, createPublicKey } from "node:crypto"; import { readFileSync } from "node:fs";
const privateKey = createPrivateKey(readFileSync(process.env.HOME + "/.config/warhol/qa-wallet-ed25519.pem")); const publicKey = createPublicKey(privateKey);
const addr = b58(Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url"));

const reg = await j(await fetch(`${U}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "warhol qa live", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }) }));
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
const call = async (name: string, args: unknown = {}) => { const r = await rpc("tools/call", { name, arguments: args }); return r.result ?? r.error; };
const w = await call("wallet", {});
console.log("WALLET", String(w?.content?.[0]?.text).slice(0, 400));
