/**
 * Aster perps (asterdex.com), each user on their OWN Aster account: their Warhol EVM wallet is their Aster main
 * account. Behind ASTER_TRADING=1; unset, Aster stays read-only (partner_markets app aster).
 *
 * One card, one Confirm. A trade card ("Long BTC 5x with $5 on Aster") does everything it needs, in order, only inside
 * confirmIntent for that card:
 *   1. Trading access: when the user has no Aster agent yet, or it expires within 3 days, Warhol makes a fresh agent key
 *      (sealed in wallets.aster_agent_enc) and the user's main key signs registerAndApproveAgent (first time, with the
 *      referral code as agentCode) or approveAgent: trade only, canWithdraw=false, 30 days. Approval comes first because
 *      every other signed endpoint answers -5050 until the account has deposited, and the deposit is only visible
 *      through a signed read, which needs the agent.
 *   2. Deposit: when the Aster futures balance is short, the shortfall plus a small buffer moves from the user's BNB
 *      Chain wallet: USDT approve (exact amount) + vault.depositFor(USDT, user, amount, 0) (broker 0 = futures), then
 *      Warhol waits until Aster credits it.
 *   3. Margin mode and leverage for the symbol.
 *   4. The order (market or limit), then take profit / stop loss as STOP_MARKET / TAKE_PROFIT_MARKET closePosition=true.
 * Close cards only place the closing order. Withdraw is its own card (main key: the Action signature plus the API auth).
 *
 * The agent key signs only trading and reads (Message{msg}, chainId 1666); every non-GET agent request first passes the
 * signer's checkScope for the executing intent, so it cannot be used outside a confirmed card. The main key signs only
 * through the signer backend, whose policy allows exactly the Aster shapes in aster-sign.ts.
 *
 * Sources: see aster-sign.ts. Vault: docs aster-chain.md "Aster-Chain Deposit" (BSC 0x1284...7974), checked on chain
 * 15 Dec 2026: ERC-1967 proxy, implementation 0x9a183b1E8939d7a7bd49C47ab0AD540f8aa07360 contains depositFor
 * (0xcf4a0c5e), paused() false, about 52.6M USDT held; simulating depositFor without an allowance reverts with
 * "BEP20: transfer amount exceeds allowance" (so it pulls the token with transferFrom).
 */
import { routerAsterDepositCalls, routerOk, routerQuote, routerVersion } from "./warhol-router";
import { encodeFunctionData, erc20Abi, formatUnits, getAddress, parseAbi, parseUnits, type TypedDataDefinition } from "viem";
import { CHAINS } from "./chains/registry";
import { evmClient, estimateCost, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { repayEvmGas } from "./relay-swap";
import { prices } from "./coingecko";
import { open, seal } from "./crypto";
import { sql } from "./db";
import { backend, checkScope } from "./signer";
import { encodeTyped, evmAddressOfSecret, evmSign, newEvmSecret } from "./evm-sign";
import {
  approveAgentParams, approveAgentTyped, asterMessageTyped, asterQuery, ASTER_SIG_CHAIN_ID, registerAgentMsg,
  withdrawActionTyped, withdrawParams, type WithdrawArgs,
} from "./aster-sign";
import { ensureEvmAddress, getAccount, type Account } from "./users";
import type { Check, IntentView } from "./intents";
import { baseChecks, fmtUsd, insertIntent } from "./intents";

export const ASTER_FAPI = "https://fapi.asterdex.com";
export const ASTER_CHAINAPI = "https://chainapi.asterdex.com";
export const ASTER_VAULT = "0x128463A60784c4D3f46c23Af3f65Ed859Ba87974";
export const ASTER_URL = "https://www.asterdex.com/en/futures/v1";
export const ASTER_SOURCE = "Aster API (fapi.asterdex.com, v3)";
const LOGO = "/partners/aster.png";
const USDT = CHAINS.bnb.stables.find((s) => s.symbol === "USDT")!;

/** ASTER_TRADING=1 turns on trading; unset keeps Aster read-only. */
export const asterOn = () => process.env.ASTER_TRADING === "1";
export const asterReferral = () => (process.env.ASTER_REFERRAL_CODE ?? "YcfghS").trim();
/** Builder fields only when WARHOL_ASTER_BUILDER is set (owner decision 15 Dec: none for now, fee 0). */
const asterBuilder = () => {
  const a = (process.env.WARHOL_ASTER_BUILDER ?? "").trim();
  return /^0x[0-9a-fA-F]{40}$/.test(a) ? { address: getAddress(a), maxFeeRate: (process.env.WARHOL_ASTER_BUILDER_FEE ?? "0").trim(), name: "Warhol" } : null;
};
/** Space-separated egress IPs for the agent's IP whitelist; unset = no whitelist (the agent cannot withdraw anyway). */
const ipWhitelist = () => (process.env.ASTER_IP_WHITELIST ?? "").trim().replace(/\s+/g, " ");

export const isAsterVenue = (v: string | null | undefined) => /^aster(dex)?$/i.test(String(v ?? "").replace(/[^a-z]/gi, ""));

/** Warhol's own cap on Aster leverage; the user's limit and the symbol's bracket can be lower. */
export const ASTER_MAX_LEVERAGE = 25;
/** Aster's MIN_NOTIONAL is 5 USDT on every symbol checked; exchangeInfo decides per symbol. */
export const ASTER_MIN_NOTIONAL = 5;
/** Taker fee, an estimate for the card (Aster's fee page; the account's own rate may be lower). */
export const ASTER_TAKER_PCT = 0.04;
const AGENT_DAYS = 30, RENEW_DAYS = 3;
const PRICE_GUARD_PCT = 2;
const GAS = { approve: 70_000n, deposit: 250_000n };
const DEPOSIT_WAIT_MS = 180_000;
/** Aster's prohibited jurisdictions (Terms, 25 Feb 2026), ISO codes. Warhol does not know a user's country yet. */
export const ASTER_RESTRICTED = ["US", "CA", "GB", "CN", "KP", "RU", "UA", "CU", "IR", "VE", "SY"];
const CG: Record<string, string> = { BTC: "bitcoin", ETH: "ethereum", BNB: "binancecoin", SOL: "solana", XRP: "ripple", DOGE: "dogecoin", ADA: "cardano", LINK: "chainlink", AVAX: "avalanche-2", SUI: "sui", TRX: "tron", HYPE: "hyperliquid", LTC: "litecoin" };

// ---------- public data ----------

/** A market's coin logo for cards: Warhol's own for ETH, BNB and SOL, else CoinGecko's (cached a day). */
const LOGOS: Record<string, string> = { ETH: "/tokens/eth.png", BNB: "/tokens/bnb.png", SOL: "/tokens/sol.png" };
const logoCache = new Map<string, { at: number; v: string | null }>();
export async function asterCoinLogo(base: string): Promise<string | null> {
  const b = base.toUpperCase().replace(/^1000/, "");
  if (LOGOS[b]) { const { env } = await import("./env"); return env.publicUrl + LOGOS[b]; }
  const hit = logoCache.get(b);
  if (hit && Date.now() - hit.at < 86_400_000) return hit.v;
  const { searchCoin } = await import("./coingecko");
  const v = (await searchCoin(b).catch(() => null))?.image ?? null;
  logoCache.set(b, { at: Date.now(), v });
  return v;
}

class AsterError extends Error { constructor(public code: number | null, msg: string) { super(msg); } }

/**
 * Where Aster calls go out from. The API runs in the US (Vercel) and Aster refuses US connections, so when
 * ASTER_RELAY_URL is set, calls go through Warhol's own server in Sydney (Caddy: /relay/aster/*, keyed). This only
 * moves Warhol's server; users in the countries Aster does not serve are still told so on every first Aster card.
 */
function asterRoute(url: string): { url: string; headers: Record<string, string> } {
  const relay = process.env.ASTER_RELAY_URL, key = process.env.ASTER_RELAY_KEY;
  if (!relay || !key) return { url, headers: {} };
  const out = url.startsWith(ASTER_FAPI) ? `${relay}/relay/aster${url.slice(ASTER_FAPI.length)}`
    : url.startsWith(ASTER_CHAINAPI) ? `${relay}/relay/asterchain${url.slice(ASTER_CHAINAPI.length)}` : url;
  return out === url ? { url, headers: {} } : { url: out, headers: { "x-warhol-relay": key } };
}

async function asterFetch<T>(url0: string, init?: RequestInit): Promise<T> {
  const { url, headers: via } = asterRoute(url0);
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000), headers: { ...(init?.body ? { "content-type": "application/x-www-form-urlencoded" } : {}), "user-agent": "warhol/1", ...(init?.headers ?? {}), ...via } });
  const t = await r.text();
  let j: any = null;
  try { j = JSON.parse(t); } catch { /* not json */ }
  if (!r.ok || (j && typeof j.code === "number" && j.code < 0) || (j && typeof j.code === "number" && j.code !== 200 && j.msg && !("orderId" in j))) {
    throw new AsterError(j?.code ?? r.status, `Aster: ${j?.msg ?? t.slice(0, 160) ?? r.status}`);
  }
  return j as T;
}

