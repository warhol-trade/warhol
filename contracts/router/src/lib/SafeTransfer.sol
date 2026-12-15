// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Minimal safe ERC-20 helpers (same semantics as OpenZeppelin SafeERC20: a call must succeed and return
///         nothing or `true`; the target must have code). Vendored to keep the router free of dependencies.
library SafeTransfer {
    error TransferFailed(address token);
    error ApproveFailed(address token);
    error NativeSendFailed();

    function _call(address token, bytes memory data) private returns (bool ok) {
        if (token.code.length == 0) return false;
        bytes memory ret;
        (ok, ret) = token.call(data);
        if (ok && ret.length != 0) ok = ret.length >= 32 && abi.decode(ret, (bool));
    }

    function safeTransfer(address token, address to, uint256 amount) internal {
        if (!_call(token, abi.encodeWithSelector(0xa9059cbb, to, amount))) revert TransferFailed(token);
    }

    function safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        if (!_call(token, abi.encodeWithSelector(0x23b872dd, from, to, amount))) revert TransferFailed(token);
    }

    /// @dev Sets the allowance to exactly `amount`, going through 0 first for tokens that require it.
    function forceApprove(address token, address spender, uint256 amount) internal {
        bytes memory data = abi.encodeWithSelector(0x095ea7b3, spender, amount);
        if (!_call(token, data)) {
            if (!_call(token, abi.encodeWithSelector(0x095ea7b3, spender, 0)) || !_call(token, data)) revert ApproveFailed(token);
        }
    }

    function balanceOf(address token, address who) internal view returns (uint256 b) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0x70a08231, who));
        if (!ok || ret.length < 32) revert TransferFailed(token);
        b = abi.decode(ret, (uint256));
    }

    function allowance(address token, address owner, address spender) internal view returns (uint256 a) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0xdd62ed3e, owner, spender));
        if (!ok || ret.length < 32) revert ApproveFailed(token);
        a = abi.decode(ret, (uint256));
    }

    function sendNative(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert NativeSendFailed();
    }
}
