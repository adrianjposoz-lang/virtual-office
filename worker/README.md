# virtual-office-status (Cloudflare Worker)

Keeps the latest status code for each bot. One Durable Object per team (`StatusStore`), one per client IP for rate limiting (`Guard`).

- `POST /status` with `Authorization: Bearer <team key>` and exactly `{bot, code, handoffTo?}`, plus `pr?` for the cloud slots `cloud-1` to `cloud-8` only (`^[a-z0-9-]{1,30} #\d{1,6}$`, e.g. `leadbase #159`). `bot` and `handoffTo` must be slugs listed for the key's team in `shared/teams.js`; `code` must be a bot code in `shared/status.js`. Any other field, unknown code or unknown bot is a 400. No text is ever accepted or stored.
- `GET /status.json[?team=name]` returns `{updatedAt, lastReportAt, team, bots: [{bot, code, handoffTo, pr, updatedAt, lastWorkAt}]}`. `lastWorkAt` is the last time the bot sent a working code. It reads one storage call per request. CORS is open for GET; browsers may cache it for 5 seconds.
- Expiry: working turns "quiet" after 10 minutes, waiting and in_meeting after 4 hours, error after 2 hours. Idle and done never expire, except that a cloud slot turns quiet after 2 hours whatever its code (`SLOT_TTL_MS`). A quiet entry drops its handoff, PR label and `lastWorkAt`.
- Limits: body 1 KB (413), 60 POSTs a minute per IP (an IPv6 /64 counts as one IP) and 120 accepted reports a minute per team key (429), and 20 wrong keys from one IP in 10 minutes block it for 15 minutes.
- Keys live in the `KEYS` secret, a JSON map like `{"adrian": "...", "aidan": "...", "dan": "..."}`. Keys under 32 characters are ignored. Keys are compared by SHA-256 hash with `crypto.subtle.timingSafeEqual`, so neither the key nor its length leaks through timing.
- The cron (`*/5 * * * *`) refreshes the heartbeat and deletes stored entries that aren't a listed code for a listed bot, including anything left from the old free-text format.

Config: `wrangler.toml`. Tests: `worker/test/` (run with `npm test`; they use the real Workers runtime through `@cloudflare/vitest-plugin`). Local run: `npm run worker:dev` with `KEYS` in `worker/.dev.vars`.

Deploy with `npx wrangler deploy --config worker/wrangler.toml`. The first API deploy recorded no Durable Object migration tag, so `wrangler.toml` lists only the migration that adds `Guard`.
