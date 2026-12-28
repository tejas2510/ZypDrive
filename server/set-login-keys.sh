#!/bin/bash
# Asks for the Cloudflare Turnstile and Google sign-in keys, checks each one, and stores them on the server only.
# A key that is already saved is kept when you press Enter. Nothing is switched on here: see README.md.
set -euo pipefail
FILE=/opt/zypdrive/supabase/.env

check() {
  case $1 in
    TURNSTILE_SITE_KEY)
      [[ $2 == 0x* && ${#2} -lt 30 ]] || { echo "  That is not the Site Key. It starts with 0x and is the shorter of the two."; return 1; }
      echo "  This one is public: $2" ;;
    TURNSTILE_SECRET)
      [[ $2 == 0x* && ${#2} -ge 30 ]] || { echo "  That is not the Secret Key. It starts with 0x and is the longer of the two."; return 1; }
      # Sent on stdin, so the key never shows up in the process list.
      ! printf 'secret=%s&response=test' "$2" | curl -s -m 20 -d @- https://challenges.cloudflare.com/turnstile/v0/siteverify | grep -q "invalid-input-secret" || { echo "  Cloudflare says this key is not valid."; return 1; } ;;
    GOOGLE_CLIENT_ID)
      [[ $2 == *.apps.googleusercontent.com ]] || { echo "  The Client ID ends in .apps.googleusercontent.com."; return 1; } ;;
    GOOGLE_CLIENT_SECRET)
      id=$(sudo sed -n 's/^GOOGLE_CLIENT_ID=//p' "$FILE")
      ! printf 'grant_type=authorization_code&code=test&redirect_uri=https://api.zypdrive.com/auth/v1/callback&client_id=%s&client_secret=%s' "$id" "$2" | curl -s -m 20 -d @- https://oauth2.googleapis.com/token | grep -q "invalid_client" || { echo "  Google says this secret does not belong to that Client ID."; return 1; } ;;
  esac
}

echo "Nothing shows while you paste. That is normal."
for name in TURNSTILE_SITE_KEY TURNSTILE_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET; do
  while true; do
    saved=$(sudo grep -q "^$name=." "$FILE" && echo yes || echo no)
    [ $saved = yes ] && hint="already saved, Enter keeps it" || hint="paste, then Enter"
    read -rsp "$name ($hint): " value; echo
    value=${value//[[:space:]]/}
    if [ -z "$value" ]; then [ $saved = yes ] && break; echo "  Nothing pasted. Try again."; continue; fi
    [[ $value =~ ^[A-Za-z0-9_.-]+$ ]] || { echo "  That does not look like a key. Try again."; continue; }
    check $name "$value" || continue
    sudo sed -i "/^$name=/d" "$FILE"
    # The file may not end with a new line.
    [ -z "$(sudo tail -c 1 "$FILE")" ] || echo | sudo tee -a "$FILE" >/dev/null
    printf '%s=%s\n' "$name" "$value" | sudo tee -a "$FILE" >/dev/null
    echo "  Saved."
    break
  done
done
echo "All four keys are in. You can go back to Claude."
