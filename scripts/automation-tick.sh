#!/bin/sh
# Runs due Warhol automations. On the server: ~/warhol/tick.sh, from cron every minute:
#   * * * * * flock -n /tmp/warhol-tick.lock /home/ubuntu/warhol/tick.sh >/dev/null 2>&1
KEY=$(grep -E "^INTERNAL_PROXY_KEY=" /home/ubuntu/warhol/shared/.env.local | cut -d= -f2-)
[ -n "$KEY" ] || exit 1
R=$(curl -s -m 70 -X POST -H "x-internal-key: $KEY" http://127.0.0.1:4410/api/internal/automations)
echo "$(date -u +%FT%TZ) $R" >> /home/ubuntu/warhol/tick.log
tail -n 2000 /home/ubuntu/warhol/tick.log > /home/ubuntu/warhol/tick.log.tmp && mv /home/ubuntu/warhol/tick.log.tmp /home/ubuntu/warhol/tick.log
