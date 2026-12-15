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

/** The image type from the file's first bytes, or null. */
function sniff(b: Uint8Array): string | null {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "image/avif";
  const head = new TextDecoder().decode(b).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

export async function GET(req: Request) {
  const u = allowed(new URL(req.url).searchParams.get("u"));
  if (!u) return new Response("bad url", { status: 400 });
  const r = await fetch(u, { redirect: "follow", headers: { accept: "image/*" }, signal: AbortSignal.timeout(6000) }).catch(() => null);
  if (!r || !r.ok || !r.body) return new Response("not found", { status: 404 });
  if (r.url && !allowed(r.url)) return new Response("bad redirect", { status: 400 });
  const said = r.headers.get("content-type") ?? "";
  const okType = (t: string) => /^image\/(png|jpe?g|gif|webp|avif|svg\+xml)/i.test(t);
  // some hosts send a broken label ("image/image/jpeg"): when the label is image-ish, trust the file's first bytes instead
  if (!okType(said) && !/^image\//i.test(said) && !/octet-stream|^$/i.test(said)) return new Response("not an image", { status: 415 });
  if (Number(r.headers.get("content-length") ?? 0) > MAX) return new Response("too big", { status: 413 });
  const raw = await r.arrayBuffer();
  if (raw.byteLength > MAX) return new Response("too big", { status: 413 });
  const type = sniff(new Uint8Array(raw.slice(0, 512))) ?? (okType(said) ? said : null);
  if (!type) return new Response("not an image", { status: 415 });
  const out = await shrink(raw, type);
  return new Response(new Blob([out.body as BlobPart]), {
    headers: {
      "content-type": out.type, "cache-control": "public, max-age=86400, s-maxage=86400, immutable",
      // svg can carry script: never let it run when opened directly
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff",
    },
  });
}
