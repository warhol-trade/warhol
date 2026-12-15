/**
 * Aster (asterdex.com) signing: the EIP-712 shapes and the signer policy for them. No database, no network, so the
 * signer service can import it and scripts/aster-sign-test.ts can test it alone.
 *
 * Sources (read 15 Dec 2026):
 *  - github.com/asterdex/api-docs, "V3(Recommended)/EN/aster-finance-futures-api-v3.md" (signing, registerAndApproveAgent)
 *    and "aster-chain.md" (deposit, user-withdraw, wallet transfer); api-docs/demo/aster-code.py (ApproveAgent typed data)
 *  - github.com/asterdex/API-demo: aster-code-demo/utils.js + 01_approveAgent.js, futures-v3-demo/utils.js
 *    (signParamsWeb3), 65_registerAndApproveAgent.js, 115_perpWithdrawEvm.js
 *  - aster-api-website changelog 2026-06-24: registerAndApproveAgent signs with domain chainId = signatureChainId (56)
 *
 * Three kinds of signature:
 *  1. Main key, "management" (approveAgent): domain AsterSignTransaction/1/chainId 56/0x0, primaryType ApproveAgent,
 *     fields = the request params with the first letter upper-cased, in send order, types inferred (bool, int -> uint256,
 *     else string). registerAndApproveAgent: same domain, primaryType Message{msg} over a fixed query string.
 *  2. Main key, withdraw: domain Aster/1/56/0x0 primaryType Action (what is withdrawn where), plus an API auth
 *     Message{msg} in domain AsterSignTransaction/1/1666 over the withdraw query (user + nonce, no signer).
 *  3. Agent key, trading: Message{msg} in domain AsterSignTransaction/1/1666 over the exact query string sent.
 */
import { getAddress, type TypedDataDefinition } from "viem";

export const ASTER_ZERO = "0x0000000000000000000000000000000000000000" as const;
/** Aster Chain's id in the trading domain (mainnet). */
export const ASTER_CHAIN_ID = 1666;
export const ASTER_SIG_CHAIN_ID = 56;
const MSG_TYPES = { Message: [{ name: "msg", type: "string" }] } as const;

export const asterDomain = (chainId: number) => ({ name: "AsterSignTransaction", version: "1", chainId, verifyingContract: ASTER_ZERO });
export const asterWithdrawDomain = () => ({ name: "Aster", version: "1", chainId: ASTER_SIG_CHAIN_ID, verifyingContract: ASTER_ZERO });

