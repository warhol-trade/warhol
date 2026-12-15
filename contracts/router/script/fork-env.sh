#!/bin/sh
# Prints `export ...` lines with live picks for the fork tests (read-only: chain reads and 42's public API).
# Usage: eval "$(sh script/fork-env.sh)" && forge test --match-contract ForkTest
set -e
R=${BSC_RPC_URL:-https://bsc-rpc.publicnode.com}
echo "export BSC_RPC_URL=$R"
B=$(cast block-number --rpc-url "$R")
HELPER=0xF251F83e40a78868FcfA3FA4599Dad6494E46034
# a Four.meme coin created in the last ~20 minutes, priced in BNB, still on its curve
for t in $(cast logs --from-block $((B-1500)) --to-block "$B" --address 0x5c952063c7fc8610FFDB798152D69F0B9550762b \
  "TokenCreate(address,address,uint256,string,string,uint256,uint256,uint256)" --rpc-url "$R" --json |
  python3 -c "import json,sys; [print('0x'+l['data'][90:130]) for l in json.load(sys.stdin)[::-1][:10]]"); do
  info=$(cast call $HELPER "getTokenInfo(address)(uint256,address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,bool)" "$t" --rpc-url "$R" | sed 's/ \[.*\]//' | tr '\n' ' ')
  set -- $info
  if [ "$1" = "2" ] && [ "$3" = "0x0000000000000000000000000000000000000000" ] && [ "${12}" = "false" ]; then echo "export FOUR_TOKEN=$t"; break; fi
done
# a Four.meme coin that pays a cut of every buy to its token contract (Four's tryBuy over-quotes it by about 9%),
# found on 15 Dec 2026; used by the quote-probe fork test while it is still on its curve
TAX=0x455F02cDEAC38FA917a8B750F89904d8A22Fffff
if [ "$(cast call $HELPER "getTokenInfo(address)(uint256,address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,bool)" $TAX --rpc-url "$R" | tail -1)" = "false" ]; then echo "export FOUR_TAX_TOKEN=$TAX"; fi
# a Flap coin on its curve (the Portal quotes it)
for t in $(cast logs --from-block $((B-3000)) --to-block "$B" --address 0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0 \
  "TokenCreated(uint256,address,uint256,address,string,string,string)" --rpc-url "$R" --json |
  python3 -c "import json,sys; [print('0x'+l['data'][218:258]) for l in json.load(sys.stdin)[::-1][:10]]"); do
  if cast call 0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0 "quoteExactInput((address,address,uint256))(uint256)" \
    "(0x0000000000000000000000000000000000000000,$t,1000000000000000)" --rpc-url "$R" >/dev/null 2>&1; then echo "export FLAP_TOKEN=$t"; break; fi
done
# the busiest open 42 market, its first outcome
curl -s 'https://rest.ft.42.space/api/v1/markets?status=live&order=volume_24h&limit=1' |
  python3 -c "import json,sys; m=json.load(sys.stdin)['data'][0]; print('export FT_MARKET='+m['address']); print('export FT_TOKEN_ID='+m['outcomes'][0]['tokenId'])"
# a finalised 42 market with an unclaimed winner (for the claim test)
for M in $(curl -s 'https://rest.ft.42.space/api/v1/markets?status=finalised&limit=20' | python3 -c "import json,sys; [print(m['address']) for m in json.load(sys.stdin)['data']]"); do
  A=$(cast call "$M" "readState()((address,address,uint128,uint256,address,uint256,uint128,uint256,bool))" --rpc-url "$R" | tr -d '()' | awk -F', ' '{print $8}' | awk '{print $1}')
  for h in $(curl -s "https://rest.ft.42.space/api/v1/market-data/holders?market=$M&token_id=$A&limit=20" | python3 -c "import json,sys; [print(x['userAddress']) for x in json.load(sys.stdin).get('data',[])]"); do
    b=$(cast call "$M" 'balanceOf(address,uint256)(uint256)' "$h" "$A" --rpc-url "$R" | awk '{print $1}')
    if [ "$b" != "0" ]; then echo "export FT_CLAIM_MARKET=$M FT_CLAIM_ID=$A FT_CLAIM_HOLDER=$h"; exit 0; fi
  done
done
