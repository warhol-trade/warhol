// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {WarholRouter} from "../src/WarholRouter.sol";
import {RouterDeploy} from "./RouterDeploy.sol";

/// Deploys the Warhol Router: the implementation, then the ERC-1967 proxy that users call (its address is the one
/// Warhol, DappBay and BscScan use forever), initialized in the same transaction so nobody can initialize it first.
///
/// Dry run, prints the settings and touches nothing:
///   forge script script/Deploy.s.sol --fork-url https://bsc-dataseed.bnbchain.org
/// Real deploy (owner only, from the owner's own wallet; never run by agents):
///   forge script script/Deploy.s.sol --rpc-url https://bsc-dataseed.bnbchain.org --broadcast --ledger   (or --account <keystore>)
///
/// Env (all optional, defaults are the owner's 15 Dec 2026 decisions):
///   ROUTER_OWNER   default 0x39bd1f8b27e0efc69061c0fbce8a90b1a6cdb234 (admin wallet; Ownable2Step, can move to a Safe)
///   FEE_RECIPIENT  default 0x39bd1f8b27e0efc69061c0fbce8a90b1a6cdb234
///   MAX_FEE_BPS    default 100 (1%); the contract refuses more than 100 (code constant FEE_BPS_CEILING)
///   VAULTS         comma-separated ERC-4626 vaults to allowlist at start; default the 13 Warhol uses today
/// Caps start empty (no cap); the owner sets them later with setCap.
contract Deploy is Script {
    function defaultVaults() internal pure returns (address[] memory v) {
        v = new address[](13);
        // Lista (packages/core/src/lista-lend.ts): BNB, USDT (Gauntlet), USDT (Saturn), USDC, USD1, U
        v[0] = 0x57134a64B7cD9F9eb72F8255A671F5Bf2fe3E2d0;
        v[1] = 0x6d6783C146F2B0B2774C1725297f1845dc502525;
        v[2] = 0x87e01662FeBb5145Ff648c1Fa7B73D81519d9C66;
        v[3] = 0x8a06Ac91265dBEBE6D4606f45b10993E9a571869;
        v[4] = 0xfa27f172e0b6ebcEF9c51ABf817E2cb142FbE627;
        v[5] = 0x9A17Fd5Cb8EFc25d11567e713aE795A89775a759;
        // Venus Liquidity Hub (vaults.ts): USDT, U, USDC
        v[6] = 0x18AfDACF30F8671021dec4b78297E39d2FE87226;
        v[7] = 0x0e5AA174d4F31b757a237eb1999DE151596788B0;
        v[8] = 0x9D2D9592cF8DFbf59107fAab703d08494BE14617;
        // Unitas sUSDu (deposit only through the router: its withdrawals need a cooldown keyed to the holder)
        v[9] = 0x385C279445581a186a4182a5503094eBb652EC71;
        // Venus Flux (vaults.ts): USDT, USDC, U
        v[10] = 0xA5b8FCa32E5252B0B58EAbf1A8c79d958F8EE6A2;
        v[11] = 0xfE60462E93cee34319F48Cfc6AcFbc13c2882Df9;
        v[12] = 0x007df53Cda786450Cf8145a73B2748B241a0069c;
    }

    function config() public view returns (address owner, address fee, uint256 maxFee, address[] memory vaults) {
        address admin = 0x39bd1f8B27E0EfC69061c0FBCe8a90b1A6cdb234;
        owner = vm.envOr("ROUTER_OWNER", admin);
        fee = vm.envOr("FEE_RECIPIENT", admin);
        maxFee = vm.envOr("MAX_FEE_BPS", uint256(100));
        vaults = vm.envOr("VAULTS", ",", defaultVaults());
    }

    function run() external returns (WarholRouter router, address implementation) {
        (address owner, address fee, uint256 maxFee, address[] memory vaults) = config();
        console2.log("owner", owner);
        console2.log("feeRecipient", fee);
        console2.log("maxFeeBps", maxFee);
        for (uint256 i; i < vaults.length; ++i) console2.log("vault", vaults[i]);
        vm.startBroadcast();
        (router, implementation) = RouterDeploy.deploy(owner, fee, maxFee, vaults);
        vm.stopBroadcast();
        bytes memory init = abi.encodeWithSelector(WarholRouter.initialize.selector, owner, fee, maxFee, vaults);
        console2.log("implementation (verify with no constructor args)", implementation);
        console2.log("proxy = the Warhol Router address (WARHOL_ROUTER_BNB)", address(router));
        console2.log("proxy constructor args (for BscScan verification of ERC1967Proxy):");
        console2.logBytes(abi.encode(implementation, init));
        require(router.owner() == owner && router.feeRecipient() == fee && router.maxFeeBps() == maxFee, "init check");
    }
}
