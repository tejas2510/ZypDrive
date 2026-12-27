# Zypdrive backend server

Runs in `/opt/zypdrive` on the Oracle server, next to ZypTrack. `https://api.zypdrive.com` is served by Caddy in
`/opt/traccar/caddy/Caddyfile`, which only lets the auth, rest, storage and functions paths through.

| File | What it does |
|---|---|
| `compose.override.yml` | Our changes to Supabase's official `docker-compose.yml` |
| `deploy.sh` | Every 2 minutes: applies new files in `supabase/migrations` and updates the functions when `main` changes |
| `backup.sh` | Nightly backup to `/opt/zypdrive/backups`, kept 14 days |
| `set-keys.sh` | Asks for the Resend and Didit keys and stores them on the server |

Logs: `/opt/zypdrive/logs`. Secrets are only in `/opt/zypdrive/supabase/.env` and `secrets.env`, never in git.

Database console: `sudo docker exec -it supabase-db psql -U postgres`
