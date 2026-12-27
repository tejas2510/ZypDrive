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
  esac
}

for name in RESEND_API_KEY DIDIT_API_KEY DIDIT_WEBHOOK_SECRET; do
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
    echo "  Saved."
    break
  done
done
cd /opt/zypdrive/supabase && sudo docker compose up -d functions >/dev/null 2>&1 && echo "All three keys are in. You can go back to Claude."