type Filter = { filterType: string; tickSize?: string; stepSize?: string; minQty?: string; maxQty?: string; notional?: string; multiplierUp?: string; multiplierDown?: string };
export type AsterSymbol = { symbol: string; baseAsset: string; quoteAsset: string; status: string; contractType: string; filters: Filter[]; maintMarginPercent: string; requiredMarginPercent: string };
let info: { at: number; symbols: AsterSymbol[] } | null = null;
export async function asterSymbols(): Promise<AsterSymbol[]> {
  if (info && Date.now() - info.at < 5 * 60_000) return info.symbols;
  const r = await asterFetch<{ symbols: AsterSymbol[] }>(`${ASTER_FAPI}/fapi/v3/exchangeInfo`);
  info = { at: Date.now(), symbols: r.symbols };
  return r.symbols;
}
export async function asterFindSymbol(s: string): Promise<AsterSymbol | null> {
  const want = s.trim().toUpperCase().replace(/[-_/ ]/g, "").replace(/PERP$/, "");
  const all = await asterSymbols();
  return all.find((x) => x.symbol === want) ?? all.find((x) => x.symbol === `${want}USDT` && x.contractType === "PERPETUAL") ?? null;
}
const filt = (s: AsterSymbol, t: string) => s.filters.find((f) => f.filterType === t) ?? ({} as Filter);
const decimalsOf = (x: string | undefined) => ((x ?? "1").replace(/0+$/, "").split(".")[1] ?? "").length;
/** Round down to a step and print with the step's decimals (no float noise). */
export function stepDown(v: number, step: string): string {
  const d = decimalsOf(step), st = Number(step);
  const n = Math.floor(v / st + 1e-9) * st;
  return n.toFixed(d);
}
export const asterMark = (symbol: string) => asterFetch<{ markPrice: string }>(`${ASTER_FAPI}/fapi/v3/premiumIndex?symbol=${symbol}`).then((r) => Number(r.markPrice));

let skew: { at: number; ms: number } | null = null;
let lastNonce = 0;
/** µs nonce on Aster's clock (must be within 60 s of server time, never reused). */
async function nonceUs(): Promise<number> {
  if (!skew || Date.now() - skew.at > 5 * 60_000) {
    const t0 = Date.now();
    const r = await asterFetch<{ serverTime: number }>(`${ASTER_FAPI}/fapi/v3/time`).catch(() => null);
    skew = { at: Date.now(), ms: r ? r.serverTime - Math.round((t0 + Date.now()) / 2) : 0 };
  }
  let n = (Date.now() + skew.ms) * 1000;
  if (n <= lastNonce) n = lastNonce + 1;
  lastNonce = n;
  return n;
}

// ---------- the user's agent key ----------

type AgentState = { v: 1; address: string; key: string; expired: number; spot: boolean; registered: boolean; referral: boolean; user: string; approvedAt: number | null };

function agentKey(): Buffer | null {
  for (const v of [process.env.ASTER_AGENT_KEY, process.env.WALLET_MASTER_KEY]) {
    const b = v ? Buffer.from(v, "base64") : null;
    if (b?.length === 32) return b;
  }
  return null;
}

