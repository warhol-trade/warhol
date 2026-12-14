import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { env } from "@warhol/core/env";
import { dirname, join } from "node:path";
import type { OverlayOptions } from "sharp";
// sharp (native) and the web app's pictures are loaded on first use, so this module also loads where they are absent (Vercel)
let sharpMod: typeof import("sharp").default | null = null;
const sharp = ((...a: Parameters<typeof import("sharp").default>) => sharpMod!(...a)) as unknown as typeof import("sharp").default;
async function loadSharp() { sharpMod ??= (await import("sharp")).default; }
import { getPovCard, type makePovCard } from "@warhol/core/pov/index";
import { formatOf, POV_FORMATS, printOf } from "@warhol/core/pov/formats";

type Card = Awaited<ReturnType<typeof makePovCard>>["payload"];
const artDir = () => join(dirname(createRequire(import.meta.url).resolve("@warhol/web/package.json")), "public/pov/types");
const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

// Render text through Pango so names, RTL scripts and wrapped lines fit the same bounded slots.
async function caption(value: string, x: number, y: number, width: number, height: number, size: number, color: string, bold = false): Promise<OverlayOptions> {
  const text = '<span foreground="' + color + '">' + xml(value.trim() || "—") + '</span>';
  const buffer = await sharp({ text: { text, font: 'sans ' + (bold ? 'bold ' : '') + size, width, wrap: "word-char", rgba: true } })
    .resize({ width, height, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  return { input: buffer, left: x, top: y };
}

export async function renderPovImage(c: Card, format: keyof typeof POV_FORMATS, print: string) {
  const [w, h] = POV_FORMATS[format];
  const unit = w / 1200;
  const n = (v: number) => Math.round(v * unit);
  const tall = h > w, square = h === w;
  const ink = print === "ink", yellow = print === "banana";
  const bg = ink ? "#121212" : yellow ? "#ffca16" : "#fffaf0";
  const fg = ink ? "#fffaf0" : "#171717", muted = ink ? "#d1cec7" : "#544d40";
  const box = yellow ? "#fffaf0" : "#ffca16";
  const frame = n(48), art = n(tall ? (format === "4:5" ? 450 : 600) : square ? 540 : 410);
  const artX = tall ? Math.round((w-art)/2) : w-frame-art;
  const artY = tall ? Math.round(h*.14) : square ? n(230) : n(104);
  const textX = frame, textY = tall ? artY+art+n(44) : square ? n(275) : n(135);
  const textWidth = tall ? w-2*frame : artX-2*frame;
  const footerY = h-n(tall || square ? 255 : 105);
  const shape = `<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/><rect x="${artX-n(12)}" y="${artY-n(12)}" width="${art+n(24)}" height="${art+n(24)}" rx="${n(28)}" fill="${box}"/><path d="M${frame} ${footerY}H${w-frame}" stroke="${muted}" stroke-width="2"/></svg>`;
  if (!/^[a-z0-9-]+$/.test(c.type.img)) throw new Error("Invalid POV artwork");
  const picture = await sharp(join(artDir(), c.type.img + ".webp")).resize(art, art).png().toBuffer();
  const label = (s: string, x: number, y: number, width: number, height: number, size: number, color = fg, bold = false) =>
    caption(s, x, y, width, n(height), n(size), color, bold);
  const layers = await Promise.all([
    label("warhol.trade   /   "+c.labels.badge, frame, frame, w-2*frame, 49, 34, fg, true),
    label(c.name, textX, textY, textWidth, 72, 62, fg, true),
    label(c.type.code, textX, textY+n(86), textWidth, 110, 94, ink ? "#ffca16" : "#1726b6", true),
    label(c.type.name.replace(/\s+/g," "), textX, textY+n(204), textWidth, 76, 47, fg, true),
    label(c.type.line, textX, textY+n(288), textWidth, tall || square ? 168 : 84, 30, muted),
    label(c.labels.rl, frame, footerY+n(10), n(590), 30, 22, muted),
    label(c.role, frame, footerY+n(44), n(595), 53, 36, fg, true),
    label(c.labels.sal, n(710), footerY+n(10), w-n(710)-frame, 30, 22, muted),
    label(c.pay == null ? "—" : "$"+c.pay.toLocaleString(c.lang)+" "+c.labels.per, n(710), footerY+n(44), w-n(710)-frame, 53, 38, fg, true),
  ]);
  if (format === "9:16" && c.best && c.best !== "—") {
    const quoteY = footerY-n(295);
    layers.push(await label(c.labels.q2t,frame,quoteY,w-2*frame,45,28,muted));
    layers.push(await label(c.best,frame,quoteY+n(60),w-2*frame,195,54,fg,true));
  }
  if (tall || square) layers.push(await label(c.labels.map, frame, footerY+n(102), w-2*frame, 40, 25, muted));
  if (tall || square) {
    for (let i=0;i<c.scores.length;i++) {
      const col=Math.floor((w-2*frame)/5), x=frame+col*i;
      layers.push(await label(c.labels.sk[i].replace(/\s+/g," "), x, footerY+n(151), col-n(12), 52, 22));
      const bar=Buffer.from(`<svg width="${col-n(18)}" height="8"><rect width="100%" height="8" rx="4" fill="#999"/><rect width="${Math.round(c.scores[i]*100)}%" height="8" rx="4" fill="${fg}"/></svg>`);
      layers.push({ input:bar,left:x,top:footerY+n(215) });
    }
  }
  return sharp(Buffer.from(shape)).composite([{input:picture,left:artX,top:artY},...layers]).png().toBuffer();
}

// The share image is the real card: headless Chrome screenshots the card page (screenshot mode) at 1600 x 900.
// Shots are kept on disk (cards never change), at most two renders run at once, and the drawn poster above is
// only the fallback if Chrome is missing or fails.
const SHOT_DIR = process.env.POV_SHOT_DIR ?? join(process.env.HOME ?? "/tmp", "warhol/shared/pov-shots");
const BG: Record<string, string> = { paper: "#f5f5f5", banana: "#f5f5f5", ink: "#f5f5f5" };
function chromeBin(): string | null {
  if (process.env.POV_CHROME && existsSync(process.env.POV_CHROME)) return process.env.POV_CHROME;
  const root = "/opt/pw";
  if (!existsSync(root)) return null;
  for (const d of readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
    const b = join(root, d, "chrome-linux/headless_shell");
    if (existsSync(b)) return b;
  }
  return null;
}
let running = 0; const waiting: (() => void)[] = [];
async function slot<T>(f: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => waiting.push(r));
  running++;
  try { return await f(); } finally { running--; waiting.shift()?.(); }
}
async function cardShot(id: string, print: string): Promise<Buffer | null> {
  if (!/^pov_[A-Za-z0-9_-]{6,40}$/.test(id)) return null;
  const file = join(SHOT_DIR, `${id}-${print}.png`);
  if (existsSync(file)) return readFileSync(file);
  const bin = chromeBin();
  if (!bin) return null;
  return slot(async () => {
    if (existsSync(file)) return readFileSync(file);
    mkdirSync(SHOT_DIR, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.png`;
    const url = `${env.publicUrl}/c/${id}?print=${print}&shot=1`;
    await new Promise<void>((resolve, reject) => {
      const p = spawn(bin, ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1600,900",
        "--virtual-time-budget=6000", "--run-all-compositor-stages-before-draw", `--screenshot=${tmp}`, url], { stdio: "ignore" });
      const t = setTimeout(() => { p.kill("SIGKILL"); reject(new Error("card shot timed out")); }, 25000);
      p.on("exit", (code) => { clearTimeout(t); code === 0 && existsSync(tmp) ? resolve() : reject(new Error(`card shot failed (${code})`)); });
      p.on("error", (e) => { clearTimeout(t); reject(e); });
    });
    renameSync(tmp, file);
    return readFileSync(file);
  }).catch(() => null);
}
/** The real card for a format: 16:9 as is; other shapes put the card on a plain background of that shape. */
async function realCard(id: string, format: keyof typeof POV_FORMATS, print: string): Promise<Buffer | null> {
  const shot = await cardShot(id, print);
  if (!shot) return null;
  if (format === "16:9") return shot;
  const [w, h] = POV_FORMATS[format];
  // the card fills the frame edge to edge; any strip left over takes the card's own colour (read from its edge)
  const s = Math.min(w / 1600, h / 900);
  const card = await sharp(shot).resize(Math.round(1600 * s), Math.round(900 * s)).png().toBuffer();
  const { data } = await sharp(shot).extract({ left: 2, top: 450, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  const background = { r: data[0], g: data[1], b: data[2], alpha: 1 };
  return sharp({ create: { width: w, height: h, channels: 4, background } })
    .composite([{ input: card, gravity: "center" }]).png().toBuffer();
}
export function warmCardImage(id: string, print: string) { void realCard(id, "1.91:1", print); }

// Stored cards are immutable. Keep a small working set and share concurrent renders of one print.
const images = new Map<string, Promise<Buffer>>();
function cachedImage(card: Card, format: keyof typeof POV_FORMATS, print: string) {
  const key = [card.id, format, print].join("/");
  const existing = images.get(key);
  if (existing) return existing;
  const png = realCard(String(card.id), format, print).then((real) => real ?? renderPovImage(card, format, print)).catch(error => {
    if (images.get(key) === png) images.delete(key);
    throw error;
  });
  if (images.size >= 16) images.delete(images.keys().next().value!);
  images.set(key, png);
  return png;
}

export async function povImage(req: Request, id: string) {
  await loadSharp();
  const card = await getPovCard(id);
  if (!card) return new Response("No card here.", {status:404});
  const q=new URL(req.url).searchParams;
  const format=formatOf(q.get("ratio"),"1.91:1"), print=printOf(q.get("print"),printOf(card.print));
  const png=await cachedImage(card,format,print);
  return new Response(new Uint8Array(png),{headers:{
    "Content-Type":"image/png","Cache-Control":"public, max-age=86400, s-maxage=604800","Access-Control-Allow-Origin":"*",
    ...(q.has("download") ? {"Content-Disposition":`attachment; filename="warhol-${id}-${format.replace(/:/g,"x")}-${print}.png"`}:{}),
  }});
}
