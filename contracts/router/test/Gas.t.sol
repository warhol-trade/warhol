// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {RouterBase, IERC20T, IOT, IV3Factory, IFourHelper} from "./Fork.t.sol";
import {IPancakeV2Router, IPancakeSmartRouter, IFourTokenManager2, IFlapPortal, IFTRouter, IERC4626Min, IVToken, IAavePool} from "../src/Interfaces.sol";

/// Gas of each action through the router vs the same call made straight to the venue, from the same fork state
/// (each side measured from a fresh snapshot, so both start cold). Run: forge test --match-contract GasTest -vv
contract GasTest is RouterBase {
    bool live;

    function setUp() public {
        string memory rpc = vm.envOr("BSC_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        live = true;
        deployRouter(100);
        vm.deal(user, 100 ether);
        deal(USDT, user, 1_000e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), type(uint256).max);
        IERC20T(USDT).approve(r.PANCAKE_V2_ROUTER(), type(uint256).max);
        IERC20T(USDT).approve(r.PANCAKE_V3_SMART_ROUTER(), type(uint256).max);
        IERC20T(USDT).approve(r.FT_ROUTER(), type(uint256).max);
        IERC20T(USDT).approve(SATURN_USDT, type(uint256).max);
        IERC20T(USDT).approve(VUSDT, type(uint256).max);
        IERC20T(USDT).approve(r.AAVE_POOL(), type(uint256).max);
        vm.stopPrank();
    }

    function _report(string memory name, uint256 direct, uint256 routed) internal pure {
        console2.log(string.concat(name, "  direct / router / overhead:"), direct, routed, routed - direct);
    }

    function _g(address to, uint256 value, bytes memory data) internal returns (uint256 used) {
        uint256 s = vm.snapshotState();
        vm.prank(user);
        uint256 g = gasleft();
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        used = g - gasleft();
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
        vm.revertToState(s);
    }

    function test_gas_overhead() public {
        if (!live) { vm.skip(true); return; }
        address[] memory pB = a2(WBNB, USDT);
        address[] memory pU = a2(USDT, WBNB);
        uint256 d = dl();
        _report("v2 BNB->USDT", _g(r.PANCAKE_V2_ROUTER(), 1 ether, abi.encodeCall(IPancakeV2Router.swapExactETHForTokensSupportingFeeOnTransferTokens, (1, pB, user, d))),
            _g(address(r), 1 ether, abi.encodeCall(r.swapV2, (address(0), USDT, 1 ether, 1, pB, 0, d))));
        _report("v2 USDT->BNB", _g(r.PANCAKE_V2_ROUTER(), 0, abi.encodeCall(IPancakeV2Router.swapExactTokensForETHSupportingFeeOnTransferTokens, (100e18, 1, pU, user, d))),
            _g(address(r), 0, abi.encodeCall(r.swapV2, (USDT, address(0), 100e18, 1, pU, 0, d))));
        _report("v2 USDT->BNB fee 1%", _g(r.PANCAKE_V2_ROUTER(), 0, abi.encodeCall(IPancakeV2Router.swapExactTokensForETHSupportingFeeOnTransferTokens, (100e18, 1, pU, user, d))),
            _g(address(r), 0, abi.encodeCall(r.swapV2, (USDT, address(0), 100e18, 1, pU, 100, d))));
        uint24 f = 100;
        if (IV3Factory(0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865).getPool(USDT, WBNB, f) == address(0)) f = 500;
        bytes memory path = abi.encodePacked(USDT, f, WBNB);
        _report("v3 USDT->WBNB/BNB", _g(r.PANCAKE_V3_SMART_ROUTER(), 0, abi.encodeCall(IPancakeSmartRouter.exactInput, (IPancakeSmartRouter.ExactInputParams(path, user, 100e18, 1)))),
            _g(address(r), 0, abi.encodeCall(r.swapV3, (USDT, address(0), 100e18, 1, path, 0, d))));
        _report("vault deposit (Saturn USDT)", _g(SATURN_USDT, 0, abi.encodeCall(IERC4626Min.deposit, (100e18, user))),
            _g(address(r), 0, abi.encodeCall(r.vaultDeposit, (SATURN_USDT, 100e18, 1, 0, d))));
        _report("venus supply USDT", _g(VUSDT, 0, abi.encodeWithSignature("mint(uint256)", 100e18)),
            _g(address(r), 0, abi.encodeCall(r.venusSupply, (VUSDT, 100e18, 1, 0, d))));
        _report("aave supply USDT", _g(r.AAVE_POOL(), 0, abi.encodeCall(IAavePool.supply, (USDT, 100e18, user, 0))),
            _g(address(r), 0, abi.encodeCall(r.aaveSupply, (USDT, 100e18, 1, 0, d))));
        _report("send USDT", _g(USDT, 0, abi.encodeCall(IERC20T.transfer, (address(0xBEEF), 100e18))),
            _g(address(r), 0, abi.encodeCall(r.send, (USDT, address(0xBEEF), 100e18, 0, d))));
        _report("send USDT fee 1%", _g(USDT, 0, abi.encodeCall(IERC20T.transfer, (address(0xBEEF), 100e18))),
            _g(address(r), 0, abi.encodeCall(r.send, (USDT, address(0xBEEF), 100e18, 100, d))));

        address four = vm.envOr("FOUR_TOKEN", address(0));
        if (four != address(0)) {
            (,,,,, uint256 mv,, uint256 funds) = IFourHelper(0xF251F83e40a78868FcfA3FA4599Dad6494E46034).tryBuy(four, 0, 0.1 ether);
            _report("four.meme buy", _g(r.FOUR_TOKEN_MANAGER2(), mv, abi.encodeCall(IFourTokenManager2.buyTokenAMAP, (four, user, funds, 1))),
                _g(address(r), mv, abi.encodeCall(r.fourBuy, (four, mv, funds, 1, 0, d))));
        }
        address flap = vm.envOr("FLAP_TOKEN", address(0));
        if (flap != address(0)) {
            _report("flap buy", _g(r.FLAP_PORTAL(), 0.05 ether, abi.encodeCall(IFlapPortal.swapExactInput, (IFlapPortal.ExactInputParams(address(0), flap, 0.05 ether, 1, "")))),
                _g(address(r), 0.05 ether, abi.encodeCall(r.flapBuy, (flap, address(0), 0.05 ether, 1, 0, d))));
        }
        address m = vm.envOr("FT_MARKET", address(0));
        if (m != address(0)) {
            uint256 id = vm.envOr("FT_TOKEN_ID", uint256(1));
            bytes memory guess = abi.encode(uint256(0), uint256(50), uint256(1e15));
            _report("42 buy", _g(r.FT_ROUTER(), 0, abi.encodeCall(IFTRouter.swap, (m, user, id, IFTRouter.SwapParams(true, 20e18, true, 1), "", guess, address(0), 0))),
                _g(address(r), 0, abi.encodeCall(r.ftBuy, (m, id, 20e18, 1, 0, 50, 1e15, 0, d))));
        }
    }
}
