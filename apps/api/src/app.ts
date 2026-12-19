/**
 * Warhol API: MCP, OAuth, the wallet app's API and the automation tick. Framework-light (Hono on Node),
 * stateless (sessions are signed cookies, everything else is in Postgres), so it can run as many copies as needed.
 */
import { Hono } from "hono";
import { timingSafeEqual } from "node:crypto";
import { sql } from "@warhol/core/db";
import { flushMeter, installMeter } from "@warhol/core/meter";

installMeter();
import { cookieContext } from "./context";
import * as r_well_known_oauth_authorization_server from "./routes/well-known-oauth-authorization-server";
import * as r_well_known_oauth_protected_resource from "./routes/well-known-oauth-protected-resource";
import * as r_api_app_addresses from "./routes/api-app-addresses";
import * as r_api_app_agents from "./routes/api-app-agents";
import * as r_api_app_apps from "./routes/api-app-apps";
import * as r_api_app_automations from "./routes/api-app-automations";
import * as r_api_app_intent from "./routes/api-app-intent";
import * as r_api_app_limits from "./routes/api-app-limits";
import * as r_api_app_profile from "./routes/api-app-profile";
import * as r_api_app_send from "./routes/api-app-send";
import * as boot from "./routes/api-app-boot";
import * as r_api_app_deposit from "./routes/api-app-deposit";
import * as r_api_app_points from "./routes/api-app-points";
import * as r_api_app_export_key from "./routes/api-app-export-key";
import * as r_api_app_state from "./routes/api-app-state";
import * as r_api_auth_logout from "./routes/api-auth-logout";
import * as r_api_auth_nonce from "./routes/api-auth-nonce";
import * as r_api_auth_privy from "./routes/api-auth-privy";
import * as r_api_auth_session from "./routes/api-auth-session";
import * as r_api_auth_verify from "./routes/api-auth-verify";
import * as r_api_coin_image_id from "./routes/api-coin-image-id";
import * as r_api_img from "./routes/api-img";
import * as r_api_internal_automations from "./routes/api-internal-automations";
import * as r_api_token_meta_id from "./routes/api-token-meta-id";
import * as r_oauth_authorize_decision from "./routes/oauth-authorize-decision";
import * as r_oauth_register from "./routes/oauth-register";
import * as r_oauth_revoke from "./routes/oauth-revoke";
import * as r_oauth_token from "./routes/oauth-token";
import * as r_mcp from "./routes/mcp";
import { povImage } from "./routes/pov-image";
import * as r_card_page from "./routes/card-page";

type Handler = (...args: never[]) => Response | Promise<Response>;
/** Route modules keep their Next-style signatures (req, { params }); some ignore the request. */
const call = (fn: Handler, ...args: unknown[]) => (fn as (...a: unknown[]) => Response | Promise<Response>)(...args);

export const app = new Hono();

// On Vercel, answer only requests that came through warhol.trade's Cloudflare Worker (it adds x-warhol-edge), so
// nobody can skip Cloudflare's protections, or spend the Vercel plan, by calling warhol-api.vercel.app directly.
const GATE = process.env.EDGE_GATE_SECRET ?? "";
app.use("*", async (c, next) => {
  if (GATE && process.env.VERCEL && new URL(c.req.url).pathname !== "/healthz") {
    const got = Buffer.from(c.req.header("x-warhol-edge") ?? ""), want = Buffer.from(GATE);
    if (got.length !== want.length || !timingSafeEqual(got, want)) return c.json({ error: "Use https://warhol.trade" }, 403);
  }
  return next();
});

/** Work to finish after the response is sent: Vercel keeps the function alive for it (its request context's
 *  waitUntil, what @vercel/functions calls); on our own server the Node process simply lives on. */
function afterResponse(work: Promise<unknown>) {
  const ctx = (globalThis as { [k: symbol]: { get?: () => { waitUntil?: (p: Promise<unknown>) => void } } | undefined })[Symbol.for("@vercel/request-context")]?.get?.();
  ctx?.waitUntil?.(work);
}

// count every request (except health checks) per day and kind, for the traction page. The writes run after the
// response goes out, so no request waits on them (from the Sydney server the database is ~200 ms away).
app.use("*", async (c, next) => {
  await next();
  const p = new URL(c.req.url).pathname;
  if (p === "/healthz") return;
  const route = p.startsWith("/mcp") ? "mcp" : p.startsWith("/api/") ? "api" : p.startsWith("/oauth") || p.startsWith("/.well-known") ? "oauth" : "other";
  afterResponse((async () => {
    await sql()`insert into api_hits (day, route, n) values (current_date, ${route}, 1) on conflict (day, route) do update set n = api_hits.n + 1`.catch(() => null);
    await flushMeter().catch(() => null);
  })());
});
app.use("*", cookieContext);

// Health for the deploy check and the load balancer.
app.get("/healthz", (c) => c.json({ ok: true }));
app.get("/c/:id/image.png", (c) => povImage(c.req.raw, c.req.param("id")));
app.get("/c/:id", (c) => call(r_card_page.GET, c.req.raw, { params: Promise.resolve({ id: c.req.param("id") }) }));

