# virtual-office-status (Cloudflare Worker)

Keeps the latest status code for each bot. One Durable Object per team (`StatusStore`), one per client IP for rate limiting (`Guard`).

- `POST /status` with `Authorization: Bearer <team key>` and exactly `{bot, code, handoffTo?}`, plus `pr?` for the cloud slots `cloud-1` to `cloud-8` only (`^[a-z0-9-]{1,30} #\d{1,6}$`, e.g. `leadbase #159`). `bot` and `handoffTo` must be slugs listed for the key's team in `shared/teams.js`; `code` must be a bot code in `shared/status.js`. Any other field, unknown code or unknown bot is a 400. No text is ever accepted or stored.
- `GET /status.json[?team=name]` returns `{updatedAt, lastReportAt, team, bots: [{bot, code, handoffTo, pr, updatedAt, lastWorkAt}]}`. `lastWorkAt` is the last time the bot sent a working code. It reads one storage call per request. CORS is open for GET; browsers may cache it for 5 seconds.
- Expiry: working turns "quiet" after 10 minutes, waiting and in_meeting after 4 hours, error after 2 hours. Idle and done never expire, except that a cloud slot turns quiet after 2 hours whatever its code (`SLOT_TTL_MS`). A quiet entry drops its handoff, PR label and `lastWorkAt`.
- Limits: body 1 KB (413), 60 POSTs a minute per IP (an IPv6 /64 counts as one IP) and 120 accepted reports a minute per team key (429), and 20 wrong keys from one IP in 10 minutes block it for 15 minutes.
- Keys live in the `KEYS` secret, a JSON map like `{"adrian": "...", "aidan": "...", "dan": "..."}`. Keys under 32 characters are ignored. Keys are compared by SHA-256 hash with `crypto.subtle.timingSafeEqual`, so neither the key nor its length leaks through timing.
- The cron (`*/5 * * * *`) refreshes the heartbeat and deletes stored entries that aren't a listed code for a listed bot, including anything left from the old free-text format.

Config: `wrangler.toml`. Tests: `worker/test/` (run with `npm test`; they use the real Workers runtime through `@cloudflare/vitest-plugin`). Local run: `npm run worker:dev` with `KEYS` in `worker/.dev.vars`.

Deploy with `npx wrangler deploy --config worker/wrangler.toml`. The first API deploy recorded no Durable Object migration tag, so `wrangler.toml` lists only the migrations that add `Guard` and `PresenceStore`.

## Staff presence

The `*/2 * * * *` cron polls Microsoft Graph for the Teams presence of a fixed roster into one SQLite Durable Object (`PresenceStore`). It stores only Entra user ids, one of five codes (`available`, `busy`, `in_meeting`, `away`, `offline`) and times. Graph's idle values count as `away` (`AvailableIdle`) and `busy` (`BusyIdle`). Status messages and every other Graph field are dropped before storage, and names stay in the roster.

- `GET /api/staff/status` returns `{updatedAt, staff: [{slug, name, role, code, since}]}` in roster order. `updatedAt` is the last poll that got any presence back. Someone Graph has not answered for yet has `code: null, since: null`.
- `GET /api/staff/history?days=N` returns `{updatedAt, timeZone: "America/Chicago", days, staff: [{slug, name, role, days: [{day, firstSeenAt, lastSeenAt, onlineMinutes, meetingMinutes, segments: [{code, start, end}]}]}]}` with one entry per local day, oldest first, ending today. `days` is 1 to 30 (default 30). `onlineMinutes` is time signed in to Teams, not hours worked.
- Both are open to anyone, with no login, by owner decision. They serve no Entra ids and no status messages, send `cache-control: no-store`, and allow any origin. Until all four secrets below are set they return 200 with an empty `staff` list, and the cron skips the poll.
- After more than 10 minutes without a successful poll (a Graph outage), everyone then online is recorded offline from the last successful poll, so the gap never counts as online time. Anyone a successful poll leaves out, other than ids whose request failed, is recorded offline.
- History keeps 30 Central days, today included. Each poll deletes older changes but keeps each roster member's last code from before the cutoff, re-dated to it, and no `since` is older than the cutoff. Someone removed from `STAFF_ROSTER_JSON` is recorded offline at the next successful poll and their recent data ages out.
- Ten minutes after local midnight the next poll stores each finished day's rollup as served, so only today is computed per request. With 20 people changing 15 times a day, a history request reads under 1,000 SQLite rows and a repeat before the next poll reads one, far inside the free tier's 5 million rows read a day.
- Secrets (`npx wrangler secret put NAME --config worker/wrangler.toml`): `MS_TENANT_ID`, `MS_CLIENT_ID` and `MS_CLIENT_SECRET` for an Entra app registration with the Microsoft Graph `Presence.Read.All` application permission and admin consent, and `STAFF_ROSTER_JSON`, e.g. `[{"id": "00000000-0000-4000-8000-000000000001", "slug": "person-a", "name": "Test Person A", "role": "Test Role A"}]`. `id` is the Entra user object id, `slug` matches `^[a-z0-9-]{1,40}$`, `name` is 1 to 80 characters and `role` is optional, up to 80. Invalid entries are dropped, and of a repeated id or slug the first wins.
