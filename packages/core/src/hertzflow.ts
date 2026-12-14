/**
 * HertzFlow perps on BNB Chain (a GMX v2 style exchange: trades against LP pools at oracle prices). Keyless and on chain.
 * Sources: contract addresses from HertzFlow's own TypeScript SDK (@hertzflow/sdk-v2 0.3.3 on npm, configs/contracts.js,
 * linked from hertzflow.gitbook.io/hertzflow-docs/tech-docs/hertzflow-sdk), the call layout from the docs' Trade
 * Integration page and the SDK's createIncreaseOrderTxn, prices from the oracle API the SDK uses for chainId 56.
 * Checked on chain 15 Dec 2026: code at every address, Reader.getMarkets lists the markets below, a real open in
 * tx 0x674ca8fb... has exactly this multicall.
 *
 * How a trade works: one multicall on the ExchangeRouter sends the keeper's execution fee in BNB to the OrderVault,
 * USD1 to HertzFlow's bank (which mints HFUSD1 collateral into the OrderVault), then creates a market order. A HertzFlow
 * keeper fills it a few seconds later at the oracle price, or cancels it and sends the USD1 back. Closing is a market
 * decrease order; the bank pays USD1 straight to the wallet. The unused part of the execution fee is refunded.
 */
import { encodeFunctionData, formatUnits, getAddress, keccak256, encodeAbiParameters, parseAbi, parseUnits, zeroAddress, zeroHash, type Hex } from "viem";
import { evmClient, type EvmCall } from "./evm";

export const HZ = {
  dataStore: "0xc244A37A17CE7aa14E1BDD73f6a047Ed6B56f6B8",
  exchangeRouter: "0x61e1116A943b27D21094599C2c5Bd75e980170a5",
  router: "0x9ab4B4d8427996fd6Ac9Bf9A1A85d80e359daa1c", // SyntheticsRouter: the spender for collateral approvals
  orderVault: "0x1de72AcBCfD84F437B369fE195417CAaB4ffE115",
  reader: "0xFC370bA161F4B54B12574c7e0a2121Cea57854A1",
  /** USD1 pool: HertzFlow's bank turns USD1 into HFUSD1, the pool's collateral token, 1:1 */
  usd1: "0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d",
  hfusd1: "0x026C39Ab4B07f4C8C62b5824F0F9D7BE5087405a",
  bankUsd1: "0xAB96931f9d151bE6Ff313449a926390cA292db62",
} as const;
export const HZ_ORACLE = "https://oracle-aggregator.mainnet.htzfl.link/api/v1/latestPrice?get_all=true";
export const HZ_SOURCE = "HertzFlow (BNB Chain contracts, HertzFlow oracle)";
export const HZ_URL = "https://www.hertzflow.xyz";

