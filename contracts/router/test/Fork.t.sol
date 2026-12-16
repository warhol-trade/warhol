// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {WarholRouter} from "../src/WarholRouter.sol";
import {RouterDeploy} from "../script/RouterDeploy.sol";
import {WarholRouterV2Mock} from "./Admin.t.sol";
import {FourQuoteProbe} from "../src/offchain/FourQuoteProbe.sol";

interface IERC20T {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function allowance(address, address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
}

interface IOT {
    function balanceOf(address, uint256) external view returns (uint256);
    function approve(address, uint256, uint256) external returns (bool);
    function setOperator(address, bool) external returns (bool);
    function allowance(address, address, uint256) external view returns (uint256);
}

interface IV3Factory { function getPool(address, address, uint24) external view returns (address); }

interface IFourTM2Direct {
    function buyTokenAMAP(address token, uint256 funds, uint256 minAmount) external payable;
}

interface IFourHelper {
    function tryBuy(address token, uint256 amount, uint256 funds) external view returns (address, address, uint256, uint256, uint256, uint256, uint256, uint256);
    function getTokenInfo(address token) external view returns (uint256, address, address, uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint256, bool);
}

interface IFTLens {
    struct OtSnapshot { uint256 tokenId; uint256 price; uint256 supply; uint256 totalMarketCap; uint256 payoutPerOt; uint256 marketCap; }
    struct MintQuote { uint256 collateralFromUser; uint256 collateralToTreasury; uint256 collateralToIntegrator; uint256 otToUser; }
    function simulateMint(address market, uint256 tokenId, uint256 amount, bool isExactIn, bytes calldata dataSwap, bytes calldata dataGuess, uint256 integratorFeeBps)
        external returns (OtSnapshot memory pre, OtSnapshot memory post, MintQuote memory quote);
}

/// Shared setup: the router as it would be deployed, plus checks that it holds nothing and owes no approval.
abstract contract RouterBase is Test {
    address constant USDT = 0x55d398326f99059fF775485246999027B3197955;
    address constant USDC = 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d;
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address constant CAKE = 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82;
    address constant U = 0xcE24439F2D9C6a2289F741120FE202248B666666;
    address constant USDU = 0xeA953eA6634d55dAC6697C436B1e81A679Db5882;
    // vaults Warhol uses (packages/core/src/lista-lend.ts, vaults.ts)
    address constant LISTA_BNB = 0x57134a64B7cD9F9eb72F8255A671F5Bf2fe3E2d0;
    address constant LISTA_USDT = 0x6d6783C146F2B0B2774C1725297f1845dc502525;
    address constant SATURN_USDT = 0x87e01662FeBb5145Ff648c1Fa7B73D81519d9C66;
    address constant LISTA_USDC = 0x8a06Ac91265dBEBE6D4606f45b10993E9a571869;
    address constant LISTA_USD1 = 0xfa27f172e0b6ebcEF9c51ABf817E2cb142FbE627;
    address constant LISTA_U = 0x9A17Fd5Cb8EFc25d11567e713aE795A89775a759;
    address constant HUB_USDT = 0x18AfDACF30F8671021dec4b78297E39d2FE87226;
    address constant HUB_U = 0x0e5AA174d4F31b757a237eb1999DE151596788B0;
    address constant HUB_USDC = 0x9D2D9592cF8DFbf59107fAab703d08494BE14617;
    address constant SUSDU = 0x385C279445581a186a4182a5503094eBb652EC71;
    address constant FLUX_USDT = 0xA5b8FCa32E5252B0B58EAbf1A8c79d958F8EE6A2;
    address constant FLUX_USDC = 0xfE60462E93cee34319F48Cfc6AcFbc13c2882Df9;
    address constant FLUX_U = 0x007df53Cda786450Cf8145a73B2748B241a0069c;
    address constant VUSDT = 0xfD5840Cd36d94D7229439859C0112a4185BC0255;
    address constant VUSDC = 0xecA88125a5ADbe82614ffC12D0DB554E2e2867C8;

    address FEE = makeAddr("warhol-fee");
    address OWNER = makeAddr("owner");
    WarholRouter r;
    address user = makeAddr("user");

    function vaultList() internal pure returns (address[] memory v) {
        v = new address[](13);
        (v[0], v[1], v[2], v[3], v[4], v[5]) = (LISTA_BNB, LISTA_USDT, SATURN_USDT, LISTA_USDC, LISTA_USD1, LISTA_U);
        (v[6], v[7], v[8], v[9]) = (HUB_USDT, HUB_U, HUB_USDC, SUSDU);
        (v[10], v[11], v[12]) = (FLUX_USDT, FLUX_USDC, FLUX_U);
    }

    function deployRouter(uint256 maxFee) internal {
        (r,) = RouterDeploy.deploy(OWNER, FEE, maxFee, vaultList());
    }

    function dl() internal view returns (uint256) { return block.timestamp + 600; }

    /// Rule 4: nothing left behind, no approval left standing.
    function assertClean(address[] memory tokens, address[] memory spenders) internal view {
        assertEq(address(r).balance, 0, "router BNB");
        for (uint256 i; i < tokens.length; ++i) {
            assertEq(IERC20T(tokens[i]).balanceOf(address(r)), 0, "router token balance");
            for (uint256 j; j < spenders.length; ++j) assertEq(IERC20T(tokens[i]).allowance(address(r), spenders[j]), 0, "router allowance");
        }
    }

    function a1(address a) internal pure returns (address[] memory x) { x = new address[](1); x[0] = a; }
    function a2(address a, address b) internal pure returns (address[] memory x) { x = new address[](2); (x[0], x[1]) = (a, b); }
    function a3(address a, address b, address c) internal pure returns (address[] memory x) { x = new address[](3); (x[0], x[1], x[2]) = (a, b, c); }
}

/// Fork tests against BNB Chain mainnet state. Run with BSC_RPC_URL set (e.g. https://bsc-rpc.publicnode.com);
/// skipped otherwise. Live picks (a Four.meme / Flap coin still on its curve, an open 42 market) come from env vars
/// set by script/fork-env.sh.
contract ForkTest is RouterBase {
    bool live;

    function setUp() public {
        string memory rpc = vm.envOr("BSC_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        live = true;
        deployRouter(100);
        vm.deal(user, 100 ether);
    }

    modifier onFork() {
        if (!live) { vm.skip(true); return; }
        _;
    }

    // ------------------------------------------------------------ PancakeSwap V2
    function test_fork_v2_bnb_to_usdt_and_back_with_fee() public onFork {
        address[] memory p = a2(WBNB, USDT);
        uint256 fee0 = FEE.balance;
        vm.prank(user);
        uint256 got = r.swapV2{value: 1 ether}(address(0), USDT, 1 ether, 1, p, 50, dl());
        assertEq(FEE.balance - fee0, 0.005 ether, "fee 0.5% of input in BNB");
        assertEq(IERC20T(USDT).balanceOf(user), got);
        assertGt(got, 100e18);
        assertClean(a2(USDT, WBNB), a1(r.PANCAKE_V2_ROUTER()));

        p = a2(USDT, WBNB);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), got);
        uint256 b0 = user.balance;
        uint256 out = r.swapV2(USDT, address(0), got, 1, p, 0, dl());
        vm.stopPrank();
        assertEq(user.balance - b0, out);
        assertEq(IERC20T(USDT).balanceOf(user), 0);
        assertEq(IERC20T(USDT).allowance(user, address(r)), 0, "exact approval used up");
        assertClean(a2(USDT, WBNB), a1(r.PANCAKE_V2_ROUTER()));
    }

