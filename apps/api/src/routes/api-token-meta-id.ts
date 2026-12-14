import { sql } from "@warhol/core/db";

/** Metaplex-style metadata for coins launched from Warhol; pump.fun and wallets read it. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rows = await sql()`select * from launches where id = ${id.replace(/\.json$/, "")}`;
  const l = rows[0];
  if (!l) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(
    {
      name: l.name, symbol: l.symbol, description: l.description ?? "", image: l.image, showName: true, createdOn: "https://pump.fun",
      ...(l.twitter ? { twitter: l.twitter } : {}), ...(l.telegram ? { telegram: l.telegram } : {}), ...(l.website ? { website: l.website } : {}),
    },
    { headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } },
  );
}
