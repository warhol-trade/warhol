// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {WarholRouter} from "../src/WarholRouter.sol";

/// Deploys the implementation and the ERC-1967 proxy that users call, initialized in the same transaction (so nobody
/// can initialize it first). Shared by script/Deploy.s.sol and the tests.
library RouterDeploy {
    function deploy(address owner, address feeRecipient, uint256 maxFeeBps, address[] memory vaults)
        internal returns (WarholRouter router, address implementation)
    {
        implementation = address(new WarholRouter());
        bytes memory init = abi.encodeWithSelector(WarholRouter.initialize.selector, owner, feeRecipient, maxFeeBps, vaults);
        router = WarholRouter(payable(address(new ERC1967Proxy(implementation, init))));
    }
}
