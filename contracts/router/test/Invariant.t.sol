// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {WarholRouter} from "../src/WarholRouter.sol";
import {RouterDeploy} from "../script/RouterDeploy.sol";
import {MockERC20, MockV2Router} from "./Mocks.sol";

/// Drives the router with random honest moves (any amount, any fee up to the max, BNB or token) and random attacker
/// moves that try to spend the victim's approval (send to self, swap, a path pretending to start at the victim's coin).
contract Handler is Test {
    WarholRouter public r;
    MockERC20 public a;
    MockERC20 public b;
    address public user;
    address public victim;
    address public attacker;
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    uint256 public ghostFeeTok;
    uint256 public ghostFeeBnb;
    uint256 public ghostUserPaid;

    constructor(WarholRouter r_, MockERC20 a_, MockERC20 b_, address u, address v, address x) {
        (r, a, b, user, victim, attacker) = (r_, a_, b_, u, v, x);
    }

    function _p(address x, address y) internal pure returns (address[] memory p) { p = new address[](2); (p[0], p[1]) = (x, y); }

    function honestSwap(uint256 amt, uint16 fee) external {
        amt = bound(amt, 1, a.balanceOf(user) / 2 + 1);
        fee = uint16(bound(fee, 0, 100));
        vm.prank(user);
        r.swapV2(address(a), address(b), amt, 1, _p(address(a), address(b)), fee, block.timestamp + 1);
        ghostFeeTok += amt * fee / 10_000;
        ghostUserPaid += amt;
    }

    function honestBnbSwap(uint256 amt, uint16 fee) external {
        amt = bound(amt, 1, 10 ether);
        fee = uint16(bound(fee, 0, 100));
        vm.deal(user, user.balance + amt);
        vm.prank(user);
        r.swapV2{value: amt}(address(0), address(b), amt, 1, _p(WBNB, address(b)), fee, block.timestamp + 1);
        ghostFeeBnb += amt * fee / 10_000;
    }

    function honestSend(uint256 amt, uint16 fee, address to) external {
        if (to == address(0) || to == address(r) || to == victim || to == r.FEE_RECIPIENT() || to == user || to == attacker) to = address(0xBEEF);
        amt = bound(amt, 1, a.balanceOf(user) / 2 + 1);
        fee = uint16(bound(fee, 0, 100));
        vm.prank(user);
        r.send(address(a), to, amt, fee, block.timestamp + 1);
        ghostFeeTok += amt * fee / 10_000;
        ghostUserPaid += amt;
    }

    function attackerSend(uint256 amt, uint16 fee) external {
        vm.prank(attacker);
        try r.send(address(a), attacker, bound(amt, 1, 1e30), uint16(bound(fee, 0, 100)), block.timestamp + 1) {} catch {}
    }

    function attackerSwap(uint256 amt) external {
        vm.prank(attacker);
        try r.swapV2(address(a), address(b), bound(amt, 1, 1e30), 1, _p(address(a), address(b)), 0, block.timestamp + 1) {} catch {}
    }

    function attackerBnbSend(uint256 amt) external {
        amt = bound(amt, 1, 1 ether);
        vm.deal(attacker, amt);
        vm.prank(attacker);
        (bool ok,) = address(r).call{value: amt}(""); // plain BNB to the router: refused
        ok;
    }
}

contract InvariantTest is Test {
    WarholRouter r;
    MockERC20 a;
    MockERC20 b;
    Handler h;
    address FEE = makeAddr("warhol-fee");
    address user = makeAddr("user");
    address victim = makeAddr("victim");
    address attacker = makeAddr("attacker");
    uint256 constant MAX = type(uint256).max;
    uint256 userStart;

    function setUp() public {
        (r,) = RouterDeploy.deploy(makeAddr("owner"), FEE, 100, new address[](0));
        a = new MockERC20();
        b = new MockERC20();
        vm.etch(r.PANCAKE_V2_ROUTER(), address(new MockV2Router()).code);
        vm.etch(0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c, address(new MockERC20()).code);
        a.mint(user, 1e30);
        a.mint(victim, 1e24);
        vm.prank(user);
        a.approve(address(r), MAX);
        vm.prank(victim);
        a.approve(address(r), MAX);
        userStart = a.balanceOf(user);
        h = new Handler(r, a, b, user, victim, attacker);
        targetContract(address(h));
    }

    function invariant_victim_never_loses() public view {
        assertEq(a.balanceOf(victim), 1e24);
        assertEq(a.allowance(victim, address(r)), MAX);
    }

    function invariant_router_holds_nothing() public view {
        assertEq(a.balanceOf(address(r)), 0);
        assertEq(b.balanceOf(address(r)), 0);
        assertEq(address(r).balance, 0);
        assertEq(a.allowance(address(r), r.PANCAKE_V2_ROUTER()), 0);
    }

    function invariant_fees_exact() public view {
        assertEq(a.balanceOf(FEE), h.ghostFeeTok());
        assertEq(FEE.balance, h.ghostFeeBnb());
    }

    function invariant_user_pays_only_what_they_asked() public view {
        assertEq(userStart - a.balanceOf(user), h.ghostUserPaid());
    }

    function invariant_attacker_gets_nothing() public view {
        assertEq(a.balanceOf(attacker), 0);
    }
}
