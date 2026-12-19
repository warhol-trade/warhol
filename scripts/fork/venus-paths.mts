// Venus through the Warhol Router on a BNB Chain fork (pretend money): supply, a partial withdrawal, a full withdrawal.
// Each withdrawal first approves the router on the vToken; approve answers true (1), which once read as Venus error
// code 1 and blocked every router withdrawal (fixed with venusSimFailure). Run on the server like money-paths.mts:
// EVM_RPC_BNB=http://127.0.0.1:8547 EVM_RPC_ONLY=1 npx tsx scripts/fork/venus-paths.mts
import { createPublicClient, http, encodeFunctionData, erc20Abi, formatUnits, parseUnits, getAddress, parseAbiItem } from "viem";
import { upsertUser, ensureEvmAddress } from "../../packages/core/src/users.ts";
import { confirmIntent } from "../../packages/core/src/intents.ts";
import { prepareVenus, VENUS_MARKETS } from "../../packages/core/src/venus.ts";
import { sql } from "../../packages/core/src/db.ts";

const RPC = process.env.EVM_RPC_BNB!;
if (process.env.EVM_RPC_ONLY !== "1" || !/127\.0\.0\.1|localhost/.test(RPC)) throw new Error("fork only: set EVM_RPC_ONLY=1 and a local EVM_RPC_BNB");
const pc = createPublicClient({ transport: http(RPC) });
if ((await pc.getChainId()) !== 56) throw new Error("not a BNB fork");
const rpc = (method: string, params: unknown[]) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());

const { asset: USDT, vToken: VUSDT } = VENUS_MARKETS.USDT;
const WHALE = "0xF977814e90dA44bFA03b6295A0616a897441aceC";
const ROUTER = getAddress(process.env.WARHOL_ROUTER_BNB!);
const ROUTED = parseAbiItem("event Routed(address indexed user,uint8 indexed action,address indexed venue,address tokenIn,uint256 amountIn,address tokenOut,uint256 amountOut,uint256 fee)");
const VENUS_SUPPLY = 11, VENUS_REDEEM = 12;

let fails = 0;
const ok = (name: string, cond: boolean, detail = "") => { console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? ` | ${detail}` : ""}`); if (!cond) fails++; };
const bal = async (t: string, a: string) => pc.readContract({ address: t as `0x${string}`, abi: erc20Abi, functionName: "balanceOf", args: [a as `0x${string}`] });
const usd = (x: bigint) => Number(formatUnits(x, 18));
const st = (it: any) => `${it.status}${it.error ? ` error: ${it.error}` : ""}${it.reason ? ` reason: ${it.reason}` : ""}`;
const allowance = (t: string, o: string) => pc.readContract({ address: t as `0x${string}`, abi: erc20Abi, functionName: "allowance", args: [o as `0x${string}`, ROUTER] });

const userId = await upsertUser("solana", `forkvenus${Date.now()}`);
await sql()`update users set label = 'fork test' where id = ${userId}`;
const me = getAddress((await ensureEvmAddress(userId))!);
const from = BigInt(await pc.getBlockNumber());
await rpc("anvil_impersonateAccount", [WHALE]);
await rpc("eth_sendTransaction", [{ from: WHALE, to: USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [me, parseUnits("20", 18)] }) }]);
await rpc("anvil_setBalance", [me, "0x2386F26FC10000"]); // 0.01 pretend BNB for gas
console.log("test wallet", me);

const run = async (label: string, p: Parameters<typeof prepareVenus>[1]) => {
  const r = await prepareVenus(userId, p, "fork test");
  const q = r.intent.quote as any;
  ok(`${label}: card ready and routed`, r.intent.status === "needs_confirmation" && Boolean(q?.router), `${st(r.intent)} | router ${q?.router?.address ?? "none"}`);
  if (r.intent.status !== "needs_confirmation") return null;
  const done = await confirmIntent(userId, r.intent.id, { signedInOnWarhol: true });
  ok(`${label}: runs`, done.status === "done", st(done));
  return done;
};

// 1. supply 10 USDT
const u0 = await bal(USDT, me);
await run("1. supply 10 USDT", { symbol: "USDT", amount: 10, venue: "Venus" });
const v1 = await bal(VUSDT, me), u1 = await bal(USDT, me);
ok("1. 10 USDT left the wallet, vUSDT received", u0 - u1 === parseUnits("10", 18) && v1 > 0n, `USDT ${usd(u0)} -> ${usd(u1)}, vUSDT ${formatUnits(v1, 8)}`);

// 2. partial withdrawal of 4 USDT: approves the router on vUSDT first (the bug path), then redeems through the router
ok("2. vUSDT allowance to the router starts below the amount, so the approve runs", (await allowance(VUSDT, me)) < v1);
await run("2. withdraw 4 USDT", { symbol: "USDT", amount: 4, withdraw: true, venue: "Venus" });
const v2 = await bal(VUSDT, me), u2 = await bal(USDT, me);
const got2 = usd(u2 - u1);
ok("2. about 4 USDT back, some vUSDT still supplied", got2 >= 3.99 && got2 <= 4.01 && v2 > 0n && v2 < v1, `+${got2.toFixed(6)} USDT, vUSDT ${formatUnits(v2, 8)} left`);

// 3. full withdrawal: redeem every vUSDT
await run("3. withdraw everything", { symbol: "USDT", amount: "all", withdraw: true, venue: "Venus" });
const v3 = await bal(VUSDT, me), u3 = await bal(USDT, me);
const got3 = usd(u3 - u2);
ok("3. no vUSDT left, about 6 USDT back (plus interest)", v3 === 0n && got3 >= 5.99 && got3 <= 6.05, `+${got3.toFixed(6)} USDT, vUSDT ${v3}`);
ok("3. wallet ends near where it started", usd(u0 - u3) < 0.02, `start ${usd(u0)}, end ${usd(u3)}`);

// 4. the router's record and that it kept nothing
const logs = await pc.getLogs({ address: ROUTER, event: ROUTED, args: { user: me }, fromBlock: from, toBlock: "latest" });
const acts = logs.map((l) => Number(l.args.action));
ok("4. router recorded 1 supply and 2 redeems for this wallet", acts.filter((a) => a === VENUS_SUPPLY).length === 1 && acts.filter((a) => a === VENUS_REDEEM).length === 2, `actions ${acts.join(",")}`);
ok("4. the router holds no USDT or vUSDT", (await bal(USDT, ROUTER)) === 0n && (await bal(VUSDT, ROUTER)) === 0n);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
