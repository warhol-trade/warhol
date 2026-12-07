#!/bin/sh
# Runs due Warhol automations. Installed in crontab every 5 minutes; the key is read from .env.local at run time.
KEY=$(grep -E '^INTERNAL_PROXY_KEY=' /home/ubuntu/warhol-mcp/.env.local | cut -d= -f2- | tr -d '"')
[ -n "$KEY" ] || exit 1
curl -s -m 70 -X POST -H "x-internal-key: $KEY" https://warhol.trade/api/internal/automations >> /home/ubuntu/warhol-mcp/.automation-tick.log 2>&1
echo >> /home/ubuntu/warhol-mcp/.automation-tick.log
