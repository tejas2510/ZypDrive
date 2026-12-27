#!/bin/bash
# Runs on the server every 2 minutes. When main has new commits, it applies new database files and updates the
# functions. The repo is public, so no key is needed to read it.
set -euo pipefail
cd /opt/zypdrive
exec 9>.deploy.lock
flock -n 9 || exit 0
BRANCH=${1:-main}

git -C app fetch -q origin "$BRANCH"
NEW=$(git -C app rev-parse FETCH_HEAD)
[ "$NEW" = "$(cat .deployed 2>/dev/null || true)" ] && exit 0
git -C app checkout -q --detach "$NEW"
echo "$(date -Is) deploying ${NEW:0:7}"

db() { docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
db -c "CREATE SCHEMA IF NOT EXISTS deploy; CREATE TABLE IF NOT EXISTS deploy.migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
for file in app/supabase/migrations/*.sql; do
  name=$(basename "$file")
  [ -n "$(db -c "SELECT 1 FROM deploy.migrations WHERE name = '$name'")" ] && continue
  echo "  database: $name"
  # The file and its record go in together, so a failed file is never marked as done.
  { cat "$file"; echo; echo "INSERT INTO deploy.migrations (name) VALUES ('$name');"; } | db -1 -f -
done
db -c "NOTIFY pgrst, 'reload schema'"

# mcp only works on Lovable's backend. main is Supabase's own router.
rsync -a --delete --exclude /main --exclude /mcp app/supabase/functions/ supabase/volumes/functions/
cmp -s app/server/compose.override.yml supabase/compose.override.yml || cp app/server/compose.override.yml supabase/compose.override.yml
cd supabase
docker compose up -d --quiet-pull 2>&1 | grep -v Running || true
docker compose restart functions >/dev/null 2>&1
echo "$NEW" > ../.deployed
echo "$(date -Is) done"
