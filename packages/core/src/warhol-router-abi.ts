/**
 * The Warhol Router on BNB Chain (contracts/router/src/WarholRouter.sol): its ABI, its function selectors and the two
 * env settings. No network or database imports, so the signer policy (evm-sign.ts) can use it too.
 *   WARHOL_ROUTER_BNB      the router's PROXY address (one address forever; upgrades change only its implementation);
 *                          unset = every BNB Chain move goes to the venue directly
 *   WARHOL_ROUTER_FEE_BPS  optional override of Warhol's fee on routed moves, 0 to 100. Unset = the router's own
 *                          defaultFeeBps, read from chain (the owner sets it). Always capped at the router's maxFeeBps.
 */
import { getAddress, isAddress, parseAbi, toFunctionSelector, type AbiFunction } from "viem";

export const ROUTER_ABI = parseAbi([
  "function swapV2(address tokenIn,address tokenOut,uint256 amountIn,uint256 minOut,address[] path,uint16 feeBps,uint256 deadline) payable returns (uint256)",
  "function swapV3(address tokenIn,address tokenOut,uint256 amountIn,uint256 minOut,bytes path,uint16 feeBps,uint256 deadline) payable returns (uint256)",
  "function fourBuy(address token,uint256 amountIn,uint256 funds,uint256 minOut,uint16 feeBps,uint256 deadline) payable returns (uint256)",
  "function fourSell(address token,uint256 amount,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function flapBuy(address token,address quote,uint256 amountIn,uint256 minOut,uint16 feeBps,uint256 deadline) payable returns (uint256)",
  "function flapSell(address token,address quote,uint256 amount,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function ftBuy(address market,uint256 tokenId,uint256 amountIn,uint256 minOut,uint256 guess,uint256 maxIter,uint256 eps,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function ftSell(address market,uint256 tokenId,uint256 amount,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function ftClaim(address market,uint256[] tokenIds,uint256[] amounts,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function vaultDeposit(address vault,uint256 amountIn,uint256 minShares,uint16 feeBps,uint256 deadline) payable returns (uint256)",
  "function vaultRedeem(address vault,uint256 shares,uint256 minOut,bool toBnb,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function venusSupply(address vToken,uint256 amountIn,uint256 minVTokens,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function venusRedeem(address vToken,uint256 vAmount,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function aaveSupply(address asset,uint256 amountIn,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function aaveWithdraw(address asset,uint256 amount,uint256 minOut,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function send(address token,address to,uint256 amount,uint16 feeBps,uint256 deadline) payable returns (uint256)",
  "function asterDeposit(uint256 amount,uint16 feeBps,uint256 deadline) returns (uint256)",
  "function version() view returns (uint256)",
  "function isVault(address) view returns (bool)",
  "function isBlocked(address) view returns (bool)",
  "function vaults() view returns (address[])",
  "function defaultFeeBps() view returns (uint256)",
  "function maxFeeBps() view returns (uint256)",
  "function MAX_FEE_BPS() view returns (uint256)",
  "function FEE_RECIPIENT() view returns (address)",
  "function owner() view returns (address)",
  "event Routed(address indexed user,uint8 indexed action,address indexed venue,address tokenIn,uint256 amountIn,address tokenOut,uint256 amountOut,uint256 fee)",
]);

/** Selectors of the router's actions (the functions that move money). */
export const ROUTER_SELECTORS: ReadonlySet<string> = new Set(
  (ROUTER_ABI as readonly { type: string }[]).filter((x) => x.type === "function" && (x as AbiFunction).stateMutability !== "view").map((f) => toFunctionSelector(f as AbiFunction)),
);

/** The owner's functions (and OpenZeppelin's upgrade and ownership ones). Warhol never signs these for a user. */
export const ROUTER_ADMIN_ABI = parseAbi([
  "function setVault(address vault,bool allowed)",
  "function setBlocked(address target,bool blocked)",
  "function setCap(address token,uint256 cap)",
  "function setFeeRecipient(address to)",
  "function setMaxFee(uint256 bps)",
  "function setDefaultFee(uint256 bps)",
  "function rescue(address token,address to,uint256 amount)",
  "function rescueNative(address to,uint256 amount)",
  "function rescueERC6909(address market,uint256 id,address to,uint256 amount)",
  "function upgradeToAndCall(address newImplementation,bytes data) payable",
  "function initialize(address owner_,address feeRecipient_,uint256 maxFeeBps_,address[] vaultList_)",
  "function transferOwnership(address newOwner)",
  "function acceptOwnership()",
  "function renounceOwnership()",
]);
export const ROUTER_ADMIN_SELECTORS: ReadonlySet<string> = new Set((ROUTER_ADMIN_ABI as readonly AbiFunction[]).map((f) => toFunctionSelector(f)));

/** The configured router, or null when routing is off (unset or not an address). */
export function warholRouter(): `0x${string}` | null {
  const v = process.env.WARHOL_ROUTER_BNB?.trim();
  return v && isAddress(v) ? getAddress(v) : null;
}

/** The router's fee settings as last read from chain (warhol-router.ts refreshes them); null until the first read. */
let chainFee: { def: number; max: number } | null = null;
export function setRouterChainFee(v: { def: number; max: number } | null): void { chainFee = v; }

/** Warhol's fee on routed moves in basis points: WARHOL_ROUTER_FEE_BPS when set (0 to 100), else the router's
 *  defaultFeeBps from chain, never above the router's maxFeeBps. 0 when nothing is known. */
export function routerFeeBps(): number {
  const raw = process.env.WARHOL_ROUTER_FEE_BPS?.trim();
  const n = raw ? Number(raw) : NaN;
  const want = Number.isInteger(n) && n >= 0 && n <= 100 ? n : chainFee?.def ?? 0;
  return chainFee ? Math.min(want, chainFee.max) : want;
}
