/**
 * Aster signatures without a network or database:
 *   npx tsx scripts/aster-sign-test.ts
 * 1. The demo key from Aster's futures v3 docs ("Example of POST /fapi/v3/order") derives the documented signer address.
 * 2. Every typed-data shape Warhol builds hashes the same under viem and under a separate hand-written EIP-712 encoder
 *    (keccak from @noble/hashes), so a viem quirk cannot hide a wrong hash.
 * 3. Fixed vectors for the demo key, so a change to the shapes shows up here. Aster's demos print no signature for a
 *    fixed key, so these are our own numbers, not Aster's: the real check is the owner's first tiny live trade.
 * 4. Signatures recover to the signing key; the query string matches the demo's encoding.
 */
import assert from "node:assert/strict";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { hashTypedData, recoverTypedDataAddress, type Hex, type TypedDataDefinition } from "viem";
import { encodeTyped, evmAddressOfSecret, evmSign } from "../packages/core/src/evm-sign";
import { approveAgentTyped, asterMessageTyped, asterQuery, registerAgentMsg, withdrawActionTyped, withdrawParams, ASTER_SIG_CHAIN_ID } from "../packages/core/src/aster-sign";

let n = 0;
const DEMO_KEY = "4fd0a42218f3eae43a6ce26d22544e986139a01e5b34a62db53757ffca81bae1";
const DEMO_SIGNER = "0x21cF8Ae13Bb72632562c6Fff438652Ba1a151bb0";
const DEMO_USER = "0x63DD5aCC6b1aa0f563956C0e534DD30B6dcF7C4e";
const secret = new Uint8Array(Buffer.from(DEMO_KEY, "hex"));
assert.equal(evmAddressOfSecret(secret), DEMO_SIGNER); n++;
console.log(`  demo key derives the docs' signer ${DEMO_SIGNER}`);

// ---------- an independent EIP-712 encoder (strings, bool, uint256, address only: all Aster uses) ----------
const k = (b: Uint8Array | string) => keccak_256(typeof b === "string" ? new TextEncoder().encode(b) : b);
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const word = (v: bigint) => { const o = new Uint8Array(32); let x = v; for (let i = 31; i >= 0; i--) { o[i] = Number(x & 0xffn); x >>= 8n; } return o; };
function enc(type: string, v: unknown): Uint8Array {
  if (type === "string") return k(String(v));
  if (type === "bool") return word(v ? 1n : 0n);
  if (type === "uint256") return word(BigInt(v as bigint));
  if (type === "address") return word(BigInt(String(v)));
  throw new Error(type);
}
function structHash(name: string, fields: { name: string; type: string }[], m: Record<string, unknown>) {
  const sig = `${name}(${fields.map((f) => `${f.type} ${f.name}`).join(",")})`;
  return k(cat(k(sig), ...fields.map((f) => enc(f.type, m[f.name]))));
}
function manualHash(t: TypedDataDefinition): Hex {
  const d = t.domain as Record<string, unknown>;
  const df = [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }];
  const ds = structHash("EIP712Domain", df, { ...d, chainId: BigInt(Number(d.chainId)) });
  const pt = t.primaryType as string;
  const ms = structHash(pt, (t.types as Record<string, { name: string; type: string }[]>)[pt], t.message as Record<string, unknown>);
  return `0x${Buffer.from(k(cat(new Uint8Array([0x19, 0x01]), ds, ms))).toString("hex")}` as Hex;
}

const nonce = 1765800000000000;
const expired = 1768392000000;
const shapes: [string, TypedDataDefinition][] = [
  ["order Message (agent, chain 1666)", asterMessageTyped(asterQuery([["symbol", "BTCUSDT"], ["side", "BUY"], ["type", "MARKET"], ["quantity", "0.001"], ["nonce", String(nonce)], ["user", DEMO_USER], ["signer", DEMO_SIGNER]]))],
  ["ApproveAgent (main, chain 56)", approveAgentTyped({ agentName: "warhol", agentAddress: DEMO_SIGNER, ipWhitelist: "", expired, canSpotTrade: false, canPerpTrade: true, user: DEMO_USER, nonce })],
  ["ApproveAgent with a builder", approveAgentTyped({ agentName: "warhol", agentAddress: DEMO_SIGNER, ipWhitelist: "", expired, canSpotTrade: false, canPerpTrade: true, builder: { address: DEMO_SIGNER, maxFeeRate: "0", name: "Warhol" }, user: DEMO_USER, nonce })],
  ["registerAndApproveAgent Message (main, chain 56)", asterMessageTyped(registerAgentMsg({ user: DEMO_USER, nonce, agentName: "warhol", agentAddress: DEMO_SIGNER, expired, canSpotTrade: false, canPerpTrade: true, ipWhitelist: "" }), ASTER_SIG_CHAIN_ID)],
  ["withdraw Action (main, domain Aster, chain 56)", withdrawActionTyped({ receiver: DEMO_USER, asset: "USDT", amount: "10", fee: "0.11", userNonce: 1765800000000000n })],
];
console.log("EIP-712 hashes: viem and the hand-written encoder agree");
const hashes: Record<string, Hex> = {};
for (const [name, t] of shapes) {
  const a = hashTypedData(t), b = manualHash(t);
  assert.equal(a, b, name); n++;
  hashes[name] = a;
  const sig = `0x${Buffer.from(evmSign("evm_typed", encodeTyped(t), secret)).toString("hex")}` as Hex;
  assert.equal(await recoverTypedDataAddress({ ...t, signature: sig } as never), DEMO_SIGNER, name); n++;
  console.log(`  ${name}: ${a}`);
}

