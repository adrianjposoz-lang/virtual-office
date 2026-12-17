# virtual-office-status (Cloudflare Worker)

Keeps the latest status code for each bot. One Durable Object per team (`StatusStore`), one per client IP for rate limiting (`Guard`).

- `POST /status` with `Authorization: Bearer <team key>` and exactly `{bot, code, handoffTo?}`. `bot` and `handoffTo` must be slugs listed for the key's team in `shared/teams.js`; `code` must be a bot code in `shared/status.js`. Any other field, unknown code or unknown bot is a 400. No text is ever accepted or stored.
- `GET /status.json[?team=name]` returns `{updatedAt, lastReportAt, team, bots: [{bot, code, handoffTo, updatedAt}]}`. CORS is open for GET; browsers may cache it for 15 seconds.
- Expiry: working turns "quiet" after 10 minutes, waiting after 4 hours, error after 2 hours. Idle and done never expire.
- Limits: body 1 KB (413), 60 POSTs a minute per IP (an IPv6 /64 counts as one IP) and 120 accepted reports a minute per team key (429), and 20 wrong keys from one IP in 10 minutes block it for 15 minutes.
- Keys live in the `KEYS` secret, a JSON map like `{"adrian": "...", "aidan": "...", "dan": "..."}`. Keys under 32 characters are ignored. Keys are compared by SHA-256 hash with `crypto.subtle.timingSafeEqual`, so neither the key nor its length leaks through timing.
- The cron (`*/5 * * * *`) refreshes the heartbeat and deletes stored entries that aren't a listed code for a listed bot, including anything left from the old free-text format.

Config: `wrangler.toml`. Tests: `worker/test/` (run with `npm test`; they use the real Workers runtime through `@cloudflare/vitest-plugin`). Local run: `npm run worker:dev` with `KEYS` in `worker/.dev.vars`.

Deploy with `npx wrangler deploy --config worker/wrangler.toml`. The first API deploy recorded no Durable Object migration tag, so `wrangler.toml` lists only the migration that adds `Guard`.
