import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { sql } from "./db";
import { id } from "./crypto";
import { env } from "./env";

/**
 * Coin images. Whatever the source (a link Claude found, an SVG logo Claude drew, a photo picked on the card),
 * Warhol keeps its own 512x512 PNG copy, so the coin's picture on pump.fun never breaks when the original goes away.
 */
// the server has no system fonts: text in SVG logos uses the ones bundled in /fonts (read when the first SVG renders)
// fonts.conf + TTFs live in packages/core/fonts; find them from whichever app is running
process.env.FONTCONFIG_PATH ??= [join(process.cwd(), "fonts"), join(process.cwd(), "../../packages/core/fonts"), join(process.cwd(), "packages/core/fonts")].find((d) => existsSync(join(d, "fonts.conf"))) ?? join(process.cwd(), "fonts");

const MAX_BYTES = 8 * 1024 * 1024;
const SIDE = 512;

export const coinImageUrl = (imageId: string) => `${env.publicUrl}/api/coin-image/${imageId}.png`;
export const isOwnImage = (url: string) => url.startsWith(`${env.publicUrl}/api/coin-image/`) || url === `${env.publicUrl}/icon.png`;

function privateIp(ip: string) {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateIp(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function publicHttps(raw: string): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("That image link isn't a valid URL."); }
  if (u.protocol !== "https:") throw new Error("Image must be an https link.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((x) => x.address);
  if (!ips.length) throw new Error("Could not reach the image link.");
  if (ips.some(privateIp)) throw new Error("That image link points to a private address.");
  return u;
}

/** Download an image link (https, public hosts only, at most 8 MB, up to 3 redirects). */
async function download(raw: string): Promise<Buffer> {
  let url = await publicHttps(raw);
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { accept: "image/*", "user-agent": "Mozilla/5.0 (compatible; WarholBot/1.0)" } });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = await publicHttps(new URL(r.headers.get("location")!, url).toString()); continue; }
    if (!r.ok) throw new Error(`Image link answered ${r.status}.`);
    const type = r.headers.get("content-type") ?? "";
    if (type && !type.startsWith("image/") && !type.startsWith("application/octet-stream")) throw new Error("That link is a web page, not an image. Use the image's own link (ends in .png, .jpg, .webp...).");
    if (Number(r.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("That image is over 8 MB.");
    const reader = r.body!.getReader();
    const parts: Uint8Array[] = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_BYTES) { await reader.cancel(); throw new Error("That image is over 8 MB."); }
      parts.push(value);
    }
    return Buffer.concat(parts);
  }
  throw new Error("The image link redirects too many times.");
}

/** Square-crop to 512x512 PNG. Throws a readable error if it isn't an image. */
async function normalise(buf: Buffer): Promise<Buffer> {
  try {
    // sharp is native and loaded on first use, so this module also loads where it is absent (the API on Vercel)
    const sharp = (await import("sharp")).default;
    return await sharp(buf, { limitInputPixels: 50_000_000, animated: false }).rotate().resize(SIDE, SIDE, { fit: "cover" }).png({ compressionLevel: 9 }).toBuffer();
  } catch {
    throw new Error("That file isn't an image Warhol can read (use PNG, JPG, WebP, GIF or SVG).");
  }
}

async function store(userId: string, png: Buffer, source: string): Promise<string> {
  const imageId = id("img");
  await sql()`insert into coin_images (id, user_id, source, bytes) values (${imageId}, ${userId}, ${source.slice(0, 500)}, ${"\\x" + png.toString("hex")}::bytea)`;
  return coinImageUrl(imageId);
}

export type ImageInput = { url?: string; svg?: string; dataUrl?: string };

/** Keep a copy of a coin image and return Warhol's URL for it. */
export async function saveCoinImage(userId: string, src: ImageInput): Promise<string> {
  if (src.url && isOwnImage(src.url)) return src.url;
  let raw: Buffer;
  let source: string;
  if (src.svg) {
    const svg = src.svg.trim();
    if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg) || svg.length > 200_000) throw new Error("image_svg must be one <svg>...</svg> document under 200 KB.");
    if (/<(script|foreignObject|image|!ENTITY|!DOCTYPE)\b|\bhref\s*=\s*["']?\s*(?!#)[^"'\s>]|url\(\s*["']?\s*(?!#)[^"'\s)]|@import/i.test(svg)) throw new Error("image_svg can't load scripts or outside files; draw it with shapes and text only.");
    raw = Buffer.from(svg);
    source = "svg";
  } else if (src.dataUrl) {
    const m = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(src.dataUrl);
    if (!m) throw new Error("Pick a picture file.");
    raw = Buffer.from(m[1], "base64");
    if (raw.length > MAX_BYTES) throw new Error("That picture is over 8 MB.");
    source = "upload";
  } else if (src.url) {
    raw = await download(src.url.trim());
    source = src.url.trim();
  } else throw new Error("No image given.");
  return store(userId, await normalise(raw), source);
}

export async function loadCoinImage(imageId: string): Promise<Buffer | null> {
  const rows = await sql()`select bytes from coin_images where id = ${imageId}`;
  if (!rows[0]) return null;
  const b = rows[0].bytes as unknown;
  if (typeof b === "string") return Buffer.from(b.replace(/^\\x/, ""), "hex");
  return Buffer.from(b as Uint8Array);
}
