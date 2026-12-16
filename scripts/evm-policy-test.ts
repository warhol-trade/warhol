/**
 * EVM signer rules and signatures, without a database or network:
 *   npx tsx scripts/evm-policy-test.ts
 * Every refusal the plan asks for (wrong chain, read scope, tank misuse, typed data outside the allow list) and a
 * round trip: what the signer signs recovers to the key's own address.
 */
import assert from "node:assert/strict";
import { encodeFunctionData, getAddress, parseEther, recoverMessageAddress, recoverTransactionAddress, serializeTransaction, type Hex, type TransactionSerializable } from "viem";
import { encodeTyped, evmAddressOfSecret, evmPolicy, evmSign, newEvmSecret, type EvmPolicyCtx } from "../packages/core/src/evm-sign";
import { CHAINS } from "../packages/core/src/chains/registry";
import { ROUTER_ABI, ROUTER_ADMIN_ABI } from "../packages/core/src/warhol-router-abi";
import { approveAgentTyped, asterMessageTyped, asterQuery, registerAgentMsg, withdrawActionTyped, withdrawParams } from "../packages/core/src/aster-sign";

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
const PB_EX = "0xF99F5367ce708c66F0860B77B4331301A5597c86", PB_FACTORY = "0xB99159aBF0bF59a512970586F38292f8b9029924";
const pbAuth = (address: string, chainId = 56) => encodeTyped({
  domain: { name: "ClobAuthDomain", version: "1", chainId }, primaryType: "ClobAuth",
  types: { ClobAuth: [{ name: "address", type: "address" }, { name: "timestamp", type: "string" }, { name: "nonce", type: "uint256" }, { name: "message", type: "string" }] },
  message: { address, timestamp: "1", nonce: 0n, message: "This message attests that I control the given wallet" },
});
const pbProxy = (payment: bigint) => encodeTyped({
  domain: { name: "Probable Contract Proxy Factory", chainId: 56, verifyingContract: PB_FACTORY }, primaryType: "CreateProxy",
  types: { CreateProxy: [{ name: "paymentToken", type: "address" }, { name: "payment", type: "uint256" }, { name: "paymentReceiver", type: "address" }] },
  message: { paymentToken: other, payment, paymentReceiver: other },
});
allows("Probable order on its exchange", () => evmPolicy("evm_typed", pfOrder("Probable CTF Exchange", PB_EX), user));
refuses("Probable exchange: another message type", () => evmPolicy("evm_typed", encodeTyped({ domain: { name: "Probable CTF Exchange", version: "1", chainId: 56, verifyingContract: PB_EX }, types: { Permit: [{ name: "amount", type: "uint256" }] }, primaryType: "Permit", message: { amount: 1n } }), user), /only Order/);
allows("Probable API login for the user's own address", () => evmPolicy("evm_typed", pbAuth(me), user));
refuses("Probable API login for someone else's address", () => evmPolicy("evm_typed", pbAuth(other), user), /own address/);
refuses("Probable API login on another chain", () => evmPolicy("evm_typed", pbAuth(me, 8453), user), /another chain/);
allows("Probable wallet creation with no payment", () => evmPolicy("evm_typed", pbProxy(0n), user));
refuses("Probable wallet creation that pays out", () => evmPolicy("evm_typed", pbProxy(1n), user), /no payment/);
refuses("Probable factory name on another contract", () => evmPolicy("evm_typed", encodeTyped({ domain: { name: "Probable Contract Proxy Factory", chainId: 56, verifyingContract: other }, types: { CreateProxy: [{ name: "payment", type: "uint256" }] }, primaryType: "CreateProxy", message: { payment: 0n } }), user), /allow list/);

