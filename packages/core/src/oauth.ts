import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { sql } from "./db";
import { env } from "./env";
import { sha256, token } from "./crypto";

export const SCOPE = "warhol";
export const ACCESS_TTL = 60 * 60; // 1h
export const REFRESH_TTL_DAYS = 60;

export const resourceUrl = () => `${env.publicUrl}/mcp`;

export function authServerMetadata() {
  const u = env.publicUrl;
  return {
    issuer: u,
    authorization_endpoint: `${u}/oauth/authorize`,
    token_endpoint: `${u}/oauth/token`,
    registration_endpoint: `${u}/oauth/register`,
    revocation_endpoint: `${u}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
    client_id_metadata_document_supported: true,
  };
}

export type Client = { clientId: string; name: string | null; redirectUris: string[] };

const okRedirect = (u: string) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.hostname === "localhost" || x.hostname === "127.0.0.1" || !["http:", "javascript:", "data:"].includes(x.protocol);
  } catch {
    return false;
  }
};

export async function registerClient(body: { redirect_uris?: unknown; client_name?: unknown }): Promise<Client> {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || !uris.every(okRedirect)) throw new Error("invalid_redirect_uri");
  // open registration (any MCP client may register): a cap on the total per hour stops anyone filling the table
  const [{ n }] = await sql()`select count(*)::int n from oauth_clients where created_at > now() - interval '1 hour' and client_id like 'wc_%'`;
  if (n >= 120) throw new Error("too many client registrations right now, try again in a few minutes");
  const clientId = `wc_${token(18)}`;
  const name = typeof body.client_name === "string" ? body.client_name.slice(0, 80) : null;
  await sql()`insert into oauth_clients (client_id, name, redirect_uris) values (${clientId}, ${name}, ${JSON.stringify(uris)})`;
  return { clientId, name, redirectUris: uris };
}

/** DCR clients come from our table; CIMD clients are an https URL serving their own metadata. */
export async function getClient(clientId: string): Promise<Client | null> {
  const rows = await sql()`select * from oauth_clients where client_id = ${clientId}`;
  if (rows[0] && !clientId.startsWith("https://")) {
    return { clientId, name: rows[0].name, redirectUris: rows[0].redirect_uris };
  }
  // a URL client id (Claude's metadata document): the copy saved in the last hour is used, so the consent page,
  // Allow and the token step never wait on the app's own server; an older copy is refreshed in the background
  if (rows[0] && clientId.startsWith("https://")) {
    const saved = { clientId, name: rows[0].name, redirectUris: rows[0].redirect_uris as string[] };
    if (Date.now() - new Date(rows[0].created_at).getTime() > 3600_000) void fetchClientDoc(clientId).catch(() => null);
    return saved;
  }
  if (clientId.startsWith("https://")) return fetchClientDoc(clientId).catch(() => null);
  return null;
}

async function fetchClientDoc(clientId: string): Promise<Client | null> {
  {
    try {
      const res = await fetch(clientId, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const doc = (await res.json()) as { client_id?: string; client_name?: string; redirect_uris?: string[] };
      if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) return null;
      const c = { clientId, name: doc.client_name ?? new URL(clientId).hostname, redirectUris: doc.redirect_uris.filter(okRedirect) };
      await sql()`insert into oauth_clients (client_id, name, redirect_uris) values (${clientId}, ${c.name}, ${JSON.stringify(c.redirectUris)})
        on conflict (client_id) do update set name = excluded.name, redirect_uris = excluded.redirect_uris, created_at = now()`;
      return c;
    } catch {
      return null;
    }
  }
  return null;
}

/** A friendly name for the consent screen and the website's connected list. */
export function clientLabel(c: Client): string {
  const all = `${c.name ?? ""} ${c.redirectUris.join(" ")} ${c.clientId}`.toLowerCase();
  if (all.includes("claude")) return "Claude";
  if (all.includes("chatgpt") || all.includes("openai")) return "ChatGPT";
  if (all.includes("cursor")) return "Cursor";
  return c.name || "An AI app";
}

export async function issueCode(p: { clientId: string; userId: string; redirectUri: string; codeChallenge: string; scope: string | null; resource: string | null }) {
  const code = token(32);
  await sql()`insert into oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at)
    values (${sha256(code)}, ${p.clientId}, ${p.userId}, ${p.redirectUri}, ${p.codeChallenge}, ${p.scope}, ${p.resource}, now() + interval '5 minutes')`;
  return code;
}

async function accessToken(userId: string, clientId: string, scope: string) {
  return new SignJWT({ sub: userId, client_id: clientId, scope, typ: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(env.publicUrl)
    .setAudience(resourceUrl())
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL}s`)
    .sign(env.sessionSecret);
}

