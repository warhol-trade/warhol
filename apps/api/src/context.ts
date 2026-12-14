import { AsyncLocalStorage } from "node:async_hooks";
import type { MiddlewareHandler } from "hono";

/** Per-request cookie jar: route code reads/sets cookies without touching Hono, like Next's cookies(). */
type Jar = { incoming: Map<string, string>; outgoing: string[] };
const als = new AsyncLocalStorage<Jar>();

function parse(header: string | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!m.has(k)) m.set(k, decodeURIComponent(part.slice(i + 1).trim()));
  }
  return m;
}

function jar(): Jar {
  const j = als.getStore();
  if (!j) throw new Error("cookies used outside a request");
  return j;
}

export const cookies = {
  get: (name: string) => jar().incoming.get(name),
  set(name: string, value: string, o: { httpOnly?: boolean; secure?: boolean; maxAge?: number; path?: string; sameSite?: string }) {
    const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${o.path ?? "/"}`];
    if (o.maxAge !== undefined) parts.push(`Max-Age=${o.maxAge}`);
    if (o.httpOnly) parts.push("HttpOnly");
    if (o.secure) parts.push("Secure");
    parts.push(`SameSite=${o.sameSite === "strict" ? "Strict" : o.sameSite === "none" ? "None" : "Lax"}`);
    jar().outgoing.push(parts.join("; "));
  },
  delete(name: string) {
    jar().outgoing.push(`${name}=; Path=/; Max-Age=0`);
  },
};

/** Opens the cookie jar for the request and writes any cookies the route set onto its response. */
export const cookieContext: MiddlewareHandler = async (c, next) => {
  const j: Jar = { incoming: parse(c.req.header("cookie") ?? null), outgoing: [] };
  await als.run(j, next);
  if (j.outgoing.length) {
    const res = new Response(c.res.body, c.res); // redirect responses have read-only headers
    for (const s of j.outgoing) res.headers.append("set-cookie", s);
    c.res = res;
  }
};
