import "server-only";
import { avatarOf, displayName } from "./avatar";
import { gasTank, gasTotals } from "./gas";
import { getAccount, savedAddresses, spentToday } from "./users";
import { getBalances } from "./solana";
import { phoenixAccount } from "./phoenix";
import { prices } from "./coingecko";
import { listIntents } from "./intents";
import { listAgents } from "./oauth";
import { holdings } from "./jupiter";
import { sql } from "./db";
import { listAutomations } from "./automations";

/** Everything the dashboard shows, in one call. Each upstream degrades on its own. */
export async function appState(userId: string) {
  const acct = await getAccount(userId);
  if (!acct) return null;
  const [balances, phoenix, sol, spent, intents, agents, addresses, tokens, spendRows, automations] = await Promise.all([
    getBalances(acct.wallet).catch(() => null),
    phoenixAccount(acct.wallet).catch(() => null),
    prices(["solana"]).then((p) => p.prices.solana?.usd ?? null).catch(() => null),
    spentToday(userId),
    listIntents(userId, 30),
    listAgents(userId),
    savedAddresses(userId),
    holdings(acct.wallet).catch(() => null),
    sql()`select date_trunc('day', created_at) as d, coalesce(sum(usd), 0) as s from intents
      where user_id = ${userId} and kind <> 'convert' and status = 'done' and created_at > now() - interval '7 days' group by 1`,
    listAutomations(userId).catch(() => []),
  ]);
  const tokenUsd = (tokens ?? []).reduce((a, t) => a + (t.valueUsd ?? 0), 0);
  const totalUsd = balances ? (tokens ? tokenUsd : balances.usdc) + (sol ? balances.sol * sol : 0) + (phoenix?.portfolioValueUsd ?? 0) : null;
  // one snapshot an hour feeds the Home chart; real values only
  if (totalUsd != null && sol != null) {
    await sql()`insert into snapshots (user_id, at, total_usd) select ${userId}, date_trunc('hour', now()), ${totalUsd}
      on conflict (user_id, at) do update set total_usd = excluded.total_usd`.catch(() => null);
  }
  const series = (await sql()`select at, total_usd from snapshots where user_id = ${userId} and at > now() - interval '90 days' order by at`)
    .map((r) => ({ at: new Date(r.at).toISOString(), usd: Number(r.total_usd) }));
  const byDay = new Map(spendRows.map((r) => [new Date(r.d).toISOString().slice(0, 10), Number(r.s)]));
  const spend7d = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() - (6 - i) * 86400_000).toISOString().slice(0, 10);
    return { day: d, usd: byDay.get(d) ?? 0 };
  });
  return {
    gasless: Boolean(await gasTank().catch(() => null)),
    gas: await gasTotals(userId).then((g) => ({ swappedUsd: g.swappedUsd, swaps: g.swaps })).catch(() => ({ swappedUsd: 0, swaps: 0 })),
    wallet: acct.wallet, login: acct.label ?? acct.loginId, loginKind: acct.loginKind,
    me: { name: displayName(acct), avatar: avatarOf(acct.userId, acct.avatarUrl), via: acct.loginKind === "solana" ? "Solana wallet" : acct.label?.startsWith("@") ? "X" : acct.label?.includes("@") ? "Email" : "Warhol" },
    limits: acct.limits, balances, phoenix, solPriceUsd: sol, totalUsd,
    spentToday: spent, intents, automations, agents, addresses, tokens: tokens ?? [], series, spend7d, asOf: new Date().toISOString(),
  };
}
export type AppState = NonNullable<Awaited<ReturnType<typeof appState>>>;