// ERC-8004 agent registration file (registration-v1): the agentURI Warhol registers on BNB Chain's IdentityRegistry
// 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432. Registered 15 Dec 2026 as agent 425056 (tx 0x1203a645…4016298).
const AGENT_REGISTRATION = {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: "Warhol",
  description: "1 MCP for all of crypto: a wallet inside Claude and ChatGPT. The AI researches and prepares trades, bets, launches, lending and staking on Solana and BNB Chain; the user confirms every move on a card.",
  image: "https://warhol.trade/icon.png",
  services: [
    { name: "MCP", endpoint: "https://warhol.trade/mcp", version: "2025-06-18" },
    { name: "web", endpoint: "https://warhol.trade" },
  ],
  x402Support: false,
  active: true,
  registrations: [{ agentId: 425056, agentRegistry: "eip155:56:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" }],
  supportedTrust: ["reputation"],
};
app.get("/.well-known/agent-registration.json", (c) => c.json(AGENT_REGISTRATION, 200, { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" }));

// Discovery aliases (previously next.config rewrites): clients probe these variants.
app.get("/.well-known/oauth-protected-resource/*", () => call(r_well_known_oauth_protected_resource.GET));
app.get("/.well-known/oauth-authorization-server/*", () => call(r_well_known_oauth_authorization_server.GET));
app.get("/mcp/.well-known/*", () => call(r_well_known_oauth_protected_resource.GET));
app.get("/.well-known/openid-configuration", () => call(r_well_known_oauth_authorization_server.GET));

app.on("GET", "/.well-known/oauth-authorization-server", (c) => call(r_well_known_oauth_authorization_server.GET, c.req.raw));
app.on("OPTIONS", "/.well-known/oauth-authorization-server", (c) => call(r_well_known_oauth_authorization_server.OPTIONS, c.req.raw));
app.on("GET", "/.well-known/oauth-protected-resource", (c) => call(r_well_known_oauth_protected_resource.GET, c.req.raw));
app.on("OPTIONS", "/.well-known/oauth-protected-resource", (c) => call(r_well_known_oauth_protected_resource.OPTIONS, c.req.raw));
app.on("DELETE", "/api/app/addresses", (c) => call(r_api_app_addresses.DELETE, c.req.raw));
app.on("POST", "/api/app/addresses", (c) => call(r_api_app_addresses.POST, c.req.raw));
app.on("DELETE", "/api/app/agents", (c) => call(r_api_app_agents.DELETE, c.req.raw));
app.on("POST", "/api/app/apps", (c) => call(r_api_app_apps.POST, c.req.raw));
app.on("POST", "/api/app/automations", (c) => call(r_api_app_automations.POST, c.req.raw));
app.on("POST", "/api/app/intent", (c) => call(r_api_app_intent.POST, c.req.raw));
app.on("POST", "/api/app/limits", (c) => call(r_api_app_limits.POST, c.req.raw));
app.on("POST", "/api/app/profile", (c) => call(r_api_app_profile.POST, c.req.raw));
app.on("POST", "/api/app/send", (c) => call(r_api_app_send.POST, c.req.raw));
app.get("/api/app/boot", () => boot.GET());
app.on("GET", "/api/app/deposit", (c) => call(r_api_app_deposit.GET, c.req.raw));
app.on("GET", "/api/app/points", (c) => call(r_api_app_points.GET, c.req.raw));
app.on("GET", "/api/app/export-key", (c) => call(r_api_app_export_key.GET, c.req.raw));
app.on("POST", "/api/app/export-key", (c) => call(r_api_app_export_key.POST, c.req.raw));
app.on("GET", "/api/app/state", (c) => call(r_api_app_state.GET, c.req.raw));
app.on("POST", "/api/auth/logout", (c) => call(r_api_auth_logout.POST, c.req.raw));
app.on("POST", "/api/auth/nonce", (c) => call(r_api_auth_nonce.POST, c.req.raw));
app.on("POST", "/api/auth/privy", (c) => call(r_api_auth_privy.POST, c.req.raw));
app.on("GET", "/api/auth/session", (c) => call(r_api_auth_session.GET, c.req.raw));
app.on("POST", "/api/auth/verify", (c) => call(r_api_auth_verify.POST, c.req.raw));
app.on("GET", "/api/coin-image/:id", (c) => call(r_api_coin_image_id.GET, c.req.raw, { params: Promise.resolve({ id: c.req.param("id") }) }));
app.on("GET", "/api/img", (c) => call(r_api_img.GET, c.req.raw));
app.on("GET", "/api/internal/automations", (c) => call(r_api_internal_automations.GET, c.req.raw));
app.on("POST", "/api/internal/automations", (c) => call(r_api_internal_automations.POST, c.req.raw));
app.on("GET", "/api/token-meta/:id", (c) => call(r_api_token_meta_id.GET, c.req.raw, { params: Promise.resolve({ id: c.req.param("id") }) }));
app.on("POST", "/oauth/authorize/decision", (c) => call(r_oauth_authorize_decision.POST, c.req.raw));
app.on("OPTIONS", "/oauth/register", (c) => call(r_oauth_register.OPTIONS, c.req.raw));
app.on("POST", "/oauth/register", (c) => call(r_oauth_register.POST, c.req.raw));
app.on("POST", "/oauth/revoke", (c) => call(r_oauth_revoke.POST, c.req.raw));
app.on("OPTIONS", "/oauth/token", (c) => call(r_oauth_token.OPTIONS, c.req.raw));
app.on("POST", "/oauth/token", (c) => call(r_oauth_token.POST, c.req.raw));
app.on("DELETE", "/mcp", (c) => call(r_mcp.DELETE, c.req.raw));
app.on("GET", "/mcp", (c) => call(r_mcp.GET, c.req.raw));
app.on("POST", "/mcp", (c) => call(r_mcp.POST, c.req.raw));

app.notFound((c) => c.json({ error: "not found" }, 404));
app.onError((e, c) => {
  console.error(new Date().toISOString(), c.req.method, new URL(c.req.url).pathname, e);
  return c.json({ error: "Something went wrong. Try again." }, 500);
});

