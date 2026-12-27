#!/bin/bash
# Nightly copy of the database, uploaded files and settings. Keeps 14 days on this server and 30 days in the
# zypdrive-backups bucket in Oracle Object Storage. This server may only add files there, not read or delete them.
set -euo pipefail
umask 077
DIR=/opt/zypdrive/backups; mkdir -p "$DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
docker exec supabase-db pg_dump -U postgres -Fc postgres > "$DIR/db-$STAMP.dump.part"
mv "$DIR/db-$STAMP.dump.part" "$DIR/db-$STAMP.dump"
tar -C /opt/zypdrive/supabase -czf "$DIR/files-$STAMP.tar.gz" .env $(cd /opt/zypdrive/supabase && ls -d secrets.env volumes/storage 2>/dev/null)
# shortcut: every night copies all uploads again, switch to copying only new ones when backups pass 300 MB a night.
for f in "db-$STAMP.dump" "files-$STAMP.tar.gz"; do
  docker run --rm --user 0 --network host -v "$DIR:/backups:ro" ghcr.io/oracle/oci-cli:latest --auth instance_principal \
    os object put -ns bm6dq9nseov5 -bn zypdrive-backups --file "/backups/$f" --name "$f" --force >/dev/null
done
find "$DIR" -type f -mtime +14 -delete
echo "$(date -Is) backup $STAMP saved here and in Oracle storage, $(du -sh "$DIR" | cut -f1)"
