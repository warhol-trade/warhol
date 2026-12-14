/**
 * Counts every call Warhol makes to an outside service (World, Phoenix, Jupiter, Solana RPC, CoinGecko, …), per day,
 * for the traction page. Wraps fetch once per process; counts are kept in memory and written with flushMeter()
 * (after each API request, and every minute in the worker). Never blocks or fails a call.
 */
import { sql } from "./db";

const SERVICES: [RegExp, string][] = [
  [/world\.xyz$/, "World"], [/phoenix\.trade$/, "Phoenix"], [/jup\.ag$/, "Jupiter"], [/coingecko\.com$/, "CoinGecko"],
  [/geckoterminal\.com$/, "GeckoTerminal"],
  [/bsc-dataseed|bsc-rpc|bnbchain|mainnet\.base\.org|base-rpc|ethereum-rpc|drpc\.org|arbitrum|optimism|polygon|chain\.robinhood\.com/, "EVM RPC"],
  [/asterdex\.com$/, "Aster"], [/opinion\.trade$/, "Opinion"],
  [/helius-rpc\.com$|rpc|solana/, "Solana RPC"], [/relay\.link$/, "Relay"],
  [/privy\.io$/, "Privy"], [/kamino/, "Kamino"], [/pump\.fun$/, "pump.fun"], [/anthropic\.com$/, "Anthropic"],
];
const counts = new Map<string, number>();
let installed = false;

function serviceOf(url: string): string | null {
  let host = "";
  try { host = new URL(url).hostname; } catch { return null; }
  if (/(^|\.)warhol\.trade$|supabase|localhost|127\.0\.0\.1|cfargotunnel|ntfy\.sh/.test(host)) return null;
  for (const [re, name] of SERVICES) if (re.test(host)) return name;
  return host.split(".").slice(-2).join(".");
}

export function installMeter() {
  if (installed) return;
  installed = true;
  const orig = globalThis.fetch;
  globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      const s = serviceOf(url);
      if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
    } catch { /* counting never breaks a call */ }
    return orig(input, init);
  }) as typeof fetch;
}

export async function flushMeter() {
  if (!counts.size) return;
  const rows = [...counts.entries()];
  counts.clear();
  for (const [service, n] of rows) {
    await sql()`insert into service_calls (day, service, n) values (current_date, ${service}, ${n})
      on conflict (day, service) do update set n = service_calls.n + excluded.n`.catch(() => { counts.set(service, (counts.get(service) ?? 0) + n); });
  }
}
