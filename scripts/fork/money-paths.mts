// Warhol money paths on a BNB Chain fork (pretend money). Run on the server with
// EVM_RPC_BNB=http://127.0.0.1:8546 EVM_RPC_ONLY=1, so every read and every broadcast goes to the fork only.
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, encodeFunctionData, erc20Abi, formatUnits, parseUnits, getAddress } from "viem";
import { upsertUser, ensureEvmAddress, setLimits } from "../../packages/core/src/users.ts";
import { prepareEvmSwap } from "../../packages/core/src/relay-swap.ts";
import { confirmIntent, prepareWithdraw, rejectIntent } from "../../packages/core/src/intents.ts";
import { autopilot } from "../../packages/core/src/autopilot.ts";
import { prepareAutomation, runAutomationRound } from "../../packages/core/src/automations.ts";
import { sql } from "../../packages/core/src/db.ts";

const RPC = process.env.EVM_RPC_BNB!;
if (process.env.EVM_RPC_ONLY !== "1" || !/127\.0\.0\.1|localhost/.test(RPC)) throw new Error("fork only: set EVM_RPC_ONLY=1 and a local EVM_RPC_BNB");
const pc = createPublicClient({ transport: http(RPC) });
if ((await pc.getChainId()) !== 56) throw new Error("not a BNB fork");
const rpc = (method: string, params: unknown[]) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());

const USDT = "0x55d398326f99059fF775485246999027B3197955";
const CAKE = "0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82";
const WHALE = "0xF977814e90dA44bFA03b6295A0616a897441aceC";
const SINK = privateKeyToAccount(generatePrivateKey()).address; // a brand-new address, no code, nobody else knows its key

