/**
 * Launching a new coin on a BNB Chain launchpad from the user's own Warhol EVM address: Four.meme or Flap.
 * (pump.fun on Solana is in pump.ts.) Both put the coin on their bonding curve; it moves to PancakeSwap once full.
 *
 * Four.meme: the coin is made by its TokenManager2 from arguments its API signs. At confirm Warhol signs in to
 * Four.meme with the user's address (a plain text message), uploads the picture, asks the API for createArg and its
 * signature, then sends createToken(createArg, signature) with the first buy as value. Raise in BNB, Four.meme's
 * published BNB preset, no tax. (four-meme-community/fourmeme-docs, docs/create-guide.md.)
 *
 * Flap: the coin is made by its Portal with newTokenV7 (plain coin, no tax). The picture and links go to Flap's
 * IPFS upload first (the CID is the coin's meta); the address must end in 8888, found by trying salts against the
 * Portal's CREATE2 address for the token implementation. (docs.flap.sh, bonding-curve/launch-tokens.)
 * Simulated on chain on 15 Dec 2026 (with and without a first buy) before this was written.
 */
import { bytesToHex, decodeEventLog, encodeFunctionData, formatEther, getAddress, getContractAddress, hexToBytes, keccak256, parseAbi, parseEther, toBytes, toHex, zeroAddress, zeroHash, type Hex } from "viem";
import { generatePrivateKey } from "viem/accounts";
import { CHAINS } from "./chains/registry";
import { backend } from "./signer";
import { estimateCost, evmBalanceRaw, evmClient, evmSend, feeFields, feeOf, type EvmCall } from "./evm";
import { repayEvmGas } from "./relay-swap";
import { ensureEvmGas, gasFromOf, planEvmGas } from "./evm-gas";
import { ensureEvmAddress, getAccount } from "./users";
import { prices } from "./coingecko";
import type { Check, IntentView, LaunchParams } from "./intents";
import { baseChecks, insertIntent } from "./intents";

export type BnbPad = "Four.meme" | "Flap";
export const BNB_PADS: BnbPad[] = ["Four.meme", "Flap"];
/** First buys on a new coin are capped like buys of any coin still on a curve. */
export const BNB_LAUNCH_MAX_DEV_BUY_BNB = 1;

export function padOf(s: string | undefined | null): BnbPad | "pump.fun" | null {
  const k = (s ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!k || k === "pump" || k === "pumpfun" || k === "solana") return "pump.fun";
  if (k === "four" || k === "fourmeme" || k === "4meme") return "Four.meme";
  if (k === "flap" || k === "flapsh") return "Flap";
  return null;
}

const FOUR_API = "https://four.meme/meme-api";
const FOUR_TM2 = "0x5c952063c7fc8610FFDB798152D69F0B9550762b" as const;
const WBNB = "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c";
const FLAP_PORTAL = "0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0" as const;
const FLAP_TOKEN_IMPL = "0x88881b6f03090462a969eC7f48385744Eeb63333";
const FLAP_UPLOAD = "https://funcs.flap.sh/api/upload";

const TM2 = parseAbi([
  "function createToken(bytes args, bytes signature) payable",
  "function _tradingFeeRate() view returns (uint256)",
  "function _launchFee() view returns (uint256)",
  "event TokenCreate(address creator, address token, uint256 requestId, string name, string symbol, uint256 totalSupply, uint256 launchTime, uint256 launchFee)",
]);
const PORTAL = parseAbi([
  "struct FeeConfig { uint8 feeType; uint16 bps; address marketingAddress; address dividendToken; uint256 minimumShareBalance; }",
  "struct NewTokenV7Params { string name; string symbol; string meta; uint8 dexThresh; bytes32 salt; uint8 migratorType; address quoteToken; uint256 quoteAmt; bytes permitData; bytes32 extensionID; bytes extensionData; uint8 dexId; uint16 buyTaxRate; uint16 sellTaxRate; uint64 taxDuration; uint64 antiFarmerDuration; address commissionReceiver; uint8 tokenVersion; FeeConfig[4] feeConfigs; }",
  "function newTokenV7(NewTokenV7Params params) payable returns (address token)",
  "event TokenCreated(uint256 ts, address creator, uint256 nonce, address token, string name, string symbol, string meta)",
]);

