/**
 * Betting on Probable (probable.markets), BNB Chain's order-book YES/NO market, in USDT.
 *
 * How Probable works (its official SDK @prob/clob 0.5.0 and @prob/core 0.3.0 on npm, by dev@probable.markets; the
 * unofficial Go SDK ivanzzeth/probable-go-clob-client agrees; checked against the live API and chain 15 Dec 2026):
 *  - Every trader has a Probable wallet: a Gnosis Safe 1.3.0 owned by their own key, made by Probable's Safe factory
 *    (createProxy with a signed, no-payment CreateProxy message). Its address is fixed in advance
 *    (factory.computeProxyAddress). The API refuses an account without one ("Proxy wallet not found on chain").
 *  - Orders are EIP-712 "Probable CTF Exchange" orders: maker = that Safe, signer = the user's key, signatureType 2.
 *    The Safe holds the USDT being spent and the outcome shares, and approves the exchange.
 *  - API access: the user's key signs ClobAuthDomain (L1) once to make an API key/secret/passphrase; each later call
 *    carries an HMAC-SHA256 of timestamp + method + path + body with that secret (L2).
 *
 * Warhol's flow on Confirm: make the Safe if missing, move exactly the bet's USDT into it, approve the exchange from
 * the Safe once, sign the order with the user's key and post it as IOC (fills now or not at all), then sweep any
 * USDT left in the Safe back to the user's wallet, so their balance stays where Warhol shows it. Safe calls use
 * Safe's owner-sent signature (v = 1): the user's own address sends execTransaction, so no Safe message is signed.
 */
import { encodeFunctionData, getAddress, hashTypedData, maxUint256, parseAbi, type TypedDataDefinition } from "viem";
import { createHmac } from "node:crypto";
import { backend } from "./signer";
import { encodeTyped } from "./evm-sign";
import { evmClient, type EvmCall } from "./evm";
import { ensureEvmAddress, getAccount } from "./users";
import { sql } from "./db";
import { open, seal } from "./crypto";
import type { Check, IntentView } from "./intents";
import { baseChecks, insertIntent } from "./intents";
import { BSC_USDT, ERC20, bnbChain, feeCheck, fmtUnits, gasFields, getJson, sendBnbCalls, tokenBalance } from "./bnb-bets";

const MARKETS = "https://market-api.probable.markets/public/api/v1";
const API = "https://api.probable.markets";
const P = "/public/api/v1";
export const PROBABLE_TRADE_SOURCE = "Probable API (api.probable.markets) and Probable's exchange on BNB Chain";
// @prob/core 0.3.0 addresses[56]; each checked on chain: the exchange's getCollateral() is USDT, getCtf() the CTF
// below, getSafeFactory() the factory below; the factory's masterCopy() is a Safe "1.3.0".
export const PB_EXCHANGE = "0xF99F5367ce708c66F0860B77B4331301A5597c86" as const;
export const PB_CTF = "0x364d05055614B506e2b9A287E4ac34167204cA83" as const;
export const PB_SAFE_FACTORY = "0xB99159aBF0bF59a512970586F38292f8b9029924" as const;
const FEE_RATE_BPS = 175n; // @prob/core exchangeConfig[56].feeRateBps (the exchange's getMaxFeeRate() is 1000)
const SLIP = 0.02;
export const MIN_PROBABLE_BET_USD = 1; // Probable's minNotional (@prob/clob defaultTradingLimit)
const ZERO = "0x0000000000000000000000000000000000000000" as const;

const FACTORY = parseAbi([
  "function computeProxyAddress(address user) view returns (address)",
  "struct Sig { uint8 v; bytes32 r; bytes32 s; }",
  "function createProxy(address paymentToken, uint256 payment, address paymentReceiver, Sig createSig)",
]);
const SAFE = parseAbi(["function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)"]);
const CTF = parseAbi([
  "function balanceOf(address owner, uint256 id) view returns (uint256)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
]);
const EXCH = parseAbi(["function nonces(address) view returns (uint256)"]);
const TRANSFER = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

// ---------- market data ----------

