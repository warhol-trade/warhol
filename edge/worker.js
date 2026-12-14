/**
 * warhol-edge: serves the site's static files and its prerendered pages from Cloudflare's own storage in every
 * location, so nothing static depends on a cache hit or a trip to the origin in Sydney.
 * It is attached only to static paths (see build.mjs); the API, MCP and OAuth go directly to the origin.
 * This script only runs for the page routes (run_worker_first) and for files missing from the upload.
 */
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const h = req.headers;
    // Next.js client navigation asks for the RSC payload of a page: only the origin has it
    const rsc = h.has("rsc") || h.has("next-router-state-tree") || h.has("next-router-prefetch") || u.searchParams.has("_rsc");
    if (!rsc && (req.method === "GET" || req.method === "HEAD")) {
      const r = await env.ASSETS.fetch(req);
      if (r.status !== 404) return r;
    }
    return fetch(req); // same zone: goes to the origin, not back into this worker
  },
};