async function tokenPair(userId: string, clientId: string, scope: string) {
  const refresh = token(32);
  await sql()`insert into oauth_refresh (token_hash, client_id, user_id, scope, expires_at)
    values (${sha256(refresh)}, ${clientId}, ${userId}, ${scope}, now() + make_interval(days => ${REFRESH_TTL_DAYS}))`;
  return {
    access_token: await accessToken(userId, clientId, scope),
    token_type: "Bearer",
    expires_in: ACCESS_TTL,
    refresh_token: refresh,
    scope,
  };
}

export class OAuthError extends Error {
  constructor(public code: string, msg?: string) { super(msg ?? code); }
}

export async function exchangeCode(f: URLSearchParams) {
  const code = f.get("code") ?? "", verifier = f.get("code_verifier") ?? "", clientId = f.get("client_id") ?? "", redirectUri = f.get("redirect_uri") ?? "";
  const rows = await sql()`update oauth_codes set used = true where code_hash = ${sha256(code)} and used = false and expires_at > now() returning *`;
  const c = rows[0];
  if (!c) throw new OAuthError("invalid_grant", "code is invalid, used or expired");
  if (c.client_id !== clientId) throw new OAuthError("invalid_grant", "client mismatch");
  if (redirectUri && c.redirect_uri !== redirectUri) throw new OAuthError("invalid_grant", "redirect_uri mismatch");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  if (!verifier || challenge !== c.code_challenge) throw new OAuthError("invalid_grant", "PKCE verification failed");
  return tokenPair(c.user_id, clientId, c.scope || SCOPE);
}

export async function refresh(f: URLSearchParams) {
  const rt = f.get("refresh_token") ?? "", clientId = f.get("client_id") ?? "";
  const rows = await sql()`update oauth_refresh set revoked = true where token_hash = ${sha256(rt)} and revoked = false and expires_at > now() returning *`;
  const r = rows[0];
  if (!r || (clientId && r.client_id !== clientId)) throw new OAuthError("invalid_grant", "refresh token is invalid");
  return tokenPair(r.user_id, r.client_id, r.scope || SCOPE);
}

export async function revoke(tok: string) {
  await sql()`update oauth_refresh set revoked = true where token_hash = ${sha256(tok)}`;
}

export async function revokeClientForUser(userId: string, clientId: string) {
  await sql()`update oauth_refresh set revoked = true where user_id = ${userId} and client_id = ${clientId}`;
  await sql()`delete from agent_links where user_id = ${userId} and client_id = ${clientId}`;
}

export type AccessClaims = { userId: string; clientId: string; scope: string };

export async function verifyAccess(bearer: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(bearer, env.sessionSecret, { issuer: env.publicUrl, audience: resourceUrl() });
    if (payload.typ !== "access" || typeof payload.sub !== "string") return null;
    // tokens of a disconnected app stop working at once, not after an hour
    const live = await sql()`select 1 from agent_links where user_id = ${payload.sub} and client_id = ${payload.client_id as string}`;
    if (!live[0]) return null;
    return { userId: payload.sub, clientId: payload.client_id as string, scope: (payload.scope as string) ?? SCOPE };
  } catch {
    return null;
  }
}

export async function linkAgent(userId: string, c: Client) {
  await sql()`insert into agent_links (user_id, client_id, client_name) values (${userId}, ${c.clientId}, ${clientLabel(c)})
    on conflict (user_id, client_id) do update set client_name = excluded.client_name, last_used_at = now()`;
}

export async function touchAgent(userId: string, clientId: string) {
  await sql()`update agent_links set last_used_at = now() where user_id = ${userId} and client_id = ${clientId}`;
}

export async function listAgents(userId: string) {
  const rows = await sql()`select client_id, client_name, last_used_at from agent_links where user_id = ${userId} order by last_used_at desc`;
  return rows.map((r) => ({ clientId: r.client_id as string, name: r.client_name as string, lastUsedAt: new Date(r.last_used_at).toISOString() }));
}
