# virtual-office-status (Cloudflare Worker)

Keeps the latest status for each bot. One Durable Object (SQLite-backed, works on the free plan) per team.

- `POST /status` with `Authorization: Bearer <team key>` and `{id, state, line, handoffTo?}`
- `POST /usage` with `{percentLeft, resetsAt}` (optional)
- `GET /status.json[?team=name]` returns `{updatedAt, lastReportAt, team, usage, bots}`. CORS is open for GET.
- `working` with no new report for 10 minutes is shown as `idle`.
- A cron trigger runs every 5 minutes as a heartbeat (it refreshes `updatedAt`).
- Keys live in the `KEYS` secret, a JSON map like `{"adrian": "...", "aidan": "...", "dan": "..."}`. They are never stored in this repo.

Source: `index.js`. It was deployed with the Cloudflare API (module Worker, Durable Object migration `new_sqlite_classes: [StatusStore]`, secret binding `KEYS`, cron `*/5 * * * *`).
