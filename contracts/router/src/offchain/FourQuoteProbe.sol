// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// NEVER DEPLOYED. Warhol's server puts this code at the user's own address in an eth_call (a state override) and
/// asks it to buy or sell on Four.meme exactly as the real move would, then reads how much actually arrived. That is
/// the true amount for coins whose transfers are taxed, which Four.meme's own quote helper (tryBuy / trySell) leaves
/// out. Nothing is sent: it only ever runs inside eth_call. Its runtime bytecode is copied into
/// packages/core/src/four-probe.ts (see the comment there for how to refresh it).
interface IERC20P {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

interface ITM2P {
    function buyTokenAMAP(address token, address to, uint256 funds, uint256 minAmount) external payable;
    function sellToken(address token, uint256 amount) external;
}

contract FourQuoteProbe {
    address constant TM2 = 0x5c952063c7fc8610FFDB798152D69F0B9550762b;

    /// Buys with `funds` into the curve, paying `value` BNB (BNB-quoted coins) or approving `funds` of `quote`.
    function buy(address token, address quote, uint256 funds, uint256 value) external returns (uint256 got) {
        uint256 b0 = IERC20P(token).balanceOf(address(this));
        if (quote != address(0)) IERC20P(quote).approve(TM2, funds);
        ITM2P(TM2).buyTokenAMAP{value: value}(token, address(this), funds, 0);
        got = IERC20P(token).balanceOf(address(this)) - b0;
    }

    /// Sells `amount` of the coin; returns the quote token (or BNB) that arrived.
    function sell(address token, address quote, uint256 amount) external returns (uint256 got) {
        uint256 q0 = quote == address(0) ? address(this).balance : IERC20P(quote).balanceOf(address(this));
        IERC20P(token).approve(TM2, amount);
        ITM2P(TM2).sellToken(token, amount);
        got = (quote == address(0) ? address(this).balance : IERC20P(quote).balanceOf(address(this))) - q0;
    }

    receive() external payable {}
}