async function loadAgent(userId: string, user: string): Promise<AgentState | null> {
  const k = agentKey();
  if (!k) return null;
  const r = await sql()`select aster_agent_enc from wallets where user_id = ${userId}`.catch(() => [] as Record<string, unknown>[]);
  const enc = r[0]?.aster_agent_enc as string | null | undefined;
  if (!enc) return null;
  try {
    const s = JSON.parse(Buffer.from(open(enc, k)).toString("utf8")) as AgentState;
    return s.user.toLowerCase() === user.toLowerCase() ? s : null;
  } catch { return null; }
}
async function saveAgent(userId: string, s: AgentState) {
  const k = agentKey();
  if (!k) throw new Error("Aster trading is not set up on this server (no ASTER_AGENT_KEY)");
  await sql()`update wallets set aster_agent_enc = ${seal(new Uint8Array(Buffer.from(JSON.stringify(s), "utf8")), k)} where user_id = ${userId}`;
}
const agentUsable = (s: AgentState | null) => Boolean(s && s.approvedAt && s.expired - Date.now() > RENEW_DAYS * 86_400_000);
const hex = (b: Uint8Array) => `0x${Buffer.from(b).toString("hex")}`;

/** Sign with the agent key, outside the signer (the agent can only trade; see the header). */
function agentSig(s: AgentState, msg: string): string {
  const secret = new Uint8Array(Buffer.from(s.key.replace(/^0x/, ""), "hex"));
  try { return hex(evmSign("evm_typed", encodeTyped(asterMessageTyped(msg)), secret)); } finally { secret.fill(0); }
}

type Scope = { read: true } | { userId: string; intentId: string };
/** A signed fapi request with the agent: GET for reads; anything else only for an executing intent. */
async function agentCall<T>(s: AgentState, scope: Scope, method: "GET" | "POST" | "DELETE", path: string, params: [string, string][] = [], base = ASTER_FAPI): Promise<T> {
  const all: [string, string][] = [...params, ["nonce", String(await nonceUs())], ["user", s.user], ["signer", s.address]];
  const qs = asterQuery(all);
  if (method !== "GET") {
    if ("read" in scope) throw new Error("Aster: only reads outside a confirmed card");
    await checkScope({ userId: scope.userId }, { intentId: scope.intentId }, "message", [new TextEncoder().encode(qs)]);
  }
  const body = `${qs}&signature=${agentSig(s, qs)}`;
  return method === "GET" ? asterFetch<T>(`${base}${path}?${body}`) : asterFetch<T>(`${base}${path}`, { method, body });
}

/** Main-key EIP-712 signature through the signer, for this intent (policy: aster-sign.ts). */
async function mainSig(userId: string, intentId: string, td: TypedDataDefinition): Promise<string> {
  const [sig] = await backend().signEvm({ userId }, { intentId }, "evm_typed", [encodeTyped(td)]);
  return hex(sig);
}

/** Make and approve a fresh agent: first time registerAndApproveAgent with the referral code, else approveAgent. */
async function enableAgent(userId: string, intentId: string, user: string, prev: AgentState | null, spot: boolean): Promise<AgentState> {
  const secret = newEvmSecret();
  const address = evmAddressOfSecret(secret);
  const s: AgentState = { v: 1, address, key: Buffer.from(secret).toString("hex"), expired: Date.now() + AGENT_DAYS * 86_400_000, spot, registered: prev?.registered ?? false, referral: prev?.referral ?? false, user: getAddress(user), approvedAt: null };
  secret.fill(0);
  await saveAgent(userId, s); // kept before approval so a crash does not leave an approved key nobody holds
  const ip = ipWhitelist(), builder = asterBuilder();
  let done = false;
  if (!s.registered && !builder) {
    const code = asterReferral();
    const nonce = await nonceUs();
    const msg = registerAgentMsg({ user: s.user, nonce, agentName: "warhol", agentAddress: address, expired: s.expired, canSpotTrade: spot, canPerpTrade: true, ipWhitelist: ip });
    const signature = await mainSig(userId, intentId, asterMessageTyped(msg, ASTER_SIG_CHAIN_ID));
    const body = asterQuery([["user", s.user], ["nonce", String(nonce)], ["agentName", "warhol"], ["agentAddress", address], ["expired", String(s.expired)], ["signatureChainId", "56"], ["signature", signature],
      ["canSpotTrade", String(spot)], ["canPerpTrade", "true"], ["canWithdraw", "false"], ...(ip ? [["ipWhitelist", ip]] as [string, string][] : []), ...(code ? [["agentCode", code]] as [string, string][] : [])]);
    done = await asterFetch(`${ASTER_FAPI}/fapi/v3/registerAndApproveAgent`, { method: "POST", body }).then(() => true).catch(() => false);
    if (done) s.referral = Boolean(code);
  }
  if (!done) {
    const nonce = await nonceUs();
    const args = { agentName: "warhol", agentAddress: address, ipWhitelist: ip, expired: s.expired, canSpotTrade: spot, canPerpTrade: true, builder, user: s.user, nonce };
    const signature = await mainSig(userId, intentId, approveAgentTyped(args));
    const body = asterQuery([...approveAgentParams(args).map(([k, v]) => [k, String(v)] as [string, string]), ["signature", signature], ["signatureChainId", "56"]]);
    await asterFetch(`${ASTER_FAPI}/fapi/v3/approveAgent`, { method: "POST", body });
  }
  s.registered = true;
  s.approvedAt = Date.now();
  await saveAgent(userId, s);
  return s;
}

// ---------- account reads ----------

type Bal = { asset: string; balance: string; availableBalance: string; maxWithdrawAmount: string; crossUnPnl?: string };
type Pos = { symbol: string; positionAmt: string; entryPrice: string; markPrice: string; unRealizedProfit: string; liquidationPrice: string; leverage: string; marginType: string; isolatedMargin: string; positionSide: string; notional: string };
type Ord = { symbol: string; orderId: number; type: string; side: string; price: string; stopPrice: string; origQty: string; closePosition: boolean; status: string };

export type AsterPosition = {
  venue: "Aster"; symbol: string; side: "long" | "short"; size: number; entryPrice: number | null; markPrice: number | null; notionalUsd: number;
  unrealizedPnlUsd: number | null; pnlPct: number | null; liquidationPrice: number | null; marginUsd: number; leverage: number | null;
  fundingOwedUsd: null; hasTpSl: boolean; logo: null; positionSide: string; amt: string; marginType: string;
};
export type AsterAccount = { linked: boolean; usable: boolean; expiresAt: string | null; usdt: number | null; usdtAvailable: number | null; maxWithdraw: number | null; positions: AsterPosition[]; openOrders: Ord[]; error: string | null };

