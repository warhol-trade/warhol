// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {WarholRouter} from "../src/WarholRouter.sol";
import {RouterDeploy} from "../script/RouterDeploy.sol";
import {MockERC20, ReentrantToken, MockV2Router} from "./Mocks.sol";

/// Unit tests on a plain local chain: venue contracts are mocks etched at the router's constant addresses.
contract UnitTest is Test {
    WarholRouter r;
    MockERC20 a;
    MockERC20 b;
    MockV2Router v2;
    address FEE = makeAddr("warhol-fee");
    address user = makeAddr("user");
    address victim = makeAddr("victim");
    address attacker = makeAddr("attacker");
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    uint256 constant MAX = type(uint256).max;

    address OWNER = makeAddr("owner");

    function setUp() public {
        (r,) = RouterDeploy.deploy(OWNER, FEE, 100, new address[](0));
        a = new MockERC20();
        b = new MockERC20();
        vm.etch(r.PANCAKE_V2_ROUTER(), address(new MockV2Router()).code);
        vm.etch(WBNB, address(new MockERC20()).code);
        v2 = MockV2Router(payable(r.PANCAKE_V2_ROUTER()));
        vm.deal(address(v2), 1_000_000 ether);
        a.mint(user, 1_000_000e18);
        a.mint(victim, 1_000_000e18);
        // the victim has given the router an unlimited approval: nobody else may ever move it
        vm.prank(victim);
        a.approve(address(r), MAX);
        vm.prank(user);
        a.approve(address(r), MAX);
        vm.deal(user, 1000 ether);
    }

    function p2(address x, address y) internal pure returns (address[] memory p) { p = new address[](2); (p[0], p[1]) = (x, y); }
    function dl() internal view returns (uint256) { return block.timestamp + 60; }

    function swapAB(address who, uint256 amt, uint256 minOut, uint16 fee) internal returns (uint256) {
        vm.prank(who);
        return r.swapV2(address(a), address(b), amt, minOut, p2(address(a), address(b)), fee, dl());
    }

    function assertClean() internal view {
        assertEq(a.balanceOf(address(r)), 0);
        assertEq(b.balanceOf(address(r)), 0);
        assertEq(address(r).balance, 0);
        assertEq(a.allowance(address(r), address(v2)), 0);
    }

    // ------------------------------------------------------------ initialize (see Admin.t.sol for the rest)
    function deployExt(address o, address f, uint256 m, address[] memory vs) external returns (WarholRouter x) {
        (x,) = RouterDeploy.deploy(o, f, m, vs);
    }

    function test_initialize_rejects_bad_config() public {
        address[] memory none = new address[](0);
        vm.expectRevert(WarholRouter.BadConfig.selector);
        this.deployExt(OWNER, address(0), 100, none);
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        this.deployExt(OWNER, FEE, 101, none);
        vm.expectRevert(WarholRouter.BadConfig.selector);
        this.deployExt(address(0), FEE, 100, none);
        address[] memory vs = new address[](2);
        (vs[0], vs[1]) = (address(a), address(a));
        vm.expectRevert(WarholRouter.BadConfig.selector);
        this.deployExt(OWNER, FEE, 100, vs);
        vs = new address[](1);
        vs[0] = makeAddr("no-code");
        vm.expectRevert(WarholRouter.BadConfig.selector);
        this.deployExt(OWNER, FEE, 100, vs);
    }

    /// No pause and no generic call: none of these exist, for anyone, the owner included.
    function test_no_pause_or_generic_call() public {
        string[7] memory sigs = ["pause()", "unpause()", "execute(address,bytes)", "multicall(bytes[])", "sweep(address,address)", "pull(address,address,uint256)", "transferFrom(address,address,address,uint256)"];
        for (uint256 i; i < sigs.length; ++i) {
            vm.prank(OWNER);
            (bool ok,) = address(r).call(abi.encodeWithSignature(sigs[i], address(1)));
            assertFalse(ok, sigs[i]);
        }
    }

    /// Rule 6: no CALLCODE or SELFDESTRUCT in the implementation. (DELEGATECALL is there: it is UUPS's
    /// upgradeToAndCall, owner only, tested in Admin.t.sol.)
    function test_bytecode_has_no_callcode_or_selfdestruct() public view {
        bytes memory code = address(uint160(uint256(vm.load(address(r), 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc)))).code;
        uint256 metaLen = uint256(uint8(code[code.length - 2])) << 8 | uint256(uint8(code[code.length - 1]));
        uint256 end = code.length - metaLen - 2;
        uint256 i;
        for (; i < end; ++i) {
            uint8 op = uint8(code[i]);
            if (op == 0xfe) break; // via-IR emits no INVALID inside code: the first one marks the start of the data section
            assertTrue(op != 0xf2 && op != 0xff, "forbidden opcode");
            if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
        }
        assertGt(i, end * 9 / 10, "scanned the code part");
    }

    // ------------------------------------------------------------ fees
    function test_fee_exact_and_paid_to_recipient() public {
        uint256 got = swapAB(user, 1000e18, 1, 100);
        assertEq(a.balanceOf(FEE), 10e18);
        assertEq(got, 2 * 990e18);
        assertEq(b.balanceOf(user), got);
        assertClean();
    }

    function testFuzz_fee(uint16 fee, uint256 amt) public {
        fee = uint16(bound(fee, 0, 100));
        amt = bound(amt, 1, 1_000_000e18);
        uint256 u0 = a.balanceOf(user);
        uint256 got = swapAB(user, amt, 1, fee);
        uint256 f = amt * fee / 10_000;
        assertEq(a.balanceOf(FEE), f, "fee to recipient");
        assertEq(u0 - a.balanceOf(user), amt, "user paid exactly amountIn");
        assertEq(got, 2 * (amt - f));
        assertEq(a.balanceOf(victim), 1_000_000e18, "victim untouched");
        assertClean();
    }

    function testFuzz_fee_above_max_reverts(uint16 fee) public {
        fee = uint16(bound(fee, 101, type(uint16).max));
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        swapAB(user, 1e18, 1, fee);
    }

    function test_fee_zero_pays_nothing() public {
        vm.recordLogs();
        swapAB(user, 1e18, 1, 0);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(a.balanceOf(FEE), 0);
        assertEq(FEE.balance, 0);
        // the only event the router emits is Routed, with fee 0
        uint256 routed;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(r)) {
                routed++;
                (,,,, uint256 fee) = abi.decode(logs[i].data, (address, uint256, address, uint256, uint256));
                assertEq(fee, 0);
            }
        }
        assertEq(routed, 1, "exactly one Routed event");
    }

    function testFuzz_bnb_send_fee(uint16 fee, uint96 amt) public {
        fee = uint16(bound(fee, 0, 100));
        uint256 v = bound(amt, 1, 1000 ether);
        address to = makeAddr("friend");
        vm.prank(user);
        r.send{value: v}(address(0), to, v, fee, dl());
        assertEq(FEE.balance, v * fee / 10_000);
        assertEq(to.balance, v - v * fee / 10_000);
        assertEq(address(r).balance, 0);
    }

    function testFuzz_token_send_fee(uint16 fee, uint256 amt) public {
        fee = uint16(bound(fee, 0, 100));
        amt = bound(amt, 1, 1_000_000e18);
        address to = makeAddr("friend");
        vm.prank(user);
        uint256 got = r.send(address(a), to, amt, fee, dl());
        assertEq(a.balanceOf(FEE), amt * fee / 10_000);
        assertEq(a.balanceOf(to), got);
        assertEq(got, amt - amt * fee / 10_000);
        assertClean();
    }

    // ------------------------------------------------------------ rule 2: only the caller's own funds
    /// Anyone calling with any amount can only spend their own tokens, never the victim's (who approved the router).
    function testFuzz_attacker_cannot_spend_victim(uint256 amt, uint16 fee, address to) public {
        amt = bound(amt, 1, 2_000_000e18);
        fee = uint16(bound(fee, 0, 100));
        vm.assume(to != address(0) && to != address(r));
        vm.startPrank(attacker);
        vm.expectRevert();
        r.swapV2(address(a), address(b), amt, 1, p2(address(a), address(b)), fee, dl());
        vm.expectRevert();
        r.send(address(a), to, amt, fee, dl());
        vm.stopPrank();
        assertEq(a.balanceOf(victim), 1_000_000e18);
    }

    function test_venue_cannot_pull_more_than_given() public {
        v2.setMode(3);
        vm.expectRevert();
        swapAB(user, 1e18, 1, 0);
    }

    function test_venue_cannot_pull_from_user_through_router() public {
        // the venue has no approval from the victim; the router's approvals are its own and exact
        v2.setVictim(victim);
        v2.setMode(4);
        vm.expectRevert();
        swapAB(user, 1e18, 1, 0);
        assertEq(a.balanceOf(victim), 1_000_000e18);
    }

    // ------------------------------------------------------------ rule 3/4: outputs to the user, nothing left behind
    function test_venue_paying_router_is_refused() public {
        v2.setMode(1);
        vm.expectRevert(); // the user got nothing and the router would keep it
        swapAB(user, 1e18, 1, 0);
    }

    // ------------------------------------------------------------ rule 5: minOut + deadline
    function testFuzz_minOut_enforced_by_router(uint256 amt, uint256 extra) public {
        v2.setMode(2); // venue pays half and ignores minOut itself
        amt = bound(amt, 1, 1_000_000e18);
        extra = bound(extra, 1, 1e30);
        vm.expectRevert(abi.encodeWithSelector(WarholRouter.TooLittleReceived.selector, amt, amt + extra));
        swapAB(user, amt, amt + extra, 0);
    }

    function test_deadline() public {
        vm.warp(1000);
        vm.prank(user);
        vm.expectRevert(WarholRouter.Expired.selector);
        r.swapV2(address(a), address(b), 1e18, 1, p2(address(a), address(b)), 0, 999);
    }

    function test_bad_path() public {
        vm.startPrank(user);
        vm.expectRevert(WarholRouter.BadPath.selector);
        r.swapV2(address(a), address(b), 1e18, 1, p2(address(b), address(a)), 0, dl());
        vm.expectRevert(WarholRouter.BadPath.selector);
        r.swapV2(address(a), address(a), 1e18, 1, p2(address(a), address(a)), 0, dl());
        vm.stopPrank();
    }

    function test_bnb_value_must_match() public {
        vm.startPrank(user);
        vm.expectRevert(WarholRouter.BadValue.selector);
        r.swapV2{value: 1 ether}(address(0), address(b), 2 ether, 1, p2(WBNB, address(b)), 0, dl());
        vm.expectRevert(WarholRouter.BadValue.selector);
        r.swapV2{value: 1 ether}(address(a), address(b), 1 ether, 1, p2(address(a), address(b)), 0, dl());
        vm.stopPrank();
    }

    function test_bnb_in_and_out() public {
        vm.prank(user);
        uint256 got = r.swapV2{value: 1 ether}(address(0), address(b), 1 ether, 1, p2(WBNB, address(b)), 50, dl());
        assertEq(got, 2 * 0.995 ether);
        assertEq(FEE.balance, 0.005 ether);
        uint256 b0 = user.balance;
        vm.prank(user);
        got = r.swapV2(address(a), address(0), 1e18, 1, p2(address(a), WBNB), 0, dl());
        assertEq(user.balance - b0, 2e18);
        assertClean();
    }

    // ------------------------------------------------------------ rule 6: reentrancy, BNB only mid-call
    function test_reentrancy_blocked() public {
        ReentrantToken t = new ReentrantToken();
        t.mint(user, 10e18);
        vm.prank(user);
        t.approve(address(r), MAX);
        t.arm(address(r), abi.encodeCall(WarholRouter.send, (address(a), attacker, 1e18, 0, block.timestamp + 60)));
        vm.prank(user);
        r.send(address(t), makeAddr("friend"), 1e18, 0, dl());
        assertTrue(t.tried());
        assertEq(t.seen(), WarholRouter.Reentrancy.selector);
        assertEq(a.balanceOf(attacker), 0);
    }

    function test_receive_outside_call_reverts() public {
        vm.prank(user);
        (bool ok, bytes memory ret) = address(r).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(bytes4(ret), WarholRouter.NotInCall.selector);
    }

    // ------------------------------------------------------------ rule 7: caps
    function test_caps() public {
        (WarholRouter capped,) = RouterDeploy.deploy(OWNER, FEE, 100, new address[](0));
        vm.startPrank(OWNER);
        capped.setCap(capped.USDT(), 100e18);
        capped.setCap(address(0), 1 ether);
        vm.stopPrank();
        MockERC20 usdt = MockERC20(capped.USDT());
        vm.etch(address(usdt), address(new MockERC20()).code);
        usdt.mint(user, 1000e18);
        vm.startPrank(user);
        usdt.approve(address(capped), MAX);
        capped.send(address(usdt), victim, 100e18, 0, dl());
        vm.expectRevert(abi.encodeWithSelector(WarholRouter.CapExceeded.selector, address(usdt)));
        capped.send(address(usdt), victim, 100e18 + 1, 0, dl());
        capped.send{value: 1 ether}(address(0), victim, 1 ether, 0, dl());
        vm.expectRevert(abi.encodeWithSelector(WarholRouter.CapExceeded.selector, address(0)));
        capped.send{value: 1 ether + 1}(address(0), victim, 1 ether + 1, 0, dl());
        vm.stopPrank();
        assertEq(capped.capOf(address(a)), MAX, "other tokens: no cap");
    }

    // ------------------------------------------------------------ allowlists
    function test_vault_must_be_allowlisted() public {
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.vaultDeposit(address(a), 1e18, 1, 0, dl());
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.vaultRedeem(address(a), 1e18, 1, false, 0, dl());
    }

    function test_send_rejects_bad_recipient() public {
        vm.startPrank(user);
        vm.expectRevert(WarholRouter.BadValue.selector);
        r.send(address(a), address(0), 1e18, 0, dl());
        vm.expectRevert(WarholRouter.BadValue.selector);
        r.send(address(a), address(r), 1e18, 0, dl());
        vm.stopPrank();
    }
}