export const padCoinUrl = (pad: BnbPad, token: string) => (pad === "Four.meme" ? `https://four.meme/token/${token}` : `https://flap.sh/bnb/${token}`);
const PAD_LOGO: Record<BnbPad, string> = { "Four.meme": "/partners/fourmeme.png", Flap: "/partners/flap.png" };

/** Four.meme sign-in, cached a day per address. */
const fourJwts = new Map<string, { jwt: string; until: number }>();
async function fourCall<T>(path: string, init: RequestInit & { jwt?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...(init.jwt ? { "meme-web-access": init.jwt } : {}) };
  if (init.body && typeof init.body === "string") headers["content-type"] = "application/json";
  const r = await fetch(FOUR_API + path, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(20_000) });
  const j = (await r.json().catch(() => null)) as { code?: string | number; msg?: string; data?: T } | null;
  if (!r.ok || !j || String(j.code) !== "0") throw new Error(`Four.meme ${path.split("/").pop()}: ${j?.msg ?? r.status}`);
  return j.data as T;
}
async function fourLogin(userId: string, from: string, scope: { intentId: string }): Promise<string> {
  const k = from.toLowerCase(), c = fourJwts.get(k);
  if (c && c.until > Date.now()) return c.jwt;
  const nonce = await fourCall<string>("/v1/private/user/nonce/generate", { method: "POST", body: JSON.stringify({ accountAddress: getAddress(from), verifyType: "LOGIN", networkCode: "BSC" }) });
  const msg = `You are sign in Meme ${nonce}`;
  const [sig] = await backend().signEvm({ userId }, scope, "evm_message", [new Uint8Array(Buffer.from(msg, "utf8"))]);
  const jwt = await fourCall<string>("/v1/private/user/login/dex", {
    method: "POST",
    body: JSON.stringify({ region: "WEB", langType: "EN", loginIp: "", inviteCode: "", verifyInfo: { address: getAddress(from), networkCode: "BSC", signature: "0x" + Buffer.from(sig).toString("hex"), verifyType: "LOGIN" }, walletName: "MetaMask" }),
  });
  fourJwts.set(k, { jwt, until: Date.now() + 12 * 3600_000 });
  return jwt;
}

async function imageBlob(url: string): Promise<{ blob: Blob; name: string }> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`could not read the coin image (${r.status})`);
  const type = r.headers.get("content-type") ?? "image/png";
  return { blob: new Blob([await r.arrayBuffer()], { type }), name: type.includes("jpeg") ? "coin.jpg" : type.includes("webp") ? "coin.webp" : type.includes("gif") ? "coin.gif" : "coin.png" };
}

/** Four.meme's BNB raise preset, copied as published (its docs say not to invent one). */
async function fourBnbPreset(): Promise<Record<string, unknown>> {
  const all = await fourCall<Record<string, unknown>[]>("/v1/public/config");
  const p = all.find((x) => String(x.symbolAddress).toLowerCase() === WBNB && x.status === "PUBLISH");
  if (!p) throw new Error("Four.meme has no BNB raise published right now");
  return p;
}

/** Value to send for a first buy on Four.meme: the buy plus its trading fee (1% now, read on chain), rounded up. */
async function fourValue(devBuyWei: bigint): Promise<bigint> {
  const c = evmClient("bnb");
  const [rate, launch] = await Promise.all([
    c.readContract({ address: FOUR_TM2, abi: TM2, functionName: "_tradingFeeRate" }).catch(() => 100n),
    c.readContract({ address: FOUR_TM2, abi: TM2, functionName: "_launchFee" }).catch(() => 0n),
  ]);
  return launch + devBuyWei + (devBuyWei * rate + 9999n) / 10000n;
}

