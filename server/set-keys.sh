#!/bin/bash
# Asks for the keys the functions need and stores them on the server only. Press Enter to keep the current value.
set -euo pipefail
FILE=/opt/zypdrive/supabase/secrets.env
sudo touch "$FILE"; sudo chmod 600 "$FILE"
for name in RESEND_API_KEY DIDIT_API_KEY DIDIT_WEBHOOK_SECRET; do
  now=$(sudo grep -q "^$name=." "$FILE" && echo "already set" || echo "not set")
  read -rsp "$name ($now), paste and press Enter: " value; echo
  [ -z "$value" ] && continue
  if [[ ! "$value" =~ ^[A-Za-z0-9_.=+/-]+$ ]]; then echo "  That does not look like a key. Nothing was changed."; exit 1; fi
  sudo sed -i "/^$name=/d" "$FILE"
  printf '%s=%s\n' "$name" "$value" | sudo tee -a "$FILE" >/dev/null
  echo "  saved"
done
cd /opt/zypdrive/supabase && sudo docker compose up -d functions >/dev/null 2>&1 && echo "Done. The functions are using the new keys."
