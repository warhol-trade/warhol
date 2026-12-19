// Assemble the edge upload from the Next build: public/, .next/static and the prerendered pages.
// Writes dist/ and wrangler.json (routes are generated from what is uploaded, so new public folders are picked up).
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const web = here + "../apps/web/";
const out = here + "dist/";
const zone = process.env.EDGE_ZONE || "warhol.trade";
if (!existsSync(web + ".next/static")) throw new Error("Build the web app first (npm run build -w @warhol/web)");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

cpSync(web + "public", out, { recursive: true });
cpSync(web + ".next/static", out + "_next/static", { recursive: true });
const app = web + ".next/server/app/";
const PAGES = { "index.html": "index.html", "login.html": "login.html", "terms.html": "terms.html", "privacy.html": "privacy.html" };
for (const [from, to] of Object.entries(PAGES)) copyFileSync(app + from, out + to);
copyFileSync(app + "app.html", out + "app.html");
mkdirSync(out + "app");
for (const f of readdirSync(app + "app").filter((f) => f.endsWith(".html"))) copyFileSync(app + "app/" + f, out + "app/" + f);
mkdirSync(out + "docs", { recursive: true });
for (const f of readdirSync(app + "docs").filter((f) => f.endsWith(".html"))) copyFileSync(app + "docs/" + f, out + "docs/" + f);
for (const f of ["icon.png", "apple-icon.png", "favicon.ico", "opengraph-image.png", "twitter-image.png", "robots.txt"])
  if (existsSync(app + f + ".body")) copyFileSync(app + f + ".body", out + f);

writeFileSync(out + "_headers", [
  "/_next/static/*", "  Cache-Control: public, max-age=31536000, immutable", "",
  "/pov/*", "  Cache-Control: public, max-age=604800", "",
  "/*.html", "  Cache-Control: public, max-age=0, must-revalidate", "",
  "/", "  Cache-Control: public, max-age=0, must-revalidate", "",
  // the same browser-security headers the origin's Caddy adds (pages served from here never reach it)
  "/*", "  Strict-Transport-Security: max-age=31536000; includeSubDomains", "  Content-Security-Policy: frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  "  X-Frame-Options: SAMEORIGIN", "  X-Content-Type-Options: nosniff", "  Referrer-Policy: strict-origin-when-cross-origin", "",
].join("\n"));

// routes: one per top-level entry, plus the pages; everything else stays on the origin
const routes = new Set(["/", "/login", "/terms", "/privacy", "/app", "/app/*", "/docs/*"]);
for (const name of readdirSync(out)) {
  if (name.startsWith("_") && name !== "_next") continue;
  if (name.endsWith(".html")) continue;
  if (name === "_next") { routes.add("/_next/static/*"); continue; }
  routes.add(statSync(out + name).isDirectory() ? `/${name}/*` : `/${name}*`);
}
const config = {
  name: "warhol-edge",
  main: "worker.js",
  compatibility_date: "2026-12-01",
  workers_dev: false,
  preview_urls: false,
  assets: { directory: "dist", binding: "ASSETS", html_handling: "auto-trailing-slash", not_found_handling: "none", run_worker_first: ["/", "/login", "/terms", "/privacy", "/app", "/app/*", "/docs/*"] },
  routes: [...routes].map((p) => ({ pattern: zone + p, zone_name: zone })),
};
writeFileSync(here + "wrangler.json", JSON.stringify(config, null, 2));
const count = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(d + e.name + "/") : 1), 0);
console.log(`edge: ${count(out)} files, ${routes.size} routes`);