async function fourCreateCall(userId: string, from: string, scope: { intentId: string }, p: LaunchParams, image: string, devBuyWei: bigint): Promise<EvmCall> {
  const jwt = await fourLogin(userId, from, scope);
  const img = await imageBlob(image);
  const fd = new FormData();
  fd.append("file", img.blob, img.name);
  const imgUrl = await fourCall<string>("/v1/private/token/upload", { method: "POST", body: fd, jwt });
  const preset = await fourBnbPreset();
  const body = {
    name: p.name.trim(), shortName: p.symbol.trim().toUpperCase(), desc: p.description?.trim() || p.name.trim(), imgUrl,
    launchTime: Date.now(), label: "Meme", lpTradingFee: 0.0025,
    webUrl: p.website ?? "", twitterUrl: p.twitter ?? "", telegramUrl: p.telegram ?? "",
    preSale: formatEther(devBuyWei), feePlan: false, raisedToken: preset,
  };
  const r = await fourCall<{ createArg: string; signature: string }>("/v1/private/token/create", { method: "POST", body: JSON.stringify(body), jwt });
  return { to: FOUR_TM2, data: encodeFunctionData({ abi: TM2, functionName: "createToken", args: [r.createArg as Hex, r.signature as Hex] }), value: await fourValue(devBuyWei) };
}

/** A salt whose CREATE2 address (Flap's Portal deploying a minimal proxy of the token) ends in 8888. ~40k tries, ~1.5 s. */
export function flapSalt(): { salt: Hex; token: string } {
  // CREATE2 address = keccak(0xff ++ portal ++ salt ++ keccak(bytecode))[12:]; one preallocated buffer, bytes only (about 4x faster
  // than getContractAddress), so the ~65k tries an address ending in 8888 takes stay well under a second
  const bytecode = ("0x3d602d80600a3d3981f3363d3d373d3d3d363d73" + FLAP_TOKEN_IMPL.slice(2).toLowerCase() + "5af43d82803e903d91602b57fd5bf3") as Hex;
  const buf = new Uint8Array(85);
  buf[0] = 0xff; buf.set(hexToBytes(FLAP_PORTAL), 1); buf.set(keccak256(bytecode, "bytes"), 53);
  let salt = keccak256(hexToBytes(generatePrivateKey()), "bytes");
  for (let i = 0; i < 4_000_000; i++) {
    buf.set(salt, 21);
    const h = keccak256(buf, "bytes");
    if (h[30] === 0x88 && h[31] === 0x88) return { salt: bytesToHex(salt), token: getAddress(bytesToHex(h.slice(12))) };
    salt = keccak256(salt, "bytes");
  }
  throw new Error("Could not find a Flap coin address; try again");
}

/** For the card's simulation only (any valid salt gives the same call shape): found once per process, not per card. */
let simSalt: { salt: Hex; token: string } | null = null;
export const flapSimSalt = () => (simSalt ??= flapSalt());

async function flapMeta(p: LaunchParams, image: string, creator: string): Promise<string> {
  const img = await imageBlob(image);
  const fd = new FormData();
  fd.append("operations", JSON.stringify({
    query: "mutation Create($file: Upload!, $meta: MetadataInput!) { create(file: $file, meta: $meta) }",
    variables: { file: null, meta: { description: p.description?.trim() || null, website: p.website ?? null, twitter: p.twitter ?? null, telegram: p.telegram ?? null, creator: getAddress(creator) } },
  }));
  fd.append("map", JSON.stringify({ "0": ["variables.file"] }));
  fd.append("0", img.blob, img.name);
  const r = await fetch(FLAP_UPLOAD, { method: "POST", body: fd, signal: AbortSignal.timeout(30_000) });
  const j = (await r.json().catch(() => null)) as { data?: { create?: string }; errors?: { message: string }[] } | null;
  const cid = j?.data?.create;
  if (!r.ok || !cid) throw new Error(`Flap upload: ${j?.errors?.[0]?.message ?? r.status}`);
  return cid;
}

