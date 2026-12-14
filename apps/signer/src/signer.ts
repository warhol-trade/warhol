/**
 * warhol-signer: the only process that holds WALLET_MASTER_KEY and GAS_SPONSOR_KEY.
 * Listens on a Unix socket (no network port). Every signature is checked against the policy in
 * @warhol/core/signer (checkScope): an executing intent of that user, inside their limits, read
 * from the database at signing time. Private keys are decrypted per request and zeroed after.
 *
 *   POST /address        { who }                          -> { address }
 *   POST /sign           { who, scope, kind, payloads[] } -> { signatures[] }   (base64)
 *   POST /create-wallet  { userId }                       -> { address }
 *   POST /evm-address    { who }                          -> { address }   (the user's EVM address, or the EVM gas tank's)
 *   POST /create-evm-wallet { userId }                    -> { address }   (idempotent)
 *   /sign also takes kind evm_tx | evm_typed | evm_message (see @warhol/core/evm-sign for the rules)
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { chmodSync, existsSync, unlinkSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { localBackend, type SignKind, type SignScope, type Who } from "@warhol/core/signer";
import { EVM_KINDS, type EvmSignKind } from "@warhol/core/evm-sign";

const SOCKET = process.env.SIGNER_LISTEN ?? "/run/warhol-signer/signer.sock";
const MAX_BODY = 256 * 1024;
const MAX_PAYLOADS = 8;

function who(v: unknown): Who {
  const o = v as Record<string, unknown> | null;
  if (o && o.tank === true) return { tank: true };
  if (o && typeof o.userId === "string" && /^usr_[A-Za-z0-9_-]{4,64}$/.test(o.userId)) return { userId: o.userId };
  throw new Error("bad who");
}
function scope(v: unknown): SignScope {
  const o = v as Record<string, unknown> | null;
  if (o && o.read === true) return { read: true };
  if (o && typeof o.intentId === "string" && /^int_[A-Za-z0-9_-]{4,64}$/.test(o.intentId)) return { intentId: o.intentId };
  throw new Error("bad scope");
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error("body too large");
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function send(res: ServerResponse, code: number, j: unknown) {
  const s = JSON.stringify(j);
  res.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(s) }).end(s);
}

const handle = async (req: IncomingMessage, res: ServerResponse) => {
  const started = Date.now();
  let log: Record<string, unknown> = { path: req.url };
  try {
    if (req.method === "GET" && req.url === "/healthz") return send(res, 200, { ok: true });
    if (req.method !== "POST") return send(res, 405, { error: "method" });
    const b = await body(req);
    if (req.url === "/address") {
      const w = who(b.who);
      log = { ...log, who: w };
      return send(res, 200, { address: await localBackend.addressOf(w) });
    }
    if (req.url === "/create-wallet") {
      const w = who({ userId: b.userId });
      log = { ...log, who: w };
      return send(res, 200, { address: await localBackend.createWallet((w as { userId: string }).userId) });
    }
    if (req.url === "/evm-address") {
      const w = who(b.who);
      log = { ...log, who: w };
      return send(res, 200, { address: await localBackend.evmAddressOf(w) });
    }
    if (req.url === "/create-evm-wallet") {
      const w = who({ userId: b.userId });
      log = { ...log, who: w };
      return send(res, 200, { address: await localBackend.createEvmWallet((w as { userId: string }).userId) });
    }
    if (req.url === "/export-key") {
      const w = who({ userId: b.userId });
      // the signer's own brake, whatever the database says: few exports per user, and few in total, per window
      const uid = (w as { userId: string }).userId, now = Date.now();
      while (EXPORTS.length && now - EXPORTS[0].at > 86_400_000) EXPORTS.shift();
      if (EXPORTS.filter((x) => x.uid === uid).length >= 3) throw new Error("Signer: export limit for this wallet today");
      if (EXPORTS.filter((x) => now - x.at < 3_600_000).length >= 20) throw new Error("Signer: export limit reached, try later");
      EXPORTS.push({ uid, at: now });
      const grant = typeof b.grantId === "string" ? b.grantId : "";
      const which = b.which === "evm" ? "evm" : "solana";
      log = { ...log, who: w, grant, which };
      const key = await localBackend.exportKey((w as { userId: string }).userId, grant, which);
      log.ok = true;
      return send(res, 200, { key });
    }
    if (req.url === "/sign") {
      const w = who(b.who), s = scope(b.scope);
      const evm = EVM_KINDS.includes(b.kind as EvmSignKind) ? (b.kind as EvmSignKind) : null;
      const kind = b.kind === "transaction" || b.kind === "message" ? (b.kind as SignKind) : null;
      if (!kind && !evm) throw new Error("bad kind");
      if (!Array.isArray(b.payloads) || !b.payloads.length || b.payloads.length > MAX_PAYLOADS) throw new Error("bad payloads");
      const payloads = b.payloads.map((p) => {
        if (typeof p !== "string") throw new Error("bad payload");
        return new Uint8Array(Buffer.from(p, "base64"));
      });
      log = { ...log, who: w, scope: s, kind: kind ?? evm, n: payloads.length };
      const sigs = evm ? await localBackend.signEvm(w, s, evm, payloads) : await localBackend.sign(w, s, kind!, payloads);
      log.ok = true;
      return send(res, 200, { signatures: sigs.map((x) => Buffer.from(x).toString("base64")) });
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    const msg = (e as Error).message.slice(0, 200);
    log.error = msg;
    // policy refusals and bad requests are 403/400; never echo key material (none is in these messages)
    send(res, msg.startsWith("Signer:") ? 403 : 400, { error: msg.startsWith("Signer:") ? msg : `Signer: ${msg}` });
  } finally {
    if (req.url !== "/healthz") console.log(JSON.stringify({ at: new Date().toISOString(), ms: Date.now() - started, ...log }));
  }
};
/** Key exports this process served in the last day (kept in memory: a restart resets it, the DB keeps the log). */
const EXPORTS: { uid: string; at: number }[] = [];
const server = createServer(handle);
server.requestTimeout = 30_000;

// Optional second door for the API on Vercel: 127.0.0.1 only (reached through the Cloudflare Tunnel), and every
// request must carry the shared token. The same policy checks apply as on the socket.
const HTTP_PORT = Number(process.env.SIGNER_HTTP_PORT ?? 0), TOKEN = process.env.SIGNER_TOKEN ?? "";
const http = HTTP_PORT && TOKEN.length >= 32 ? createServer((req, res) => {
  const got = Buffer.from(String(req.headers.authorization ?? "")), want = Buffer.from("Bearer " + TOKEN);
  if (got.length !== want.length || !timingSafeEqual(got, want)) { console.log(JSON.stringify({ at: new Date().toISOString(), path: req.url, error: "bad token" })); return send(res, 401, { error: "Signer: not allowed" }); }
  return handle(req, res);
}) : null;
if (http) { http.requestTimeout = 30_000; http.listen(HTTP_PORT, "127.0.0.1", () => console.log(`warhol-signer also on 127.0.0.1:${HTTP_PORT} (token)`)); }

if (existsSync(SOCKET)) unlinkSync(SOCKET);
server.listen(SOCKET, () => {
  chmodSync(SOCKET, 0o660); // owner (warhol-signer) and its group (ubuntu, the app user) only
  console.log(`warhol-signer listening on ${SOCKET}`);
});
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { http?.close(); server.close(() => process.exit(0)); });
