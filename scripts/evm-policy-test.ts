/**
 * EVM signer rules and signatures, without a database or network:
 *   npx tsx scripts/evm-policy-test.ts
 * Every refusal the plan asks for (wrong chain, read scope, tank misuse, typed data outside the allow list) and a
 * round trip: what the signer signs recovers to the key's own address.
 */
import assert from "node:assert/strict";
import { getAddress, parseEther, recoverMessageAddress, recoverTransactionAddress, serializeTransaction, type Hex, type TransactionSerializable } from "viem";
import { encodeTyped, evmAddressOfSecret, evmPolicy, evmSign, newEvmSecret, type EvmPolicyCtx } from "../packages/core/src/evm-sign";
import { CHAINS } from "../packages/core/src/chains/registry";

const secret = newEvmSecret();
const me = evmAddressOfSecret(secret);
const other = getAddress("0x1111111111111111111111111111111111111111");
const bytes = (hex: Hex) => new Uint8Array(Buffer.from(hex.slice(2), "hex"));
const tx = (o: Partial<TransactionSerializable> = {}) =>
  bytes(serializeTransaction({ type: "legacy", chainId: 56, nonce: 0, gas: 21000n, gasPrice: 1_000_000_000n, to: other, value: 1n, ...o } as TransactionSerializable));
const user: EvmPolicyCtx = { signer: "user", scope: "intent", intentChainId: 56, userEvmAddress: me };
const tank: EvmPolicyCtx = { signer: "tank", scope: "intent", intentChainId: 56, userEvmAddress: me };
const read: EvmPolicyCtx = { signer: "user", scope: "read", intentChainId: null, userEvmAddress: me };

let n = 0;
const refuses = (name: string, f: () => void, re: RegExp) => { assert.throws(f, re, name); n++; console.log(`  refused: ${name}`); };
const allows = (name: string, f: () => void) => { assert.doesNotThrow(f, name); n++; console.log(`  allowed: ${name}`); };

console.log("transactions");
allows("user tx on the intent's chain", () => evmPolicy("evm_tx", tx(), user));
refuses("chain not in the registry", () => evmPolicy("evm_tx", tx({ chainId: 250 }), user), /not in the registry/);
refuses("registry chain but not the intent's", () => evmPolicy("evm_tx", tx({ chainId: 8453 }), user), /runs on chain 56/);
refuses("intent that is not an EVM move", () => evmPolicy("evm_tx", tx(), { ...user, intentChainId: null }), /not an EVM move/);
refuses("read scope signing a transaction", () => evmPolicy("evm_tx", tx(), read), /read access/);
allows("Solana intent bringing money from BNB Chain: tx on BNB", () => evmPolicy("evm_tx", tx(), { ...user, intentChainId: null, bringChainIds: [56] }));
refuses("Solana intent bringing from BNB: tx on Base", () => evmPolicy("evm_tx", tx({ chainId: 8453 }), { ...user, intentChainId: null, bringChainIds: [56] }), /not an EVM move/);
refuses("bring chain does not loosen the gas tank", () => evmPolicy("evm_tx", tx({ to: other }), { ...user, signer: "tank", intentChainId: null, bringChainIds: [56] }), /gas tank only sends gas/);
refuses("already signed transaction", () => evmPolicy("evm_tx", bytes(serializeTransaction({ type: "legacy", chainId: 56, nonce: 0, gas: 21000n, gasPrice: 1n, to: other } as TransactionSerializable, { r: `0x${"1".repeat(64)}`, s: `0x${"2".repeat(64)}`, v: 147n })), user), /already signed/);

console.log("gas tank");
allows("tank: small gas to the intent owner", () => evmPolicy("evm_tx", tx({ to: me, value: parseEther("0.001") }), tank));
refuses("tank: gas to someone else", () => evmPolicy("evm_tx", tx({ to: other, value: 1n }), tank), /intent owner/);
refuses("tank: over the per-top-up cap", () => evmPolicy("evm_tx", tx({ to: me, value: parseEther(String(CHAINS.bnb.tank!.maxTopUp * 2)) }), tank), /cap/);
refuses("tank: a contract call", () => evmPolicy("evm_tx", tx({ to: me, value: 1n, data: "0xa9059cbb" }), tank), /plain transfers/);
refuses("tank: a message", () => evmPolicy("evm_message", new TextEncoder().encode("hi"), tank), /no messages/);

console.log("messages and typed data");
allows("read scope: a sign-in text", () => evmPolicy("evm_message", new TextEncoder().encode("Sign in to venue\nNonce: 42"), read));
refuses("read scope: binary message", () => evmPolicy("evm_message", new Uint8Array([1, 2, 3]), read), /printable/);
const typed = (chainId: number, verifyingContract: string) => encodeTyped({
  domain: { name: "Venue", version: "1", chainId, verifyingContract: verifyingContract as Hex },
  types: { Order: [{ name: "amount", type: "uint256" }] }, primaryType: "Order", message: { amount: 10n ** 20n },
});
refuses("typed data: domain not on the allow list", () => evmPolicy("evm_typed", typed(56, other), user), /allow list/);
refuses("typed data: other chain than the intent", () => evmPolicy("evm_typed", typed(8453, other), user), /another chain/);
refuses("typed data: chain not in the registry", () => evmPolicy("evm_typed", typed(250, other), user), /registry/);
const pfOrder = (name: string, vc: string, chainId = 56) => encodeTyped({
  domain: { name, version: "1", chainId, verifyingContract: vc as Hex },
  types: { Order: [{ name: "amount", type: "uint256" }] }, primaryType: "Order", message: { amount: 10n ** 18n },
});
allows("predict.fun order on its exchange", () => evmPolicy("evm_typed", pfOrder("predict.fun CTF Exchange", "0x6bEb5a40C032AFc305961162d8204CDA16DECFa5"), user));
allows("predict.fun order on its neg-risk exchange", () => evmPolicy("evm_typed", pfOrder("predict.fun CTF Exchange", "0x365fb81bd4A24D6303cd2F19c349dE6894D8d58A"), user));
refuses("predict.fun name on another contract", () => evmPolicy("evm_typed", pfOrder("predict.fun CTF Exchange", other), user), /allow list/);
refuses("another name on predict.fun's exchange", () => evmPolicy("evm_typed", pfOrder("Permit2", "0x6bEb5a40C032AFc305961162d8204CDA16DECFa5"), user), /allow list/);
refuses("typed data: read scope", () => evmPolicy("evm_typed", typed(56, other), read), /read access/);

console.log("signatures recover to the key's address");
const signedTx = evmSign("evm_tx", tx(), secret);
assert.equal(await recoverTransactionAddress({ serializedTransaction: `0x${Buffer.from(signedTx).toString("hex")}` as never }), me); n++;
const eip1559 = bytes(serializeTransaction({ type: "eip1559", chainId: 8453, nonce: 3, gas: 50000n, maxFeePerGas: 2n, maxPriorityFeePerGas: 1n, to: other, value: 5n }));
assert.equal(await recoverTransactionAddress({ serializedTransaction: `0x${Buffer.from(evmSign("evm_tx", eip1559, secret)).toString("hex")}` as never }), me); n++;
const msg = new TextEncoder().encode("hello warhol");
const ms = evmSign("evm_message", msg, secret);
assert.equal(await recoverMessageAddress({ message: { raw: msg }, signature: `0x${Buffer.from(ms).toString("hex")}` }), me); n++;
console.log(`  legacy tx, EIP-1559 tx and EIP-191 message all recover to ${me}`);

secret.fill(0);
console.log(`\n${n} checks passed`);