let fails = 0;
const ok = (name: string, cond: boolean, detail = "") => { console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? ` | ${detail}` : ""}`); if (!cond) fails++; };
const tok = async (t: string, a: string) => Number(formatUnits(await pc.readContract({ address: t as `0x${string}`, abi: erc20Abi, functionName: "balanceOf", args: [a as `0x${string}`] }), 18));
const bnb = async (a: string) => Number(formatUnits(await pc.getBalance({ address: a as `0x${string}` }), 18));
const bal = async (a: string) => `BNB ${(await bnb(a)).toFixed(6)}, USDT ${(await tok(USDT, a)).toFixed(4)}, CAKE ${(await tok(CAKE, a)).toFixed(4)}`;
const st = (it: any) => `${it.status}${it.error ? ` error: ${it.error}` : ""}${it.reason ? ` reason: ${it.reason}` : ""}`;

// a fresh test account with a Warhol EVM wallet, 20 pretend USDT and no BNB
const userId = await upsertUser("solana", `forktest${Date.now()}`);
await sql()`update users set label = 'fork test' where id = ${userId}`;
const me = getAddress((await ensureEvmAddress(userId))!);
await rpc("anvil_impersonateAccount", [WHALE]);
await rpc("eth_sendTransaction", [{ from: WHALE, to: USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [me, parseUnits("20", 18)] }) }]);
await rpc("anvil_setBalance", [me, "0x0"]);
console.log("test wallet", me, "|", await bal(me));
ok("funded with 20 pretend USDT, 0 BNB", (await tok(USDT, me)) === 20 && (await bnb(me)) === 0);

// 1. a swap with no BNB at all: the tank fronts the fee, the user pays it back in USDT
{
  const r = await prepareEvmSwap(userId, { from: "USDT", to: "CAKE", amount: 2, amountIn: "token", chain: "bnb" }, "fork test");
  const q = r.intent.quote as any;
  console.log("  card:", r.intent.status, "| out", q?.outAmount, q?.outSymbol, "|", q?.pancake ? "PancakeSwap" : q?.venue, "| fee row:", (r.intent.checks.find((c: any) => c.name === "Fees") as any)?.detail);
  const done = await confirmIntent(userId, r.intent.id, { signedInOnWarhol: true });
  const cake = await tok(CAKE, me);
  ok("1. USDT to CAKE with 0 BNB runs", done.status === "done", st(done));
  ok("1. CAKE received at least the card's minimum", cake > 0 && cake >= Number(q?.minOut ?? q?.outAmount ?? 0) * 0.97, `got ${cake.toFixed(4)}, card said about ${q?.outAmount}`);
  const led = await sql()`select kind, round(usd::numeric, 4) as usd from gas_ledger where user_id = ${userId} order by at`;
  console.log("  gas ledger:", led.map((x) => `${x.kind} $${x.usd}`).join(", ") || "none", "|", await bal(me));
  ok("1. the tank's top-up is logged", led.some((x) => x.kind === "evm_topup"));
}

// 2. autopilot: on with a $3 cap per trade, $6 a day
await setLimits(userId, { autopilot: { on: true, perTradeUsd: 3, perDayUsd: 6 } });
{
  const r = await autopilot(userId, await prepareEvmSwap(userId, { from: "USDT", to: "CAKE", amount: 1, amountIn: "token", chain: "bnb" }, "fork test"));
  ok("2. autopilot runs a $1 swap with no hold", r.intent.status === "done" && (r.intent.quote as any)?.autopilot === true && r.confirmToken === null, st(r.intent));
  const big = await autopilot(userId, await prepareEvmSwap(userId, { from: "USDT", to: "CAKE", amount: 4, amountIn: "token", chain: "bnb" }, "fork test"));
  ok("2. a $4 swap over the $3 cap waits for a hold", big.intent.status === "needs_confirmation" && /cap per trade/.test(String((big.intent.quote as any)?.autopilotSkip)), String((big.intent.quote as any)?.autopilotSkip));
  await rejectIntent(userId, big.intent.id);
}

// 3. a BNB send with almost no BNB: USDT turns into BNB first, in the same confirm; autopilot never sends
await sql()`insert into saved_addresses (id, user_id, label, address) values (${"adr_fork" + Date.now()}, ${userId}, 'fork sink', ${SINK}) on conflict do nothing`;
{
  const [adr] = await sql()`select id from saved_addresses where user_id = ${userId} and address = ${SINK}`;
  const before = await bnb(SINK);
  const r = await autopilot(userId, await prepareWithdraw(userId, { asset: "BNB", amount: 0.004, chain: "bnb", addressId: adr.id as string }, "fork test"));
  console.log("  send card:", st(r.intent), "| fee row:", (r.intent.checks.find((c: any) => c.name === "Fees") as any)?.detail);
  ok("3. autopilot leaves a send for a hold", r.intent.status !== "done" && /sends always need a hold/.test(String((r.intent.quote as any)?.autopilotSkip ?? "")), String((r.intent.quote as any)?.autopilotSkip));
  ok("3. the send card is ready, not blocked for BNB", r.intent.status === "needs_confirmation", st(r.intent));
  if (r.intent.status === "needs_confirmation") {
    const done = await confirmIntent(userId, r.intent.id, { signedInOnWarhol: true });
    const got = (await bnb(SINK)) - before;
    ok("3. 0.004 BNB arrives after USDT turned into BNB", done.status === "done" && Math.abs(got - 0.004) < 1e-9, `${st(done)} | arrived ${got}`);
  }
  console.log("  after send:", await bal(me));
}

// 4. buy-if-it-drops: fires when the trigger is hit, waits when it is not
for (const [label, price, want] of [["fires (CAKE below $1000)", 1000, "done"], ["waits (CAKE below $0.01)", 0.01, "waiting"]] as const) {
  const r = await prepareAutomation(userId, { action: { kind: "swap", chain: "bnb", from: "USDT", to: "CAKE", usd: 1 }, everySec: null, times: 1, when: { type: "price", coin: "CAKE", op: "below", price, cg: "pancakeswap-token" }, startNow: true }, "fork test");
  ok(`4. dip card ${label} prepares`, r.intent.status === "needs_confirmation", st(r.intent));
  const conf = await confirmIntent(userId, r.intent.id, { signedInOnWarhol: true });
  // keep the server's scheduler away from this test automation (it runs on the real chain); run its round here, on the fork
  const [row] = await sql()`update automations set status = 'paused' where intent_id = ${conf.id} returning *`;
  const res = await runAutomationRound(row);
  ok(`4. dip order ${label}`, res.status === want, `${res.status} ${res.reason ?? ""}`);
  await sql()`update automations set status = 'cancelled' where id = ${row.id}`;
}

// 5. sell the CAKE back to USDT
{
  const cake = await tok(CAKE, me);
  const r = await prepareEvmSwap(userId, { from: "CAKE", to: "USDT", amount: Math.floor(cake * 1e4) / 1e4, amountIn: "token", chain: "bnb" }, "fork test");
  const done = r.intent.status === "needs_confirmation" ? await confirmIntent(userId, r.intent.id, { signedInOnWarhol: true }) : r.intent;
  ok("5. CAKE back to USDT", done.status === "done", st(done));
  const led = await sql()`select kind, round(usd::numeric, 4) as usd from gas_ledger where user_id = ${userId} order by at`;
  console.log("  end:", await bal(me), "| gas ledger:", led.map((x) => `${x.kind} $${x.usd}`).join(", "));
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
