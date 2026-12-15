# Money paths on a BNB Chain fork (pretend money)

Runs Warhol's real code (cards, confirm, gas tank, USDT-to-BNB, autopilot, dip orders, sells) against a local fork.

1. Mac: `anvil --fork-url https://bsc-rpc.publicnode.com --port 8546 --chain-id 56 --silent`
2. Mac: `ssh -N -R 127.0.0.1:8546:127.0.0.1:8546 warhol` (the server reaches the fork)
3. Server: `node scripts/fork/gas-proxy.mjs` (answers gas price with mainnet's 0.05 gwei; anvil adds a 1 gwei tip)
4. Server, from a copy of the release: `EVM_RPC_BNB=http://127.0.0.1:8547 EVM_RPC_ONLY=1 npx tsx scripts/fork/money-paths.mts`

EVM_RPC_ONLY=1 drops every public RPC fallback, so nothing signed for the fork can reach mainnet. The script refuses to
run without it. Each run makes a fresh test user (label 'fork test'); its automations are paused at once so the real
scheduler never runs them, and the round runs here. Pick fresh recipients: well-known test keys have sweeper code on BNB Chain.