const ABI = parseAbi([
  "struct OAddresses { address receiver; address cancellationReceiver; address callbackContract; address uiFeeReceiver; address market; address initialCollateralToken; address[] swapPath; }",
  "struct ONumbers { uint256 sizeDeltaUsd; uint256 initialCollateralDeltaAmount; uint256 triggerPrice; uint256 acceptablePrice; uint256 executionFee; uint256 callbackGasLimit; uint256 minOutputAmount; uint256 validFromTime; }",
  "struct CreateOrderParams { OAddresses addresses; ONumbers numbers; uint8 orderType; uint8 decreasePositionSwapType; uint8 orderPositionType; bool isLong; bool shouldUnwrapNativeToken; bool autoCancel; bytes32 referralCode; bytes32[] dataList; }",
  "struct PriceProps { uint256 min; uint256 max; }",
  "struct SimPrices { address[] primaryTokens; PriceProps[] primaryPrices; uint256 minTimestamp; uint256 maxTimestamp; }",
  "function multicall(bytes[] data) payable returns (bytes[])",
  "function sendWnt(address receiver, uint256 amount) payable",
  "function sendTokens(address token, address receiver, uint256 amount) payable",
  "function makeExternalCalls(address[] externalCallTargets, bytes[] externalCallDataList, address[] refundTokens, address[] refundReceivers) payable",
  "function createOrder(CreateOrderParams params) payable returns (bytes32)",
  "function simulateExecuteLatestOrder(SimPrices simulatedOracleParams) payable",
  "function mint(address receiver) returns (uint256)",
  "struct MarketProps { address marketToken; address indexToken; address longToken; address shortToken; }",
  "function getMarkets(address dataStore, uint256 start, uint256 end) view returns (MarketProps[])",
  "struct PAddresses { address account; address market; address collateralToken; }",
  "struct PNumbers { uint256 sizeInUsd; uint256 sizeInTokens; uint256 collateralAmount; int256 pendingImpactAmount; uint256 borrowingFactor; uint256 fundingFeeAmountPerSize; uint256 longTokenClaimableFundingAmountPerSize; uint256 shortTokenClaimableFundingAmountPerSize; uint256 increasedAtTime; uint256 decreasedAtTime; uint256 pendingLossRebateUsd; }",
  "struct PFlags { bool isLong; bool isZFP; }",
  "struct PositionProps { PAddresses addresses; PNumbers numbers; PFlags flags; }",
  "function getAccountPositions(address dataStore, address account, uint256 start, uint256 end) view returns (PositionProps[])",
  "struct XAddresses { address account; address receiver; address cancellationReceiver; address callbackContract; address uiFeeReceiver; address market; address initialCollateralToken; address[] swapPath; }",
  "struct XNumbers { uint8 orderType; uint8 decreasePositionSwapType; uint256 sizeDeltaUsd; uint256 initialCollateralDeltaAmount; uint256 triggerPrice; uint256 acceptablePrice; uint256 executionFee; uint256 callbackGasLimit; uint256 minOutputAmount; uint256 updatedAtTime; uint256 validFromTime; uint256 srcChainId; }",
  "struct XFlags { bool isLong; bool shouldUnwrapNativeToken; bool isFrozen; bool autoCancel; bool isZFP; }",
  "struct OrderProps { XAddresses addresses; XNumbers numbers; XFlags flags; bytes32[] _dataList; }",
  "struct OrderInfo { bytes32 orderKey; OrderProps order; }",
  "function getAccountOrders(address dataStore, address account, uint256 start, uint256 end) view returns (OrderInfo[])",
  "function getUint(bytes32 key) view returns (uint256)",
  "function getBool(bytes32 key) view returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "error EndOfOracleSimulation()",
]);
/** OrderType: MarketIncrease 2, MarketDecrease 4. OrderPositionType: Normal 0 (ZFP, HertzFlow's no-fee mode, is not used). */
const ORDER = { marketIncrease: 2, marketDecrease: 4 } as const;
const END_OF_SIM = "0x" + keccak256(new TextEncoder().encode("EndOfOracleSimulation()")).slice(2, 10);

const hd = (types: string[], vals: unknown[]) => keccak256(encodeAbiParameters(types.map((type) => ({ type })), vals as never));
const hs = (s: string) => hd(["string"], [s]);
const keyM = (k: string, market: string, ...extra: [string, unknown][]) => hd(["bytes32", "address", ...extra.map((e) => e[0])], [hs(k), market, ...extra.map((e) => e[1])]);
const F30 = 10n ** 30n;
const f30 = (x: bigint) => Number(x) / 1e30;
/** contract prices are USD per smallest unit x 1e30; every HertzFlow index token and HFUSD1 has 18 decimals */
const toContractPrice = (usd: number) => parseUnits(usd.toFixed(12), 12);
const ds = () => getAddress(HZ.dataStore);

// ---------- prices ----------

type OraclePx = { symbol: string; token: string; price: number; at: number };
let pxCache: { at: number; v: Map<string, OraclePx> } | null = null;
/** Latest oracle prices by token address (lower case). */
export async function hzPrices(): Promise<Map<string, OraclePx>> {
  if (pxCache && Date.now() - pxCache.at < 5_000) return pxCache.v;
  const r = await fetch(HZ_ORACLE, { signal: AbortSignal.timeout(8_000) }).then((x) => x.json()) as { data?: { prices?: { symbol: string; bsc_token_addr: string; price: string; timestamp: number }[] } };
  const list = r?.data?.prices ?? [];
  if (!list.length) throw new Error("HertzFlow's price feed did not answer. Try again in a moment.");
  const v = new Map(list.map((p) => [p.bsc_token_addr.toLowerCase(), { symbol: p.symbol.replace(/\/USD$/, ""), token: p.bsc_token_addr, price: Number(p.price), at: p.timestamp }]));
  pxCache = { at: Date.now(), v };
  return v;
}