export async function asterAccount(userId: string, user: string): Promise<AsterAccount & { state: AgentState | null }> {
  const s = await loadAgent(userId, user);
  const base = { linked: Boolean(s?.approvedAt), usable: agentUsable(s), expiresAt: s ? new Date(s.expired).toISOString() : null, state: s };
  if (!s?.approvedAt || s.expired < Date.now()) return { ...base, usdt: null, usdtAvailable: null, maxWithdraw: null, positions: [], openOrders: [], error: null };
  try {
    const [bals, pos, ords] = await Promise.all([
      agentCall<Bal[]>(s, { read: true }, "GET", "/fapi/v3/balance"),
      agentCall<Pos[]>(s, { read: true }, "GET", "/fapi/v3/positionRisk"),
      agentCall<Ord[]>(s, { read: true }, "GET", "/fapi/v3/openOrders"),
    ]);
    const u = bals.find((b) => b.asset === "USDT");
    const positions = pos.filter((p) => Number(p.positionAmt) !== 0).map((p): AsterPosition => {
      const amt = Number(p.positionAmt), mark = Number(p.markPrice), notional = Math.abs(Number(p.notional) || amt * mark), lev = Number(p.leverage) || null;
      const margin = p.marginType?.toLowerCase() === "isolated" ? Number(p.isolatedMargin) : lev ? notional / lev : 0, pnl = Number(p.unRealizedProfit);
      return {
        venue: "Aster", symbol: p.symbol.replace(/USDT$/, ""), side: amt > 0 ? "long" : "short", size: Math.abs(amt), entryPrice: Number(p.entryPrice) || null, markPrice: mark || null,
        notionalUsd: notional, unrealizedPnlUsd: pnl, pnlPct: margin ? (pnl / margin) * 100 : null, liquidationPrice: Number(p.liquidationPrice) || null, marginUsd: margin, leverage: lev,
        fundingOwedUsd: null, hasTpSl: ords.some((o) => o.symbol === p.symbol && o.closePosition), logo: null, positionSide: p.positionSide, amt: p.positionAmt, marginType: p.marginType,
      };
    });
    return { ...base, usdt: u ? Number(u.balance) : 0, usdtAvailable: u ? Number(u.availableBalance) : 0, maxWithdraw: u ? Number(u.maxWithdrawAmount) : 0, positions, openOrders: ords, error: null };
  } catch (e) {
    // -5050: approved but nothing deposited yet; anything else: the agent may have been removed on Aster's site
    const code = (e as AsterError).code;
    return { ...base, usable: base.usable && code === -5050, usdt: code === -5050 ? 0 : null, usdtAvailable: code === -5050 ? 0 : null, maxWithdraw: code === -5050 ? 0 : null, positions: [], openOrders: [], error: code === -5050 ? null : (e as Error).message };
  }
}

// ---------- checks ----------

async function priceCheck(sym: AsterSymbol, mark: number): Promise<Check> {
  const id = CG[sym.baseAsset];
  if (!id) return { name: "Price check", ok: mark > 0, detail: `Aster mark ${fmtUsd(mark)} (no CoinGecko reference for ${sym.baseAsset})` };
  const ref = await prices([id]).then((p) => p.prices[id]?.usd ?? null).catch(() => null);
  if (!ref) return { name: "Price check", ok: mark > 0, detail: `Aster mark ${fmtUsd(mark)}; CoinGecko had no price` };
  const dev = (Math.abs(mark - ref) / ref) * 100;
  return { name: "Price check", ok: dev <= PRICE_GUARD_PCT, detail: `Aster ${fmtUsd(mark)} vs CoinGecko ${fmtUsd(ref)} (${dev.toFixed(2)}% apart, max ${PRICE_GUARD_PCT}%)` };
}

/** Blocks when Warhol knows the user's country and Aster does not serve it; otherwise a plain note. */
export function asterRegionCheck(country?: string | null): Check {
  const c = (country ?? "").toUpperCase();
  if (c && ASTER_RESTRICTED.includes(c)) return { name: "Region", ok: false, detail: "Aster does not serve your country" };
  return { name: "Region", ok: true, detail: "Not available in the US, UK, Canada, China, Russia and a few other countries" };
}

const usdtWallet = (from: string) => evmClient("bnb").readContract({ address: USDT.address as `0x${string}`, abi: erc20Abi, functionName: "balanceOf", args: [getAddress(from)] });
const ceil2 = (n: number) => Math.ceil(n * 100 - 1e-9) / 100;
const strip = (n: number) => String(Number(n.toFixed(8)));

// ---------- open ----------

export type AsterOpenParams = { venue: string; symbol: string; side: "long" | "short"; marginUsd: number; leverage: number; takeProfit?: number | null; stopLoss?: number | null; limitPrice?: number | null; marginMode?: "isolated" | "cross" };

type Plan = { sym: AsterSymbol; mark: number; qty: string; price: string | null; notional: number; usedMargin: number; maxLev: number; deposit: number; checks: Check[]; acct: AsterAccount; rows: [string, string][]; enable: "new" | "renew" | null; fee: number; liq: number | null };

