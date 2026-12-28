# Zypdrive backend server

Runs in `/opt/zypdrive` on the Oracle server, next to ZypTrack. `https://api.zypdrive.com` is served by Caddy in
`/opt/traccar/caddy/Caddyfile`, which only lets the auth, rest, storage and functions paths through.

| File | What it does |
|---|---|
| `compose.override.yml` | Our changes to Supabase's official `docker-compose.yml` |
| `deploy.sh` | Every 2 minutes: applies new files in `supabase/migrations` and updates the functions when `main` changes |
| `backup.sh` | Weekly backup (Monday 2 am India time) to `/opt/zypdrive/backups` (14 days) and the private Oracle bucket `zypdrive-backups` (30 days) |
| `zypdrive-traffic-cap.service` | Limits outgoing traffic to 28 Mbit/s, so the free 10 TB a month cannot be passed |
| `set-keys.sh` | Asks for the Resend and Didit keys and stores them on the server |

Files in this folder are copied to the server by hand, so a push to GitHub cannot change how the server runs.

Logs: `/opt/zypdrive/logs`. Secrets are only in `/opt/zypdrive/supabase/.env` and `secrets.env`, never in git.

Database console: `sudo docker exec -it supabase-db psql -U postgres`

Sign-up codes: the login server calls the `auth-email` function, signed with `SEND_EMAIL_HOOK_SECRET` from `.env`.
Without that secret in `.env`, nobody can create an account.
