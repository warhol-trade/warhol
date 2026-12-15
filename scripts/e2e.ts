// End to end as an MCP client would: DCR -> wallet sign-in -> consent -> token -> MCP tools.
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
const TIMES: [string, number][] = [];
const call = async (name: string, args: unknown = {}) => { const t0 = Date.now(); const r = await rpc("tools/call", { name, arguments: args }); TIMES.push([name, Date.now() - t0]); return r.result ?? r.error; };
process.on("exit", () => { if (!process.env.E2E_TIMES) return; const by = new Map<string, number[]>(); for (const [n, ms] of TIMES) by.set(n, [...(by.get(n) ?? []), ms]);
  const rows = [...by].map(([n, a]) => { const s = [...a].sort((x, y) => x - y); return [n, a.length, s[Math.floor(s.length / 2)], s[s.length - 1]] as const; }).sort((x, y) => y[3] - x[3]);
  console.log("\nTIMES tool calls median_ms max_ms"); for (const r of rows) console.log("TIMES", ...r); });
// A new account can already have an extensive relationship with its assistant.
const fresh = await call("agent_pov");
assert(typeof fresh.structuredContent.card.pay === "number" && fresh.structuredContent.card.top.length === 3, "every card is full: salary and three apps");
const fromMemory = await call("agent_pov", { fresh: true,
  type_code: "STOP", type_runner_up: "ALFA", skill_estimates: { risk_control: 93, thesis_depth: 87 },
  interests: [{ name: "Pendle", mentions: 3 }], recurring_topic: "Liquidity risk",
});
const memory = fromMemory.structuredContent.card;
assert.equal(memory.type.code, "STOP");
assert.equal(memory.scores[3], 0.93);
assert.equal(memory.scores[4], 0.87);
assert.equal(memory.role, "Portfolio risk analyst");
assert.equal(memory.top[0].name, "Pendle");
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

// ---------- Agent POV ----------
const prompts = await rpc("prompts/list");
assert(prompts.result?.prompts.some((p: { name: string }) => p.name === "pov"), "POV prompt is discoverable");
const prompt = await rpc("prompts/get", { name: "pov" });
assert.match(prompt.result.messages[0].content.text, /POV card/);
const styledPrompt = await rpc("prompts/get", { name: "card", arguments: { request: "in Korean, ink, square" } });
assert.match(styledPrompt.result.messages[0].content.text, /Korean, ink, square/);
const minimal = await call("agent_pov");
assert.equal(minimal.structuredContent?.card?.lang, "en", "POV works with no arguments");
assert(minimal.content[0].text.includes("/c/" + minimal.structuredContent.card.id));
// a second ask within the week returns the same card, so a person sees the same answer in every chat
const again = await call("agent_pov", { type_code: "WTF?", salary_usd_month: 99999 });
assert.equal(again.structuredContent.card.id, minimal.structuredContent.card.id, "same card within the week");
assert.equal(again.structuredContent.card.pay, minimal.structuredContent.card.pay);
const pt = await call("agent_pov_types"); console.log("pov types", JSON.parse(pt.content[0].text).types.length);
const pov = await call("agent_pov", { fresh: true,
  lang: "ko", ratio: "4:5", chats_read: 120, type_code: "STOP", type_runner_up: "ALFA", recurring_topic: "SOL 펀딩비", topic_mentions: 23,
  best_question: "SOL 펀딩비가 음수로 바뀌면 어떤 World 마켓이 돈이 돼?", best_question_tool: "market_gap",
  dumbest_question: "방금 거래 취소할 수 있어?", dumbest_note: "새벽 3:12에 질문",
  interests: [{ name: "Phoenix", mentions: 12 }, { name: "Jupiter", mentions: 7 }, { name: "Hyperliquid", mentions: 4 }],
});
const pc = pov.structuredContent?.card;
console.log("pov", pov.isError ? pov.content[0].text : pov.content[0].text.slice(0, 220));
console.log("pov card", pc?.type?.code, pc?.lang, pc?.scores?.join(","), pc?.top?.map((p: { name: string; share: number }) => p.name + " " + p.share + "%").join(", "), "| gems", pc?.gems?.map((g: { name: string }) => g.name).join(", "));
const povUri = tools.result.tools.find((t: { name: string }) => t.name === "agent_pov")?._meta?.ui?.resourceUri;
const res = await rpc("resources/read", { uri: povUri });
// a chat app that cached an older widget address (ChatGPT does) still gets the current widget
for (const old of ["ui://warhol/pov-0000000000.html", "ui://warhol/card-1.html"]) {
  const r = await rpc("resources/read", { uri: old });
  assert((r.result?.contents?.[0]?.text ?? "").length > 1000, "old widget address " + old + " answered");
} console.log("pov widget", povUri, (res.result?.contents?.[0]?.text ?? "").length, "chars");
const pg = await fetch(`${U}/c/${pc?.id}`); const ph = await pg.text(); console.log("pov page", pg.status, ph.includes("pov-data") ? "has card" : ph.slice(0, 80));
const img = await fetch(`${U}/pov/types/${pc?.type?.img}.webp`); console.log("pov image", img.status, img.headers.get("content-type"));

assert.equal(pc?.lang, "ko");
assert.equal(pg.status, 200);
assert(ph.includes("pov-data"));
assert.equal(img.status, 200);

assert.equal(pc.ratio ?? "16:9", "16:9"); // one shape: the card is always 16:9
assert.match(ph, /name="twitter:card" content="summary_large_image"/);
assert.match(ph, /property="og:image" content="https?:/);
for (const [ratio, width, height] of [["1.91:1",1200,630],["16:9",1600,900],["1:1",1080,1080],["4:5",1080,1350],["9:16",1080,1920]] as const) {
  const image = await fetch(`${U}/c/${pc.id}/image.png?ratio=${encodeURIComponent(ratio)}&print=ink`, { headers: { "user-agent": "Twitterbot/1.0" } });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  const png = Buffer.from(await image.arrayBuffer());
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
}