async function planOpen(acct: Pick<Account, "limits" | "userId">, from: string, p: AsterOpenParams, aa: AsterAccount & { state: AgentState | null }): Promise<Plan> {
  const sym = await asterFindSymbol(p.symbol);
  if (!sym) throw new Error(`Aster has no ${p.symbol.toUpperCase()} perp.`);
  const mark = await asterMark(sym.symbol);
  const lot = filt(sym, p.limitPrice ? "LOT_SIZE" : "MARKET_LOT_SIZE"), pf = filt(sym, "PRICE_FILTER"), pp = filt(sym, "PERCENT_PRICE");
  const minNotional = Number(filt(sym, "MIN_NOTIONAL").notional ?? ASTER_MIN_NOTIONAL);
  let bracket: number | null = null;
  if (aa.usable && aa.state) {
    const b = await agentCall<{ brackets: { initialLeverage: number }[] } | { brackets: { initialLeverage: number }[] }[]>(aa.state, { read: true }, "GET", "/fapi/v3/leverageBrackets", [["symbol", sym.symbol]]).catch(() => null);
    const one = Array.isArray(b) ? b[0] : b;
    bracket = one?.brackets?.length ? Math.max(...one.brackets.map((x) => Number(x.initialLeverage))) : null;
  }
  // without a signed read, 1 / required margin is a safe lower bound for the symbol's cap
  const symCap = bracket ?? Math.max(1, Math.floor(100 / Math.max(1, Number(sym.requiredMarginPercent) || 5)));
  const maxLev = Math.min(acct.limits.maxLeverage, ASTER_MAX_LEVERAGE, symCap);
  const px = p.limitPrice ? Number(stepDown(p.limitPrice, pf.tickSize ?? "0.01")) : mark;
  const notional = p.marginUsd * p.leverage;
  const qty = stepDown(px > 0 ? notional / px : 0, lot.stepSize ?? "0.001");
  const realNotional = Number(qty) * px;
  const fee = realNotional * (ASTER_TAKER_PCT / 100);
  // Aster sizes go in steps (0.001 BTC): the order is rounded down, and the margin it really ties up is its notional / leverage
  const usedMargin = realNotional > 0 ? Math.ceil((realNotional / p.leverage) * 100) / 100 : p.marginUsd;
  const need = usedMargin + fee * 2; // open now, and the close later
  const have = aa.usdtAvailable ?? 0;
  const deposit = have >= need ? 0 : ceil2(need - have + Math.max(0.2, realNotional * 0.001));
  const walletUsdt = Number(formatUnits(await usdtWallet(from), USDT.decimals));
  const mmr = (Number(sym.maintMarginPercent) || 2.5) / 100;
  const liq = px > 0 ? (p.side === "long" ? px * (1 - 1 / p.leverage + mmr) : px * (1 + 1 / p.leverage - mmr)) : null;
  const tpSlOk = (!p.takeProfit || (p.side === "long" ? p.takeProfit > px : p.takeProfit < px)) && (!p.stopLoss || (p.side === "long" ? p.stopLoss < px : p.stopLoss > px));
  const lo = mark * Number(pp.multiplierDown ?? 0), hi = mark * Number(pp.multiplierUp ?? Infinity);
  const checks: Check[] = [
    { name: "Market", ok: sym.status === "TRADING" && mark > 0, detail: `${sym.symbol} on Aster is ${sym.status.toLowerCase()}` },
    { name: "Leverage", ok: p.leverage >= 1 && p.leverage <= maxLev && Number.isInteger(p.leverage), detail: `${p.leverage}x of ${maxLev}x max (yours ${acct.limits.maxLeverage}x, Aster ${symCap}x${bracket ? "" : " or more"}, Warhol ${ASTER_MAX_LEVERAGE}x; whole numbers only)` },
    { name: "Size", ok: realNotional >= minNotional && Number(qty) >= Number(lot.minQty ?? 0) && Number(qty) <= Number(lot.maxQty ?? Infinity), detail: Number(qty) > 0 && realNotional >= minNotional ? `${qty} ${sym.baseAsset}, ${fmtUsd(realNotional)} position` : (() => {
      const minQ = Math.max(Number(lot.minQty ?? 0), Number(lot.stepSize ?? 0.001));
      const minUsd = Math.max(minNotional, minQ * px);
      return `The smallest ${sym.baseAsset} order on Aster is about ${fmtUsd(minUsd)} (${minQ} ${sym.baseAsset}); at ${p.leverage}x that needs at least ${fmtUsd(Math.ceil(minUsd / p.leverage * 100) / 100)} margin`;
    })() },
    await priceCheck(sym, mark),
    ...(p.limitPrice ? [{ name: "Limit price", ok: px >= lo && px <= hi, detail: `${fmtUsd(px)}; Aster takes limit prices within ${fmtUsd(lo)} to ${fmtUsd(hi)} right now` }] : []),
    ...(p.takeProfit || p.stopLoss ? [{ name: "Take profit / stop loss", ok: tpSlOk && !p.limitPrice, detail: p.limitPrice ? "Set them after the limit order fills" : tpSlOk ? "On the right side of the price" : `Take profit must be ${p.side === "long" ? "above" : "below"} and stop loss ${p.side === "long" ? "below" : "above"} the price` }] : []),
    { name: "Balance", ok: deposit === 0 || walletUsdt >= deposit, detail: `${fmtUsd(have + walletUsdt)} USDT available, ${fmtUsd(need)} needed` },
    asterRegionCheck(null),
  ];
  const enable = aa.usable ? null : aa.linked ? "renew" : "new";
  const rows: [string, string][] = [
    ["Margin", p.marginMode === "cross" ? "cross (your whole Aster balance backs it)" : "isolated (only this margin is at risk)"],
    ...(realNotional > 0 && usedMargin < p.marginUsd - 0.05 ? [["Size", `${qty} ${sym.baseAsset}: ${sym.baseAsset} goes in steps of ${lot.stepSize ?? "0.001"}, so ${fmtUsd(p.marginUsd)} at ${p.leverage}x rounds down to ${fmtUsd(usedMargin)} of margin`] as [string, string]] : []),
    ...(p.limitPrice ? [["Order", `limit at ${fmtUsd(px)}, waits until the price gets there`] as [string, string]] : []),
  ];
  return { sym, mark, qty, price: p.limitPrice ? String(px) : null, notional: realNotional, usedMargin, maxLev, deposit, checks, acct: aa, rows, enable, fee, liq };
}

