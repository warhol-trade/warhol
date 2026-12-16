# Warhol Router (BNB Chain)

One contract that Warhol user moves on BNB Chain go through, so the chain records Warhol's users, transactions and
volume. It is a pass-through: it can only move the caller's own funds, to a fixed set of venues, and it keeps nothing.

- `src/WarholRouter.sol` behind one ERC-1967 proxy (UUPS, OpenZeppelin Contracts Upgradeable 5.1.0, vendored in
  `lib/`, see `lib/OPENZEPPELIN-VERSION.txt`). The proxy address is the router's address forever; upgrades change only
  the implementation behind it.
- `initialize(owner, feeRecipient, maxFeeBps, vaults)`, once, in the proxy's own deploy transaction. The
  implementation's constructor disables initializers, so the implementation itself can never be initialized.
- Owner (Ownable2Step: a new owner must accept, so it can move to a Safe). The owner can, at once:
  `setVault` (ERC-4626 allowlist), `setBlocked` (refuse one vToken, Aave asset, 42 market, coin or vault),
  `setCap` (per-move cap per token, 0 = none), `setFeeRecipient` (never zero), `setMaxFee` (never above the code
  constant `FEE_BPS_CEILING` = 100, i.e. 1%), `setDefaultFee` (at most the max; Warhol's server reads it),
  `rescue` / `rescueNative` / `rescueERC6909` (only what sits in the router itself, never inside a move), and
  `upgradeToAndCall`. Every change emits an event (`VaultSet`, `TargetBlocked`, `CapSet`, `FeeRecipientSet`,
  `MaxFeeSet`, `DefaultFeeSet`, `Rescued`, `Upgraded`, `OwnershipTransferStarted`, `OwnershipTransferred`).
- The owner cannot pause (there is no pause) and cannot pull from users: every pull is from `msg.sender`, for that
  call's amount, and every action checks the router's balances are back to where they started.
- Fees: each call takes a `feeBps` (at most the current `maxFeeBps`). The fee goes straight to `feeRecipient` in the
  same call. Buys, swaps, deposits, supplies and sends pay it from the input. Sells, redeems, withdrawals and claims
  pay it from the output. With `feeBps` 0 nothing is transferred.
- Every action emits `Routed(user, action, venue, tokenIn, amountIn, tokenOut, amountOut, fee)`.

## Actions

| id | function | venue | the user receives |
|---|---|---|---|
| 0 | `swapV2` | PancakeSwap V2 router `0x10ED…024E` | output straight from Pancake (`to` = caller) |
| 1 | `swapV3` | PancakeSwap V3 SmartRouter `0x13f4…8Dd4` | output straight from Pancake. BNB out: WBNB comes to the router, which unwraps it and passes it on |
| 2 | `fourBuy` | Four.meme TokenManager2 `0x5c95…762b` | coin straight from Four.meme (`buyTokenAMAP(token, to, …)`). Unspent funds are refunded |
| 3 | `fourSell` | Four.meme TokenManager2 | the coin is pulled from the caller and sold. The router passes the proceeds on |
| 4/5 | `flapBuy` / `flapSell` | Flap Portal `0xe2cE…9De0` | the Portal pays `msg.sender` (the router), which passes everything on |
| 6/7 | `ftBuy` / `ftSell` | 42 FTRouterProxy `0x8888…CD42` | buy: outcome tokens to the caller (`receiver`). Sell: the router passes the USDT on |
| 8 | `ftClaim` | the 42 market (checked by the 42 router) | the router passes the payout on |
| 9/10 | `vaultDeposit` / `vaultRedeem` | allowlisted ERC-4626 vaults | deposit: shares to the caller (`receiver`). Redeem: the router passes the assets on (as BNB for the Lista BNB vault if asked) |
| 11/12 | `venusSupply` / `venusRedeem` | vTokens listed by the Venus comptroller `0xfD36…8384` | supply: vTokens to the caller (`mintBehalf`). Redeem: the router passes the underlying on |
| 13/14 | `aaveSupply` / `aaveWithdraw` | Aave v3 pool `0x6807…e0cB`, asset must have an aToken | supply: aTokens to the caller (`onBehalfOf`). Withdraw: the router passes the asset on |
| 15 | `send` | none | the token goes from the caller straight to the recipient |
| 16 | `asterDeposit` (version 2) | Aster deposit vault `0x1284…7974` (`depositFor`) | USDT credited to the caller's own Aster futures account (`forAddress` = caller, broker 0). Withdrawals are paid by Aster, not routed |

## Not routed, and why

- **Myriad** (`0x39E6…F340`): shares live inside the Myriad contract under `msg.sender`, and there is no
  buy-for-someone and no share transfer (checked against the live implementation's selectors). Routed shares would
  belong to the router, which breaks the rule that outputs go to the user.
- **predict.fun, Probable**: these are signed orders that settle in the venue's exchange. There is no on-chain move
  for the router to carry.
- **HertzFlow**: the position account is `msg.sender`.
- **StakeHub native staking**: the delegator is `msg.sender`.
- **Token launches** (Four.meme `createToken`, Flap `newTokenV7`): the creator is `msg.sender`.
- **Relay bridges and cross-chain swaps**: refunds go to the sender, and the call data comes from Relay's API (that
  would be a generic call).
- **sUSDu withdrawals** (Unitas): `cooldownShares` and `unstake` are keyed to the holder. Deposits through the router
  work.

## Tests

```sh
forge test                                              # unit + fuzz + invariant (fork tests skip)
eval "$(sh script/fork-env.sh)" && forge test           # adds the BNB mainnet fork tests (live picks)
forge test --match-contract GasTest -vv                 # gas overhead vs calling each venue directly
```

## Deploy (owner only, never from an agent)

Defaults: owner and fee recipient `0x39bd1f8b27e0efc69061c0fbce8a90b1a6cdb234`, max fee 100 (1%), default fee 0, no
caps, the 13 vaults in `script/Deploy.s.sol`. Two transactions: the implementation, then the proxy (initialized in
its constructor, so nobody can front-run `initialize`). About 7.8M gas in all.

```sh
forge script script/Deploy.s.sol --fork-url https://bsc-dataseed.bnbchain.org        # dry run: prints everything
forge script script/Deploy.s.sol --rpc-url https://bsc-dataseed.bnbchain.org --broadcast --ledger   # or --account
```

The script prints the implementation address, the proxy address and the proxy's constructor args. Set
`WARHOL_ROUTER_BNB=<proxy address>` on the Warhol server AND on the signer service.

## Verify both on BscScan

```sh
# 1. the implementation (no constructor args)
forge verify-contract <implementation> src/WarholRouter.sol:WarholRouter --chain bsc \
  --compiler-version 0.8.28 --num-of-optimizations 200 --via-ir --evm-version cancun --etherscan-api-key <BscScan key>
# 2. the proxy (OpenZeppelin ERC1967Proxy 5.1.0, same compiler settings)
forge verify-contract <proxy> lib/openzeppelin-contracts/contracts/proxy/ERC1967/ERC1967Proxy.sol:ERC1967Proxy --chain bsc \
  --compiler-version 0.8.28 --num-of-optimizations 200 --via-ir --evm-version cancun \
  --constructor-args <hex printed by the script> --etherscan-api-key <BscScan key>
```

3. Mark it as a proxy: on BscScan open the proxy address, Contract tab, More Options, "Is this a proxy?", Verify, then
   Save. BscScan then shows "Read/Write as Proxy" with the implementation's functions. Do it again after each upgrade
   if BscScan does not pick up the new implementation by itself.
4. DappBay: list the proxy address (never the implementation).

## Upgrade (owner only)

1. Write the new implementation as a contract that inherits the current layout: only ADD storage variables after the
   existing ones and shrink `__gap` by the same number of slots; never reorder, retype or remove a variable. Bump
   `version()`.
2. Test it like `test/Admin.t.sol` (`test_upgrade_preserves_storage_and_routes`) and the fork test
   `test_fork_upgrade_keeps_state_and_routes`: deploy it, upgrade a test proxy, check state and run routes.
3. Deploy the new implementation (`forge create`, no constructor args), verify it, then from the owner call
   `upgradeToAndCall(<new implementation>, 0x)` on the proxy (or with calldata for a one-time migration step). The
   call refuses a contract that is not UUPS (it would brick the proxy). `Upgraded(<new implementation>)` is emitted.
4. Re-verify on BscScan and re-check "Is this a proxy?" if needed.

## Move ownership to a Safe

1. Create the Safe on BNB Chain (for example 2-of-3).
2. From the current owner: `transferOwnership(<safe>)`. Nothing changes yet; `pendingOwner()` shows the Safe.
3. From the Safe (a Safe transaction): `acceptOwnership()`. From then on only the Safe can use the owner functions.
   Until it accepts, the old owner stays in charge and can call `transferOwnership` again to change its mind.
