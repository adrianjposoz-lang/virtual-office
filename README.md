# Virtual Office

A live 3D office for Adrian's team of Grok Bots. Each bot is a little person at a desk. Working bots sit and type at a glowing monitor. Idle bots rest on the lounge sofas. A bot that needs you waits on the bench with an amber **!**. A bot with an error gets a red **x**. Hover or tap a bot for its status card.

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

- **LIVE**: the status file is reachable. The office shows only the **state** and the **short line** each bot reported. The top-left label says "LIVE · updated <time> CT".
- **DEMO VIEW · not connected**: no status file yet. Bots sit at their desks and now and then one gets up for coffee or a hand-off. This is fake and says so.
- **SIMULATION**: the Simulate Work button. Browser only. Never touches real data.

## How the real data gets in (push)

Bots push their status to a small Cloudflare Worker (`worker/`). See `STATUS-PING.md` for the one-line command and the rule to give every bot. The page reads `https://virtual-office-status.adrianposoz.workers.dev/status.json` every 60 seconds and falls back to the GitHub `status` branch file below if the Worker can't be reached. The feed also supports hand-offs (`handoffTo`).

### Fallback: the `status` branch

A scheduled job writes `status.json` to a separate branch called `status` (so updating it never redeploys the site). The page reads it from:

`https://raw.githubusercontent.com/adrianjposoz-lang/virtual-office/status/status.json`

and checks again every 60 seconds. Format:

```json
{
  "updatedAt": "2026-12-17T14:30:00Z",
  "bots": [
    { "id": "13cc608f-5a27-4c98-83d4-96e965ad4472", "state": "working", "line": "Routing today's priorities" }
  ]
}
```

- `id` is the bot's Grok Bot agent id (see `src/team.js`). `state` is `working`, `idle`, `waiting`, `error` or `done` (done shows as idle).
- Only `state` and `line` (90 characters max) are shown. Everything else in the file is ignored.
- Keep lines short and generic. No private details. The branch is public.
- A bot stays in its state until the next report. If the file is more than 60 minutes old, the label changes to "Last update: <time> CT". Between 10 PM and 7 AM CT it also says "After hours".
- If the file can't be loaded, the page shows the DEMO VIEW.
- To test with another file: `?feed=./demo-status.json`. To force the demo view: `?demo=1`.

## Run it on your computer

```bash
npm install
npm run dev
```

## Make it your team

Edit `src/team.js`: names, roles, departments, ids and looks (hair, skin, outfit). Desks and sofas follow automatically. Other options: `?night=1`, `?simulate=1`.

## Built with

Vite and Three.js (MIT). License: MIT. Pushing to `main` deploys to GitHub Pages through `.github/workflows/pages.yml`.