type PbMarket = { id: string; event_id?: string; question: string; icon?: string; image?: string; market_slug: string; active: boolean; closed: boolean; endDate?: string; tokens?: { token_id: string; outcome: string }[]; clobTokenIds?: string };
type Book = { bids: { price: string; size: string }[]; asks: { price: string; size: string }[]; neg_risk?: boolean };
type Level = [number, number];

export async function probableMarket(id: string): Promise<PbMarket & { yes: string; no: string; url: string }> {
  if (!/^\d+$/.test(id.trim())) throw new Error("A Probable market id is a number. Call partner_markets with app probable to find one.");
  const m = await getJson<PbMarket>(`${MARKETS}/markets/${id.trim()}`, undefined, 15_000).catch(() => { throw new Error(`Probable has no market ${id}. Call partner_markets with app probable to find one.`); });
  const ids: string[] = m.clobTokenIds ? JSON.parse(m.clobTokenIds) : [];
  const yes = m.tokens?.find((t) => /^yes$/i.test(t.outcome))?.token_id ?? ids[0];
  const no = m.tokens?.find((t) => /^no$/i.test(t.outcome))?.token_id ?? ids[1];
  if (!yes || !no) throw new Error("This Probable market is not a YES/NO market.");
  const ev = m.event_id ? await getJson<{ slug: string }>(`${MARKETS}/events/${m.event_id}`, undefined, 300_000).catch(() => null) : null;
  return { ...m, yes, no, url: `https://probable.markets/event/${ev?.slug ?? m.market_slug}` };
}

async function book(tokenId: string): Promise<{ asks: Level[]; bids: Level[]; negRisk: boolean }> {
  const b = await getJson<Book>(`${API}${P}/book?token_id=${tokenId}`, undefined, 5_000);
  const lv = (x: { price: string; size: string }[]) => x.map((l) => [Number(l.price), Number(l.size)] as Level).filter(([p, q]) => p > 0 && q > 0);
  return { asks: lv(b.asks).sort((a, c) => a[0] - c[0]), bids: lv(b.bids).sort((a, c) => c[0] - a[0]), negRisk: Boolean(b.neg_risk) };
}

/** Walk the book for `usd` (buy) or `shares` (sell): what fills, the worst price touched, and whether it all fits. */
function walk(levels: Level[], amount: number, by: "usd" | "shares") {
  let usd = 0, shares = 0, worst = 0;
  for (const [p, q] of levels) {
    const room = by === "usd" ? (amount - usd) / p : amount - shares;
    if (room <= 1e-12) break;
    const take = Math.min(q, room);
    shares += take; usd += take * p; worst = p;
  }
  return { usd, shares, worst, full: by === "usd" ? usd >= amount - 1e-6 : shares >= amount - 1e-9, total: levels.reduce((t, [p, q]) => t + p * q, 0) };
}

/** Probable's taker fee (@prob/clob calculateFee): rate = max(7·p·(1-p)·100, 1) bps, on min(p, 1-p) of the shares' value. */
export function feeShares(price: number, shares: number) {
  const rate = Math.max(7 * price * (1 - price) * 100, 1);
  return (rate / 10000) * Math.min(price, 1 - price) * shares / price;
}

function thinDetail(side: "yes" | "no", buy: boolean, forSale: number, other: Level[]): string {
  const S = side.toUpperCase(), O = side === "yes" ? "NO" : "YES";
  const alt = buy && other.length ? ` ${O} is for sale at ${Math.round(other[0][0] * 100)}¢.` : "";
  if (!buy) return forSale < 0.01 ? `Nobody is buying ${S} on Probable right now. Try again later.` : `Buyers on Probable only want about $${forSale.toFixed(2)} of ${S} right now.`;
  if (forSale < 0.01) return `Nobody is selling ${S} on Probable right now.${alt} Or pick another market.`;
  return `Only about $${forSale.toFixed(2)} of ${S} is for sale on Probable right now: bet that much or less.${alt}`;
}

const GEO: Check = { name: "Region", ok: true, detail: "Probable does not serve some countries; bet only if Probable is allowed where you live" };

// ---------- the user's Probable wallet (a Safe) ----------