// fixed vectors (ours; see the header). Update deliberately if a shape changes on purpose.
const VECTORS: Record<string, Hex> = {
  "order Message (agent, chain 1666)": "0x75e9a3b29088454c159132d25819eaceb4cd8f2636bbaf256700a9f09bfc6f8c",
  "ApproveAgent (main, chain 56)": "0x9e15b636529ab36261f71e5d149bac6b8fd6d77309a6a934a78dcae0523dd937",
  "ApproveAgent with a builder": "0xfa4da1cc43136aad54184e659c9250d761a638f2e591d6d2a8146241d612c9e6",
  "registerAndApproveAgent Message (main, chain 56)": "0xe438eb8951b3a85dbe4759bdd8cfa91db3bf6915140cb18121c5c04fb145b2c2",
  "withdraw Action (main, domain Aster, chain 56)": "0x51d2a6342818a47ac1ce770b513886cd57e2e3b9cbffd239dfc5fbe66011107f",
};
for (const [name, h] of Object.entries(VECTORS)) { assert.equal(hashes[name], h, `vector ${name}`); n++; }

console.log("shapes");
const ap = approveAgentTyped({ agentName: "warhol", agentAddress: DEMO_SIGNER, ipWhitelist: "", expired, canSpotTrade: false, canPerpTrade: true, user: DEMO_USER, nonce });
assert.deepEqual((ap.types as Record<string, { name: string; type: string }[]>).ApproveAgent.map((f) => `${f.name}:${f.type}`),
  ["AgentName:string", "AgentAddress:string", "IpWhitelist:string", "Expired:uint256", "CanSpotTrade:bool", "CanPerpTrade:bool", "CanWithdraw:bool", "AsterChain:string", "User:string", "Nonce:uint256"]); n++;
assert.deepEqual(ap.domain, { name: "AsterSignTransaction", version: "1", chainId: 56, verifyingContract: "0x0000000000000000000000000000000000000000" }); n++;
assert.equal((ap.message as Record<string, unknown>).CanWithdraw, false); n++;
console.log("  ApproveAgent fields and order match aster-code.py (CanWithdraw always false)");
assert.equal(registerAgentMsg({ user: DEMO_USER, nonce: 1, agentName: "warhol", agentAddress: DEMO_SIGNER, expired: 2, canSpotTrade: false, canPerpTrade: true, ipWhitelist: "" }),
  `user=${DEMO_USER}&nonce=1&agentName=warhol&agentAddress=${DEMO_SIGNER}&expired=2&signatureChainId=56&canSpotTrade=false&canPerpTrade=true&canWithdraw=false`); n++;
console.log("  registerAndApproveAgent body in the docs' field order");
assert.equal(asterQuery([["a", "1"], ["b", "x y!"], ["c", "[{'k':1}]"]]), "a=1&b=x%20y%21&c=%5B%7B%27k%27%3A1%7D%5D"); n++;
console.log("  query encoding matches the demo's buildQueryString");
const wq = withdrawParams({ receiver: DEMO_USER, asset: "USDT", amount: "10", fee: "0.11", userNonce: 5n }, "0xsig", 7, DEMO_USER).map(([k]) => k).join(",");
assert.equal(wq, "chainId,asset,amount,fee,receiver,userNonce,signatureType,userSignature,nonce,user"); n++;
console.log("  withdraw params in 115_perpWithdrawEvm.js order");

secret.fill(0);
console.log(`\n${n} checks passed`);
