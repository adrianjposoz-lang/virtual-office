# Virtual Office

A live 3D office for Adrian's team of Grok Bots. Each bot is a little person at a desk. Working bots sit and type at a glowing monitor. Idle bots rest on the lounge sofas. A bot in a live meeting or call sits in the Meeting Room. A bot that needs you queues at the Lead Office door with an amber **!**, and the one at the front knocks. Grace always stays at her desk in the Lead Office. Engineering also has eight desks for cloud agent slots (`cloud-1` to `cloud-8`), which show the PR they are working on and stay empty when idle. A bot with an error gets a red **x**. Hover or tap a bot for its status card.

Inspired by Dallas's post and prompt, and the video that explains it:

- Post: https://x.com/dallastesla/status/2115536116162216197
- The prompt he shared: https://x.com/dallastesla/status/2115607362220253589
- Video: https://youtu.be/rQmu_PxHtkI

**Live page:** https://adrianjposoz-lang.github.io/virtual-office/

## Try it (no install)

1. Open the live page.
2. Hover (or tap) any bot to see what it is doing. Drag to turn the camera. Pinch or scroll to zoom.
3. Press **Simulate Work** for a busier demo day.

## Three modes (always labelled on screen)

- **LIVE**: the status feed is reachable. The office shows only each bot's **status code**, as the fixed wording for that code. The top-left label says "LIVE · updated <time> CT".
- **DEMO VIEW · not connected**: no status feed yet. Bots sit at their desks and now and then one gets up for coffee or a hand-off. This is fake and says so.
- **SIMULATION**: the Simulate Work button. Browser only. Never touches real data.

## How the real data gets in (push)

Bots push a status code to a small Cloudflare Worker (`worker/`). See `STATUS-PING.md` for the command, the code list and the rule to give every bot. The page reads `https://virtual-office-status.adrianposoz.workers.dev/status.json` every 12 seconds while the tab is visible (every 60 seconds after repeated errors, never while hidden) and falls back to the GitHub `status` branch file below if the Worker can't be reached. The feed also supports hand-offs (`handoffTo`).

**Nothing free-form reaches the page.** Bots send codes, not text. The one exception is a cloud slot's optional PR label, which must look exactly like `leadbase #159`. The Worker only accepts codes from `shared/status.js` for bots listed for that team, and the page checks every entry against the same list and drops anything else. The page never shows text from a feed.

### Fallback: the `status` branch

A scheduled job writes `status.json` to a separate branch called `status` (so updating it never redeploys the site). The page reads it from:

`https://raw.githubusercontent.com/adrianjposoz-lang/virtual-office/status/status.json`

Format (the same as the Worker's feed):

```json
{
  "updatedAt": "2026-12-17T14:30:00Z",
  "bots": [
    { "bot": "grace", "code": "reviewing", "updatedAt": "2026-12-17T14:30:00Z" }
  ]
}
```

- Write it only with `node scripts/write-status.mjs --out status.json grace=reviewing ...`, which refuses anything but listed bots and codes. `node scripts/check-status.mjs status.json` checks a file and accepts only the exact bytes `write-status.mjs` produces; the "Status feed check" workflow runs it on the branch every hour.
- The branch is public and keeps its history, so anything written there stays visible.
- If the feed is more than 60 minutes old, the label changes to "Last update: <time> CT". Between 10 PM and 7 AM CT it also says "After hours".
- A feed that can't be loaded, or has no reports from listed bots (for example an empty list), doesn't count: the page tries the next source, and shows the DEMO VIEW if none has reports. To force the demo view: `?demo=1`.

## Staff presence (Teams)

The page also reads `/api/staff/status` from the same Worker once a minute while the tab is visible (never with `?demo=1`). Each person on the Worker's roster gets a desk in the **STAFF · TEAMS** area south of Sales: **Available** sits at the desk, **Busy** types, **In a meeting** takes a Meeting Room chair, **Away** stands in the break room, and **Offline** leaves an empty desk with a dimmed name. Once the Meeting Room is full, the rest take their call at their desks. Once the break room's 12 spots are taken, the rest of the Away people show as dimmed names over their empty desks. The panel under the title lists everyone by state. Up to 24 people get desks; everyone is listed. An empty list or an unreachable Worker leaves the office exactly as it was.

**30-day history** in that panel fetches `/api/staff/history?days=30` only when opened, and shows each person's first and last time seen, **Online hours** (time signed in to Teams, not hours worked: mobile or field work can show as Away or Offline, and calendar blocks count as In a meeting), meeting and call time, and a per-day timeline in Central time.

Names come only from the Worker at runtime; nothing about real staff is in this repo. On the dev server, `?staff=demo` uses made-up people instead (`src/staff-demo.js`, never in the production build). `npm run scan:dist` fails if `dist/` carries a GUID, an email address or a demo name; CI runs it after the build.

## Run it on your computer

```bash
npm ci
npm run dev          # the page
npm run check        # lint, typecheck and tests (the same checks CI runs)
npm run worker:dev   # the Worker locally; put KEYS={"adrian":"<64 random hex characters>"} in worker/.dev.vars
```

## Make it your team

Edit `src/team.js`: names, roles, departments, slugs (`id`) and looks (hair, skin, outfit). Desks and sofas follow automatically. A bot can only report once its slug is listed for its team in `shared/teams.js`. Other options: `?night=1`, `?simulate=1`.

## Built with

Vite and Three.js (MIT). License: MIT. Pushing to `main` runs lint, typecheck and tests, and deploys to GitHub Pages only if they pass (`.github/workflows/pages.yml`). The production build adds a Content-Security-Policy that only lets the page talk to the two feeds.