console.log("Warhol Router");
{
  const router = getAddress("0x2222222222222222222222222222222222222222");
  const fake = getAddress("0x3333333333333333333333333333333333333333");
  const sendData = encodeFunctionData({ abi: ROUTER_ABI, functionName: "send", args: [getAddress("0x55d398326f99059fF775485246999027B3197955"), other, 10n ** 18n, 0, 1n] });
  const on: EvmPolicyCtx = { ...user, warholRouter: router };
  allows("router call to the configured router", () => evmPolicy("evm_tx", tx({ to: router, data: sendData, value: 0n }), on));
  refuses("router call to another address", () => evmPolicy("evm_tx", tx({ to: fake, data: sendData, value: 0n }), on), /configured router/);
  refuses("router call with routing off", () => evmPolicy("evm_tx", tx({ to: router, data: sendData, value: 0n }), user), /no router configured/);
  refuses("router call on another chain", () => evmPolicy("evm_tx", tx({ chainId: 8453, to: router, data: sendData, value: 0n }), { ...on, intentChainId: 8453 }), /configured router/);
  allows("plain venue call still allowed with routing on", () => evmPolicy("evm_tx", tx({ to: other, data: "0xa9059cbb", value: 0n }), on));
  for (const [name, args] of [["upgradeToAndCall", [other, "0x"]], ["setFeeRecipient", [other]], ["rescue", [other, other, 1n]], ["transferOwnership", [other]], ["setVault", [other, true]]] as const) {
    const data = encodeFunctionData({ abi: ROUTER_ADMIN_ABI, functionName: name, args } as never);
    refuses(`router owner function ${name} from a user wallet`, () => evmPolicy("evm_tx", tx({ to: router, data, value: 0n }), on), /owner functions/);
  }
  refuses("gas tank cannot call the router", () => evmPolicy("evm_tx", tx({ to: router, data: sendData, value: 0n }), { ...tank, warholRouter: router }), /gas tank only sends gas/);
  // version 2: asterDeposit (USDT into the caller's own Aster account)
  const asterData = encodeFunctionData({ abi: ROUTER_ABI, functionName: "asterDeposit", args: [3n * 10n ** 18n, 0, 1n] });
  allows("asterDeposit to the configured router", () => evmPolicy("evm_tx", tx({ to: router, data: asterData, value: 0n }), on));
  refuses("asterDeposit to another address", () => evmPolicy("evm_tx", tx({ to: fake, data: asterData, value: 0n }), on), /configured router/);
  refuses("asterDeposit on another chain", () => evmPolicy("evm_tx", tx({ chainId: 8453, to: router, data: asterData, value: 0n }), { ...on, intentChainId: 8453 }), /configured router/);
  refuses("asterDeposit with routing off", () => evmPolicy("evm_tx", tx({ to: router, data: asterData, value: 0n }), user), /no router configured/);
}

