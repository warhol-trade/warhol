import { requireUser } from "../session";
import { sql } from "@warhol/core/db";
import { id } from "@warhol/core/crypto";
import { isAddress } from "@warhol/core/solana";
import { isEvmAddress } from "@warhol/core/evm";
import { getAccount } from "@warhol/core/users";

export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const { label, address } = (await req.json().catch(() => ({}))) as { label?: string; address?: string };
  const a = (address ?? "").trim();
  const errors: { field: string; message: string }[] = [];
  if (!label?.trim()) errors.push({ field: "label", message: "Give it a name you will recognise." });
  if (!isAddress(a) && !(/^0x/i.test(a) && isEvmAddress(a))) errors.push({ field: "address", message: "That is not a Solana or EVM (0x) address." });
  const acct = await getAccount(u);
  if (acct && (a === acct.wallet || (acct.evmAddress && a.toLowerCase() === acct.evmAddress.toLowerCase()))) errors.push({ field: "address", message: "That is your Warhol wallet itself." });
  if (errors.length) return Response.json({ errors }, { status: 400 });
  await sql()`insert into saved_addresses (id, user_id, label, address) values (${id("adr")}, ${u}, ${label!.trim().slice(0, 40)}, ${a})
    on conflict (user_id, address) do update set label = excluded.label`;
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const aid = new URL(req.url).searchParams.get("id") ?? "";
  await sql()`delete from saved_addresses where id = ${aid} and user_id = ${u}`;
  return Response.json({ ok: true });
}