    /// Upgrade on the real chain state: state kept, the same proxy address keeps routing real swaps and vault deposits.
    function test_fork_upgrade_keeps_state_and_routes() public onFork {
        vm.startPrank(OWNER);
        r.setCap(USDT, 1_000e18);
        r.setDefaultFee(20);
        r.upgradeToAndCall(address(new WarholRouterV2Mock()), "");
        vm.stopPrank();
        assertEq(r.version(), 3);
        assertEq(r.capOf(USDT), 1_000e18);
        assertEq(r.defaultFeeBps(), 20);
        assertTrue(r.isVault(SATURN_USDT));
        uint256 fee0 = FEE.balance;
        vm.prank(user);
        uint256 got = r.swapV2{value: 1 ether}(address(0), USDT, 1 ether, 1, a2(WBNB, USDT), 20, dl());
        assertEq(FEE.balance - fee0, 0.002 ether);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), got);
        uint256 shares = r.vaultDeposit(SATURN_USDT, got, 1, 0, dl());
        vm.stopPrank();
        assertGt(shares, 0);
        assertClean(a2(USDT, WBNB), a1(r.PANCAKE_V2_ROUTER()));
    }

    function test_fork_v2_token_to_token_multihop() public onFork {
        deal(USDT, user, 500e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 500e18);
        uint256 got = r.swapV2(USDT, CAKE, 500e18, 1, a3(USDT, WBNB, CAKE), 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(CAKE).balanceOf(user), got);
        assertClean(a3(USDT, WBNB, CAKE), a1(r.PANCAKE_V2_ROUTER()));
    }

    function test_fork_v2_minOut_enforced() public onFork {
        vm.prank(user);
        vm.expectRevert();
        r.swapV2{value: 1 ether}(address(0), USDT, 1 ether, 1_000_000e18, a2(WBNB, USDT), 0, dl());
    }

    // ------------------------------------------------------------ PancakeSwap V3
    function v3fee(address a, address b) internal view returns (uint24 f) {
        IV3Factory fac = IV3Factory(0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865);
        uint24[3] memory fs = [uint24(100), 500, 2500];
        uint256 best;
        for (uint256 i; i < 3; ++i) {
            address pool = fac.getPool(a, b, fs[i]);
            if (pool == address(0)) continue;
            uint256 liq = IERC20T(a).balanceOf(pool);
            if (liq > best) { best = liq; f = fs[i]; }
        }
        require(f != 0, "no v3 pool");
    }

    function test_fork_v3_bnb_to_usdt_and_back() public onFork {
        uint24 f = v3fee(WBNB, USDT);
        vm.prank(user);
        uint256 got = r.swapV3{value: 1 ether}(address(0), USDT, 1 ether, 1, abi.encodePacked(WBNB, f, USDT), 100, dl());
        assertEq(IERC20T(USDT).balanceOf(user), got);
        assertEq(FEE.balance, 0.01 ether, "fee 1%");
        assertClean(a2(USDT, WBNB), a1(r.PANCAKE_V3_SMART_ROUTER()));

        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), got);
        uint256 b0 = user.balance;
        uint256 out = r.swapV3(USDT, address(0), got, 1, abi.encodePacked(USDT, f, WBNB), 0, dl());
        vm.stopPrank();
        assertEq(user.balance - b0, out);
        assertGt(out, 0.95 ether);
        assertClean(a2(USDT, WBNB), a1(r.PANCAKE_V3_SMART_ROUTER()));
    }

    function test_fork_v3_bad_path_rejected() public onFork {
        uint24 f = v3fee(WBNB, USDT);
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadPath.selector);
        r.swapV3{value: 1 ether}(address(0), USDC, 1 ether, 1, abi.encodePacked(WBNB, f, USDT), 0, dl());
    }

    // ------------------------------------------------------------ Four.meme
    function test_fork_four_buy_sell() public onFork {
        address t = vm.envOr("FOUR_TOKEN", address(0));
        if (t == address(0)) { vm.skip(true); return; }
        (,,,,, uint256 msgValue,, uint256 funds) = IFourHelper(0xF251F83e40a78868FcfA3FA4599Dad6494E46034).tryBuy(t, 0, 0.1 ether);
        assertGt(msgValue, 0);
        uint256 amountIn = msgValue * 10_000 / 9_900 + 1; // so that after a 1% Warhol fee msgValue is left
        vm.prank(user);
        uint256 got = r.fourBuy{value: amountIn}(t, amountIn, funds, 1, 100, dl());
        assertEq(IERC20T(t).balanceOf(user), got);
        assertGt(got, 0);
        assertClean(a1(t), a1(r.FOUR_TOKEN_MANAGER2()));

        uint256 sellAmt = got / 1e9 * 1e9;
        vm.startPrank(user);
        IERC20T(t).approve(address(r), sellAmt);
        uint256 b0 = user.balance;
        uint256 fee0 = FEE.balance;
        uint256 out = r.fourSell(t, sellAmt, 1, 100, dl());
        vm.stopPrank();
        assertEq(user.balance - b0, out);
        assertApproxEqAbs((FEE.balance - fee0), (out * 100) / 9900, 2, "fee 1% of gross output");
        assertClean(a1(t), a1(r.FOUR_TOKEN_MANAGER2()));
    }

    /// The quote fix (packages/core/src/four-probe.ts): the probe, run at a wallet's address, reports exactly what a
    /// real Four.meme buy gives, which for coins that pay a cut of each buy to the token contract is less than Four's
    /// own tryBuy helper says. FOUR_TAX_TOKEN (optional) names a coin known to be taxed: there it must be strictly less.
    function test_fork_four_probe_matches_real_buy() public onFork {
        address[2] memory coins = [vm.envOr("FOUR_TOKEN", address(0)), vm.envOr("FOUR_TAX_TOKEN", address(0))];
        for (uint256 k; k < 2; ++k) {
            address t = coins[k];
            if (t == address(0)) continue;
            (,, uint256 est,,, uint256 msgValue,, uint256 funds) = IFourHelper(0xF251F83e40a78868FcfA3FA4599Dad6494E46034).tryBuy(t, 0, 0.05 ether);
            address w = makeAddr(k == 0 ? "probe-wallet" : "probe-wallet-2");
            vm.deal(w, 1 ether);
            uint256 snap = vm.snapshotState();
            vm.etch(w, address(new FourQuoteProbe()).code);
            uint256 sim = FourQuoteProbe(payable(w)).buy(t, address(0), funds, msgValue);
            vm.revertToState(snap);
            vm.prank(w, w);
            IFourTM2Direct(0x5c952063c7fc8610FFDB798152D69F0B9550762b).buyTokenAMAP{value: msgValue}(t, funds, 0);
            uint256 real = IERC20T(t).balanceOf(w);
            emit log_named_uint("helper estimate", est);
            emit log_named_uint("probe (simulated)", sim);
            emit log_named_uint("real buy", real);
            assertEq(sim, real, "probe = real buy");
            assertLe(sim, est, "never above the helper");
            if (k == 1) assertLt(sim, est, "tax coin: helper over-quotes");
        }
    }

    function test_fork_four_rejects_unknown_coin() public onFork {
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.fourBuy{value: 1 ether}(CAKE, 1 ether, 1 ether, 1, 0, dl());
    }

    // ------------------------------------------------------------ Flap
    function test_fork_flap_buy_sell() public onFork {
        address t = vm.envOr("FLAP_TOKEN", address(0));
        if (t == address(0)) { vm.skip(true); return; }
        vm.prank(user);
        uint256 got = r.flapBuy{value: 0.05 ether}(t, address(0), 0.05 ether, 1, 0, dl());
        assertEq(IERC20T(t).balanceOf(user), got);
        assertClean(a1(t), a1(r.FLAP_PORTAL()));

        vm.startPrank(user);
        IERC20T(t).approve(address(r), got);
        uint256 b0 = user.balance;
        uint256 out = r.flapSell(t, address(0), got, 1, 50, dl());
        vm.stopPrank();
        assertEq(user.balance - b0, out);
        assertGt(FEE.balance, 0);
        assertClean(a1(t), a1(r.FLAP_PORTAL()));
    }

    // ------------------------------------------------------------ 42
    // ---------------------------------------------------------------- Aster (version 2)
    function _vaultNamesUser(Vm.Log[] memory logs, address vault, address who) private pure returns (bool) {
        bytes32 w = bytes32(uint256(uint160(who)));
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != vault) continue;
            for (uint256 t = 1; t < logs[i].topics.length; ++t) if (logs[i].topics[t] == w) return true;
            bytes memory d = logs[i].data;
            for (uint256 o; o + 32 <= d.length; o += 32) { bytes32 x; assembly { x := mload(add(add(d, 32), o)) } if (x == w) return true; }
        }
        return false;
    }

    function test_fork_aster_deposit_with_fee() public onFork {
        address vault = r.ASTER_VAULT();
        deal(USDT, user, 50e18);
        uint256 v0 = IERC20T(USDT).balanceOf(vault);
        vm.recordLogs();
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 10e18);
        uint256 got = r.asterDeposit(10e18, 20, dl());
        vm.stopPrank();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(got, 10e18 - 0.02e18, "net of a 0.2% fee");
        assertEq(IERC20T(USDT).balanceOf(user), 40e18, "exactly 10 USDT left the user");
        assertEq(IERC20T(USDT).balanceOf(FEE), 0.02e18, "fee straight to the fee recipient");
        assertEq(IERC20T(USDT).balanceOf(vault) - v0, got, "the vault got the rest");
        assertEq(IERC20T(USDT).allowance(address(r), vault), 0, "approval reset");
        assertTrue(_vaultNamesUser(logs, vault, user), "Aster's own deposit event names the user, not the router");
        assertFalse(_vaultNamesUser(logs, vault, address(r)) && !_vaultNamesUser(logs, vault, user), "never credited to the router");
        assertClean(a1(USDT), a1(vault));
    }

    function test_fork_aster_deposit_no_fee() public onFork {
        address vault = r.ASTER_VAULT();
        deal(USDT, user, 5e18);
        uint256 v0 = IERC20T(USDT).balanceOf(vault);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 5e18);
        uint256 got = r.asterDeposit(5e18, 0, dl());
        vm.stopPrank();
        assertEq(got, 5e18);
        assertEq(IERC20T(USDT).balanceOf(user), 0);
        assertEq(IERC20T(USDT).balanceOf(FEE), 0);
        assertEq(IERC20T(USDT).balanceOf(vault) - v0, 5e18);
        assertClean(a1(USDT), a1(vault));
    }

    function test_fork_aster_deposit_refuses_bad_calls() public onFork {
        deal(USDT, user, 5e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 5e18);
        vm.expectRevert(WarholRouter.ZeroAmount.selector);
        r.asterDeposit(0, 0, dl());
        vm.expectRevert(WarholRouter.FeeTooHigh.selector);
        r.asterDeposit(5e18, 101, dl());
        vm.expectRevert(WarholRouter.Expired.selector);
        r.asterDeposit(5e18, 0, block.timestamp - 1);
        vm.stopPrank();
        address other = makeAddr("no-allowance");
        deal(USDT, other, 5e18);
        vm.prank(other);
        vm.expectRevert();
        r.asterDeposit(5e18, 0, dl()); // no approval to the router: nothing can be pulled
        assertEq(IERC20T(USDT).balanceOf(other), 5e18);
    }

    /// The real upgrade, rehearsed: the LIVE proxy (owner, fee, caps, vaults as they are on BNB Chain today) moves to
    /// this code, keeps all its state and its address, and routes both an old action and the new Aster deposit.
    function test_fork_live_proxy_upgrade_to_v2() public onFork {
        WarholRouter live = WarholRouter(payable(0x19fbaca125Dd69455B429563Ad44560021e48F76));
        address owner_ = live.owner();
        address fee_ = live.feeRecipient();
        uint256 max_ = live.maxFeeBps();
        uint256 def_ = live.defaultFeeBps();
        address[] memory vs = live.vaults();
        uint256 cap_ = live.capOf(USDT);
        assertEq(live.version(), 1);
        address impl = address(new WarholRouter());
        vm.prank(owner_);
        live.upgradeToAndCall(impl, "");
        assertEq(live.version(), 2);
        assertEq(live.owner(), owner_);
        assertEq(live.feeRecipient(), fee_);
        assertEq(live.maxFeeBps(), max_);
        assertEq(live.defaultFeeBps(), def_);
        assertEq(live.capOf(USDT), cap_);
        address[] memory vs2 = live.vaults();
        assertEq(vs2.length, vs.length);
        for (uint256 i; i < vs.length; ++i) assertEq(vs2[i], vs[i]);
        // an old action still routes
        deal(USDT, user, 30e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(live), 30e18);
        address[] memory path = new address[](2); path[0] = USDT; path[1] = WBNB;
        uint256 bnb0 = user.balance;
        live.swapV2(USDT, address(0), 10e18, 1, path, 0, dl());
        assertGt(user.balance, bnb0, "USDT to BNB through the upgraded router");
        // the new action
        uint256 v0 = IERC20T(USDT).balanceOf(live.ASTER_VAULT());
        uint256 got = live.asterDeposit(10e18, 0, dl());
        vm.stopPrank();
        assertEq(got, 10e18);
        assertEq(IERC20T(USDT).balanceOf(live.ASTER_VAULT()) - v0, 10e18);
        assertEq(IERC20T(USDT).balanceOf(user), 10e18);
        assertEq(IERC20T(USDT).balanceOf(address(live)), 0);
        // only the owner can upgrade
        address impl2 = address(new WarholRouter());
        vm.prank(user);
        vm.expectRevert();
        live.upgradeToAndCall(impl2, "");
    }

    function test_fork_42_buy_sell() public onFork {
        address m = vm.envOr("FT_MARKET", address(0));
        if (m == address(0)) { vm.skip(true); return; }
        uint256 id = vm.envOr("FT_TOKEN_ID", uint256(1));
        deal(USDT, user, 20e18);
        (,, IFTLens.MintQuote memory q) = IFTLens(0x25F1625255bf85Bc9cb748F3f9197876aA37996c).simulateMint(m, id, 20e18 * 9_900 / 10_000, true, "", abi.encode(uint256(0), uint256(100), uint256(1e15)), 0);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 20e18);
        uint256 got = r.ftBuy(m, id, 20e18, q.otToUser * 97 / 100, q.otToUser, 50, 1e15, 100, dl());
        vm.stopPrank();
        assertEq(IOT(m).balanceOf(user, id), got);
        assertEq(IERC20T(USDT).balanceOf(FEE), 0.2e18, "fee 1% of 20 USDT");
        assertEq(IOT(m).balanceOf(address(r), id), 0);
        assertClean(a1(USDT), a1(r.FT_ROUTER()));

        uint256 u0 = IERC20T(USDT).balanceOf(user); // 42 may not use every cent: the rest came back already
        vm.startPrank(user);
        IOT(m).approve(address(r), id, got);
        uint256 out = r.ftSell(m, id, got, 1, 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(USDT).balanceOf(user) - u0, out);
        assertEq(IOT(m).balanceOf(user, id), 0);
        assertEq(IOT(m).balanceOf(address(r), id), 0);
        assertEq(IOT(m).allowance(address(r), r.FT_ROUTER(), id), 0, "OT approval reset");
        assertClean(a1(USDT), a1(r.FT_ROUTER()));
    }

    function test_fork_42_rejects_fake_market() public onFork {
        deal(USDT, user, 20e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 20e18);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.ftBuy(USDT, 1, 20e18, 1, 0, 50, 1e15, 0, dl());
        vm.stopPrank();
    }

    function test_fork_42_claim() public onFork {
        address m = vm.envOr("FT_CLAIM_MARKET", address(0));
        address holder = vm.envOr("FT_CLAIM_HOLDER", address(0));
        if (m == address(0) || holder == address(0)) { vm.skip(true); return; }
        uint256 id = vm.envUint("FT_CLAIM_ID");
        uint256 amt = IOT(m).balanceOf(holder, id);
        uint256[] memory ids = new uint256[](1);
        uint256[] memory amts = new uint256[](1);
        (ids[0], amts[0]) = (id, amt);
        address col = 0x55d398326f99059fF775485246999027B3197955;
        uint256 c0 = IERC20T(col).balanceOf(holder);
        vm.startPrank(holder, holder);
        IOT(m).approve(address(r), id, amt);
        uint256 got = r.ftClaim(m, ids, amts, 1, 100, dl());
        vm.stopPrank();
        assertEq(IERC20T(col).balanceOf(holder) - c0, got);
        assertEq(IOT(m).balanceOf(address(r), id), 0);
        assertClean(a1(col), new address[](0));
    }

    // ------------------------------------------------------------ ERC-4626 vaults
    function _vaultRoundTrip(address v, address asset, uint256 amt) internal {
        deal(asset, user, amt);
        vm.startPrank(user);
        IERC20T(asset).approve(address(r), amt);
        uint256 sh = r.vaultDeposit(v, amt, 1, 30, dl());
        assertEq(IERC20T(v).balanceOf(user), sh);
        IERC20T(v).approve(address(r), sh);
        uint256 out = r.vaultRedeem(v, sh, 1, false, 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(asset).balanceOf(user), out);
        assertApproxEqRel(out, amt * 9970 / 10000, 0.001e18);
        assertClean(a2(asset, v), a1(v));
    }

    function test_fork_vault_saturn_usdt() public onFork { _vaultRoundTrip(SATURN_USDT, USDT, 100e18); }
    function test_fork_vault_lista_usdc() public onFork { _vaultRoundTrip(LISTA_USDC, USDC, 100e18); }
    function test_fork_vault_venus_hub_usdt() public onFork { _vaultRoundTrip(HUB_USDT, USDT, 100e18); }
    function test_fork_vault_flux_usdt() public onFork { _vaultRoundTrip(FLUX_USDT, USDT, 100e18); }

    function test_fork_vault_lista_bnb_native() public onFork {
        vm.startPrank(user);
        uint256 sh = r.vaultDeposit{value: 1 ether}(LISTA_BNB, 1 ether, 1, 0, dl());
        IERC20T(LISTA_BNB).approve(address(r), sh);
        uint256 b0 = user.balance;
        uint256 out = r.vaultRedeem(LISTA_BNB, sh, 1, true, 0, dl());
        vm.stopPrank();
        assertEq(user.balance - b0, out);
        assertApproxEqRel(out, 1 ether, 0.001e18);
        assertClean(a2(WBNB, LISTA_BNB), a1(LISTA_BNB));
    }

    function test_fork_vault_susdu_deposit() public onFork {
        deal(USDU, user, 100e18);
        vm.startPrank(user);
        IERC20T(USDU).approve(address(r), 100e18);
        uint256 sh = r.vaultDeposit(SUSDU, 100e18, 1, 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(SUSDU).balanceOf(user), sh);
        assertClean(a2(USDU, SUSDU), a1(SUSDU));
    }

    function test_fork_vault_not_allowlisted() public onFork {
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.vaultDeposit(VUSDT, 1e18, 1, 0, dl());
    }

    // ------------------------------------------------------------ Venus
    function test_fork_venus_supply_redeem() public onFork {
        deal(USDT, user, 100e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 100e18);
        uint256 v = r.venusSupply(VUSDT, 100e18, 1, 10, dl());
        assertEq(IERC20T(VUSDT).balanceOf(user), v);
        IERC20T(VUSDT).approve(address(r), v);
        uint256 out = r.venusRedeem(VUSDT, v, 1, 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(USDT).balanceOf(user), out);
        assertApproxEqRel(out, 99.9e18, 0.0001e18);
        assertClean(a2(USDT, VUSDT), a1(VUSDT));
    }

    function test_fork_venus_rejects_unlisted() public onFork {
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.venusSupply(LISTA_USDT, 1e18, 1, 0, dl());
    }

    // ------------------------------------------------------------ Aave v3
    function test_fork_aave_supply_withdraw() public onFork {
        address aUSDT = 0xa9251ca9DE909CB71783723713B21E4233fbf1B1;
        deal(USDT, user, 100e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 100e18);
        uint256 a = r.aaveSupply(USDT, 100e18, 99e18, 0, dl());
        assertApproxEqAbs(IERC20T(aUSDT).balanceOf(user), a, 1);
        uint256 bal = IERC20T(aUSDT).balanceOf(user);
        IERC20T(aUSDT).approve(address(r), bal);
        uint256 out = r.aaveWithdraw(USDT, bal, 98.99e18, 100, dl());
        vm.stopPrank();
        assertEq(IERC20T(USDT).balanceOf(user), out);
        assertApproxEqAbs(out, 99e18, 2);
        assertLe(IERC20T(aUSDT).balanceOf(user), 1);
        assertClean(a2(USDT, aUSDT), a1(r.AAVE_POOL()));
    }

    /// A dust gift of aTokens to the router cannot block later withdrawals (the gift goes to the next withdrawer).
    function test_fork_aave_withdraw_after_dust_donation() public onFork {
        address aUSDT = 0xa9251ca9DE909CB71783723713B21E4233fbf1B1;
        address donor = makeAddr("donor");
        deal(USDT, donor, 10e18);
        vm.startPrank(donor);
        IERC20T(USDT).approve(address(r), 10e18);
        r.aaveSupply(USDT, 10e18, 1, 0, dl());
        IERC20T(aUSDT).transfer(address(r), 12345);
        vm.stopPrank();
        deal(USDT, user, 100e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 100e18);
        r.aaveSupply(USDT, 100e18, 1, 0, dl());
        uint256 bal = IERC20T(aUSDT).balanceOf(user);
        IERC20T(aUSDT).approve(address(r), bal);
        uint256 out = r.aaveWithdraw(USDT, bal, 99.9e18, 0, dl());
        vm.stopPrank();
        assertGe(out, bal);
        assertEq(IERC20T(aUSDT).balanceOf(address(r)), 0);
        assertEq(IERC20T(USDT).balanceOf(address(r)), 0);
    }

    function test_fork_aave_rejects_unknown_asset() public onFork {
        vm.prank(user);
        vm.expectRevert(WarholRouter.BadVenueTarget.selector);
        r.aaveSupply(LISTA_USDT, 1e18, 1, 0, dl());
    }

    // ------------------------------------------------------------ send
    function test_fork_send_usdt_and_bnb() public onFork {
        address to = makeAddr("friend");
        deal(USDT, user, 10e18);
        vm.startPrank(user);
        IERC20T(USDT).approve(address(r), 10e18);
        r.send(USDT, to, 10e18, 100, dl());
        r.send{value: 1 ether}(address(0), to, 1 ether, 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(USDT).balanceOf(to), 9.9e18);
        assertEq(IERC20T(USDT).balanceOf(FEE), 0.1e18);
        assertEq(to.balance, 1 ether);
        assertClean(a1(USDT), new address[](0));
    }

    // ------------------------------------------------------------ rule 2 on real venues
    /// A victim holding every kind of position, with unlimited approvals to the router, loses nothing when an
    /// attacker calls every action with any amount.
    /// forge-config: default.fuzz.runs = 16
    function testFuzz_fork_attacker_cannot_touch_victim(uint96 amt) public onFork {
        uint256 x = bound(amt, 1, 1_000e18);
        address victim = makeAddr("victim");
        address aUSDT = 0xa9251ca9DE909CB71783723713B21E4233fbf1B1;
        deal(USDT, victim, 1_000e18);
        vm.startPrank(victim);
        IERC20T(USDT).approve(address(r), type(uint256).max);
        r.venusSupply(VUSDT, 100e18, 1, 0, dl());
        r.aaveSupply(USDT, 100e18, 1, 0, dl());
        r.vaultDeposit(SATURN_USDT, 100e18, 1, 0, dl());
        IERC20T(VUSDT).approve(address(r), type(uint256).max);
        IERC20T(aUSDT).approve(address(r), type(uint256).max);
        IERC20T(SATURN_USDT).approve(address(r), type(uint256).max);
        vm.stopPrank();
        uint256[4] memory before = [IERC20T(USDT).balanceOf(victim), IERC20T(VUSDT).balanceOf(victim), IERC20T(aUSDT).balanceOf(victim), IERC20T(SATURN_USDT).balanceOf(victim)];
        address atk = makeAddr("attacker");
        vm.startPrank(atk);
        vm.expectRevert(); r.send(USDT, atk, x, 0, dl());
        vm.expectRevert(); r.swapV2(USDT, address(0), x, 1, a2(USDT, WBNB), 0, dl());
        vm.expectRevert(); r.venusRedeem(VUSDT, x, 1, 0, dl());
        vm.expectRevert(); r.venusSupply(VUSDT, x, 1, 0, dl());
        vm.expectRevert(); r.aaveWithdraw(USDT, x, 1, 0, dl());
        vm.expectRevert(); r.aaveSupply(USDT, x, 1, 0, dl());
        vm.expectRevert(); r.vaultRedeem(SATURN_USDT, x, 1, false, 0, dl());
        vm.expectRevert(); r.vaultDeposit(SATURN_USDT, x, 1, 0, dl());
        vm.stopPrank();
        assertEq(IERC20T(USDT).balanceOf(victim), before[0]);
        assertEq(IERC20T(VUSDT).balanceOf(victim), before[1]);
        assertEq(IERC20T(aUSDT).balanceOf(victim), before[2]);
        assertEq(IERC20T(SATURN_USDT).balanceOf(victim), before[3]);
    }
}
