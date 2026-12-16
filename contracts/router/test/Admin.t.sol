// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import {IERC1967} from "@openzeppelin/contracts/interfaces/IERC1967.sol";
import {WarholRouter} from "../src/WarholRouter.sol";
import {RouterDeploy} from "../script/RouterDeploy.sol";
import {MockERC20, ReentrantToken, MockV2Router} from "./Mocks.sol";

/// A later implementation: one new storage variable and one new function, as a real upgrade would add an action.
contract WarholRouterV2Mock is WarholRouter {
    uint256 public extra;
    function version() external pure override returns (uint256) { return 3; }
    function setExtra(uint256 x) external onlyOwner { extra = x; }
}

/// Not UUPS: upgrading to it must be refused (it would brick the proxy).
contract NotUUPS { function hello() external pure returns (uint256) { return 1; } }

/// The owner's powers and their limits: upgrade, allowlists, caps, fee settings, rescue; no pause; never users' funds.
contract AdminTest is Test {
    WarholRouter r;
    address impl;
    MockERC20 a;
    MockERC20 b;
    address OWNER = makeAddr("owner");
    address FEE = makeAddr("warhol-fee");
    address user = makeAddr("user");
    address victim = makeAddr("victim");
    address attacker = makeAddr("attacker");
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    uint256 constant MAX = type(uint256).max;

    function setUp() public {
        a = new MockERC20();
        b = new MockERC20();
        address[] memory vs = new address[](1);
        vs[0] = address(b); // any contract with code stands in for a vault here
        (r, impl) = RouterDeploy.deploy(OWNER, FEE, 100, vs);
        vm.etch(r.PANCAKE_V2_ROUTER(), address(new MockV2Router()).code);
        vm.etch(WBNB, address(new MockERC20()).code);
        vm.deal(r.PANCAKE_V2_ROUTER(), 1_000_000 ether);
        a.mint(user, 1_000_000e18);
        a.mint(victim, 1_000_000e18);
        vm.prank(user);
        a.approve(address(r), MAX);
        vm.prank(victim);
        a.approve(address(r), MAX);
    }

    function p2(address x, address y) internal pure returns (address[] memory p) { p = new address[](2); (p[0], p[1]) = (x, y); }
    function dl() internal view returns (uint256) { return block.timestamp + 60; }
    function swapAB(address who, uint256 amt, uint16 fee) internal returns (uint256) {
        vm.prank(who);
        return r.swapV2(address(a), address(b), amt, 1, p2(address(a), address(b)), fee, dl());
    }

    // ------------------------------------------------------------ set-up
    function test_initialized_state() public view {
        assertEq(r.owner(), OWNER);
        assertEq(r.feeRecipient(), FEE);
        assertEq(r.FEE_RECIPIENT(), FEE);
        assertEq(r.maxFeeBps(), 100);
        assertEq(r.MAX_FEE_BPS(), 100);
        assertEq(r.defaultFeeBps(), 0);
        assertEq(r.FEE_BPS_CEILING(), 100);
        assertTrue(r.isVault(address(b)));
        assertEq(r.vaults().length, 1);
        assertEq(r.version(), 2);
        assertEq(address(uint160(uint256(vm.load(address(r), ERC1967Utils.IMPLEMENTATION_SLOT)))), impl);
    }

    function test_initialize_only_once_and_never_on_implementation() public {
        address[] memory none = new address[](0);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        r.initialize(attacker, attacker, 100, none);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        WarholRouter(payable(impl)).initialize(attacker, attacker, 100, none);
        assertEq(WarholRouter(payable(impl)).owner(), address(0));
    }

    // ------------------------------------------------------------ only the owner
    function test_non_owner_cannot_admin_upgrade_or_rescue() public {
        address v2 = address(new WarholRouterV2Mock());
        bytes[11] memory calls = [
            abi.encodeCall(WarholRouter.setVault, (address(a), true)),
            abi.encodeCall(WarholRouter.setBlocked, (address(a), true)),
            abi.encodeCall(WarholRouter.setCap, (address(a), 1)),
            abi.encodeCall(WarholRouter.setFeeRecipient, (attacker)),
            abi.encodeCall(WarholRouter.setMaxFee, (1)),
            abi.encodeCall(WarholRouter.setDefaultFee, (1)),
            abi.encodeCall(WarholRouter.rescue, (address(a), attacker, 1)),
            abi.encodeCall(WarholRouter.rescueNative, (attacker, 1)),
            abi.encodeCall(WarholRouter.rescueERC6909, (address(a), 1, attacker, 1)),
            abi.encodeCall(UUPSUpgradeable.upgradeToAndCall, (v2, "")),
            abi.encodeCall(OwnableUpgradeable.transferOwnership, (attacker))
        ];
        address[3] memory who = [attacker, user, FEE];
        for (uint256 k; k < who.length; ++k) {
            for (uint256 i; i < calls.length; ++i) {
                vm.prank(who[k]);
                (bool ok, bytes memory ret) = address(r).call(calls[i]);
                assertFalse(ok);
                assertEq(bytes4(ret), OwnableUpgradeable.OwnableUnauthorizedAccount.selector);
            }
        }
        assertEq(r.feeRecipient(), FEE);
        assertEq(r.owner(), OWNER);
    }

    function test_implementation_cannot_be_upgraded_directly() public {
        address v2 = address(new WarholRouterV2Mock());
        vm.prank(OWNER);
        vm.expectRevert(UUPSUpgradeable.UUPSUnauthorizedCallContext.selector);
        WarholRouter(payable(impl)).upgradeToAndCall(v2, "");
    }

    function test_upgrade_to_non_uups_is_refused() public {
        address bad = address(new NotUUPS());
        vm.prank(OWNER);
        vm.expectRevert(abi.encodeWithSelector(ERC1967Utils.ERC1967InvalidImplementation.selector, bad));
        r.upgradeToAndCall(bad, "");
    }

    // ------------------------------------------------------------ upgrade keeps state, routes still work
    function test_upgrade_preserves_storage_and_routes() public {
        address fee2 = makeAddr("fee2");
        vm.startPrank(OWNER);
        r.setFeeRecipient(fee2);
        r.setMaxFee(60);
        r.setDefaultFee(25);
        r.setCap(address(a), 5_000e18);
        r.setBlocked(address(0xB10C), true);
        r.setVault(address(a), true);
        vm.stopPrank();
        swapAB(user, 100e18, 25);

        address v2 = address(new WarholRouterV2Mock());
        vm.expectEmit(true, false, false, false, address(r));
        emit IERC1967.Upgraded(v2);
        vm.prank(OWNER);
        r.upgradeToAndCall(v2, abi.encodeCall(WarholRouterV2Mock.setExtra, (7)));

        WarholRouterV2Mock r2 = WarholRouterV2Mock(payable(address(r)));
        assertEq(r2.version(), 3);
        assertEq(r2.extra(), 7);
        assertEq(r2.owner(), OWNER);
        assertEq(r2.feeRecipient(), fee2);
        assertEq(r2.maxFeeBps(), 60);
        assertEq(r2.defaultFeeBps(), 25);
        assertEq(r2.capOf(address(a)), 5_000e18);
        assertTrue(r2.isBlocked(address(0xB10C)));
        assertTrue(r2.isVault(address(a)) && r2.isVault(address(b)));
        assertEq(r2.vaults().length, 2);

        uint256 f0 = a.balanceOf(fee2);
        uint256 got = swapAB(user, 1000e18, 50);
        assertEq(a.balanceOf(fee2) - f0, 5e18);
        assertEq(got, 2 * 995e18);
        vm.prank(user);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r2.swapV2(address(a), address(b), 1e18, 1, p2(address(a), address(b)), 61, dl());
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(WarholRouter.CapExceeded.selector, address(a)));
        r2.swapV2(address(a), address(b), 5_000e18 + 1, 1, p2(address(a), address(b)), 0, dl());
        assertEq(a.balanceOf(address(r)), 0);
        // the lock survived the upgrade: a fresh BNB send outside a move is still refused
        (bool ok,) = address(r).call{value: 1}("");
        assertFalse(ok);
    }

    // ------------------------------------------------------------ fees
    function test_fee_ceiling_is_code_constant() public {
        vm.startPrank(OWNER);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.setMaxFee(101);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.setMaxFee(MAX);
        r.setMaxFee(100);
        r.setDefaultFee(100);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.setDefaultFee(101);
        r.setMaxFee(30); // lowers the default with it
        assertEq(r.defaultFeeBps(), 30);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.setDefaultFee(31);
        vm.stopPrank();
        vm.prank(user);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.swapV2(address(a), address(b), 1e18, 1, p2(address(a), address(b)), 31, dl());
        swapAB(user, 1e18, 30);
    }

    function testFuzz_owner_max_fee(uint256 bps, uint16 callFee) public {
        vm.prank(OWNER);
        if (bps > 100) {
            vm.expectRevert(WarholRouter.FeeTooHigh.selector);
            r.setMaxFee(bps);
            return;
        }
        r.setMaxFee(bps);
        vm.prank(user);
        if (callFee > bps) vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.swapV2(address(a), address(b), 1e18, 1, p2(address(a), address(b)), callFee, dl());
    }

    function test_fee_recipient_never_zero() public {
        vm.startPrank(OWNER);
        vm.expectRevert(WarholRouter.BadConfig.selector);
        r.setFeeRecipient(address(0));
        vm.expectRevert(WarholRouter.BadConfig.selector);
        r.setFeeRecipient(address(r));
        vm.expectEmit(true, true, false, false, address(r));
        emit WarholRouter.FeeRecipientSet(FEE, user);
        r.setFeeRecipient(user);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ allowlists and caps
    function test_vault_allowlist_and_block_list() public {
        address vault = address(new MockERC20());
        vm.startPrank(OWNER);
        vm.expectEmit(true, false, false, true, address(r));
        emit WarholRouter.VaultSet(vault, true);
        r.setVault(vault, true);
        vm.expectRevert(WarholRouter.BadConfig.selector);
        r.setVault(vault, true); // already there
        vm.expectRevert(WarholRouter.BadConfig.selector);
        r.setVault(makeAddr("eoa"), true); // no code
        r.setVault(vault, false);
        assertFalse(r.isVault(vault));
        vm.expectEmit(true, false, false, true, address(r));
        emit WarholRouter.TargetBlocked(address(b), true);
        r.setBlocked(address(b), true);
        vm.stopPrank();
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.vaultDeposit(address(b), 1e18, 1, 0, dl());
    }

    function test_caps_set_and_clear() public {
        vm.startPrank(OWNER);
        vm.expectEmit(true, false, false, true, address(r));
        emit WarholRouter.CapSet(address(a), 10e18);
        r.setCap(address(a), 10e18);
        vm.stopPrank();
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(WarholRouter.CapExceeded.selector, address(a)));
        r.send(address(a), victim, 10e18 + 1, 0, dl());
        vm.prank(OWNER);
        r.setCap(address(a), 0);
        assertEq(r.capOf(address(a)), MAX);
        vm.prank(user);
        r.send(address(a), victim, 10e18 + 1, 0, dl());
    }

    // ------------------------------------------------------------ rescue
    function test_rescue_takes_only_router_held_funds() public {
        uint256 v0 = a.balanceOf(victim);
        uint256 u0 = a.balanceOf(user);
        a.mint(address(r), 3e18); // sent to the router by mistake
        vm.prank(OWNER);
        vm.expectRevert(); // the victim's open approval is not reachable: the router holds only 3
        r.rescue(address(a), OWNER, 3e18 + 1);
        vm.expectEmit(true, true, false, true, address(r));
        emit WarholRouter.Rescued(address(a), OWNER, 3e18, 0);
        vm.prank(OWNER);
        r.rescue(address(a), OWNER, 3e18);
        assertEq(a.balanceOf(OWNER), 3e18);
        assertEq(a.balanceOf(victim), v0);
        assertEq(a.balanceOf(user), u0);
        assertEq(a.allowance(victim, address(r)), MAX);

        vm.deal(address(r), 2 ether); // only possible by force-sending (selfdestruct or a block reward)
        vm.prank(OWNER);
        vm.expectRevert();
        r.rescueNative(OWNER, 2 ether + 1);
        vm.prank(OWNER);
        r.rescueNative(OWNER, 2 ether);
        assertEq(OWNER.balance, 2 ether);
    }

    function testFuzz_owner_cannot_take_user_funds(uint256 amt) public {
        amt = bound(amt, 1, 1_000_000e18);
        uint256 v0 = a.balanceOf(victim);
        vm.startPrank(OWNER);
        try r.rescue(address(a), OWNER, amt) {} catch {}
        try r.send(address(a), OWNER, amt, 0, dl()) {} catch {}
        try r.swapV2(address(a), address(b), amt, 1, p2(address(a), address(b)), 100, dl()) {} catch {}
        vm.stopPrank();
        assertEq(a.balanceOf(victim), v0);
        assertEq(a.balanceOf(OWNER), 0);
    }

    /// The owner's rescue cannot run in the middle of a move (shared lock), even if the owner is the token's callback.
    function test_rescue_blocked_mid_move() public {
        ReentrantToken t = new ReentrantToken();
        vm.prank(OWNER);
        r.transferOwnership(address(t));
        vm.prank(address(t));
        r.acceptOwnership();
        t.mint(user, 10e18);
        vm.prank(user);
        t.approve(address(r), MAX);
        t.arm(address(r), abi.encodeCall(WarholRouter.rescue, (address(t), address(t), 1)));
        vm.prank(user);
        r.send(address(t), victim, 1e18, 0, dl());
        assertEq(t.seen(), WarholRouter.Reentrancy.selector);
        assertEq(t.balanceOf(victim), 1e18);
    }

    // ------------------------------------------------------------ ownership
    function test_ownable2step_transfer() public {
        address safe = makeAddr("safe");
        vm.prank(OWNER);
        r.transferOwnership(safe);
        assertEq(r.owner(), OWNER);
        assertEq(r.pendingOwner(), safe);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(OwnableUpgradeable.OwnableUnauthorizedAccount.selector, attacker));
        r.acceptOwnership();
        vm.prank(safe);
        r.acceptOwnership();
        assertEq(r.owner(), safe);
        vm.prank(OWNER);
        vm.expectRevert(abi.encodeWithSelector(OwnableUpgradeable.OwnableUnauthorizedAccount.selector, OWNER));
        r.setMaxFee(1);
        vm.prank(safe);
        r.setMaxFee(1);
    }

    /// No pause: whatever the owner sets (short of a cap or a block on that exact token/target), users' moves run.
    function test_owner_cannot_stop_moves() public {
        vm.startPrank(OWNER);
        r.setMaxFee(0);
        r.setFeeRecipient(makeAddr("elsewhere"));
        r.setBlocked(address(0xB10C), true);
        r.setCap(address(0xCA9), 1);
        r.transferOwnership(address(0xdead));
        vm.stopPrank();
        assertGt(swapAB(user, 1e18, 0), 0);
        vm.prank(user);
        r.send(address(a), victim, 1e18, 0, dl());
    }
}
