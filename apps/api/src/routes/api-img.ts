/**
 * Image proxy for the in-chat card. Hosts only let the card load images from a few listed domains,
 * while token and launch images live anywhere (Arweave, IPFS gateways, pump.fun, user uploads).
 * Https only, no IP-address or local hosts, images only, at most 8 MB in, shrunk to icon size, cached a day.
 */

const MAX = 8 * 1024 * 1024;
/** Card icons are small: anything raster is shrunk to this many pixels on its long side (2x for sharp screens). */
const SIDE = 192;

async function shrink(buf: ArrayBuffer, type: string): Promise<{ body: ArrayBuffer | Uint8Array; type: string }> {
  if (/svg|gif/i.test(type) || buf.byteLength < 40_000) return { body: buf, type };
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(Buffer.from(buf), { failOn: "none" }).rotate().resize(SIDE, SIDE, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    return { body: new Uint8Array(out), type: "image/webp" };
  } catch {
    return { body: buf, type }; // no sharp on this host: send it as it came
  }
}

function allowed(raw: string | null): URL | null {
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":") || !h.includes(".")) return null;
  return u;
}

export async function GET(req: Request) {
  const u = allowed(new URL(req.url).searchParams.get("u"));
  if (!u) return new Response("bad url", { status: 400 });
  const r = await fetch(u, { redirect: "follow", headers: { accept: "image/*" }, signal: AbortSignal.timeout(6000) }).catch(() => null);
  if (!r || !r.ok || !r.body) return new Response("not found", { status: 404 });
  if (r.url && !allowed(r.url)) return new Response("bad redirect", { status: 400 });
  const type = r.headers.get("content-type") ?? "";
  if (!/^image\/(png|jpe?g|gif|webp|avif|svg\+xml)/i.test(type)) return new Response("not an image", { status: 415 });
  if (Number(r.headers.get("content-length") ?? 0) > MAX) return new Response("too big", { status: 413 });
  const raw = await r.arrayBuffer();
  if (raw.byteLength > MAX) return new Response("too big", { status: 413 });
  const out = await shrink(raw, type);
  return new Response(new Blob([out.body as BlobPart]), {
    headers: {
      "content-type": out.type, "cache-control": "public, max-age=86400, s-maxage=86400, immutable",
      // svg can carry script: never let it run when opened directly
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff",
    },
  });
}
