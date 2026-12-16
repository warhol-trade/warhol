// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Only the venue functions the router calls. Signatures checked against the deployed contracts on BNB Chain
// (selectors read from the live bytecode) and the ABIs Warhol already uses in packages/core/src.

interface IWBNB {
    function deposit() external payable;
    function withdraw(uint256) external;
}

interface IPancakeV2Router {
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external;
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external payable;
    function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external;
}

/// PancakeSwap V3 SmartRouter (IV3SwapRouter: no deadline in the struct).
interface IPancakeSmartRouter {
    struct ExactInputParams { bytes path; address recipient; uint256 amountIn; uint256 amountOutMinimum; }
    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}

/// Four.meme TokenManager2 (four-meme-community/fourmeme-docs, contracts/interfaces/ITokenManager2.sol).
interface IFourTokenManager2 {
    function buyTokenAMAP(address token, address to, uint256 funds, uint256 minAmount) external payable;
    function sellToken(address token, uint256 amount) external;
}

/// Flap Portal (docs.flap.sh).
interface IFlapPortal {
    struct ExactInputParams { address inputToken; address outputToken; uint256 inputAmount; uint256 minOutputAmount; bytes permitData; }
    function swapExactInput(ExactInputParams calldata params) external payable returns (uint256 outputAmount);
}

/// 42 FTRouterProxy.
interface IFTRouter {
    struct SwapParams { bool isMint; uint256 amount; bool isExactIn; uint256 minOutOrMaxIn; }
    function swap(address market, address receiver, uint256 tokenId, SwapParams calldata params, bytes calldata dataSwap, bytes calldata dataGuess, address integrator, uint256 integratorFeeBps) external;
    function isMarketVersion(address market) external view returns (uint8);
}

/// A 42 market: its outcome tokens are ERC-6909 ids on the market contract.
interface IFTMarket {
    function collateral() external view returns (address);
    function balanceOf(address owner, uint256 id) external view returns (uint256);
    function allowance(address owner, address spender, uint256 id) external view returns (uint256);
    function transferFrom(address sender, address receiver, uint256 id, uint256 amount) external returns (bool);
    function transfer(address receiver, uint256 id, uint256 amount) external returns (bool);
    function approve(address spender, uint256 id, uint256 amount) external returns (bool);
    function claim(address receiver, uint256[] calldata tokenIds, uint256[] calldata otToBurn) external returns (uint256);
}

interface IERC4626Min {
    function asset() external view returns (address);
    function deposit(uint256 assets, address receiver) external returns (uint256 shares);
    function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets);
}

interface IVToken {
    function underlying() external view returns (address);
    function mintBehalf(address minter, uint256 mintAmount) external returns (uint256);
    function redeem(uint256 redeemTokens) external returns (uint256);
}

interface IAavePool {
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
}

/// Aster's deposit vault on BNB Chain: credits `forAddress`'s Aster account, pulling `amount` with transferFrom.
interface IAsterVault {
    function depositFor(address currency, address forAddress, uint256 amount, uint256 broker) external payable;
}
