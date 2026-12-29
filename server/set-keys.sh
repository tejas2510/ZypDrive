#!/bin/bash
# Asks for the keys the functions need, checks each one, and stores them on the server only.
# A key that is already saved is kept when you press Enter.
set -euo pipefail
FILE=/opt/zypdrive/supabase/secrets.env
sudo touch "$FILE"; sudo chmod 600 "$FILE"

# Keys go to curl on stdin, so they never show up in the process list.
get() { printf 'header = "%s"\n' "$2" | curl -s -m 20 -K - "$1" -w '\n%{http_code}'; }
check() {
  case $1 in
    RESEND_API_KEY)
      [[ $2 == re_* ]] || { echo "  Resend keys start with re_."; return 1; }
      # A sending-only key is refused here too, but with a different message.
      ! get https://api.resend.com/domains "Authorization: Bearer $2" | grep -q "API key is invalid" || { echo "  Resend says this key is not valid."; return 1; } ;;
    DIDIT_API_KEY)
      [ "$(get https://verification.didit.me/v3/billing/balance/ "x-api-key: $2" | tail -1)" = 200 ] || { echo "  Didit says this key is not valid."; return 1; } ;;
    DIDIT_WEBHOOK_SECRET)
      [[ $2 != re_* && ${#2} -ge 20 ]] || { echo "  That is not a signing secret."; return 1; }
      echo "  Ends in ${2: -4}. Didit shows the same last 4 characters next to the signing secret." ;;
    CASHFREE_CLIENT_SECRET)
      # The order does not exist, so the right keys get 404 and wrong ones get 401.
      local mode host id; id=$(sudo sed -n 's/^CASHFREE_CLIENT_ID=//p' "$FILE")
      for mode in live test; do
        [ $mode = live ] && host=api || host=sandbox
        [ "$(printf 'header = "x-client-id: %s"\nheader = "x-client-secret: %s"\nheader = "x-api-version: 2026-01-01"\n' "$id" "$2" |
          curl -s -m 20 -o /dev/null -K - "https://$host.cashfree.com/pg/orders/zyp_key_check" -w '%{http_code}')" = 404 ] || continue
        sudo sed -i '/^CASHFREE_MODE=/d' "$FILE"
        echo "CASHFREE_MODE=$mode" | sudo tee -a "$FILE" >/dev/null
        echo "  These are $mode keys."
        return 0
      done
      echo "  Cashfree says this App ID and secret key do not go together."; return 1 ;;
  esac
}

for name in RESEND_API_KEY DIDIT_API_KEY DIDIT_WEBHOOK_SECRET CASHFREE_CLIENT_ID CASHFREE_CLIENT_SECRET; do
  while true; do
    saved=$(sudo grep -q "^$name=." "$FILE" && echo yes || echo no)
    [ $saved = yes ] && hint="already saved, Enter keeps it" || hint="paste, then Enter"
    read -rsp "$name ($hint): " value; echo
    value=${value//[[:space:]]/}
    if [ -z "$value" ]; then [ $saved = yes ] && break; echo "  Nothing pasted. Try again."; continue; fi
    [[ $value =~ ^[A-Za-z0-9_.=+/-]+$ ]] || { echo "  That does not look like a key. Try again."; continue; }
    check $name "$value" || continue
    sudo sed -i "/^$name=/d" "$FILE"
    printf '%s=%s\n' "$name" "$value" | sudo tee -a "$FILE" >/dev/null
    # A new App ID needs its own secret key.
    [ $name = CASHFREE_CLIENT_ID ] && sudo sed -i '/^CASHFREE_CLIENT_SECRET=/d' "$FILE"
    echo "  Saved."
    break
  done
done
cd /opt/zypdrive/supabase && sudo docker compose up -d functions >/dev/null 2>&1 && echo "All keys are in. You can go back to Claude."