export async function probableSafeOf(owner: string): Promise<`0x${string}`> {
  return evmClient("bnb").readContract({ address: PB_SAFE_FACTORY, abi: FACTORY, functionName: "computeProxyAddress", args: [getAddress(owner)] });
}
const hasCode = async (a: string) => Boolean(await evmClient("bnb").getCode({ address: getAddress(a) }).catch(() => undefined));

/** A call the owner sends to their Safe; Safe 1.3.0 accepts the sender's own approval as the signature (v = 1). */
export function safeCall(safe: string, owner: string, to: string, data: `0x${string}`): EvmCall {
  const sig = `0x${getAddress(owner).slice(2).toLowerCase().padStart(64, "0")}${"0".repeat(64)}01` as `0x${string}`;
  return { to: getAddress(safe), data: encodeFunctionData({ abi: SAFE, functionName: "execTransaction", args: [getAddress(to), 0n, data, 0, 0n, 0n, 0n, ZERO, ZERO, sig] }) };
}

export const createProxyTyped = (): TypedDataDefinition => ({
  domain: { name: "Probable Contract Proxy Factory", chainId: 56, verifyingContract: PB_SAFE_FACTORY },
  primaryType: "CreateProxy",
  types: { CreateProxy: [{ name: "paymentToken", type: "address" }, { name: "payment", type: "uint256" }, { name: "paymentReceiver", type: "address" }] },
  message: { paymentToken: ZERO, payment: 0n, paymentReceiver: ZERO },
});

export function createProxyCall(sig: Uint8Array): EvmCall {
  const hex = (a: Uint8Array) => `0x${Buffer.from(a).toString("hex")}` as `0x${string}`;
  return { to: PB_SAFE_FACTORY, data: encodeFunctionData({ abi: FACTORY, functionName: "createProxy", args: [ZERO, 0n, ZERO, { v: sig[64], r: hex(sig.subarray(0, 32)), s: hex(sig.subarray(32, 64)) }] }) };
}

// ---------- API credentials (L1 makes them, L2 uses them) ----------

type Creds = { address: string; key: string; secret: string; passphrase: string };

/** PROBABLE_CREDS_KEY (32 bytes, base64) or else WALLET_MASTER_KEY; null when this process has neither (no storing). */
function credsKey(): Buffer | null {
  for (const v of [process.env.PROBABLE_CREDS_KEY, process.env.WALLET_MASTER_KEY]) {
    const b = v ? Buffer.from(v, "base64") : null;
    if (b?.length === 32) return b;
  }
  return null;
}

async function loadCreds(userId: string, from: string): Promise<Creds | null> {
  const k = credsKey();
  if (!k) return null;
  try {
    const r = await sql()`select probable_creds_enc from wallets where user_id = ${userId}`;
    const enc = r[0]?.probable_creds_enc as string | null | undefined;
    if (!enc) return null;
    const c = JSON.parse(Buffer.from(open(enc, k)).toString("utf8")) as Creds;
    return c.address.toLowerCase() === from.toLowerCase() ? c : null;
  } catch { return null; } // column not there yet, or another key: make fresh ones
}

async function saveCreds(userId: string, c: Creds) {
  const k = credsKey();
  if (!k) return;
  await sql()`update wallets set probable_creds_enc = ${seal(new Uint8Array(Buffer.from(JSON.stringify(c), "utf8")), k)} where user_id = ${userId}`.catch(() => undefined);
}

export const clobAuthTyped = (address: string, timestamp: number): TypedDataDefinition => ({
  domain: { name: "ClobAuthDomain", version: "1", chainId: 56 },
  primaryType: "ClobAuth",
  types: { ClobAuth: [{ name: "address", type: "address" }, { name: "timestamp", type: "string" }, { name: "nonce", type: "uint256" }, { name: "message", type: "string" }] },
  message: { address: getAddress(address), timestamp: String(timestamp), nonce: 0n, message: "This message attests that I control the given wallet" },
});