// ---------- markets ----------

export type HzMarket = {
  venue: "HertzFlow"; symbol: string; name: string; market: string; indexToken: string; markPrice: number | null; priceAgeSec: number | null;
  maxLeverage: number; takerFeePct: number; makerFeePct: number; minCollateralFactor: number; liqCollateralFactor: number;
  openInterestLongUsd: number | null; openInterestShortUsd: number | null; disabled: boolean; collateral: "USD1"; url: string;
  change24hPct: null; volume24hUsd: null; fundingAnnualPct: null; assetClass: string; logo: string | null; status: string;
};
const NAMES: Record<string, [string, string]> = { BTC: ["Bitcoin", "crypto"], ETH: ["Ethereum", "crypto"], BNB: ["BNB", "crypto"], SOL: ["Solana", "crypto"], XAU: ["Gold", "commodities"], XAG: ["Silver", "commodities"], SPY: ["S&P 500 ETF", "equities"], USOILSPOT: ["Oil (WTI)", "commodities"] };
const LOGOS: Record<string, string> = { BTC: "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png", ETH: "https://coin-images.coingecko.com/coins/images/279/large/ethereum.png", BNB: "https://coin-images.coingecko.com/coins/images/825/large/bnb-icon2_2x.png", SOL: "https://coin-images.coingecko.com/coins/images/4128/large/solana.png" };

let mCache: { at: number; v: HzMarket[] } | null = null;
/** Every HertzFlow market that takes USD1 (through HFUSD1) as collateral, with oracle price, max leverage and fees. */
export async function hzMarkets(): Promise<HzMarket[]> {
  if (mCache && Date.now() - mCache.at < 20_000) return mCache.v;
  const c = evmClient("bnb");
  const [raw, px] = await Promise.all([
    c.readContract({ address: getAddress(HZ.reader), abi: ABI, functionName: "getMarkets", args: [ds(), 0n, 100n] }),
    hzPrices(),
  ]);
  const usd1 = raw.filter((m) => m.longToken.toLowerCase() === HZ.hfusd1.toLowerCase() && m.shortToken.toLowerCase() === HZ.hfusd1.toLowerCase());
  const now = Math.floor(Date.now() / 1000);
  const v = await Promise.all(usd1.map(async (m) => {
    const u = (key: Hex) => c.readContract({ address: ds(), abi: ABI, functionName: "getUint", args: [key] });
    const [mcf, mcfLiq, feePos, feeNeg, disabled, oiL, oiS] = await Promise.all([
      u(keyM("MIN_COLLATERAL_FACTOR", m.marketToken)), u(keyM("MIN_COLLATERAL_FACTOR_FOR_LIQUIDATION", m.marketToken)),
      u(keyM("POSITION_FEE_FACTOR", m.marketToken, ["bool", true])), u(keyM("POSITION_FEE_FACTOR", m.marketToken, ["bool", false])),
      c.readContract({ address: ds(), abi: ABI, functionName: "getBool", args: [keyM("IS_MARKET_DISABLED", m.marketToken)] }),
      u(keyM("OPEN_INTEREST", m.marketToken, ["address", m.longToken], ["bool", true])).catch(() => null),
      u(keyM("OPEN_INTEREST", m.marketToken, ["address", m.shortToken], ["bool", false])).catch(() => null),
    ]);
    const p = px.get(m.indexToken.toLowerCase());
    const sym = p?.symbol ?? m.indexToken.slice(0, 8);
    const minCF = f30(mcf);
    return {
      venue: "HertzFlow" as const, symbol: sym, name: NAMES[sym]?.[0] ?? sym, market: m.marketToken, indexToken: m.indexToken,
      markPrice: p?.price ?? null, priceAgeSec: p ? now - p.at : null,
      maxLeverage: minCF > 0 ? Math.floor(1 / minCF) : 1, takerFeePct: f30(feeNeg) * 100, makerFeePct: f30(feePos) * 100,
      minCollateralFactor: minCF, liqCollateralFactor: f30(mcfLiq) || minCF / 2,
      openInterestLongUsd: oiL != null ? f30(oiL) : null, openInterestShortUsd: oiS != null ? f30(oiS) : null,
      disabled, collateral: "USD1" as const, url: HZ_URL, change24hPct: null, volume24hUsd: null, fundingAnnualPct: null,
      assetClass: NAMES[sym]?.[1] ?? "crypto", logo: LOGOS[sym] ?? null, status: disabled ? "disabled" : "active",
    };
  }));
  mCache = { at: Date.now(), v };
  return v;
}

