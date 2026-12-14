import { env } from "@warhol/core/env";
import { getPovCard } from "@warhol/core/pov/index";
import { povPublicHtml } from "@warhol/core/pov/widget";

/** warhol.trade/c/<id>: a shared Agent POV card, the same drawing as in the chat. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const card = await getPovCard(id);
  if (!card) return new Response("No card here.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(povPublicHtml(env.publicUrl, card, new URL(req.url).searchParams), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=86400",
      "x-robots-tag": "noindex",
      "content-security-policy": `default-src 'none'; img-src 'self' data: blob: ${env.publicUrl}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self' data: https://fonts.googleapis.com https://fonts.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
    },
  });
}
