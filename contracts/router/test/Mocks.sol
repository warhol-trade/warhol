// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract MockERC20 {
    string public name = "Mock";
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external { balanceOf[to] += a; }

    function approve(address s, uint256 a) external returns (bool) { allowance[msg.sender][s] = a; return true; }

    function transfer(address to, uint256 a) external returns (bool) { return _move(msg.sender, to, a); }

    function transferFrom(address f, address to, uint256 a) public virtual returns (bool) {
        uint256 al = allowance[f][msg.sender];
        require(al >= a, "allowance");
        if (al != type(uint256).max) allowance[f][msg.sender] = al - a;
        return _move(f, to, a);
    }

    function _move(address f, address to, uint256 a) internal returns (bool) {
        require(balanceOf[f] >= a, "balance");
        balanceOf[f] -= a;
        balanceOf[to] += a;
        return true;
    }
}

/// A token that, while being pulled by the router, tries to call the router again. It records what happened.
contract ReentrantToken is MockERC20 {
    address public target;
    bytes public payload;
    bytes4 public seen;
    bool public tried;

    function arm(address t, bytes calldata p) external { target = t; payload = p; }

    function transferFrom(address f, address to, uint256 a) public override returns (bool) {
        if (target != address(0) && !tried) {
            tried = true;
            (bool ok, bytes memory ret) = target.call(payload);
            if (!ok && ret.length >= 4) seen = bytes4(ret);
            if (ok) seen = 0xffffffff;
        }
        return super.transferFrom(f, to, a);
    }
}

/// Stand-in for PancakeSwap's V2 router, etched at its address in unit tests. Pays 2 out per 1 in.
/// mode: 0 honest, 1 pays the router instead of `to`, 2 pays half of the honest amount, 3 pulls one wei more than
/// it was given, 4 pulls from the user directly (as if it held an approval from them).
contract MockV2Router {
    // storage at the etched address: slot 0 = mode, slot 1 = victim
    uint256 public mode;
    address public victim;

    function setMode(uint256 m) external { mode = m; }
    function setVictim(address v) external { victim = v; }

    function _out(uint256 amountIn) internal view returns (uint256) { return mode == 2 ? amountIn : amountIn * 2; }

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 minOut, address[] calldata path, address to, uint256) external {
        MockERC20(path[0]).transferFrom(msg.sender, address(this), mode == 3 ? amountIn + 1 : amountIn);
        if (mode == 4) MockERC20(path[0]).transferFrom(victim, address(this), 1);
        uint256 out = _out(amountIn);
        require(out >= minOut || mode == 2, "v2 min");
        MockERC20(path[path.length - 1]).mint(mode == 1 ? msg.sender : to, out);
    }

    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256, address[] calldata path, address to, uint256) external payable {
        MockERC20(path[path.length - 1]).mint(mode == 1 ? msg.sender : to, _out(msg.value));
    }

    function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256, address[] calldata path, address to, uint256) external {
        MockERC20(path[0]).transferFrom(msg.sender, address(this), amountIn);
        (bool ok,) = (mode == 1 ? msg.sender : to).call{value: _out(amountIn)}("");
        require(ok, "eth");
    }

    receive() external payable {}
}