/** The demo's buildQueryString (encodeURIComponent plus ! ' ( ) *): the string that is both signed and sent. */
export function asterQuery(params: [string, string][]): string {
  return params.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`).join("&");
}

/** Message{msg} typed data in a given chain's AsterSignTransaction domain. */
export function asterMessageTyped(msg: string, chainId = ASTER_CHAIN_ID): TypedDataDefinition {
  return { domain: asterDomain(chainId), types: MSG_TYPES, primaryType: "Message", message: { msg } } as unknown as TypedDataDefinition;
}

export type ApproveAgentArgs = {
  agentName: string; agentAddress: string; ipWhitelist: string; expired: number; canSpotTrade: boolean; canPerpTrade: boolean;
  builder?: { address: string; maxFeeRate: string; name: string } | null; user: string; nonce: number;
};

/** The request params of approveAgent in the order the demo sends them (before signature/signatureChainId). */
export function approveAgentParams(a: ApproveAgentArgs): [string, string | number | boolean][] {
  return [
    ["agentName", a.agentName], ["agentAddress", a.agentAddress], ["ipWhitelist", a.ipWhitelist], ["expired", a.expired],
    ["canSpotTrade", a.canSpotTrade], ["canPerpTrade", a.canPerpTrade], ["canWithdraw", false],
    ...(a.builder ? [["builder", a.builder.address], ["maxFeeRate", a.builder.maxFeeRate], ["builderName", a.builder.name]] as [string, string][] : []),
    ["asterChain", "Mainnet"], ["user", a.user], ["nonce", a.nonce],
  ];
}

/** ApproveAgent typed data exactly as aster-code.py builds it (capitalised keys, inferred types). */
export function approveAgentTyped(a: ApproveAgentArgs): TypedDataDefinition {
  const ps = approveAgentParams(a);
  const fields = ps.map(([k, v]) => ({ name: k[0].toUpperCase() + k.slice(1), type: typeof v === "boolean" ? "bool" : typeof v === "number" ? "uint256" : "string" }));
  const message = Object.fromEntries(ps.map(([k, v]) => [k[0].toUpperCase() + k.slice(1), typeof v === "number" ? BigInt(v) : v]));
  return { domain: asterDomain(ASTER_SIG_CHAIN_ID), types: { ApproveAgent: fields }, primaryType: "ApproveAgent", message } as unknown as TypedDataDefinition;
}

export type RegisterAgentArgs = { user: string; nonce: number; agentName: string; agentAddress: string; expired: number; canSpotTrade: boolean; canPerpTrade: boolean; ipWhitelist: string };
/** registerAndApproveAgent's signed body, field order from the docs; ipWhitelist only when set (as the demo does). */
export function registerAgentMsg(a: RegisterAgentArgs): string {
  return `user=${a.user}&nonce=${a.nonce}&agentName=${a.agentName}&agentAddress=${a.agentAddress}&expired=${a.expired}&signatureChainId=${ASTER_SIG_CHAIN_ID}`
    + `&canSpotTrade=${a.canSpotTrade}&canPerpTrade=${a.canPerpTrade}&canWithdraw=false` + (a.ipWhitelist ? `&ipWhitelist=${a.ipWhitelist}` : "");
}

const ACTION_TYPES = {
  Action: [
    { name: "type", type: "string" }, { name: "destination", type: "address" }, { name: "destination Chain", type: "string" },
    { name: "token", type: "string" }, { name: "amount", type: "string" }, { name: "fee", type: "string" },
    { name: "nonce", type: "uint256" }, { name: "aster chain", type: "string" },
  ],
} as const;

export type WithdrawArgs = { receiver: string; asset: string; amount: string; fee: string; userNonce: bigint };
/** The withdraw action the main key signs (115_perpWithdrawEvm.js), to BNB Chain only. */
export function withdrawActionTyped(w: WithdrawArgs): TypedDataDefinition {
  return {
    domain: asterWithdrawDomain(), types: ACTION_TYPES, primaryType: "Action",
    message: { type: "Withdraw", destination: getAddress(w.receiver), "destination Chain": "BSC", token: w.asset, amount: w.amount, fee: w.fee, nonce: w.userNonce, "aster chain": "Mainnet" },
  } as unknown as TypedDataDefinition;
}
/** The withdraw request's params in the demo's order, then the main-key API auth (nonce, user). */
export function withdrawParams(w: WithdrawArgs, userSignature: string, nonce: number, user: string): [string, string][] {
  return [["chainId", String(ASTER_SIG_CHAIN_ID)], ["asset", w.asset], ["amount", w.amount], ["fee", w.fee], ["receiver", w.receiver], ["userNonce", w.userNonce.toString()],
    ["signatureType", "EOA"], ["userSignature", userSignature], ["nonce", String(nonce)], ["user", user]];
}

// ---------- signer policy for Aster domains ----------

export const isAsterDomain = (d: { name?: unknown }) => d?.name === "AsterSignTransaction" || d?.name === "Aster";

const APPROVE_FIELDS = ["AgentName:string", "AgentAddress:string", "IpWhitelist:string", "Expired:uint256", "CanSpotTrade:bool", "CanPerpTrade:bool", "CanWithdraw:bool"];
const BUILDER_FIELDS = ["Builder:string", "MaxFeeRate:string", "BuilderName:string"];
const TAIL_FIELDS = ["AsterChain:string", "User:string", "Nonce:uint256"];
const REGISTER_KEYS = ["user", "nonce", "agentName", "agentAddress", "expired", "signatureChainId", "canSpotTrade", "canPerpTrade", "canWithdraw"];
const WITHDRAW_KEYS = ["chainId", "asset", "amount", "fee", "receiver", "userNonce", "signatureType", "userSignature", "nonce", "user"];

const same = (a: unknown, b: string | null) => typeof a === "string" && b != null && /^0x[0-9a-fA-F]{40}$/.test(a) && getAddress(a) === getAddress(b);

/**
 * Throws "Signer: ..." unless the typed data is one of the Aster signatures Warhol makes, for the user's own account:
 * an agent approval that can never withdraw (and no builder, unless this process has WARHOL_ASTER_BUILDER set and the
 * fee is within Aster's cap), or a withdrawal to the user's own address on BNB Chain with its matching API auth.
 * Nothing else in these domains is signed with a user's main key (in particular never an order: orders are signed by
 * the agent key, which never goes through here).
 */
export function asterTypedPolicy(t: TypedDataDefinition, own: string | null, intentChainId: number | null): void {
  if (!own) throw new Error("Signer: no user address for this Aster signature");
  if (intentChainId !== ASTER_SIG_CHAIN_ID) throw new Error("Signer: Aster signatures only for a BNB Chain intent");
  const d = (t.domain ?? {}) as Record<string, unknown>;
  if (d.version !== "1" || String(d.verifyingContract ?? "").toLowerCase() !== ASTER_ZERO) throw new Error("Signer: not Aster's domain");
  const cid = Number(d.chainId);
  const types = (t.types ?? {}) as unknown as Record<string, { name: string; type: string }[]>;
  const sig = (pt: string) => (types[pt] ?? []).map((f) => `${f.name}:${f.type}`);
  const keys = Object.keys(types).filter((k) => k !== "EIP712Domain");
  if (keys.length !== 1 || keys[0] !== t.primaryType) throw new Error("Signer: Aster typed data must have exactly one type");
  const m = (t.message ?? {}) as Record<string, unknown>;

  if (d.name === "Aster") {
    if (cid !== ASTER_SIG_CHAIN_ID || t.primaryType !== "Action") throw new Error("Signer: only withdrawals in the Aster domain");
    if (sig("Action").join(",") !== ACTION_TYPES.Action.map((f) => `${f.name}:${f.type}`).join(",")) throw new Error("Signer: unexpected Aster withdraw fields");
    if (m.type !== "Withdraw" || m["destination Chain"] !== "BSC" || m["aster chain"] !== "Mainnet") throw new Error("Signer: only a Mainnet withdrawal to BNB Chain");
    if (!same(m.destination, own)) throw new Error("Signer: Aster withdrawals only to the user's own address");
    return;
  }
  // AsterSignTransaction
  if (t.primaryType === "ApproveAgent") {
    if (cid !== ASTER_SIG_CHAIN_ID) throw new Error("Signer: agent approval must be signed for chain 56");
    const f = sig("ApproveAgent");
    const withBuilder = f.length === APPROVE_FIELDS.length + BUILDER_FIELDS.length + TAIL_FIELDS.length;
    const want = [...APPROVE_FIELDS, ...(withBuilder ? BUILDER_FIELDS : []), ...TAIL_FIELDS];
    if (f.join(",") !== want.join(",")) throw new Error("Signer: unexpected Aster agent approval fields");
    if (m.CanWithdraw !== false) throw new Error("Signer: an Aster agent may never withdraw");
    if (m.AsterChain !== "Mainnet" || !same(m.User, own)) throw new Error("Signer: Aster agent approval only for the user's own Mainnet account");
    if (withBuilder) {
      const allowed = (process.env.WARHOL_ASTER_BUILDER ?? "").trim();
      if (!allowed || !same(m.Builder, allowed)) throw new Error("Signer: no Aster builder is configured");
      const fee = Number(m.MaxFeeRate);
      if (!(fee >= 0 && fee <= 0.001)) throw new Error("Signer: Aster builder fee over the cap");
    }
    return;
  }
  if (t.primaryType !== "Message" || sig("Message").join(",") !== "msg:string" || typeof m.msg !== "string") throw new Error("Signer: only agent approvals and withdrawals in Aster's domain");
  const q = new URLSearchParams(m.msg);
  const ks = [...q.keys()];
  if (cid === ASTER_SIG_CHAIN_ID) {
    // registerAndApproveAgent
    const want = q.has("ipWhitelist") ? [...REGISTER_KEYS, "ipWhitelist"] : REGISTER_KEYS;
    if (ks.join(",") !== want.join(",")) throw new Error("Signer: unexpected Aster registration message");
    if (q.get("canWithdraw") !== "false" || q.get("signatureChainId") !== "56") throw new Error("Signer: an Aster agent may never withdraw");
    if (!same(q.get("user"), own)) throw new Error("Signer: Aster registration only for the user's own address");
    return;
  }
  if (cid === ASTER_CHAIN_ID) {
    // the API auth of a withdrawal: exactly the withdraw params, to the user's own address
    if (ks.join(",") !== WITHDRAW_KEYS.join(",")) throw new Error("Signer: the main key signs no Aster orders");
    if (!same(q.get("user"), own) || !same(q.get("receiver"), own) || q.get("chainId") !== "56") throw new Error("Signer: Aster withdrawals only to the user's own address");
    return;
  }
  throw new Error("Signer: Aster domain for an unknown chain");
}