function flapParams(p: LaunchParams, meta: string, salt: Hex, devBuyWei: bigint) {
  const empty = { feeType: 0, bps: 0, marketingAddress: zeroAddress, dividendToken: zeroAddress, minimumShareBalance: 0n };
  return {
    name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), meta, dexThresh: 1, salt, migratorType: 3, quoteToken: zeroAddress, quoteAmt: devBuyWei,
    permitData: "0x" as Hex, extensionID: zeroHash, extensionData: "0x" as Hex, dexId: 0, buyTaxRate: 0, sellTaxRate: 0, taxDuration: 0n, antiFarmerDuration: 0n,
    commissionReceiver: zeroAddress, tokenVersion: 7,
    // Flap's docs: a plain V7 coin carries exactly one fee slot, DIVIDEND at 100%, in the quote token
    feeConfigs: [{ feeType: 2, bps: 10000, marketingAddress: zeroAddress, dividendToken: zeroAddress, minimumShareBalance: parseEther("10000") }, empty, empty, empty] as const,
  };
}

/** Rough gas for a launch, used for the card before the real transaction exists. */
const LAUNCH_GAS = 1_600_000n;

/** The card for a Four.meme or Flap launch: checks the BNB for the first buy and gas, and that the launchpad would take it. */
export async function prepareBnbLaunch(userId: string, pad: BnbPad, p: LaunchParams & { devBuyBnb?: number }, image: string, imageNote: { custom: boolean; err: string | null }, agent: string | null) {
  const acct = (await getAccount(userId))!;
  const from = await ensureEvmAddress(userId, acct.evmAddress);
  if (!from) throw new Error("Your EVM address is being set up. Try again in a moment.");
  if (p.pairedWith?.trim() && !["bnb", "wbnb"].includes(p.pairedWith.trim().toLowerCase())) throw new Error(`Warhol launches on ${pad} priced in BNB only for now.`);
  const devBuy = Math.max(0, p.devBuyBnb ?? 0);
  const devBuyWei = parseEther(devBuy.toFixed(8));
  const value = pad === "Four.meme" ? await fourValue(devBuyWei) : devBuyWei;
  const bnbPx = (await prices([CHAINS.bnb.gas.cgId]).catch(() => null))?.prices?.[CHAINS.bnb.gas.cgId]?.usd ?? 0;
  const usd = Number(formatEther(value)) * bnbPx;

  const checks: Check[] = await baseChecks(acct, usd);
  checks.splice(1, 0, { name: "Coin", ok: true, detail: `${p.name.trim()} ($${p.symbol.trim().toUpperCase()}) on ${pad}, priced in BNB${imageNote.custom ? ", image saved by Warhol" : imageNote.err ? `, Warhol banana for now (${imageNote.err})` : ", Warhol banana as the image"}` });
  checks.push({ name: "First buy", ok: devBuy <= BNB_LAUNCH_MAX_DEV_BUY_BNB, detail: devBuy ? (devBuy <= BNB_LAUNCH_MAX_DEV_BUY_BNB ? `${devBuy} BNB of your own coin${pad === "Four.meme" ? " plus Four.meme's 1% fee" : ""}` : `First buys are capped at ${BNB_LAUNCH_MAX_DEV_BUY_BNB} BNB`) : "None: the coin starts with no buys" });
  if (pad === "Flap") {
    // the exact launch, simulated (any salt and meta: the call is the same shape at confirm)
    const { salt } = flapSimSalt();
    const sim = await evmClient("bnb").simulateContract({ address: FLAP_PORTAL, abi: PORTAL, functionName: "newTokenV7", args: [flapParams(p, "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku", salt, devBuyWei)], value, account: getAddress(from) }).then(() => null).catch((e: Error) => e.message.split("\n")[0]);
    if (sim && !/insufficient funds|exceeds the balance/i.test(sim)) checks.push({ name: "Launchpad", ok: false, detail: `Flap would refuse it: ${sim}` });
  }
  const have = await evmBalanceRaw("bnb", from, null);
  const fees = await feeFields("bnb");
  const plan = await planEvmGas(userId, "bnb", from, LAUNCH_GAS * feeOf(fees) * 13n / 10n, value);
  checks.push({ name: "Balance", ok: have >= value, detail: `${Number(formatEther(have)).toPrecision(4)} BNB on BNB Chain${value > 0n ? `, ${Number(formatEther(value)).toPrecision(4)} BNB needed` : ""}` });
  checks.push({ name: "Fees", ok: plan.ok, detail: plan.detail });

  const quote = {
    venue: pad, chain: "bnb", chainId: CHAINS.bnb.chainId, chainName: CHAINS.bnb.name, chainLogo: CHAINS.bnb.logo, recipient: from, unit: "BNB", padLogo: PAD_LOGO[pad],
    name: p.name.trim(), symbol: p.symbol.trim().toUpperCase(), description: p.description?.trim() ?? "", image, imageNote: imageNote.err, customImage: imageNote.custom,
    devBuySol: devBuy, devBuyUsd: devBuy * bnbPx, costSol: Number(formatEther(value)), valueWei: value.toString(),
    twitter: p.twitter ?? null, telegram: p.telegram ?? null, website: p.website ?? null,
    gas: plan.ok ? (plan.mode === "tank" ? { by: "warhol", usd: plan.usd } : { by: "you" }) : null, gasFrom: gasFromOf(plan), gasNote: plan.detail,
    asOf: new Date().toISOString(), source: pad === "Four.meme" ? "Four.meme create API + TokenManager2 (on chain)" : "Flap Portal newTokenV7 (on chain), Flap IPFS",
  };
  return insertIntent(acct, "launch", { ...p, launchpad: pad, devBuyBnb: devBuy, imageUrl: image, imageSvg: undefined }, quote, usd, checks, agent);
}

