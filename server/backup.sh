#!/bin/bash
# Nightly copy of the database, uploaded files and settings. Keeps 14 days on this server.
set -euo pipefail
umask 077
DIR=/opt/zypdrive/backups; mkdir -p "$DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
docker exec supabase-db pg_dump -U postgres -Fc postgres > "$DIR/db-$STAMP.dump.part"
mv "$DIR/db-$STAMP.dump.part" "$DIR/db-$STAMP.dump"
tar -C /opt/zypdrive/supabase -czf "$DIR/files-$STAMP.tar.gz" .env $(cd /opt/zypdrive/supabase && ls -d secrets.env volumes/storage 2>/dev/null)
find "$DIR" -type f -mtime +14 -delete
echo "$(date -Is) backup $STAMP $(du -sh "$DIR" | cut -f1)"