const ALIAS: Record<string, string> = { GOLD: "XAU", SILVER: "XAG", BITCOIN: "BTC", ETHEREUM: "ETH", WBNB: "BNB", OIL: "USOILSPOT" };
export async function hzFindMarket(input: string): Promise<HzMarket | null> {
  const q = input.toUpperCase().replace(/-PERP$|\/USD[CT]?$|-USD$/i, "").trim();
  const s = ALIAS[q] ?? q;
  return (await hzMarkets()).find((m) => m.symbol.toUpperCase() === s) ?? null;
}

// ---------- fees ----------

/** The keeper's execution fee for one market order, in wei: the contract's own estimate x 2.5 for gas spikes. */
export async function hzExecutionFee(kind: "increase" | "decrease"): Promise<{ wei: bigint; gasPrice: bigint }> {
  const c = evmClient("bnb");
  const u = (k: string) => c.readContract({ address: ds(), abi: ABI, functionName: "getUint", args: [hs(k)] });
  const [order, base, perOracle, mult, gasPrice] = await Promise.all([
    u(kind === "increase" ? "INCREASE_ORDER_GAS_LIMIT" : "DECREASE_ORDER_GAS_LIMIT"), u("ESTIMATED_GAS_FEE_BASE_AMOUNT_V2_1"),
    u("ESTIMATED_GAS_FEE_PER_ORACLE_PRICE"), u("ESTIMATED_GAS_FEE_MULTIPLIER_FACTOR"), c.getGasPrice(),
  ]);
  const gas = base + perOracle * 3n + (order * mult) / F30;
  return { wei: (gas * gasPrice * 25n) / 10n, gasPrice };
}

// ---------- positions ----------

export type HzPosition = {
  venue: "HertzFlow"; symbol: string; market: string; side: "long" | "short"; size: number; entryPrice: number | null; markPrice: number | null;
  notionalUsd: number; unrealizedPnlUsd: number | null; pnlPct: number | null; liquidationPrice: number | null; marginUsd: number;
  leverage: number | null; fundingOwedUsd: null; hasTpSl: false; logo: string | null; sizeInUsdRaw: string; collateralRaw: string;
};

export async function hzPositions(owner: string): Promise<{ positions: HzPosition[]; pendingOrders: number }> {
  const c = evmClient("bnb");
  const [raw, orders, markets] = await Promise.all([
    c.readContract({ address: getAddress(HZ.reader), abi: ABI, functionName: "getAccountPositions", args: [ds(), getAddress(owner), 0n, 50n] }),
    c.readContract({ address: getAddress(HZ.reader), abi: ABI, functionName: "getAccountOrders", args: [ds(), getAddress(owner), 0n, 50n] }).catch(() => []),
    hzMarkets(),
  ]);
  const positions = raw.filter((p) => p.numbers.sizeInUsd > 0n).map((p) => {
    const m = markets.find((x) => x.market.toLowerCase() === p.addresses.market.toLowerCase());
    const size = Number(formatUnits(p.numbers.sizeInTokens, 18));
    const sizeUsd = f30(p.numbers.sizeInUsd);
    const margin = Number(formatUnits(p.numbers.collateralAmount, 18)); // HFUSD1 is $1
    const entry = size ? sizeUsd / size : null;
    const mark = m?.markPrice ?? null;
    const long = p.flags.isLong;
    const pnl = mark != null ? (long ? size * mark - sizeUsd : sizeUsd - size * mark) : null;
    // liquidation: when margin plus PnL falls to the market's liquidation floor (fees ignored, so a little early in practice)
    const floor = sizeUsd * (m?.liqCollateralFactor ?? 0.005);
    const liq = size ? (long ? (sizeUsd - margin + floor) / size : (sizeUsd + margin - floor) / size) : null;
    return {
      venue: "HertzFlow" as const, symbol: m?.symbol ?? p.addresses.market.slice(0, 8), market: p.addresses.market, side: long ? "long" as const : "short" as const,
      size: Number(size.toPrecision(8)), entryPrice: entry, markPrice: mark, notionalUsd: mark != null ? size * mark : sizeUsd, unrealizedPnlUsd: pnl,
      pnlPct: pnl != null && margin ? (pnl / margin) * 100 : null, liquidationPrice: liq && liq > 0 ? liq : null, marginUsd: margin,
      leverage: margin ? sizeUsd / margin : null, fundingOwedUsd: null, hasTpSl: false as const, logo: m?.logo ?? null,
      sizeInUsdRaw: p.numbers.sizeInUsd.toString(), collateralRaw: p.numbers.collateralAmount.toString(),
    };
  });
  return { positions, pendingOrders: orders.length };
}