/** On confirm: build the real launch (Four.meme's signed args or Flap's meta + salt), check it on chain, send it, read the coin's address. */
export async function runBnbLaunch(userId: string, it: IntentView): Promise<{ hash: string; token: string; coinUrl: string }> {
  const q = it.quote as Record<string, any>, p = it.params as unknown as LaunchParams & { devBuyBnb?: number; launchpad: BnbPad };
  const pad = q.venue as BnbPad, scope = { intentId: it.id };
  const acct = (await getAccount(userId))!;
  const from = acct.evmAddress;
  if (!from || from !== q.recipient) throw new Error("Wallet changed since the card was made");
  const devBuyWei = parseEther(Number(p.devBuyBnb ?? 0).toFixed(8));
  let call: EvmCall;
  if (pad === "Four.meme") call = await fourCreateCall(userId, from, scope, p, q.image, devBuyWei);
  else {
    const meta = await flapMeta(p, q.image, from);
    const { salt } = flapSalt();
    call = { to: FLAP_PORTAL, data: encodeFunctionData({ abi: PORTAL, functionName: "newTokenV7", args: [flapParams(p, meta, salt, devBuyWei)] }), value: devBuyWei };
  }
  const est = await estimateCost("bnb", from, call).catch((e) => { throw new Error(`${pad} refused the launch: ${(e as Error).message.split("\n")[0]}. Nothing was sent.`); });
  const plan = await planEvmGas(userId, "bnb", from, est.costWei * 13n / 10n, call.value ?? 0n);
  if (!plan.ok) throw new Error(plan.detail);
  await ensureEvmGas(userId, "bnb", from, plan, scope);
  const { hash } = await evmSend("bnb", { userId }, from, scope, call, est);
  const rc = await evmClient("bnb").waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (rc.status !== "success") throw new Error(`The ${pad} launch transaction failed on chain (${hash}).`);
  let token = "";
  for (const log of rc.logs) {
    try {
      const ev = decodeEventLog({ abi: pad === "Four.meme" ? TM2 : PORTAL, data: log.data, topics: log.topics });
      if (ev.eventName === "TokenCreate" || ev.eventName === "TokenCreated") { token = getAddress((ev.args as { token: string }).token); break; }
    } catch { /* another contract's event */ }
  }
  await repayEvmGas(userId, "bnb", from, scope);
  return { hash, token, coinUrl: token ? padCoinUrl(pad, token) : "" };
}
