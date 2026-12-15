/**
 * The true Four.meme curve quote, by simulation. Four.meme's quote helper (tryBuy / trySell) leaves out the transfer
 * tax that some Four.meme coins charge (about 9% on one coin checked on 15 Dec 2026), so cards over-promised and the
 * trade then failed its minimum. Here the real buy or sell runs inside an eth_call: the user's own address gets the
 * probe's code for that call only (a state override; nothing is sent, nothing is signed) and reports what actually
 * arrived. Normal coins get the same number as the helper; when the simulation cannot run (an RPC without state
 * overrides, or not enough of an ERC-20 to simulate with) the caller falls back to the helper.
 *
 * Source: contracts/router/src/offchain/FourQuoteProbe.sol (never deployed). Refresh the bytecode after editing it:
 *   cd contracts/router && forge build && jq -r .deployedBytecode.object out/FourQuoteProbe.sol/FourQuoteProbe.json
 */
import { getAddress, parseAbi, zeroAddress } from "viem";
import { evmClient } from "./evm";

export const FOUR_PROBE_CODE = "0x608080604052600436101561001c575b50361561001a575f80fd5b005b5f905f3560e01c908163a9d424e21461028c575063cae270b60361000f573461028957606036600319011261028957610053610483565b9061005c610499565b6001600160a01b03168015604435811561021b5747945b60405163095ea7b360e01b8152735c952063c7fc8610ffdb798152d69f0b9550762b6004820152602481018390526001600160a01b0391909116919060208160448189875af18015610210576101e3575b50735c952063c7fc8610ffdb798152d69f0b9550762b3b156101df576040519163f464e7db60e01b835260048301526024820152838160448183735c952063c7fc8610ffdb798152d69f0b9550762b5af180156101d4579084916101bb575b505015610140575050610138602091476104fd565b604051908152f35b6020602491604051928380926370a0823160e01b82523060048301525afa9182156101af5791610178575b50602091610138916104fd565b90506020813d6020116101a7575b81610193602093836104af565b810103126101a35751602061016b565b5f80fd5b3d9150610186565b604051903d90823e3d90fd5b816101c5916104af565b6101d057825f610123565b8280fd5b6040513d86823e3d90fd5b8480fd5b6102049060203d602011610209575b6101fc81836104af565b8101906104e5565b6100c4565b503d6101f2565b6040513d88823e3d90fd5b6040516370a0823160e01b8152306004820152602081602481875afa90811561027e57859161024c575b5094610073565b90506020813d602011610276575b81610267602093836104af565b810103126101a357515f610245565b3d915061025a565b6040513d87823e3d90fd5b80fd5b82346101a35760803660031901126101a3576102a6610483565b6102ae610499565b6370a0823160e01b84523060048501526001600160a01b039091169060443590602085602481865afa9485156103e1575f9561044f575b506001600160a01b0316806103ec575b50735c952063c7fc8610ffdb798152d69f0b9550762b3b156101a35760405190637f79f6df60e01b825282600483015230602483015260448201525f60648201525f81608481606435735c952063c7fc8610ffdb798152d69f0b9550762b5af180156103e1576103cb575b506020602491604051928380926370a0823160e01b82523060048301525afa9182156101af5791610398575b602061013884846104fd565b90506020813d6020116103c3575b816103b3602093836104af565b810103126101a35751602061038c565b3d91506103a6565b6103d89192505f906104af565b5f906020610360565b6040513d5f823e3d90fd5b60205f9160446040518094819363095ea7b360e01b8352735c952063c7fc8610ffdb798152d69f0b9550762b60048401528760248401525af180156103e157156102f5576104489060203d602011610209576101fc81836104af565b50846102f5565b9094506020813d60201161047b575b8161046b602093836104af565b810103126101a3575193856102e5565b3d915061045e565b600435906001600160a01b03821682036101a357565b602435906001600160a01b03821682036101a357565b90601f8019910116810190811067ffffffffffffffff8211176104d157604052565b634e487b7160e01b5f52604160045260245ffd5b908160209103126101a3575180151581036101a35790565b9190820391821161050a57565b634e487b7160e01b5f52601160045260245ffdfea2646970667358221220d8017cb344109067e1b5aa46abc2fba62530a9a98cee2e45a4748be0f8745f0664736f6c634300081c0033" as const;

const PROBE = parseAbi([
  "function buy(address token, address quote, uint256 funds, uint256 value) returns (uint256)",
  "function sell(address token, address quote, uint256 amount) returns (uint256)",
]);

/** Coins `user` would really get for a buy putting `funds` into the curve and paying `value` (BNB) or `funds` (ERC-20). */
export async function fourSimBuy(token: string, quote: string, funds: bigint, value: bigint, user: string): Promise<bigint> {
  const who = getAddress(user), c = evmClient("bnb");
  const bnb = quote === zeroAddress;
  const have = bnb ? await c.getBalance({ address: who }) : 0n;
  const r = await c.simulateContract({
    address: who, abi: PROBE, functionName: "buy", args: [getAddress(token), getAddress(quote), funds, bnb ? value : 0n],
    // BNB-quoted: make sure the simulation can pay even before the wallet is funded (the card then asks for it)
    stateOverride: [{ address: who, code: FOUR_PROBE_CODE, ...(bnb && have < value ? { balance: value } : {}) }],
  });
  return r.result;
}

/** What `user` would really receive (BNB or the quote ERC-20) for selling `amount` of the coin. */
export async function fourSimSell(token: string, quote: string, amount: bigint, user: string): Promise<bigint> {
  const who = getAddress(user);
  const r = await evmClient("bnb").simulateContract({
    address: who, abi: PROBE, functionName: "sell", args: [getAddress(token), getAddress(quote), amount],
    stateOverride: [{ address: who, code: FOUR_PROBE_CODE }],
  });
  return r.result;
}
