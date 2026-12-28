#!/bin/bash
# Asks the backend to send any rent reminders that are due. Runs a few times a day from /etc/cron.d/zypdrive, so one
# failed run is made up for by the next. The key goes in through stdin, so it never shows in the process list.
set -euo pipefail
KEY=$(grep -m1 '^SERVICE_ROLE_KEY=' /opt/zypdrive/supabase/.env | cut -d= -f2- | tr -d '"')
echo "$(date -Is) $(printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$KEY" "$KEY" |
  curl -sS -m 140 -X POST -K - https://api.zypdrive.com/functions/v1/rent-reminders)"