console.log("Aster (main key: agent approval and withdrawals for the user's own account only)");
{
  const agentAddr = getAddress("0x4444444444444444444444444444444444444444");
  const ap = (o: Partial<Parameters<typeof approveAgentTyped>[0]> = {}) => approveAgentTyped({ agentName: "warhol", agentAddress: agentAddr, ipWhitelist: "", expired: 1768392000000, canSpotTrade: false, canPerpTrade: true, user: me, nonce: 1765800000000000, ...o });
  const T = (t: unknown) => encodeTyped(t as never);
  allows("Aster ApproveAgent for the user's own account", () => evmPolicy("evm_typed", T(ap()), user));
  refuses("Aster ApproveAgent for someone else", () => evmPolicy("evm_typed", T(ap({ user: other })), user), /own Mainnet account/);
  { const t = ap() as any; t.message.CanWithdraw = true; refuses("Aster ApproveAgent that can withdraw", () => evmPolicy("evm_typed", T(t), user), /never withdraw/); }
  { const t = ap() as any; t.message.AsterChain = "Testnet"; refuses("Aster ApproveAgent on Testnet", () => evmPolicy("evm_typed", T(t), user), /Mainnet/); }
  { const t = ap() as any; t.types.ApproveAgent = t.types.ApproveAgent.filter((f: { name: string }) => f.name !== "CanWithdraw"); delete t.message.CanWithdraw; refuses("Aster ApproveAgent without the CanWithdraw field", () => evmPolicy("evm_typed", T(t), user), /fields/); }
  refuses("Aster ApproveAgent with a builder when none is configured", () => evmPolicy("evm_typed", T(ap({ builder: { address: other, maxFeeRate: "0", name: "x" } })), user), /no Aster builder/);
  process.env.WARHOL_ASTER_BUILDER = other;
  allows("Aster ApproveAgent with the configured builder, fee 0", () => evmPolicy("evm_typed", T(ap({ builder: { address: other, maxFeeRate: "0", name: "Warhol" } })), user));
  refuses("Aster ApproveAgent with a builder fee over 0.001", () => evmPolicy("evm_typed", T(ap({ builder: { address: other, maxFeeRate: "0.01", name: "Warhol" } })), user), /over the cap/);
  refuses("Aster ApproveAgent with another builder", () => evmPolicy("evm_typed", T(ap({ builder: { address: agentAddr, maxFeeRate: "0", name: "x" } })), user), /no Aster builder/);
  delete process.env.WARHOL_ASTER_BUILDER;
  refuses("Aster approval on a Base intent", () => evmPolicy("evm_typed", T(ap()), { ...user, intentChainId: 8453 }), /BNB Chain intent/);
  refuses("Aster approval from read scope", () => evmPolicy("evm_typed", T(ap()), read), /read access/);
  refuses("Aster approval by the gas tank", () => evmPolicy("evm_typed", T(ap()), tank), /tank signs no typed data/);
  const reg = (o: Partial<Parameters<typeof registerAgentMsg>[0]> = {}) => asterMessageTyped(registerAgentMsg({ user: me, nonce: 1, agentName: "warhol", agentAddress: agentAddr, expired: 2, canSpotTrade: false, canPerpTrade: true, ipWhitelist: "", ...o }), 56);
  allows("Aster registerAndApproveAgent for the user", () => evmPolicy("evm_typed", T(reg()), user));
  allows("Aster registerAndApproveAgent with an IP whitelist", () => evmPolicy("evm_typed", T(reg({ ipWhitelist: "1.2.3.4" })), user));
  refuses("Aster registerAndApproveAgent for someone else", () => evmPolicy("evm_typed", T(reg({ user: other })), user), /own address/);
  refuses("Aster registerAndApproveAgent that can withdraw", () => evmPolicy("evm_typed", T(asterMessageTyped(registerAgentMsg({ user: me, nonce: 1, agentName: "w", agentAddress: agentAddr, expired: 2, canSpotTrade: false, canPerpTrade: true, ipWhitelist: "" }).replace("canWithdraw=false", "canWithdraw=true"), 56)), user), /never withdraw/);
  const order = asterQuery([["symbol", "BTCUSDT"], ["side", "BUY"], ["type", "MARKET"], ["quantity", "1"], ["nonce", "1"], ["user", me], ["signer", agentAddr]]);
  refuses("main key signing an Aster order (chain 1666)", () => evmPolicy("evm_typed", T(asterMessageTyped(order)), user), /signs no Aster orders/);
  refuses("main key signing an Aster order in the chain-56 domain", () => evmPolicy("evm_typed", T(asterMessageTyped(order, 56)), user), /registration/);
  const w = { receiver: me, asset: "USDT", amount: "10", fee: "0.11", userNonce: 1n };
  allows("Aster withdraw action to the user's own address", () => evmPolicy("evm_typed", T(withdrawActionTyped(w)), user));
  refuses("Aster withdraw action to someone else", () => evmPolicy("evm_typed", T(withdrawActionTyped({ ...w, receiver: other })), user), /own address/);
  { const t = withdrawActionTyped(w) as any; t.message["destination Chain"] = "ETH"; refuses("Aster withdraw to another chain", () => evmPolicy("evm_typed", T(t), user), /BNB Chain/); }
  allows("Aster withdraw API auth for the user", () => evmPolicy("evm_typed", T(asterMessageTyped(asterQuery(withdrawParams(w, "0xab", 1, me)))), user));
  refuses("Aster withdraw API auth to someone else", () => evmPolicy("evm_typed", T(asterMessageTyped(asterQuery(withdrawParams({ ...w, receiver: other }, "0xab", 1, me)))), user), /own address/);
  refuses("Aster domain on an unknown chain", () => evmPolicy("evm_typed", T(asterMessageTyped(order, 714)), user), /unknown chain/);
  refuses("Aster domain with a contract", () => evmPolicy("evm_typed", T({ ...ap(), domain: { ...ap().domain, verifyingContract: other } }), user), /not Aster's domain/);
  refuses("Aster domain, another primary type (DelAgent)", () => evmPolicy("evm_typed", T({ domain: ap().domain, types: { DelAgent: [{ name: "AgentAddress", type: "string" }] }, primaryType: "DelAgent", message: { AgentAddress: agentAddr } }), user), /only agent approvals/);
}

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
