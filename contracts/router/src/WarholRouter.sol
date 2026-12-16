// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {Ownable2StepUpgradeable} from "@openzeppelin/contracts-upgradeable/access/Ownable2StepUpgradeable.sol";
import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import {SafeTransfer} from "./lib/SafeTransfer.sol";
import {
    IWBNB, IPancakeV2Router, IPancakeSmartRouter, IFourTokenManager2, IFlapPortal, IFTRouter, IFTMarket, IERC4626Min, IVToken, IAavePool, IAsterVault
} from "./Interfaces.sol";

/// @title Warhol Router (BNB Chain)
/// @notice Every Warhol user move on BNB Chain goes through this contract so the chain itself records Warhol's users,
///         transactions and volume. It is a pass-through: it can only move the caller's own funds, in the caller's own
///         transaction, to a known venue, and it never keeps anything.
/// @dev UUPS upgradeable behind one ERC-1967 proxy (the address that DappBay and BscScan count, forever). The owner
///      (Ownable2Step, so it can move to a Safe) can: manage the vault allowlist and a deny list of venue targets, set
///      per-token caps, set the fee recipient, set the max and default fee (never above the code constant
///      FEE_BPS_CEILING = 1%), rescue tokens or BNB that sit in the router outside a move, and upgrade the
///      implementation. There is NO pause: the owner cannot stop users' moves. The owner can never pull from users:
///      every pull is from msg.sender, for that call's amount.
///
///      Safety rules (each one is a tested invariant, see test/):
///      1. No generic call: one typed function per action, every venue address is a constant in this file. Contracts
///         picked per call (a 42 market, a vault, a vToken, an Aave asset, a Four.meme coin) are checked against the
///         venue's own registry on chain (42 router, Venus comptroller, Aave pool, Four.meme manager) or the owner's
///         vault allowlist, and against the owner's deny list.
///      2. Tokens are only ever pulled from msg.sender, and only the amount of that call.
///      3. Outputs go to msg.sender (or, for send, the given recipient), as the venue's recipient where it has one;
///         otherwise everything received is forwarded in the same call.
///      4. The router holds nothing after a call: its balance of every touched token, outcome token and BNB is back to
///         where it started, and every approval it gave a venue is reset to 0 in the same call.
///      5. minOut is checked here, on what the user actually received, for every action with an output; deadline too.
///      6. nonReentrant on every external function (admin ones too); BNB is accepted only in the middle of a call; no
///         selfdestruct; the only delegatecall is the owner's upgradeToAndCall.
///      7. Optional per-token cap per move, set by the owner; 0 = no cap.
///      8. Every action emits one Routed event; every admin change emits its own event.
///      Fees: the caller picks feeBps (Warhol puts it in the user's own transaction and shows it on the card), at most
///      the owner's maxFeeBps (itself at most FEE_BPS_CEILING), paid straight to feeRecipient in the same call.
contract WarholRouter is Initializable, UUPSUpgradeable, Ownable2StepUpgradeable {
    using SafeTransfer for address;
    using EnumerableSet for EnumerableSet.AddressSet;

    // ---------------------------------------------------------------- venues (BNB Chain mainnet, fixed in code)
    address public constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address public constant PANCAKE_V2_ROUTER = 0x10ED43C718714eb63d5aA57B78B54704E256024E;
    address public constant PANCAKE_V3_SMART_ROUTER = 0x13f4EA83D0bd40E75C8222255bc855a974568Dd4;
    address public constant FOUR_TOKEN_MANAGER2 = 0x5c952063c7fc8610FFDB798152D69F0B9550762b;
    address public constant FLAP_PORTAL = 0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0;
    address public constant FT_ROUTER = 0x888888886619275d33c00D3BC62DF94D700DCD42;
    address public constant VENUS_COMPTROLLER = 0xfD36E2c2a6789Db23113685031d7F16329158384;
    address public constant AAVE_POOL = 0x6807dc923806fE8Fd134338EABCA509979a7e0cB;
    /// @notice Aster's deposit vault on BNB Chain (docs: aster-chain.md, "Aster-Chain Deposit"). Added in version 2.
    address public constant ASTER_VAULT = 0x128463A60784c4D3f46c23Af3f65Ed859Ba87974;

    // common BNB Chain stablecoins (for off-chain code and cap set-up)
    address public constant USDT = 0x55d398326f99059fF775485246999027B3197955;
    address public constant USDC = 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d;
    address public constant USD1 = 0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d;
    address public constant FDUSD = 0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409;

    uint256 public constant BPS = 10_000;
    /// @notice Hard ceiling on any fee, in code: not even the owner can set maxFeeBps above 1%.
    uint256 public constant FEE_BPS_CEILING = 100;
    uint256 public constant MAX_FT_CLAIM_IDS = 16;

    enum Action {
        SwapV2, SwapV3, FourBuy, FourSell, FlapBuy, FlapSell, FortyTwoBuy, FortyTwoSell, FortyTwoClaim,
        VaultDeposit, VaultRedeem, VenusSupply, VenusRedeem, AaveSupply, AaveWithdraw, Send,
        AsterDeposit // version 2 (appended: earlier ids never change)
    }

    /// @notice The public record of one move. tokenIn/tokenOut address(0) = BNB; for 42 outcome tokens it is the market.
    event Routed(
        address indexed user, uint8 indexed action, address indexed venue,
        address tokenIn, uint256 amountIn, address tokenOut, uint256 amountOut, uint256 fee
    );
    // admin changes (Upgraded and OwnershipTransferred come from OpenZeppelin)
    event VaultSet(address indexed vault, bool allowed);
    event TargetBlocked(address indexed target, bool blocked);
    event CapSet(address indexed token, uint256 cap);
    event FeeRecipientSet(address indexed previous, address indexed current);
    event MaxFeeSet(uint256 maxFeeBps);
    event DefaultFeeSet(uint256 defaultFeeBps);
    event Rescued(address indexed token, address indexed to, uint256 amount, uint256 id);

    error Reentrancy();
    error Expired();
    error FeeTooHigh();
    error BadConfig();
    error BadValue();
    error BadPath();
    error BadVenueTarget();
    error CapExceeded(address token);
    error TooLittleReceived(uint256 got, uint256 min);
    error RouterBalanceChanged(address token);
    error VenueError(uint256 code);
    error NotInCall();
    error ZeroAmount();

    // ---------------------------------------------------------------- storage (append only; shrink __gap to add)
    /// @notice Where fees go. Owner-set, never zero.
    address public feeRecipient;
    /// @notice Highest feeBps a call may use. Owner-set, at most FEE_BPS_CEILING.
    uint256 public maxFeeBps;
    /// @notice The fee Warhol charges unless the server is told otherwise. At most maxFeeBps.
    uint256 public defaultFeeBps;
    /// @dev 0 or 1 = idle, 2 = inside a call.
    uint256 private _lock;
    /// @dev Per-move cap per token (address(0) = BNB); 0 = no cap.
    mapping(address => uint256) private _caps;
    /// @dev ERC-4626 vaults this router deposits into (owner-managed allowlist).
    EnumerableSet.AddressSet private _vaultSet;
    /// @notice Venue targets (vToken, Aave asset, 42 market, Four.meme or Flap coin, vault) the owner has refused.
    mapping(address => bool) public isBlocked;
    uint256[43] private __gap;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Set up the proxy once: owner, fee recipient, max fee (at most 1%) and the starting vault allowlist.
    function initialize(address owner_, address feeRecipient_, uint256 maxFeeBps_, address[] calldata vaultList_) external initializer {
        if (owner_ == address(0)) revert BadConfig();
        __Ownable_init(owner_);
        _lock = 1;
        _setFeeRecipient(feeRecipient_);
        _setMaxFee(maxFeeBps_);
        for (uint256 i; i < vaultList_.length; ++i) {
            if (!_setVault(vaultList_[i], true)) revert BadConfig();
        }
    }

    // ---------------------------------------------------------------- views
    /// @notice Same as feeRecipient (the name used by the first design and by Warhol's server).
    function FEE_RECIPIENT() external view returns (address) { return feeRecipient; }
    /// @notice Same as maxFeeBps.
    function MAX_FEE_BPS() external view returns (uint256) { return maxFeeBps; }
    function isVault(address v) public view returns (bool) { return _vaultSet.contains(v); }
    function vaults() external view returns (address[] memory) { return _vaultSet.values(); }
    function version() external pure virtual returns (uint256) { return 2; }

    // ---------------------------------------------------------------- guards
    modifier nonReentrant() {
        if (_lock == 2) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier checked(uint256 deadline, uint16 feeBps) {
        if (block.timestamp > deadline) revert Expired();
        if (feeBps > maxFeeBps) revert FeeTooHigh();
        _;
    }

    /// BNB arrives only in the middle of one of this router's own calls (a venue paying out or refunding, or WBNB
    /// unwrapping); the end-of-call balance check makes sure it is all passed on.
    receive() external payable {
        if (_lock != 2) revert NotInCall();
    }

    /// @notice Per-move cap for a token (address(0) = BNB); type(uint256).max when none is set.
    function capOf(address token) public view returns (uint256) {
        uint256 c = _caps[token];
        return c == 0 ? type(uint256).max : c;
    }

    function _target(address t) private view {
        if (isBlocked[t]) revert BadVenueTarget();
    }

    // ================================================================ owner (no pause; no way to pull from users)
    /// @notice Allow or remove an ERC-4626 vault. Adding needs a contract with code.
    function setVault(address vault, bool allowed) external onlyOwner nonReentrant {
        if (!_setVault(vault, allowed)) revert BadConfig();
    }

    function _setVault(address vault, bool allowed) private returns (bool changed) {
        if (allowed && vault.code.length == 0) return false;
        changed = allowed ? _vaultSet.add(vault) : _vaultSet.remove(vault);
        if (changed) emit VaultSet(vault, allowed);
    }

    /// @notice Refuse (or allow again) one venue target: a vToken, an Aave asset, a 42 market, a coin, a vault.
    function setBlocked(address target, bool blocked) external onlyOwner nonReentrant {
        isBlocked[target] = blocked;
        emit TargetBlocked(target, blocked);
    }

    /// @notice Per-move cap for a token (address(0) = BNB); 0 clears it.
    function setCap(address token, uint256 cap) external onlyOwner nonReentrant {
        _caps[token] = cap;
        emit CapSet(token, cap);
    }

    function setFeeRecipient(address to) external onlyOwner nonReentrant { _setFeeRecipient(to); }

    function _setFeeRecipient(address to) private {
        if (to == address(0) || to == address(this)) revert BadConfig();
        emit FeeRecipientSet(feeRecipient, to);
        feeRecipient = to;
    }

    /// @notice Highest fee a call may use; never above FEE_BPS_CEILING. Lowers the default fee with it if needed.
    function setMaxFee(uint256 bps) external onlyOwner nonReentrant { _setMaxFee(bps); }

    function _setMaxFee(uint256 bps) private {
        if (bps > FEE_BPS_CEILING) revert FeeTooHigh();
        maxFeeBps = bps;
        emit MaxFeeSet(bps);
        if (defaultFeeBps > bps) { defaultFeeBps = bps; emit DefaultFeeSet(bps); }
    }

    function setDefaultFee(uint256 bps) external onlyOwner nonReentrant {
        if (bps > maxFeeBps) revert FeeTooHigh();
        defaultFeeBps = bps;
        emit DefaultFeeSet(bps);
    }

    /// @notice Sweep an ERC-20 that sits in the router (sent to it by mistake). It can only ever take what the router
    ///         itself holds, never a user's balance or allowance, and never inside a move (shared lock).
    function rescue(address token, address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0) || token == address(0)) revert BadValue();
        token.safeTransfer(to, amount);
        emit Rescued(token, to, amount, 0);
    }

    /// @notice Sweep BNB that sits in the router (only possible by force-sending it, since receive() refuses BNB).
    function rescueNative(address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert BadValue();
        to.sendNative(amount);
        emit Rescued(address(0), to, amount, 0);
    }

    /// @notice Sweep 42 outcome tokens (ERC-6909) that sit in the router.
    function rescueERC6909(address market, uint256 id, address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert BadValue();
        if (!IFTMarket(market).transfer(to, id, amount)) revert BadValue();
        emit Rescued(market, to, amount, id);
    }

    /// Upgrades: owner only (Upgraded is emitted by ERC-1967), and never in the middle of a move.
    function _authorizeUpgrade(address) internal view override onlyOwner {
        if (_lock == 2) revert Reentrancy();
    }

    function _cap(address token, uint256 amount) private view {
        if (amount > capOf(token)) revert CapExceeded(token);
    }

    // ---------------------------------------------------------------- balance bookkeeping
    /// Router balances at the start of a call: BNB (less this call's msg.value) and up to three ERC-20s.
    struct Snap { uint256 bnb; address[3] t; uint256[3] b; }

    function _snap(address a, address b, address c) private view returns (Snap memory s) {
        s.bnb = address(this).balance - msg.value;
        s.t = [a, b, c];
        for (uint256 i; i < 3; ++i) if (s.t[i] != address(0)) s.b[i] = s.t[i].balanceOf(address(this));
    }

    /// Rule 4: the router ends every call holding exactly what it held before it.
    function _settle(Snap memory s) private view {
        if (address(this).balance != s.bnb) revert RouterBalanceChanged(address(0));
        for (uint256 i; i < 3; ++i) {
            if (s.t[i] != address(0) && s.t[i].balanceOf(address(this)) != s.b[i]) revert RouterBalanceChanged(s.t[i]);
        }
    }

    function _bal(address token, address who) private view returns (uint256) {
        return token == address(0) ? who.balance : token.balanceOf(who);
    }

    function _feeOf(uint256 amount, uint16 feeBps) private pure returns (uint256) {
        return amount * feeBps / BPS;
    }

    /// Takes `amount` of `token` (address(0) = BNB, which must be exactly msg.value) from msg.sender only. The fee goes
    /// from msg.sender straight to feeRecipient; the rest comes to the router. Returns what the router actually got.
    function _pullIn(address token, uint256 amount, uint16 feeBps) private returns (uint256 net, uint256 fee) {
        if (amount == 0) revert ZeroAmount();
        _cap(token, amount);
        fee = _feeOf(amount, feeBps);
        if (token == address(0)) {
            if (msg.value != amount) revert BadValue();
            if (fee != 0) feeRecipient.sendNative(fee);
            net = amount - fee;
        } else {
            if (msg.value != 0) revert BadValue();
            if (fee != 0) token.safeTransferFrom(msg.sender, feeRecipient, fee);
            uint256 before = token.balanceOf(address(this));
            token.safeTransferFrom(msg.sender, address(this), amount - fee);
            net = token.balanceOf(address(this)) - before;
        }
    }

    /// Pays `gross` of `token` (held by the router for this call only) out: the fee to feeRecipient, the rest to
    /// `to`. Returns what `to` actually received (measured, so transfer-tax coins are counted honestly).
    function _payOut(address token, uint256 gross, uint16 feeBps, address to) private returns (uint256 got, uint256 fee) {
        _cap(token, gross);
        fee = _feeOf(gross, feeBps);
        uint256 before = _bal(token, to);
        if (token == address(0)) {
            if (fee != 0) feeRecipient.sendNative(fee);
            to.sendNative(gross - fee);
        } else {
            if (fee != 0) token.safeTransfer(feeRecipient, fee);
            token.safeTransfer(to, gross - fee);
        }
        got = _bal(token, to) - before;
    }

    function _min(uint256 got, uint256 minOut) private pure {
        if (got < minOut || got == 0) revert TooLittleReceived(got, minOut);
    }

    function _emit(Action a, address venue, address tin, uint256 ain, address tout, uint256 aout, uint256 fee) private {
        emit Routed(msg.sender, uint8(a), venue, tin, ain, tout, aout, fee);
    }

    // ================================================================ PancakeSwap
    /// @notice Swap exact-in on PancakeSwap V2. tokenIn/tokenOut address(0) = BNB (the path then starts/ends with WBNB).
    ///         Output goes straight from PancakeSwap to msg.sender. Fee from the input.
    function swapV2(address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut, address[] calldata path, uint16 feeBps, uint256 deadline)
        external payable nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        uint256 n = path.length;
        if (n < 2 || n > 5 || tokenIn == tokenOut) revert BadPath();
        if (path[0] != (tokenIn == address(0) ? WBNB : tokenIn) || path[n - 1] != (tokenOut == address(0) ? WBNB : tokenOut)) revert BadPath();
        Snap memory s = _snap(tokenIn, tokenOut, WBNB);
        (uint256 net, uint256 fee) = _pullIn(tokenIn, amountIn, feeBps);
        uint256 before = _bal(tokenOut, msg.sender);
        if (tokenIn == address(0)) {
            IPancakeV2Router(PANCAKE_V2_ROUTER).swapExactETHForTokensSupportingFeeOnTransferTokens{value: net}(minOut, path, msg.sender, deadline);
        } else {
            tokenIn.forceApprove(PANCAKE_V2_ROUTER, net);
            if (tokenOut == address(0)) {
                IPancakeV2Router(PANCAKE_V2_ROUTER).swapExactTokensForETHSupportingFeeOnTransferTokens(net, minOut, path, msg.sender, deadline);
            } else {
                IPancakeV2Router(PANCAKE_V2_ROUTER).swapExactTokensForTokensSupportingFeeOnTransferTokens(net, minOut, path, msg.sender, deadline);
            }
            tokenIn.forceApprove(PANCAKE_V2_ROUTER, 0);
        }
        got = _bal(tokenOut, msg.sender) - before;
        _min(got, minOut);
        _cap(tokenOut, got);
        _settle(s);
        _emit(Action.SwapV2, PANCAKE_V2_ROUTER, tokenIn, amountIn, tokenOut, got, fee);
    }

    /// @notice Swap exact-in on PancakeSwap V3 (SmartRouter exactInput, single or multi hop). `path` is the packed V3
    ///         path (token, fee, token, ...); it must start at tokenIn and end at tokenOut (WBNB for BNB).
    ///         BNB in is wrapped by the router; BNB out comes back as WBNB, is unwrapped and forwarded in the same call.
    function swapV3(address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut, bytes calldata path, uint16 feeBps, uint256 deadline)
        external payable nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        if (tokenIn == tokenOut || path.length < 43 || (path.length - 20) % 23 != 0 || path.length > 20 + 23 * 4) revert BadPath();
        if (address(bytes20(path[:20])) != (tokenIn == address(0) ? WBNB : tokenIn)) revert BadPath();
        if (address(bytes20(path[path.length - 20:])) != (tokenOut == address(0) ? WBNB : tokenOut)) revert BadPath();
        Snap memory s = _snap(tokenIn, tokenOut, WBNB);
        (uint256 net, uint256 fee) = _pullIn(tokenIn, amountIn, feeBps);
        address payToken = tokenIn;
        if (tokenIn == address(0)) { IWBNB(WBNB).deposit{value: net}(); payToken = WBNB; }
        payToken.forceApprove(PANCAKE_V3_SMART_ROUTER, net);
        if (tokenOut == address(0)) {
            uint256 w0 = WBNB.balanceOf(address(this));
            IPancakeSmartRouter(PANCAKE_V3_SMART_ROUTER).exactInput(IPancakeSmartRouter.ExactInputParams(path, address(this), net, minOut));
            uint256 w = WBNB.balanceOf(address(this)) - w0;
            IWBNB(WBNB).withdraw(w);
            (got,) = _payOut(address(0), w, 0, msg.sender);
        } else {
            uint256 before = tokenOut.balanceOf(msg.sender);
            IPancakeSmartRouter(PANCAKE_V3_SMART_ROUTER).exactInput(IPancakeSmartRouter.ExactInputParams(path, msg.sender, net, minOut));
            got = tokenOut.balanceOf(msg.sender) - before;
        }
        payToken.forceApprove(PANCAKE_V3_SMART_ROUTER, 0);
        _min(got, minOut);
        _cap(tokenOut, got);
        _settle(s);
        _emit(Action.SwapV3, PANCAKE_V3_SMART_ROUTER, tokenIn, amountIn, tokenOut, got, fee);
    }

    // ================================================================ Four.meme (bonding curve)
    /// Four.meme's own registry: the manager's record of the coin. Returns the quote token (address(0) = BNB).
    function _fourQuote(address token) private view returns (address quote) {
        (bool ok, bytes memory r) = FOUR_TOKEN_MANAGER2.staticcall(abi.encodeWithSignature("_tokenInfos(address)", token));
        if (!ok || r.length < 13 * 32) revert BadVenueTarget();
        address base;
        (base, quote) = abi.decode(r, (address, address));
        if (base != token || token == address(0)) revert BadVenueTarget();
        _target(token);
    }

    /// @notice Buy a Four.meme coin on its curve. amountIn is what the user pays (BNB as msg.value, or the coin's quote
    ///         ERC-20); `funds` is what goes into the curve (at most amountIn less the fee; anything unspent is
    ///         refunded in the same call). Coins go straight from Four.meme to msg.sender. Fee from the input.
    function fourBuy(address token, uint256 amountIn, uint256 funds, uint256 minOut, uint16 feeBps, uint256 deadline)
        external payable nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address quote = _fourQuote(token);
        Snap memory s = _snap(quote, token, address(0));
        (uint256 net, uint256 fee) = _pullIn(quote, amountIn, feeBps);
        if (funds == 0 || funds > net) revert BadValue();
        uint256 before = token.balanceOf(msg.sender);
        if (quote == address(0)) {
            IFourTokenManager2(FOUR_TOKEN_MANAGER2).buyTokenAMAP{value: net}(token, msg.sender, funds, minOut);
        } else {
            quote.forceApprove(FOUR_TOKEN_MANAGER2, net);
            IFourTokenManager2(FOUR_TOKEN_MANAGER2).buyTokenAMAP(token, msg.sender, funds, minOut);
            quote.forceApprove(FOUR_TOKEN_MANAGER2, 0);
        }
        got = token.balanceOf(msg.sender) - before;
        _min(got, minOut);
        uint256 refund = quote == address(0) ? address(this).balance - s.bnb : quote.balanceOf(address(this)) - s.b[0];
        if (refund != 0) _payOut(quote, refund, 0, msg.sender);
        _settle(s);
        _emit(Action.FourBuy, FOUR_TOKEN_MANAGER2, quote, amountIn - refund, token, got, fee);
    }

    /// @notice Sell a Four.meme coin back to its curve (amount in whole multiples of 1e9, Four.meme's rule). The coin is
    ///         pulled from msg.sender, sold, and the proceeds are passed on in the same call. Fee from the output.
    function fourSell(address token, uint256 amount, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address quote = _fourQuote(token);
        Snap memory s = _snap(quote, token, address(0));
        (uint256 net,) = _pullIn(token, amount, 0);
        uint256 q0 = _bal(quote, address(this));
        token.forceApprove(FOUR_TOKEN_MANAGER2, net);
        IFourTokenManager2(FOUR_TOKEN_MANAGER2).sellToken(token, net);
        token.forceApprove(FOUR_TOKEN_MANAGER2, 0);
        uint256 fee;
        (got, fee) = _payOut(quote, _bal(quote, address(this)) - q0, feeBps, msg.sender);
        _min(got, minOut);
        _settle(s);
        _emit(Action.FourSell, FOUR_TOKEN_MANAGER2, token, amount, quote, got, fee);
    }

    // ================================================================ Flap (bonding curve)
    /// @notice Buy a Flap coin with BNB (quote address(0), msg.value) or an ERC-20 quote. The Portal pays the router,
    ///         which forwards everything to msg.sender in the same call. Fee from the input.
    function flapBuy(address token, address quote, uint256 amountIn, uint256 minOut, uint16 feeBps, uint256 deadline)
        external payable nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        if (token == address(0) || token == quote) revert BadVenueTarget();
        _target(token);
        Snap memory s = _snap(quote, token, address(0));
        (uint256 net, uint256 fee) = _pullIn(quote, amountIn, feeBps);
        uint256 t0 = token.balanceOf(address(this));
        if (quote != address(0)) quote.forceApprove(FLAP_PORTAL, net);
        IFlapPortal(FLAP_PORTAL).swapExactInput{value: quote == address(0) ? net : 0}(IFlapPortal.ExactInputParams(quote, token, net, minOut, ""));
        if (quote != address(0)) quote.forceApprove(FLAP_PORTAL, 0);
        (got,) = _payOut(token, token.balanceOf(address(this)) - t0, 0, msg.sender);
        _min(got, minOut);
        _settle(s);
        _emit(Action.FlapBuy, FLAP_PORTAL, quote, amountIn, token, got, fee);
    }

    /// @notice Sell a Flap coin for its quote (BNB = address(0)). Fee from the output.
    function flapSell(address token, address quote, uint256 amount, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        if (token == address(0) || token == quote) revert BadVenueTarget();
        _target(token);
        Snap memory s = _snap(quote, token, address(0));
        (uint256 net,) = _pullIn(token, amount, 0);
        uint256 q0 = _bal(quote, address(this));
        token.forceApprove(FLAP_PORTAL, net);
        IFlapPortal(FLAP_PORTAL).swapExactInput(IFlapPortal.ExactInputParams(token, quote, net, 0, ""));
        token.forceApprove(FLAP_PORTAL, 0);
        uint256 fee;
        (got, fee) = _payOut(quote, _bal(quote, address(this)) - q0, feeBps, msg.sender);
        _min(got, minOut);
        _settle(s);
        _emit(Action.FlapSell, FLAP_PORTAL, token, amount, quote, got, fee);
    }

    // ================================================================ 42 (event markets, ERC-6909 outcome tokens)
    /// 42's own registry: the router knows its markets. Returns the market's collateral.
    function _ftMarket(address market) private view returns (address collateral) {
        try IFTRouter(FT_ROUTER).isMarketVersion(market) returns (uint8 v) {
            if (v == 0) revert BadVenueTarget();
        } catch {
            revert BadVenueTarget();
        }
        _target(market);
        collateral = IFTMarket(market).collateral();
    }

    /// @notice Buy outcome `tokenId` of a 42 market with its collateral (USDT). Outcome tokens go from 42 straight to
    ///         msg.sender. (guess, maxIter, eps) seed 42's on-chain solver (its dataGuess). Fee from the input.
    function ftBuy(address market, uint256 tokenId, uint256 amountIn, uint256 minOut, uint256 guess, uint256 maxIter, uint256 eps, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address col = _ftMarket(market);
        Snap memory s = _snap(col, address(0), address(0));
        uint256 ot0 = IFTMarket(market).balanceOf(address(this), tokenId);
        (uint256 net, uint256 fee) = _pullIn(col, amountIn, feeBps);
        uint256 before = IFTMarket(market).balanceOf(msg.sender, tokenId);
        col.forceApprove(FT_ROUTER, net);
        IFTRouter(FT_ROUTER).swap(market, msg.sender, tokenId, IFTRouter.SwapParams(true, net, true, minOut), "", abi.encode(guess, maxIter, eps), address(0), 0);
        col.forceApprove(FT_ROUTER, 0);
        got = IFTMarket(market).balanceOf(msg.sender, tokenId) - before;
        _min(got, minOut);
        // 42's solver may take a little less than offered: hand the rest back in the same call
        uint256 refund = col.balanceOf(address(this)) - s.b[0];
        if (refund != 0) col.safeTransfer(msg.sender, refund);
        if (IFTMarket(market).balanceOf(address(this), tokenId) != ot0) revert RouterBalanceChanged(market);
        _settle(s);
        _emit(Action.FortyTwoBuy, FT_ROUTER, col, amountIn - refund, market, got, fee);
    }

    /// Pulls `amount` of outcome `id` from msg.sender (ERC-6909 transferFrom: needs the user's approval or operator).
    function _ftPull(address market, uint256 id, uint256 amount) private {
        if (amount == 0) revert ZeroAmount();
        if (!IFTMarket(market).transferFrom(msg.sender, address(this), id, amount)) revert BadVenueTarget();
    }

    /// @notice Sell outcome tokens back to a 42 market's curve. Fee from the output.
    function ftSell(address market, uint256 tokenId, uint256 amount, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address col = _ftMarket(market);
        Snap memory s = _snap(col, address(0), address(0));
        uint256 ot0 = IFTMarket(market).balanceOf(address(this), tokenId);
        _ftPull(market, tokenId, amount);
        uint256 c0 = col.balanceOf(address(this));
        IFTMarket(market).approve(FT_ROUTER, tokenId, amount);
        IFTRouter(FT_ROUTER).swap(market, address(this), tokenId, IFTRouter.SwapParams(false, amount, true, 0), "", "", address(0), 0);
        IFTMarket(market).approve(FT_ROUTER, tokenId, 0);
        uint256 fee;
        (got, fee) = _payOut(col, col.balanceOf(address(this)) - c0, feeBps, msg.sender);
        _min(got, minOut);
        if (IFTMarket(market).balanceOf(address(this), tokenId) != ot0) revert RouterBalanceChanged(market);
        _settle(s);
        _emit(Action.FortyTwoSell, FT_ROUTER, market, amount, col, got, fee);
    }

    /// @notice Claim a resolved 42 market: the winning outcome tokens are pulled from msg.sender, burned by the market,
    ///         and the payout is passed on in the same call. Fee from the output.
    function ftClaim(address market, uint256[] calldata tokenIds, uint256[] calldata amounts, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        uint256 n = tokenIds.length;
        if (n == 0 || n != amounts.length || n > MAX_FT_CLAIM_IDS) revert BadValue();
        address col = _ftMarket(market);
        Snap memory s = _snap(col, address(0), address(0));
        uint256[] memory ot0 = new uint256[](n);
        uint256 total = 0;
        for (uint256 i; i < n; ++i) {
            ot0[i] = IFTMarket(market).balanceOf(address(this), tokenIds[i]);
            _ftPull(market, tokenIds[i], amounts[i]);
            total += amounts[i];
        }
        uint256 c0 = col.balanceOf(address(this));
        IFTMarket(market).claim(address(this), tokenIds, amounts);
        uint256 fee;
        (got, fee) = _payOut(col, col.balanceOf(address(this)) - c0, feeBps, msg.sender);
        _min(got, minOut);
        for (uint256 i; i < n; ++i) if (IFTMarket(market).balanceOf(address(this), tokenIds[i]) != ot0[i]) revert RouterBalanceChanged(market);
        _settle(s);
        _emit(Action.FortyTwoClaim, market, market, total, col, got, fee);
    }

    // ================================================================ ERC-4626 vaults (owner-managed allowlist)
    /// @notice Deposit into an allowlisted ERC-4626 vault; shares are minted straight to msg.sender. Pay with the
    ///         vault's asset, or with BNB (msg.value) when the asset is WBNB. Fee from the input.
    function vaultDeposit(address vault, uint256 amountIn, uint256 minShares, uint16 feeBps, uint256 deadline)
        external payable nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        if (!isVault(vault)) revert BadVenueTarget();
        _target(vault);
        address asset = IERC4626Min(vault).asset();
        bool bnb = msg.value != 0;
        if (bnb && asset != WBNB) revert BadValue();
        Snap memory s = _snap(asset, vault, address(0));
        (uint256 net, uint256 fee) = _pullIn(bnb ? address(0) : asset, amountIn, feeBps);
        if (bnb) IWBNB(WBNB).deposit{value: net}();
        _cap(asset, net);
        uint256 before = vault.balanceOf(msg.sender);
        asset.forceApprove(vault, net);
        IERC4626Min(vault).deposit(net, msg.sender);
        asset.forceApprove(vault, 0);
        got = vault.balanceOf(msg.sender) - before;
        _min(got, minShares);
        _settle(s);
        _emit(Action.VaultDeposit, vault, bnb ? address(0) : asset, amountIn, vault, got, fee);
    }

    /// @notice Redeem shares of an allowlisted ERC-4626 vault. Shares are pulled from msg.sender, redeemed to the
    ///         router and the assets passed on in the same call (as BNB when `toBnb` and the asset is WBNB). Fee from
    ///         the output. (Vaults with a cooldown, such as sUSDu, refuse redeem: not routable, see README.)
    function vaultRedeem(address vault, uint256 shares, uint256 minOut, bool toBnb, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        if (!isVault(vault)) revert BadVenueTarget();
        _target(vault);
        address asset = IERC4626Min(vault).asset();
        if (toBnb && asset != WBNB) revert BadValue();
        Snap memory s = _snap(asset, vault, address(0));
        (uint256 net,) = _pullIn(vault, shares, 0);
        uint256 a0 = asset.balanceOf(address(this));
        IERC4626Min(vault).redeem(net, address(this), address(this));
        uint256 out = asset.balanceOf(address(this)) - a0;
        address outToken = asset;
        if (toBnb) { IWBNB(WBNB).withdraw(out); outToken = address(0); }
        uint256 fee;
        (got, fee) = _payOut(outToken, out, feeBps, msg.sender);
        _min(got, minOut);
        _settle(s);
        _emit(Action.VaultRedeem, vault, vault, shares, outToken, got, fee);
    }

    // ================================================================ Venus core pool
    /// Venus's own registry: the comptroller lists the market. Returns the underlying (vBNB has none: refused).
    function _venusMarket(address vToken) private view returns (address underlying) {
        (bool ok, bytes memory r) = VENUS_COMPTROLLER.staticcall(abi.encodeWithSignature("markets(address)", vToken));
        if (!ok || r.length < 32 || !abi.decode(r, (bool))) revert BadVenueTarget();
        _target(vToken);
        underlying = IVToken(vToken).underlying();
    }

    /// @notice Supply to a Venus core-pool market: vTokens are minted straight to msg.sender (mintBehalf). Fee from the input.
    function venusSupply(address vToken, uint256 amountIn, uint256 minVTokens, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address u = _venusMarket(vToken);
        Snap memory s = _snap(u, vToken, address(0));
        (uint256 net, uint256 fee) = _pullIn(u, amountIn, feeBps);
        uint256 before = vToken.balanceOf(msg.sender);
        u.forceApprove(vToken, net);
        uint256 err = IVToken(vToken).mintBehalf(msg.sender, net);
        if (err != 0) revert VenueError(err);
        u.forceApprove(vToken, 0);
        got = vToken.balanceOf(msg.sender) - before;
        _min(got, minVTokens);
        _settle(s);
        _emit(Action.VenusSupply, vToken, u, amountIn, vToken, got, fee);
    }

    /// @notice Redeem vTokens for the underlying: vTokens are pulled from msg.sender, redeemed, and the underlying is
    ///         passed on in the same call. Fee from the output.
    function venusRedeem(address vToken, uint256 vAmount, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address u = _venusMarket(vToken);
        Snap memory s = _snap(u, vToken, address(0));
        (uint256 net,) = _pullIn(vToken, vAmount, 0);
        uint256 u0 = u.balanceOf(address(this));
        uint256 err = IVToken(vToken).redeem(net);
        if (err != 0) revert VenueError(err);
        uint256 fee;
        (got, fee) = _payOut(u, u.balanceOf(address(this)) - u0, feeBps, msg.sender);
        _min(got, minOut);
        _settle(s);
        _emit(Action.VenusRedeem, vToken, vToken, vAmount, u, got, fee);
    }

    // ================================================================ Aave v3
    /// Aave's own registry: the pool's reserve record for the asset. Returns its aToken.
    function _aToken(address asset) private view returns (address aToken) {
        (bool ok, bytes memory r) = AAVE_POOL.staticcall(abi.encodeWithSignature("getReserveAToken(address)", asset));
        if (ok && r.length >= 32) aToken = abi.decode(r, (address));
        if (aToken == address(0)) revert BadVenueTarget();
        _target(asset);
    }

    /// @notice Supply to Aave v3: aTokens go straight to msg.sender (onBehalfOf). Fee from the input.
    function aaveSupply(address asset, uint256 amountIn, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address aToken = _aToken(asset);
        Snap memory s = _snap(asset, aToken, address(0));
        (uint256 net, uint256 fee) = _pullIn(asset, amountIn, feeBps);
        uint256 before = aToken.balanceOf(msg.sender);
        asset.forceApprove(AAVE_POOL, net);
        IAavePool(AAVE_POOL).supply(asset, net, msg.sender, 0);
        asset.forceApprove(AAVE_POOL, 0);
        got = aToken.balanceOf(msg.sender) - before;
        _min(got, minOut);
        _settle(s);
        _emit(Action.AaveSupply, AAVE_POOL, asset, amountIn, aToken, got, fee);
    }

    /// @notice Withdraw from Aave v3: `amount` of aTokens is pulled from msg.sender, withdrawn to the router and passed
    ///         on in the same call. Fee from the output.
    function aaveWithdraw(address asset, uint256 amount, uint256 minOut, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        address aToken = _aToken(asset);
        Snap memory s = _snap(asset, address(0), address(0));
        if (amount == 0) revert ZeroAmount();
        aToken.safeTransferFrom(msg.sender, address(this), amount);
        uint256 u0 = asset.balanceOf(address(this));
        // aTokens move in scaled units, so the router may hold a wei more or less than `amount`: withdraw everything it
        // holds. It starts with none unless someone sent it some; such a gift goes to this caller rather than letting a
        // dust donation block every later withdrawal.
        IAavePool(AAVE_POOL).withdraw(asset, type(uint256).max, address(this));
        if (aToken.balanceOf(address(this)) != 0) revert RouterBalanceChanged(aToken);
        uint256 fee;
        (got, fee) = _payOut(asset, asset.balanceOf(address(this)) - u0, feeBps, msg.sender);
        _min(got, minOut);
        _settle(s);
        _emit(Action.AaveWithdraw, AAVE_POOL, aToken, amount, asset, got, fee);
    }

    // ================================================================ send
    /// @notice Send a token (or BNB as msg.value, token address(0)) from msg.sender to `to`. The router never holds it:
    ///         the token goes from msg.sender straight to `to`. Fee from the input.
    function send(address token, address to, uint256 amount, uint16 feeBps, uint256 deadline)
        external payable nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        if (to == address(0) || to == address(this)) revert BadValue();
        if (amount == 0) revert ZeroAmount();
        _cap(token, amount);
        Snap memory s = _snap(token, address(0), address(0));
        uint256 fee = _feeOf(amount, feeBps);
        if (token == address(0)) {
            if (msg.value != amount) revert BadValue();
            if (fee != 0) feeRecipient.sendNative(fee);
            uint256 before = to.balance;
            to.sendNative(amount - fee);
            got = to.balance - before;
        } else {
            if (msg.value != 0) revert BadValue();
            if (fee != 0) token.safeTransferFrom(msg.sender, feeRecipient, fee);
            uint256 before = token.balanceOf(to);
            token.safeTransferFrom(msg.sender, to, amount - fee);
            got = token.balanceOf(to) - before;
        }
        _settle(s);
        _emit(Action.Send, to, token, amount, token, got, fee);
    }

    // ================================================================ Aster (version 2)
    /// @notice Move USDT from msg.sender into msg.sender's own Aster futures account: the vault's depositFor credits
    ///         the address named in the call (msg.sender, never anyone else) with broker 0 (futures). The router holds
    ///         the USDT only inside this call. Fee from the input. Withdrawals are paid by Aster itself, not routed.
    function asterDeposit(uint256 amount, uint16 feeBps, uint256 deadline)
        external nonReentrant checked(deadline, feeBps) returns (uint256 got)
    {
        Snap memory s = _snap(USDT, address(0), address(0));
        uint256 fee;
        (got, fee) = _pullIn(USDT, amount, feeBps);
        USDT.forceApprove(ASTER_VAULT, got);
        IAsterVault(ASTER_VAULT).depositFor(USDT, msg.sender, got, 0);
        USDT.forceApprove(ASTER_VAULT, 0);
        _settle(s);
        _emit(Action.AsterDeposit, ASTER_VAULT, USDT, amount, USDT, got, fee);
    }
}
