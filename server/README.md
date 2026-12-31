# Zypdrive backend server

Runs in `/opt/zypdrive` on the Oracle server, next to ZypTrack. `https://api.zypdrive.com` is served by Caddy in
`/opt/traccar/caddy/Caddyfile`, which only lets the auth, rest, storage and functions paths through.

| File | What it does |
|---|---|
| `compose.override.yml` | Our changes to Supabase's official `docker-compose.yml` |
| `deploy.sh` | Every 2 minutes: applies new files in `supabase/migrations` and updates the functions when `main` changes |
| `rent-reminders.sh` | Five times a day, 9 am to 5 pm India time: emails riders whose rent is due or late, once for each step set in /admin |
| `backup.sh` | Weekly backup (Monday 2 am India time) to `/opt/zypdrive/backups` (14 days) and the private Oracle bucket `zypdrive-backups` (30 days) |
| `zypdrive-traffic-cap.service` | Limits outgoing traffic to 28 Mbit/s, so the free 10 TB a month cannot be passed |
| `set-keys.sh` | Asks for the Resend, Didit and Cashfree keys and stores them on the server |

Files in this folder are copied to the server by hand, so a push to GitHub cannot change how the server runs.

Logs: `/opt/zypdrive/logs`. Secrets are only in `/opt/zypdrive/supabase/.env` and `secrets.env`, never in git.

Database console: `sudo docker exec -it supabase-db psql -U postgres`

Sign-up codes: the login server calls the `auth-email` function, signed with `SEND_EMAIL_HOOK_SECRET` from `.env`.
Without that secret in `.env`, nobody can create an account.

Online payment: `set-keys.sh` finds out by itself whether the Cashfree keys are test or live keys, and saves that as
`CASHFREE_MODE`. With test keys only accounts in `admins` see the pay button, because test payments are pretend money.
Riders who opened the payment page but did not pay get one email offering help, and the team gets a list. `rent-reminders.sh`
sends both.
Refunds made in the Cashfree dashboard are recorded by `rent-reminders.sh`, a few times a day. To record them at once, add
`https://api.zypdrive.com/functions/v1/cashfree-webhook` in the dashboard under Developers > Webhooks, with the Refund event.
To switch online payment off, empty `CASHFREE_CLIENT_SECRET` in `secrets.env` and run `sudo docker compose up -d functions`.

Mobile sign-in: add `PHONE_ON=true` to `.env` and run `sudo docker compose up -d auth`. The website then asks for a mobile
number first, and keeps email and Google behind a button. No SMS is sent, so a number is not proven: never use it to decide
who someone is. With `PHONE_ON=false` riders who joined with only a mobile number cannot sign in.

Google sign-in and the bot check: `set-login-keys.sh` stores the keys in `.env`. Then add `GOOGLE_ON=true` or
`CAPTCHA_ON=true` to `.env` and run `sudo docker compose up -d auth functions`. Before turning the bot check on, publish the
website with `VITE_TURNSTILE_SITE_KEY`, or nobody can sign in. To turn it off, set `CAPTCHA_ON=false` and empty
`TURNSTILE_SECRET`.
