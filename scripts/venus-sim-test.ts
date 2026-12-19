/**
 * Regression test for venusSimFailure (packages/core/src/venus.ts): a router withdrawal approves the vToken first,
 * and approve answers true (1). That must not read as Venus error code 1. No network.
 *   npx tsx scripts/venus-sim-test.ts
 */
import { encodeFunctionData, parseAbi, toHex, pad, getAddress } from "viem";
import { venusSimFailure } from "../packages/core/src/venus";

const ABI = parseAbi(["function mint(uint256) returns (uint256)", "function redeem(uint256) returns (uint256)", "function redeemUnderlying(uint256) returns (uint256)", "function approve(address,uint256) returns (bool)"]);
const R = getAddress("0x19fbaca125Dd69455B429563Ad44560021e48F76");
const word = (n: bigint) => pad(toHex(n), { size: 32 });
const d = {
  approve: encodeFunctionData({ abi: ABI, functionName: "approve", args: [R, 10n ** 18n] }),
  mint: encodeFunctionData({ abi: ABI, functionName: "mint", args: [10n ** 18n] }),
  redeem: encodeFunctionData({ abi: ABI, functionName: "redeem", args: [10n ** 8n] }),
  redeemUnderlying: encodeFunctionData({ abi: ABI, functionName: "redeemUnderlying", args: [10n ** 18n] }),
};
let fails = 0;
const t = (name: string, got: string | null, wantOk: boolean) => { const pass = (got === null) === wantOk; if (!pass) fails++; console.log(`${pass ? "PASS" : "FAIL"} ${name}${got ? ` | ${got}` : ""}`); };

t("approve returning true (1) is success: the router withdrawal bug", venusSimFailure(d.approve, word(1n)), true);
t("approve returning nothing (old ERC-20) is success", venusSimFailure(d.approve, "0x"), true);
t("approve returning false is a refusal", venusSimFailure(d.approve, word(0n)), false);
t("redeem returning 0 is success", venusSimFailure(d.redeem, word(0n)), true);
t("redeemUnderlying returning 0 is success", venusSimFailure(d.redeemUnderlying, word(0n)), true);
t("mint returning 0 is success", venusSimFailure(d.mint, word(0n)), true);
t("redeem returning 1 is a Venus error", venusSimFailure(d.redeem, word(1n)), false);
t("redeemUnderlying returning 9 is a Venus error", venusSimFailure(d.redeemUnderlying, word(9n)), false);
t("mint returning 3 is a Venus error", venusSimFailure(d.mint, word(3n)), false);
t("error text names the code", venusSimFailure(d.redeem, word(14n)) === "Venus refused with error code 14." ? null : "wrong text", true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