export async function asterOpenQuote(acct: Pick<Account, "limits" | "userId">, from: string, p: AsterOpenParams) {
  const aa = await asterAccount(acct.userId, from);
  const pl = await planOpen(acct, from, p, aa);
  if (!agentKey()) pl.checks.push({ name: "Aster setup", ok: false, detail: "Aster trading is not set up on this server yet" });
  const fees = pl.deposit > 0 ? await feeFields("bnb") : null;
  const gasPlan = fees && pl.checks.every((c) => c.ok) ? await planEvmGas(acct.userId, "bnb", from, ((GAS.approve + GAS.deposit) * feeOf(fees) * 13n) / 10n, 0n) : null;
  if (gasPlan) pl.checks.push({ name: "Fees", ok: gasPlan.ok, detail: `${gasPlan.detail} (for the deposit into Aster)` });
  const quote = {
    venue: "Aster", venueLogo: LOGO, logo: await asterCoinLogo(pl.sym.baseAsset), url: `${ASTER_URL}/${pl.sym.symbol}`, market: pl.sym.baseAsset, symbol: pl.sym.symbol, side: p.side, marginUsd: pl.usedMargin, askedMarginUsd: p.marginUsd, leverage: p.leverage,
    notionalUsd: pl.notional, size: Number(pl.qty), qty: pl.qty, markPrice: pl.price ? Number(pl.price) : pl.mark, estLiquidationPrice: pl.liq, feeUsd: pl.fee, takerFeePct: ASTER_TAKER_PCT,
    takeProfit: p.takeProfit ?? null, stopLoss: p.stopLoss ?? null, limitPrice: pl.price ? Number(pl.price) : null, marginMode: p.marginMode ?? "isolated", maxLeverage: pl.maxLev,
    depositUsdt: pl.deposit, enable: pl.enable, asterRows: pl.rows, offchain: true,
    chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, from,
    gas: gasPlan && gasPlan.ok ? (gasPlan.mode === "tank" ? { by: "warhol", usd: gasPlan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(gasPlan),
    gasNote: pl.deposit > 0 ? gasPlan?.detail ?? null : "none, Aster trades off chain",
    asOf: new Date().toISOString(), source: ASTER_SOURCE,
  };
  return { checks: pl.checks, quote, usd: Math.max(pl.usedMargin, pl.deposit), venueParams: { ...p, venue: "aster", symbol: pl.sym.baseAsset } };
}

function notOn(): never { throw new Error("Aster trading is not on in Warhol yet. partner_markets app aster shows Aster's prices."); }

export async function prepareAsterOpen(userId: string, p: AsterOpenParams, agent: string | null) {
  if (!asterOn()) notOn();
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const r = await asterOpenQuote(acct, from, p);
  const limits = await baseChecks(acct, r.usd);
  return insertIntent(acct, "perp_open", r.venueParams, r.quote, r.usd, [...limits, ...r.checks], agent);
}

// ---------- close ----------

export type AsterCloseParams = { venue: string; symbol: string; side?: "long" | "short" };

export async function prepareAsterClose(userId: string, p: AsterCloseParams, agent: string | null) {
  if (!asterOn()) notOn();
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const sym = await asterFindSymbol(p.symbol);
  const aa = await asterAccount(userId, from);
  const mine = aa.positions.filter((x) => (sym ? x.symbol === sym.baseAsset : x.symbol === p.symbol.toUpperCase()) && (!p.side || x.side === p.side));
  const pos = mine[0] ?? null;
  const mark = sym ? await asterMark(sym.symbol).catch(() => null) : null;
  const checks: Check[] = [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    { name: "Position", ok: Boolean(pos) && mine.length === 1, detail: !aa.linked ? "Warhol has no access to an Aster account for you yet" : !pos ? `No open ${sym?.baseAsset ?? p.symbol.toUpperCase()} position on Aster` : mine.length > 1 ? "Both a long and a short: say which" : `${pos.side} ${pos.size} ${pos.symbol}, ${fmtUsd(pos.marginUsd)} margin` },
  ];
  const others = sym ? aa.openOrders.filter((o) => o.symbol === sym.symbol).length : 0;
  const quote = {
    venue: "Aster", venueLogo: LOGO, url: sym ? `${ASTER_URL}/${sym.symbol}` : ASTER_URL, market: sym?.baseAsset ?? p.symbol.toUpperCase(), symbol: sym?.symbol ?? null, side: pos?.side ?? p.side ?? null,
    position: pos, markPrice: mark, logo: null, offchain: true, enable: aa.usable ? null : aa.linked ? "renew" : null,
    asterRows: [["Aster account", aa.usdt != null ? `${fmtUsd(aa.usdt)} USDT` : "not linked"], ...(pos?.liquidationPrice ? [["Liquidation now", fmtUsd(pos.liquidationPrice)]] : []), ...(others ? [["Open orders", `${others} on ${sym!.baseAsset} are cancelled too`]] : []), ...(!aa.usable && aa.linked ? [["Aster access", "Renews Warhol's trade-only access for 30 days"]] : [])],
    chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, from, gas: null, gasNote: "none, Aster trades off chain", receive: "USDT in your Aster account",
    asOf: new Date().toISOString(), source: ASTER_SOURCE,
  };
  return insertIntent(acct, "perp_close", { venue: "aster", symbol: quote.market, side: pos?.side ?? p.side }, quote, 0, checks, agent);
}

// ---------- withdraw (Aster futures -> the user's BNB Chain wallet) ----------

export type AsterWithdrawParams = { amount: number | "all" };

export async function asterWithdrawFee(): Promise<number> {
  const r = await asterFetch<{ gasCost: number }>(`${ASTER_CHAINAPI}/aster-chain/v3/withdraw/estimateFee?chainId=56&asset=USDT`);
  return Number(r.gasCost);
}

export async function prepareAsterWithdraw(userId: string, p: AsterWithdrawParams, agent: string | null) {
  if (!asterOn()) notOn();
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const [aa, fee] = await Promise.all([asterAccount(userId, from), asterWithdrawFee()]);
  const max = aa.maxWithdraw ?? 0;
  const amount = p.amount === "all" ? Math.floor(max * 100) / 100 : p.amount;
  const checks: Check[] = [
    { name: "Agent active", ok: !acct.limits.paused, detail: acct.limits.paused ? "You paused agent trading on Warhol" : "Not paused" },
    { name: "Aster account", ok: aa.linked && aa.maxWithdraw != null, detail: aa.linked ? (aa.error ? `Aster did not answer: ${aa.error.slice(0, 80)}` : "Linked") : "Warhol has no access to an Aster account for you yet" },
    { name: "Balance", ok: amount > fee && amount <= max + 1e-9, detail: `${fmtUsd(max)} USDT can be withdrawn from Aster; ${fmtUsd(amount)} asked, the fee is about ${fee} USDT` },
  ];
  const rows: [string, string][] = [["To", `your Warhol wallet on BNB Chain (${from.slice(0, 6)}...${from.slice(-4)})`], ["Aster fee", `about ${fee} USDT`], ["Arrives", "in a few minutes"]];
  const quote = {
    venue: "Aster", action: "withdraw", symbol: "USDT", amount, fee, receiver: from, from, url: ASTER_URL, offchain: true, usd: amount,
    chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, gas: null, gasNote: "none, Aster pays it from the fee", icon: "/tokens/usdt.png",
    view: { t1: "Withdraw from Aster", t2: "Aster futures account to BNB Chain", amt: `${strip(amount)} USDT`, amt2: `about ${strip(Math.max(0, amount - fee))} after the fee`, app: "Aster", logo: LOGO, rows, text: `Withdraw ${strip(amount)} USDT from the user's Aster futures account to their Warhol wallet on BNB Chain (${from}); Aster's fee is about ${fee} USDT and it arrives in a few minutes` },
    asOf: new Date().toISOString(), source: `${ASTER_SOURCE}; fee from chainapi.asterdex.com estimateFee`,
  };
  return insertIntent(acct, "lend_withdraw", { venue: "aster", symbol: "USDT", amount, withdraw: true }, quote, 0, checks, agent);
}

// ---------- confirm ----------

export const isAsterIntent = (it: IntentView) => (it.quote as { venue?: string } | null)?.venue === "Aster";

const VAULT_ABI = parseAbi(["function depositFor(address currency, address forAddress, uint256 amount, uint256 broker) payable"]);

/** Exported for the fork kit (scripts/fork); it still signs only inside an executing intent of this user. */
export async function depositUsdt(userId: string, it: IntentView, from: string, amount: number): Promise<string> {
  const scope = { intentId: it.id };
  const units = parseUnits(amount.toFixed(6), USDT.decimals);
  const have = await usdtWallet(from);
  if (have < units) throw new Error(`Not enough USDT on BNB Chain: ${formatUnits(have, 18)} held, ${amount} needed for Aster. Nothing was traded.`);
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", from, ((GAS.approve + GAS.deposit) * feeOf(fees) * 13n) / 10n, 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", from, plan, scope);
  // through the Warhol Router when it has asterDeposit (version 2): the same vault, the same account, on the router's record
  if (await routerOk(null) && (await routerVersion()) >= 2) {
    const r = routerQuote(null)!;
    let hash = "";
    for (const c of await routerAsterDepositCalls({ address: r.address, feeBps: 0 }, from, USDT.address, units)) {
      const est = await estimateCost("bnb", from, c).catch((e) => { throw new Error(`Aster's vault refused the deposit: ${(e as Error).message.split("\n")[0]}. The USDT stays in your wallet.`); });
      hash = (await evmSend("bnb", { userId }, from, scope, c, est)).hash;
    }
    await repayEvmGas(userId, "bnb", from, scope);
    return hash;
  }
  const approve: EvmCall = { to: USDT.address, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [getAddress(ASTER_VAULT), units] }) };
  await evmSend("bnb", { userId }, from, scope, approve, await estimateCost("bnb", from, approve).catch(() => ({ gas: GAS.approve, fees, costWei: 0n })));
  const dep: EvmCall = { to: ASTER_VAULT, data: encodeFunctionData({ abi: VAULT_ABI, functionName: "depositFor", args: [getAddress(USDT.address), getAddress(from), units, 0n] }) };
  const est = await estimateCost("bnb", from, dep).catch((e) => { throw new Error(`Aster's vault refused the deposit: ${(e as Error).message.split("\n")[0]}. The USDT stays in your wallet.`); });
  const { hash } = await evmSend("bnb", { userId }, from, scope, dep, est);
  await repayEvmGas(userId, "bnb", from, scope);
  return hash;
}