// ---------- calls ----------

export type HzOpen = { owner: string; market: string; side: "long" | "short"; collateralAtoms: bigint; sizeUsd: number; markPrice: number; executionFeeWei: bigint; slippage?: number };

/** The ExchangeRouter multicall that opens (increases) a position, collateral paid in USD1. */
export function hzOpenCalls(o: HzOpen): { inner: Hex[]; value: bigint } {
  const slip = o.slippage ?? 0.01;
  const acceptable = toContractPrice(o.side === "long" ? o.markPrice * (1 + slip) : o.markPrice * (1 - slip));
  const owner = getAddress(o.owner);
  const inner = [
    encodeFunctionData({ abi: ABI, functionName: "sendWnt", args: [getAddress(HZ.orderVault), o.executionFeeWei] }),
    encodeFunctionData({ abi: ABI, functionName: "sendTokens", args: [getAddress(HZ.usd1), getAddress(HZ.bankUsd1), o.collateralAtoms] }),
    encodeFunctionData({ abi: ABI, functionName: "makeExternalCalls", args: [[getAddress(HZ.bankUsd1)], [encodeFunctionData({ abi: ABI, functionName: "mint", args: [getAddress(HZ.orderVault)] })], [], []] }),
    encodeFunctionData({ abi: ABI, functionName: "createOrder", args: [{
      addresses: { receiver: owner, cancellationReceiver: owner, callbackContract: zeroAddress, uiFeeReceiver: zeroAddress, market: getAddress(o.market), initialCollateralToken: getAddress(HZ.hfusd1), swapPath: [] },
      numbers: { sizeDeltaUsd: parseUnits(o.sizeUsd.toFixed(6), 30), initialCollateralDeltaAmount: 0n, triggerPrice: 0n, acceptablePrice: acceptable, executionFee: o.executionFeeWei, callbackGasLimit: 0n, minOutputAmount: 0n, validFromTime: 0n },
      orderType: ORDER.marketIncrease, decreasePositionSwapType: 0, orderPositionType: 0, isLong: o.side === "long", shouldUnwrapNativeToken: false, autoCancel: false, referralCode: zeroHash, dataList: [],
    }] }),
  ];
  return { inner, value: o.executionFeeWei };
}

export type HzClose = { owner: string; market: string; side: "long" | "short"; sizeInUsdRaw: bigint; collateralRaw: bigint; markPrice: number; executionFeeWei: bigint; slippage?: number };

/** The multicall that closes a whole position at market; USD1 comes back to the wallet. */
export function hzCloseCalls(o: HzClose): { inner: Hex[]; value: bigint } {
  const slip = o.slippage ?? 0.01;
  const acceptable = toContractPrice(o.side === "long" ? o.markPrice * (1 - slip) : o.markPrice * (1 + slip));
  const owner = getAddress(o.owner);
  const inner = [
    encodeFunctionData({ abi: ABI, functionName: "sendWnt", args: [getAddress(HZ.orderVault), o.executionFeeWei] }),
    encodeFunctionData({ abi: ABI, functionName: "createOrder", args: [{
      addresses: { receiver: owner, cancellationReceiver: owner, callbackContract: zeroAddress, uiFeeReceiver: zeroAddress, market: getAddress(o.market), initialCollateralToken: getAddress(HZ.hfusd1), swapPath: [] },
      numbers: { sizeDeltaUsd: o.sizeInUsdRaw, initialCollateralDeltaAmount: o.collateralRaw, triggerPrice: 0n, acceptablePrice: acceptable, executionFee: o.executionFeeWei, callbackGasLimit: 0n, minOutputAmount: 0n, validFromTime: 0n },
      orderType: ORDER.marketDecrease, decreasePositionSwapType: 0, orderPositionType: 0, isLong: o.side === "long", shouldUnwrapNativeToken: false, autoCancel: false, referralCode: zeroHash, dataList: [],
    }] }),
  ];
  return { inner, value: o.executionFeeWei };
}

