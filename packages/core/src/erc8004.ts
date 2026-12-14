/**
 * ERC-8004 agent identities on BNB Chain (read-only): who owns an agent id, its payment wallet, its registration file
 * (name, description, services) and its on-chain reputation. Registries from the reference deployment list,
 * github.com/erc-8004/erc-8004-contracts (README, "BSC Mainnet"); checked on chain 15 Dec 2026: code present,
 * IdentityRegistry getVersion() = "2.0.0", name() = "AgentIdentity", ReputationRegistry.getIdentityRegistry() points at it.
 * Registering Warhol's own agent is an on-chain write and is left to the owner (see docs/YZI-APPLICATION-DRAFT.md).
 */
import { parseAbi } from "viem";
import { evmClient } from "./evm";

export const ERC8004_BNB = { identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", reputation: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63" } as const;
const ABI = parseAbi([
  "function ownerOf(uint256) view returns (address)", "function tokenURI(uint256) view returns (string)",
  "function getAgentWallet(uint256) view returns (address)", "function balanceOf(address) view returns (uint256)",
  "function getClients(uint256) view returns (address[])", "function getSummary(uint256,address[],string,string) view returns (uint64,int128,uint8)",
]);

export type AgentIdentity = {
  chain: "BNB Chain"; agentId: string; owner: string; wallet: string | null; uri: string | null;
  card: { name?: string; description?: string; image?: string; services?: { name?: string; endpoint?: string }[]; x402?: boolean; active?: boolean } | null;
  reputation: { clients: number; feedback: number; average: number | null };
  explorer: string; source: string; asOf: string;
};

const ZERO = "0x0000000000000000000000000000000000000000";
const str = (v: unknown, n = 300) => (typeof v === "string" ? v.slice(0, n) : undefined);

/** Only named public hosts: no IP literals, localhost or internal names (the URI is written by anyone). */
const publicHost = (u: string) => { try { const h = new URL(u).hostname; return h.includes(".") && !/^[\d.]+$|^\[|localhost|\.internal$|\.local$/i.test(h); } catch { return false; } };

/** The registration file: inline data: JSON, or an https URL (8 s, 64 KB cap). Untrusted text: only known fields kept. */
async function readCard(uri: string): Promise<AgentIdentity["card"]> {
  let raw: string | null = null;
  if (uri.startsWith("data:application/json")) {
    const [meta, body] = [uri.slice(0, uri.indexOf(",")), uri.slice(uri.indexOf(",") + 1)];
    raw = meta.endsWith(";base64") ? Buffer.from(body, "base64").toString("utf8") : decodeURIComponent(body);
  } else if (uri.startsWith("https://") && publicHost(uri)) {
    const r = await fetch(uri, { signal: AbortSignal.timeout(8_000), redirect: "follow" }).catch(() => null);
    if (r?.ok && Number(r.headers.get("content-length") ?? 0) <= 65_536) raw = (await r.text()).slice(0, 65_536);
  }
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const svc = (Array.isArray(j.services) ? j.services : Array.isArray(j.endpoints) ? j.endpoints : []) as Record<string, unknown>[];
    return {
      name: str(j.name, 80), description: str(j.description), image: str(j.image, 400),
      services: svc.slice(0, 8).map((s) => ({ name: str(s.name, 40), endpoint: str(s.endpoint, 300) })),
      x402: typeof j.x402Support === "boolean" ? j.x402Support : undefined, active: typeof j.active === "boolean" ? j.active : undefined,
    };
  } catch { return null; }
}

/** One agent by its ERC-8004 id on BNB Chain; null when the id is not registered. */
export async function agentIdentity(id: string | number | bigint): Promise<AgentIdentity | null> {
  const agentId = BigInt(id);
  const c = evmClient("bnb");
  const owner = await c.readContract({ address: ERC8004_BNB.identity, abi: ABI, functionName: "ownerOf", args: [agentId] }).catch(() => null);
  if (!owner) return null;
  const [uri, wallet, clients] = await Promise.all([
    c.readContract({ address: ERC8004_BNB.identity, abi: ABI, functionName: "tokenURI", args: [agentId] }).catch(() => null),
    c.readContract({ address: ERC8004_BNB.identity, abi: ABI, functionName: "getAgentWallet", args: [agentId] }).catch(() => null),
    c.readContract({ address: ERC8004_BNB.reputation, abi: ABI, functionName: "getClients", args: [agentId] }).catch(() => [] as readonly `0x${string}`[]),
  ]);
  const sum = clients.length ? await c.readContract({ address: ERC8004_BNB.reputation, abi: ABI, functionName: "getSummary", args: [agentId, [...clients], "", ""] }).catch(() => null) : null;
  return {
    chain: "BNB Chain", agentId: agentId.toString(), owner, wallet: wallet && wallet !== ZERO ? wallet : null, uri: uri ? uri.slice(0, 500) : null,
    card: uri ? await readCard(uri).catch(() => null) : null,
    reputation: { clients: clients.length, feedback: sum ? Number(sum[0]) : 0, average: sum && sum[0] > 0n ? Number(sum[1]) / 10 ** sum[2] : null },
    explorer: `https://bscscan.com/token/${ERC8004_BNB.identity}?a=${agentId}`,
    source: "ERC-8004 Identity and Reputation registries on BNB Chain", asOf: new Date().toISOString(),
  };
}

/** How many ERC-8004 agent ids an address owns on BNB Chain. */
export async function agentsOwnedBy(owner: string): Promise<number> {
  return Number(await evmClient("bnb").readContract({ address: ERC8004_BNB.identity, abi: ABI, functionName: "balanceOf", args: [owner as `0x${string}`] }));
}