async function waitCredit(userId: string, from: string, need: number, hash: string): Promise<void> {
  const until = Date.now() + DEPOSIT_WAIT_MS;
  while (Date.now() < until) {
    const a = await asterAccount(userId, from);
    if ((a.usdtAvailable ?? 0) >= need) return;
    await new Promise((r) => setTimeout(r, 5_000));
  }
  throw new Error(`Your USDT went into Aster's vault (${hash}) but Aster has not credited it yet. No trade was placed; ask again in a few minutes.`);
}

const sideOf = (s: "long" | "short") => (s === "long" ? "BUY" : "SELL");
const flip = (s: "long" | "short") => (s === "long" ? "SELL" : "BUY");

/** Confirm an Aster card. Returns what goes in the intent's signature: the order id, or the withdraw id. */
export async function runAster(userId: string, it: IntentView): Promise<{ signature: string; reason?: string }> {
  if (!asterOn()) notOn();
  const q = it.quote as Record<string, any>;
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const scope = { userId, intentId: it.id };
  let aa = await asterAccount(userId, from);
  let s = aa.state;

  if (it.kind === "lend_withdraw") {
    if (!s?.approvedAt) throw new Error("Warhol has no access to an Aster account for you");
    if (aa.maxWithdraw != null && Number(q.amount) > aa.maxWithdraw + 1e-9) throw new Error(`Only ${aa.maxWithdraw} USDT can be withdrawn from Aster right now`);
    const w: WithdrawArgs = { receiver: getAddress(from), asset: "USDT", amount: strip(Number(q.amount)), fee: strip(Number(q.fee)), userNonce: BigInt(Date.now()) * 1000n };
    const userSignature = await mainSig(userId, it.id, withdrawActionTyped(w));
    const params = withdrawParams(w, userSignature, await nonceUs(), getAddress(from));
    const qs = asterQuery(params);
    const auth = await mainSig(userId, it.id, asterMessageTyped(qs));
    const r = await asterFetch<{ withdrawId?: string; hash?: string }>(`${ASTER_CHAINAPI}/aster-chain/v3/perp/user-withdraw`, { method: "POST", body: `${qs}&signature=${auth}` });
    return { signature: String(r.withdrawId || r.hash || "submitted"), reason: `Aster withdrawal ${r.withdrawId ?? ""} sent${r.hash ? ` (${r.hash})` : ""}; it arrives in your BNB Chain wallet in a few minutes` };
  }

  // 1. trading access (before the deposit: reading the balance needs the agent)
  if (!aa.usable) {
    s = await enableAgent(userId, it.id, from, s, false);
    aa = await asterAccount(userId, from);
  }
  const notes: string[] = [];
  if (it.kind === "perp_close") {
    const pos = aa.positions.find((x) => x.symbol === q.market && (!q.side || x.side === q.side));
    if (!pos) throw new Error(`No open ${q.market} position on Aster`);
    const symbol = `${pos.symbol}USDT`;
    const hedge = pos.positionSide && pos.positionSide !== "BOTH";
    const r = await agentCall<{ orderId: number }>(s!, scope, "POST", "/fapi/v3/order", [["symbol", symbol], ["side", flip(pos.side)], ["type", "MARKET"], ["quantity", pos.amt.replace(/^-/, "")],
      ...(hedge ? [["positionSide", pos.positionSide]] as [string, string][] : [["reduceOnly", "true"]] as [string, string][]), ["newOrderRespType", "RESULT"]]);
    if (aa.openOrders.some((o) => o.symbol === symbol)) await agentCall(s!, scope, "DELETE", "/fapi/v3/allOpenOrders", [["symbol", symbol]]).catch(() => notes.push("open orders on this market could not be cancelled"));
    return { signature: String(r.orderId), reason: notes.length ? notes.join("; ") : undefined };
  }

  // perp_open: price again, then fresh quantity at today's price
  const p = it.params as unknown as AsterOpenParams;
  const pl = await planOpen(acct, from, p, aa);
  const bad = pl.checks.filter((c) => !c.ok && c.name !== "Balance");
  if (bad.length) throw new Error(`${bad[0].name} at confirm: ${bad[0].detail}. Nothing was traded.`);
  // 2. deposit what is short
  if (pl.deposit > 0) {
    if (pl.deposit > Number(q.depositUsdt ?? 0) * 1.1 + 0.5) throw new Error(`The deposit grew from ${q.depositUsdt} to ${pl.deposit} USDT since the card was made; ask again`);
    const need = (aa.usdtAvailable ?? 0) + pl.deposit - 0.01;
    const hash = await depositUsdt(userId, it, from, pl.deposit);
    notes.push(`moved ${pl.deposit.toFixed(2)} USDT into Aster (${hash})`);
    await waitCredit(userId, from, Math.min(need, pl.usedMargin), hash);
  }
  try {
    return await placeOpen(s!, scope, p, pl, notes);
  } catch (e) {
    // the deposit stays in the user's own Aster account; say so with the error
    throw new Error(notes.length ? `${(e as Error).message}. Before that, Warhol ${notes.join("; ")}: it stays in your Aster account (positions shows it; prepare a withdrawal to move it back).` : (e as Error).message);
  }
}

