import { loadCoinImage } from "@warhol/core/images";

/** Coin images Warhol keeps for launches. Immutable: a new image always gets a new id. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = id.replace(/\.png$/, "");
  if (!/^img_[A-Za-z0-9_-]{6,64}$/.test(key)) return new Response("not found", { status: 404 });
  const png = await loadCoinImage(key);
  if (!png) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(png), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" },
  });
}