export const hzMulticall = (inner: Hex[], value: bigint): EvmCall => ({ to: HZ.exchangeRouter, data: encodeFunctionData({ abi: ABI, functionName: "multicall", args: [inner] }), value });

/**
 * Runs the order through HertzFlow's own execution simulator (eth_call): the router creates the order, executes it
 * at the given oracle prices and reverts with EndOfOracleSimulation when everything went through. Any other revert is
 * the reason the keeper would refuse it. stateOverride lets a test give an empty address money.
 */
export async function hzSimulate(owner: string, market: { indexToken: string; markPrice: number }, call: { inner: Hex[]; value: bigint }, stateOverride?: unknown): Promise<{ ok: boolean; detail: string }> {
  const c = evmClient("bnb");
  const block = await c.getBlock();
  const ts = block.timestamp + 10n;
  const p = (usd: number) => { const x = toContractPrice(usd); return { min: x, max: x }; };
  const sim = encodeFunctionData({ abi: ABI, functionName: "simulateExecuteLatestOrder", args: [{
    primaryTokens: [getAddress(market.indexToken), getAddress(HZ.hfusd1)], primaryPrices: [p(market.markPrice), p(1)], minTimestamp: ts, maxTimestamp: ts,
  }] });
  try {
    await c.call({ account: getAddress(owner), to: getAddress(HZ.exchangeRouter), data: encodeFunctionData({ abi: ABI, functionName: "multicall", args: [[...call.inner, sim]] }), value: call.value, ...(stateOverride ? { stateOverride: stateOverride as never } : {}) });
    return { ok: false, detail: "the simulation did not reach its end marker" };
  } catch (e) {
    const data = findRevertData(e);
    if (data?.toLowerCase().startsWith(END_OF_SIM)) return { ok: true, detail: "HertzFlow's simulator filled the order" };
    return { ok: false, detail: data ? `reverted with ${data.slice(0, 10)}` : ((e as Error).message.split("\n")[0] ?? "reverted") };
  }
}

function findRevertData(e: unknown, depth = 0): string | null {
  if (!e || typeof e !== "object" || depth > 8) return null;
  const r = e as Record<string, unknown>;
  for (const k of ["data", "raw"]) if (typeof r[k] === "string" && /^0x[0-9a-f]{8}/i.test(r[k] as string)) return r[k] as string;
  if (r.data && typeof r.data === "object") { const d = findRevertData(r.data, depth + 1); if (d) return d; }
  return findRevertData(r.cause, depth + 1);
}

/** USD1 approval for HertzFlow's router, when the current one is short. */
export async function hzApproveCall(owner: string, atoms: bigint): Promise<EvmCall | null> {
  const a = await evmClient("bnb").readContract({ address: getAddress(HZ.usd1), abi: ABI, functionName: "allowance", args: [getAddress(owner), getAddress(HZ.router)] });
  return a >= atoms ? null : { to: HZ.usd1, data: encodeFunctionData({ abi: ABI, functionName: "approve", args: [getAddress(HZ.router), atoms] }) };
}

export const hzBalance = (owner: string, token: string) => evmClient("bnb").readContract({ address: getAddress(token), abi: ABI, functionName: "balanceOf", args: [getAddress(owner)] });

/** Wait for the keeper: true when the position is there and no order of ours is pending for that market. */
export async function hzWaitFill(owner: string, market: string, wantOpen: boolean, timeoutMs = 60_000): Promise<boolean> {
  const c = evmClient("bnb");
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await new Promise((r) => setTimeout(r, 3_000));
    const orders = await c.readContract({ address: getAddress(HZ.reader), abi: ABI, functionName: "getAccountOrders", args: [ds(), getAddress(owner), 0n, 50n] }).catch(() => null);
    if (!orders || orders.some((o) => o.order.addresses.market.toLowerCase() === market.toLowerCase())) continue;
    const { positions } = await hzPositions(owner);
    return positions.some((p) => p.market.toLowerCase() === market.toLowerCase()) === wantOpen;
  }
  return false;
}