/** Signs Probable's login with the user's key and makes an API key; Probable returns the secret only this once. */
async function makeCreds(userId: string, from: string, scope: { intentId: string }): Promise<Creds> {
  const ts = Math.floor(Date.now() / 1000);
  const [sig] = await backend().signEvm({ userId }, scope, "evm_typed", [encodeTyped(clobAuthTyped(from, ts))]);
  const r = await fetch(`${API}${P}/auth/api-key/56`, {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", PROB_ADDRESS: getAddress(from), PROB_SIGNATURE: `0x${Buffer.from(sig).toString("hex")}`, PROB_TIMESTAMP: String(ts), PROB_NONCE: "0" },
  });
  const j = (await r.json().catch(() => ({}))) as { apiKey?: string; secret?: string; passphrase?: string; error?: { description?: string } };
  if (!r.ok || !j.apiKey || !j.secret || !j.passphrase) throw new Error(`Probable did not make an API key: ${j.error?.description ?? r.status}`);
  const c = { address: getAddress(from), key: j.apiKey, secret: j.secret, passphrase: j.passphrase };
  await saveCreds(userId, c);
  return c;
}

export function l2Headers(c: Creds, method: string, path: string, body: string | undefined, ts = Math.floor(Date.now() / 1000)) {
  const sig = createHmac("sha256", Buffer.from(c.secret, "base64")).update(`${ts}${method}${path}${body ?? ""}`).digest("base64").replace(/\+/g, "-").replace(/\//g, "_");
  return { "content-type": "application/json", PROB_ADDRESS: c.address, PROB_SIGNATURE: sig, PROB_TIMESTAMP: String(ts), PROB_API_KEY: c.key, PROB_PASSPHRASE: c.passphrase };
}

class PbError extends Error { constructor(msg: string, public code?: string, public status?: number) { super(msg); } }

async function l2<T>(c: Creds, method: string, path: string, json?: unknown): Promise<T> {
  const body = json === undefined ? undefined : JSON.stringify(json);
  const r = await fetch(API + P + path, { method, body, headers: l2Headers(c, method, P + path, body), signal: AbortSignal.timeout(15_000) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: { code?: string; description?: string; message?: string } };
  if (!r.ok || j.error) throw new PbError(`Probable: ${j.error?.description ?? j.error?.message ?? r.status}`, j.error?.code, r.status);
  return j;
}

/** One L2 call with the stored key; if Probable no longer knows it, make a new key once and retry. */
async function withCreds<T>(userId: string, from: string, scope: { intentId: string }, f: (c: Creds) => Promise<T>): Promise<T> {
  const stored = await loadCreds(userId, from);
  if (stored) {
    try { return await f(stored); } catch (e) {
      if (!(e instanceof PbError) || !(e.status === 401 || /^PAS-40(0[1-9]|2[01])$/.test(e.code ?? ""))) throw e;
    }
  }
  return f(await makeCreds(userId, from, scope));
}

// ---------- orders ----------

export type PbOrder = {
  salt: bigint; maker: `0x${string}`; signer: `0x${string}`; taker: `0x${string}`; tokenId: bigint; makerAmount: bigint; takerAmount: bigint;
  expiration: bigint; nonce: bigint; feeRateBps: bigint; side: 0 | 1; signatureType: 0 | 1 | 2;
};

export const orderTyped = (o: PbOrder): TypedDataDefinition => ({
  domain: { name: "Probable CTF Exchange", version: "1", chainId: 56, verifyingContract: PB_EXCHANGE },
  primaryType: "Order",
  types: {
    Order: [
      { name: "salt", type: "uint256" }, { name: "maker", type: "address" }, { name: "signer", type: "address" }, { name: "taker", type: "address" },
      { name: "tokenId", type: "uint256" }, { name: "makerAmount", type: "uint256" }, { name: "takerAmount", type: "uint256" }, { name: "expiration", type: "uint256" },
      { name: "nonce", type: "uint256" }, { name: "feeRateBps", type: "uint256" }, { name: "side", type: "uint8" }, { name: "signatureType", type: "uint8" },
    ],
  },
  message: { ...o },
});

/**
 * An IOC limit order in Probable's steps (price 0.001, size 0.01): buy `size` shares paying at most `price` each, or
 * sell `size` shares for at least `price` each. Amounts in 18-decimal USDT and shares.
 */
export function buildOrder(safe: string, owner: string, tokenId: string, side: "buy" | "sell", priceMilli: number, sizeCenti: bigint, nonce = 0n): PbOrder {
  const usdt = BigInt(priceMilli) * sizeCenti * 10n ** 13n, shares = sizeCenti * 10n ** 16n;
  return {
    salt: BigInt(Math.round(Math.random() * Date.now())), maker: getAddress(safe), signer: getAddress(owner), taker: ZERO, tokenId: BigInt(tokenId),
    makerAmount: side === "buy" ? usdt : shares, takerAmount: side === "buy" ? shares : usdt, expiration: 0n, nonce, feeRateBps: FEE_RATE_BPS,
    side: side === "buy" ? 0 : 1, signatureType: 2,
  };
}

/** The body Probable's SDK posts (field order matters: the server checks the HMAC over this exact text). */
export const orderBody = (o: PbOrder, signature: string, orderType: "IOC" | "GTC") => ({
  deferExec: true,
  order: {
    salt: o.salt.toString(), maker: o.maker, signer: o.signer, taker: o.taker, tokenId: o.tokenId.toString(), makerAmount: o.makerAmount.toString(),
    takerAmount: o.takerAmount.toString(), side: o.side === 0 ? "BUY" : "SELL", expiration: o.expiration.toString(), nonce: o.nonce.toString(),
    feeRateBps: o.feeRateBps.toString(), signatureType: o.signatureType, signature,
  },
  owner: o.signer, orderType,
});

type OrderResp = { orderId?: number | string; status?: string; executedQty?: string; cumQuote?: string; avgPrice?: string };

/** Signs and posts the order, then reads it back until it settles; returns what filled. */
async function placeAndWait(userId: string, from: string, scope: { intentId: string }, o: PbOrder) {
  const typed = orderTyped(o);
  const [sig] = await backend().signEvm({ userId }, scope, "evm_typed", [encodeTyped(typed)]);
  const signature = `0x${Buffer.from(sig).toString("hex")}`;
  return withCreds(userId, from, scope, async (c) => {
    let r = await l2<OrderResp>(c, "POST", "/order/56", orderBody(o, signature, "IOC"));
    // IOC: settles within moments (FILLED, or CANCELED/EXPIRED with whatever part filled)
    for (let i = 0; i < 6 && r.orderId != null && !/^(FILLED|CANCELED|EXPIRED|REJECTED)$/.test(String(r.status ?? "")); i++) {
      await new Promise((ok) => setTimeout(ok, 1500));
      r = await l2<OrderResp>(c, "GET", `/orders/56/${r.orderId}?tokenId=${o.tokenId}`).catch(() => r);
    }
    return { orderId: String(r.orderId ?? ""), status: String(r.status ?? "sent"), shares: Number(r.executedQty ?? 0), usd: Number(r.cumQuote ?? 0), hash: hashTypedData(typed) };
  });
}

/** Moves every USDT in the Safe back to the user's wallet; a failure here is reported, not thrown. */
async function sweep(userId: string, from: string, safe: string, scope: { intentId: string }): Promise<string | null> {
  const bal = await tokenBalance(BSC_USDT, safe).catch(() => 0n);
  if (bal <= 0n) return null;
  try {
    await sendBnbCalls(userId, from, scope, [safeCall(safe, from, BSC_USDT, encodeFunctionData({ abi: TRANSFER, functionName: "transfer", args: [getAddress(from), bal] }))], "Probable");
    return null;
  } catch (e) { return `${fmtUnits(bal).toFixed(2)} USDT stayed in your Probable wallet ${safe} (${(e as Error).message.split("\n")[0]})`; }
}

const setQuote = (id: string, patch: Record<string, unknown>) => sql()`update intents set quote = quote || ${JSON.stringify(patch)}::jsonb where id = ${id}`;

// ---------- bet ----------

export type PbBetParams = { marketId: string; side: "yes" | "no"; usd: number };

/** Price (thousandths) and size (hundredths) of the IOC buy for `usd` given the asks: worst price plus 2%, never over usd. */
function buySize(worst: number, usd: number) {
  const priceMilli = Math.min(999, Math.ceil(worst * 1000 * (1 + SLIP) - 1e-9));
  const sizeCenti = BigInt(Math.floor((usd * 100_000) / priceMilli));
  return { priceMilli, sizeCenti };
}

export async function prepareProbableBet(userId: string, p: PbBetParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await probableMarket(p.marketId);
  const tokenId = p.side === "yes" ? m.yes : m.no;
  const [bk, other, safe] = await Promise.all([book(tokenId), book(p.side === "yes" ? m.no : m.yes).catch(() => null), probableSafeOf(from)]);
  const checks: Check[] = await baseChecks(acct, p.usd);
  const open = m.active && !m.closed && (!m.endDate || Date.parse(m.endDate) > Date.now());
  checks.push({ name: "Market", ok: open && !bk.negRisk, detail: !open ? "Probable has closed this market" : bk.negRisk ? "This Probable market type is not supported here yet; open it on probable.markets" : "Open for trading on Probable" });
  checks.push({ name: "Minimum", ok: p.usd >= MIN_PROBABLE_BET_USD, detail: `Probable orders start at $${MIN_PROBABLE_BET_USD}` });
  const w = walk(bk.asks, p.usd, "usd");
  if (!w.full) checks.push({ name: "Order book", ok: false, detail: thinDetail(p.side, true, w.total, other?.asks ?? []) });
  const { priceMilli, sizeCenti } = w.full ? buySize(w.worst, p.usd) : { priceMilli: 0, sizeCenti: 0n };
  if (w.full && sizeCenti < 100n) checks.push({ name: "Order book", ok: false, detail: "This bet buys less than 1 share at today's price; bet a bit more" });
  const [eoaBal, safeBal, safeLive] = await Promise.all([tokenBalance(BSC_USDT, from), tokenBalance(BSC_USDT, safe).catch(() => 0n), hasCode(safe)]);
  const need = BigInt(Math.round(p.usd * 1e6)) * 10n ** 12n;
  checks.push({ name: "Balance", ok: eoaBal + safeBal >= need, detail: `${fmtUnits(eoaBal).toFixed(2)} USDT on BNB Chain${safeBal > 0n ? ` (+${fmtUnits(safeBal).toFixed(2)} in your Probable wallet)` : ""}` });
  checks.push(GEO);
  const approved = safeLive && (await evmClient("bnb").readContract({ address: BSC_USDT, abi: ERC20, functionName: "allowance", args: [safe, PB_EXCHANGE] }).catch(() => 0n)) >= need;
  const plan = await feeCheck(userId, from, checks, (safeLive ? 0 : 1) + (approved ? 0 : 1) + 2);
  const price = w.full && w.shares > 0 ? w.usd / w.shares : bk.asks[0]?.[0] ?? null;
  const shares = w.full ? w.shares : null;
  const fee = shares != null && price ? feeShares(price, shares) : 0;
  const payout = shares != null ? shares - fee : null;
  const quote = {
    venue: "Probable", provider: "probable", ...bnbChain(), marketId: m.id, tokenId, eventTitle: m.question, title: null, side: p.side,
    image: m.icon ?? m.image ?? null, logo: "/partners/probable.png", price, impliedPct: price != null ? price * 100 : null,
    contracts: payout, payoutIfWinUsd: payout, profitIfWinUsd: payout != null ? payout - p.usd : null, feeShares: fee,
    limitPrice: priceMilli / 1000, sizeCenti: sizeCenti.toString(), payWith: "USDT", from, probableWallet: safe, newWallet: !safeLive,
    closeTime: m.endDate ?? null, url: m.url, ...gasFields(plan), asOf: new Date().toISOString(), source: PROBABLE_TRADE_SOURCE,
    note: `Buys at most ${(Number(sizeCenti) / 100).toFixed(2)} ${p.side.toUpperCase()} shares at up to ${(priceMilli / 10).toFixed(1)}¢ each, now or not at all; unspent USDT comes back to your wallet.${safeLive ? "" : " First Probable bet: Warhol also makes your Probable wallet (owned by your key) and your Probable API key."}`,
  };
  return insertIntent(acct, "bet", { ...p, venue: "probable" }, quote, p.usd, checks, agent);
}

export async function runProbableBet(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const p = it.params as unknown as PbBetParams;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const m = await probableMarket(String(q.marketId));
  if (!m.active || m.closed) throw new Error("Probable has closed this market. Nothing was sent.");
  const tokenId = p.side === "yes" ? m.yes : m.no;
  if (tokenId !== q.tokenId) throw new Error("This Probable market changed since the card was made. Nothing was sent; ask again.");
  const w = walk((await book(tokenId)).asks, p.usd, "usd");
  // the price moved too far since the card: refuse rather than buy far fewer shares than shown
  if (!w.full || (q.contracts && w.shares - feeShares(w.usd / w.shares, w.shares) < Number(q.contracts) * 0.97)) throw new Error("The price on Probable moved since the card was made. Nothing was sent; ask again.");
  const { priceMilli, sizeCenti } = buySize(w.worst, p.usd);
  const safe = await probableSafeOf(from);
  if (safe.toLowerCase() !== String(q.probableWallet).toLowerCase()) throw new Error("Your Probable wallet address changed. Nothing was sent.");
  const cost = BigInt(priceMilli) * sizeCenti * 10n ** 13n;
  const calls: EvmCall[] = [];
  if (!(await hasCode(safe))) {
    const [sig] = await backend().signEvm({ userId }, scope, "evm_typed", [encodeTyped(createProxyTyped())]);
    calls.push(createProxyCall(sig));
  }
  const inSafe = await tokenBalance(BSC_USDT, safe).catch(() => 0n);
  if (inSafe < cost) calls.push({ to: BSC_USDT, data: encodeFunctionData({ abi: TRANSFER, functionName: "transfer", args: [safe, cost - inSafe] }) });
  const allowance = calls.length && !(await hasCode(safe)) ? 0n : await evmClient("bnb").readContract({ address: BSC_USDT, abi: ERC20, functionName: "allowance", args: [safe, PB_EXCHANGE] });
  if (allowance < cost) calls.push(safeCall(safe, from, BSC_USDT, encodeFunctionData({ abi: ERC20, functionName: "approve", args: [PB_EXCHANGE, maxUint256] })));
  if (calls.length) await sendBnbCalls(userId, from, scope, calls, "Probable");
  const nonce = await evmClient("bnb").readContract({ address: PB_EXCHANGE, abi: EXCH, functionName: "nonces", args: [safe] }).catch(() => 0n);
  const r = await placeAndWait(userId, from, scope, buildOrder(safe, from, tokenId, "buy", priceMilli, sizeCenti, nonce)).catch(async (e) => {
    const left = await sweep(userId, from, safe, scope);
    throw new Error(`${(e as Error).message}. ${left ?? "Your USDT is back in your wallet."}`);
  });
  const left = await sweep(userId, from, safe, scope);
  await setQuote(it.id, { filledContracts: r.shares, filledUsd: r.usd, orderId: r.orderId, orderStatus: r.status, sweepNote: left });
  if (!(r.shares > 0)) throw new Error(`Probable did not fill the order (${r.status.toLowerCase()}). ${left ?? "Your USDT is back in your wallet."}`);
  return r.hash;
}

// ---------- sell ----------

export type PbSellParams = { marketId: string; side?: "yes" | "no" };

export async function prepareProbableSell(userId: string, p: PbSellParams, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  const m = await probableMarket(p.marketId);
  const safe = await probableSafeOf(from);
  const c = evmClient("bnb");
  const [hy, hn] = await Promise.all([m.yes, m.no].map((t) => c.readContract({ address: PB_CTF, abi: CTF, functionName: "balanceOf", args: [safe, BigInt(t)] }).catch(() => 0n)));
  const side = p.side ?? (hy > 0n && hn === 0n ? "yes" : hn > 0n && hy === 0n ? "no" : null);
  if (!side) throw new Error(hy > 0n ? "You hold both YES and NO here. Say which to sell." : "You hold no shares in this Probable market.");
  const held = side === "yes" ? hy : hn, tokenId = side === "yes" ? m.yes : m.no;
  const sizeCenti = held / 10n ** 16n, size = Number(sizeCenti) / 100;
  const bk = await book(tokenId);
  const checks: Check[] = await baseChecks(acct, 0);
  checks.push({ name: "Holding", ok: sizeCenti >= 100n, detail: held > 0n ? `${fmtUnits(held).toFixed(2)} ${side.toUpperCase()} shares in your Probable wallet${sizeCenti < 100n ? " (Probable sells 1 share or more)" : ""}` : `No ${side.toUpperCase()} shares in your Probable wallet` });
  const open = m.active && !m.closed;
  checks.push({ name: "Market", ok: open, detail: open ? "Open for selling on Probable" : "Probable has closed this market; claim any winnings on probable.markets" });
  const w = walk(bk.bids, size, "shares");
  if (size > 0 && !w.full) checks.push({ name: "Order book", ok: false, detail: thinDetail(side, false, w.total, []) });
  checks.push(GEO);
  const approved = await c.readContract({ address: PB_CTF, abi: CTF, functionName: "isApprovedForAll", args: [safe, PB_EXCHANGE] }).catch(() => false);
  const plan = await feeCheck(userId, from, checks, (approved ? 0 : 1) + 1);
  const price = w.full && w.shares > 0 ? w.usd / w.shares : null;
  const fee = price ? (Math.max(7 * price * (1 - price) * 100, 1) / 10000) * Math.min(price, 1 - price) * size : 0;
  const quote = {
    venue: "Probable", provider: "probable", ...bnbChain(), marketId: m.id, tokenId, eventTitle: m.question, title: null, side,
    image: m.icon ?? m.image ?? null, logo: "/partners/probable.png", contracts: size, sizeCenti: sizeCenti.toString(), sellPrice: price,
    valueUsd: price != null ? w.usd - fee : null, payOut: "USDT", from, probableWallet: safe, url: m.url, ...gasFields(plan),
    asOf: new Date().toISOString(), source: PROBABLE_TRADE_SOURCE,
  };
  return insertIntent(acct, "bet_sell", { ...p, side, venue: "probable" }, quote, 0, checks, agent);
}

export async function runProbableSell(userId: string, it: IntentView): Promise<string> {
  const q = it.quote as Record<string, any>;
  const scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from.toLowerCase() !== String(q.from).toLowerCase()) throw new Error("Wallet changed since the card was made");
  const safe = await probableSafeOf(from);
  const c = evmClient("bnb");
  const held = await c.readContract({ address: PB_CTF, abi: CTF, functionName: "balanceOf", args: [safe, BigInt(q.tokenId)] });
  const sizeCenti = held / 10n ** 16n;
  if (sizeCenti < 100n) throw new Error("No shares of this outcome left in your Probable wallet.");
  const w = walk((await book(String(q.tokenId))).bids, Number(sizeCenti) / 100, "shares");
  if (!w.full || (q.sellPrice && w.usd / w.shares < Number(q.sellPrice) * 0.97)) throw new Error("The price on Probable moved since the card was made. Nothing was sent; ask again.");
  const priceMilli = Math.max(1, Math.floor(w.worst * 1000 * (1 - SLIP) + 1e-9));
  if (!(await c.readContract({ address: PB_CTF, abi: CTF, functionName: "isApprovedForAll", args: [safe, PB_EXCHANGE] }))) {
    await sendBnbCalls(userId, from, scope, [safeCall(safe, from, PB_CTF, encodeFunctionData({ abi: CTF, functionName: "setApprovalForAll", args: [PB_EXCHANGE, true] }))], "Probable");
  }
  const nonce = await c.readContract({ address: PB_EXCHANGE, abi: EXCH, functionName: "nonces", args: [safe] }).catch(() => 0n);
  const r = await placeAndWait(userId, from, scope, buildOrder(safe, from, String(q.tokenId), "sell", priceMilli, sizeCenti, nonce));
  const left = await sweep(userId, from, safe, scope);
  await setQuote(it.id, { filledUsd: r.usd, filledContracts: r.shares, orderId: r.orderId, orderStatus: r.status, sweepNote: left });
  if (!(r.shares > 0)) throw new Error(`Probable did not fill the sale (${r.status.toLowerCase()}). Your shares are still in your Probable wallet.`);
  return r.hash;
}