async function placeOpen(s: AgentState, scope: Scope, p: AsterOpenParams, pl: Plan, notes: string[]): Promise<{ signature: string; reason?: string }> {
  // 3. margin mode and leverage
  await agentCall(s, scope, "POST", "/fapi/v3/marginType", [["symbol", pl.sym.symbol], ["marginType", p.marginMode === "cross" ? "CROSSED" : "ISOLATED"]])
    .catch((e) => {
      if ((e as AsterError).code === -4046) return; // already in that mode
      notes.push(/multi.?assets/i.test((e as Error).message) && p.marginMode !== "cross"
        ? "opened with cross margin: this Aster account is in multi-assets mode, which has no isolated margin (switch it in Aster's settings for isolated)"
        : `kept the current margin mode (${(e as Error).message.slice(0, 60)})`);
    });
  await agentCall(s, scope, "POST", "/fapi/v3/leverage", [["symbol", pl.sym.symbol], ["leverage", String(p.leverage)]]);
  // 4. the order, then take profit / stop loss
  const order: [string, string][] = pl.price
    ? [["symbol", pl.sym.symbol], ["side", sideOf(p.side)], ["type", "LIMIT"], ["timeInForce", "GTC"], ["quantity", pl.qty], ["price", pl.price]]
    : [["symbol", pl.sym.symbol], ["side", sideOf(p.side)], ["type", "MARKET"], ["quantity", pl.qty], ["newOrderRespType", "RESULT"]];
  const r = await agentCall<{ orderId: number; status?: string; avgPrice?: string }>(s, scope, "POST", "/fapi/v3/order", order);
  const tick = filt(pl.sym, "PRICE_FILTER").tickSize ?? "0.01";
  for (const [type, price] of [["TAKE_PROFIT_MARKET", p.takeProfit], ["STOP_MARKET", p.stopLoss]] as const) {
    if (!price || pl.price) continue;
    await agentCall(s, scope, "POST", "/fapi/v3/order", [["symbol", pl.sym.symbol], ["side", flip(p.side)], ["type", type], ["stopPrice", stepDown(price, tick)], ["closePosition", "true"], ["workingType", "MARK_PRICE"]])
      .catch((e) => notes.push(`${type === "STOP_MARKET" ? "stop loss" : "take profit"} was not placed (${(e as Error).message.slice(0, 80)}); set it again`));
  }
  // what Aster really opened (margin mode, entry, liquidation) goes on the card, not what was asked for
  if ("intentId" in scope) {
    const pos = await agentCall<Pos[]>(s, { read: true }, "GET", "/fapi/v3/positionRisk").then((xs) => xs.find((x) => x.symbol === pl.sym.symbol && Number(x.positionAmt) !== 0)).catch(() => null);
    if (pos) await sql()`update intents set quote = quote || ${JSON.stringify({
      marginMode: pos.marginType?.toLowerCase() === "isolated" ? "isolated" : "cross",
      estLiquidationPrice: Number(pos.liquidationPrice) > 0 ? Number(pos.liquidationPrice) : null,
      entryPrice: Number(pos.entryPrice) || null,
    })}::jsonb where id = ${scope.intentId}`.catch(() => null);
  }
  return { signature: String(r.orderId), reason: notes.length ? notes.join("; ") : undefined };
}

// ---------- reads for chat ----------

export async function asterPositionsFor(userId: string, evm: string | null): Promise<AsterAccount | null> {
  if (!asterOn() || !evm) return null;
  const a = await asterAccount(userId, evm).catch(() => null);
  return a?.linked ? a : null;
}

export async function asterMarketsList(symbols?: string[]) {
  const all = (await asterSymbols()).filter((s) => s.status === "TRADING" && s.contractType === "PERPETUAL" && s.quoteAsset === "USDT");
  const want = (symbols ?? []).map((x) => x.toUpperCase().replace(/USDT$/, ""));
  const list = want.length ? all.filter((s) => want.includes(s.baseAsset)) : all.slice(0, 15);
  const [marks, logos] = await Promise.all([
    Promise.all(list.map((s) => asterMark(s.symbol).catch(() => null))),
    Promise.all(list.map((s) => asterCoinLogo(s.baseAsset).catch(() => null))),
  ]);
  return list.map((s, i) => ({
    symbol: s.baseAsset, pair: s.symbol, markPrice: marks[i], logo: logos[i], minNotionalUsd: Number(filt(s, "MIN_NOTIONAL").notional ?? ASTER_MIN_NOTIONAL),
    maxLeverage: Math.min(ASTER_MAX_LEVERAGE, Math.max(1, Math.floor(100 / Math.max(1, Number(s.requiredMarginPercent) || 5)))), stepSize: filt(s, "MARKET_LOT_SIZE").stepSize ?? null, tickSize: filt(s, "PRICE_FILTER").tickSize ?? null,
  }));
}
