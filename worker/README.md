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

## Staff view (private)

`worker/staff/` is a second Worker, `virtual-office-staff`, that serves the staff page (`staff/`). Cloudflare Access on `workers.dev` guards a whole Worker, every path, and `virtual-office-status` must stay public for bot pings and the public page, so the staff view has its own Worker. It shares no code with `worker/index.js` and never serves bot data.

- Build with `npm run build` (`dist` for Pages, `dist-staff` for this Worker), then deploy with `npx wrangler deploy --config worker/staff/wrangler.toml`.
- Turn on Access: Workers & Pages > `virtual-office-staff` > Settings > Domains & Routes > `workers.dev` > Enable Cloudflare Access, then Manage Cloudflare Access.
- Policy: Allow, Include the Microsoft Entra ID group for staff. Add Microsoft Entra ID as a login method first (Zero Trust > Settings > Authentication). Anyone the policy lets in counts as staff.
- From the Access application, copy the team domain and the Application Audience (AUD) tag, then set the secrets:

```bash
npx wrangler secret put ACCESS_TEAM_DOMAIN --config worker/staff/wrangler.toml   # <team>.cloudflareaccess.com
npx wrangler secret put ACCESS_AUD --config worker/staff/wrangler.toml           # <aud-tag>
npx wrangler secret put MANAGER_EMAILS --config worker/staff/wrangler.toml       # manager@example.com (comma-separated)
```

- The Worker checks Access's `Cf-Access-Jwt-Assertion` on every request, assets included: RS256 against `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` (cached 10 minutes), then issuer, AUD, expiry and email. Every response is `cache-control: private, no-store` with no CORS headers.

| Request | Result |
|---|---|
| `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` unset or malformed | 503 |
| No Access token | 401 |
| A bad, expired, wrong-issuer or wrong-AUD token | 403 |
| Access certs unreachable | 503 |
| A valid token with a foreign `Origin` header | 403 |
| `/api/staff/history` from an email not in `MANAGER_EMAILS` | 403 |
| Staff: `/staff/`, `GET /api/staff/status`. Managers also: `GET /api/staff/history` | 200 |
| Any path outside `/staff` and `/api/staff` | 404 |

Never enable Access on `virtual-office-status`: the bots and the public page would lose the feed. Tests: `worker/staff/test/` (`npm test` builds the staff page first).
