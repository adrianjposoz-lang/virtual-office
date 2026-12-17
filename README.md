# Virtual Office

A live 3D office for your team of AI bots. Each bot is a little blocky person. When a bot is working it walks to its desk. When it is idle it sits in the lounge. When it needs you it sits on the **Waiting on you** bench with an amber **!**. When something breaks it gets a red **x**. When it hands work to another bot it carries an envelope over to that bot's desk.

Inspired by Dallas's post and prompt, and the video that explains it:

- Post: https://x.com/dallastesla/status/2115536116162216197
- The prompt he shared: https://x.com/dallastesla/status/2115607362220253589
- Video: https://youtu.be/rQmu_PxHtkI

This is a free, no-account version of that idea. It runs in your browser. No keys, no paid services.

## Try it (no install)

1. Open the live page: **https://adrianjposoz-lang.github.io/virtual-office/**
2. Click **Simulate Work** at the bottom. The bots run a pretend busy day.
3. Hover (or tap) any bot to see its status card. Drag to turn the camera, scroll to zoom.

Direct demo link: **https://adrianjposoz-lang.github.io/virtual-office/?simulate=1**

## Run it on your computer

```bash
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

## What is real and what is a demo

- **Nothing is invented.** With no feed connected, every bot rests in the lounge and the wall board says "No reading yet".
- **Simulate Work** is a demo day that runs only in your browser. It shows a **SIMULATION** label and never touches real data.
- The research-room screens and server lights are just decoration.

## Connect your real bots (optional)

Point the office at any web address that returns JSON like this (it is checked every 15 seconds):

```json
{
  "usage": { "percentLeft": 62, "resetsAt": "2026-12-20T15:00:00Z" },
  "bots": [
    { "id": "grace", "state": "working", "line": "Reviewing today's priorities" },
    { "id": "nora",  "state": "waiting", "line": "Needs your OK before changing mailboxes" },
    { "id": "terms", "state": "done",    "line": "Term sheet drafted", "handoffTo": "grace", "updatedAt": "2026-12-16T21:00:00Z" }
  ]
}
```

- `state` is one of: `working`, `idle`, `waiting`, `error`, `done`.
- `id` matches the ids in `src/team.js`. `handoffTo` is another bot's id.
- `updatedAt` is optional. A "working" bot with no new report for 10 minutes goes back to idle. If the feed fails or stays quiet for 45+ minutes, a red warning shows.
- Open the office with `?feed=https://your-address/status.json`. There is a sample at `public/demo-status.json`: try `?feed=./demo-status.json`.
- Keep status lines short and generic. Do not put private details in them.
- If the feed is public, anyone with the link can see it. Put it somewhere private.

Your bots (or a tiny Cloudflare Worker, like in the video) need to publish that JSON. That part is not included yet.

## Make it your team

Edit `src/team.js`: names, roles, departments and colors. The office has four department zones with three desks each, plus the lead's glass corner office.

## Other options

- `?night=1` night mode, or use the Night button. **Lock camera** freezes the view.
- Deploy: push to GitHub and turn on Settings > Pages > Source: **GitHub Actions**. The included workflow builds and publishes it.

## Built with

Vite and Three.js (MIT). License: MIT.

## Not built yet

Cloudflare Worker and password lock, the usage reading filled automatically, bots walking over to coordinate with each other (only hand-offs are shown), lunch breaks and decorations, and bot-side reporting scripts.
