# Status ping

Bots tell the office what they are doing with one short web request. A ping carries a **status code** from the list below, never text. The office shows the fixed wording for that code. The Worker rejects anything else, and the page drops anything it doesn't recognise.

## The command

```bash
printf 'Authorization: Bearer %s\n' "$VO_KEY" | curl -sS -m 10 -o /dev/null -w 'status ping: %{http_code}\n' \
  -X POST https://virtual-office-status.adrianposoz.workers.dev/status \
  -H @- -H 'Content-Type: application/json' \
  -d '{"bot":"<THIS_BOT_SLUG>","code":"<CODE>"}'
```

- The key goes from the `VO_KEY` secret to curl through a pipe (`-H @-` reads the header from stdin). `printf` is a shell builtin, so the key never appears in a process list or on a command line. Keep `VO_KEY` in the bot's secrets, never in chat, files or git.
- `status ping: 200` means it worked. Anything else means it didn't (`400` bad code or bot, `401` bad key, `413` body too big, `429` too many pings).
- Optional: `"handoffTo":"<other bot slug>"` with code `handing_off` when passing work to another bot on the same team. The office shows an envelope being carried over.
- The body may only contain `bot`, `code` and `handoffTo` (plus `pr` for cloud slots, below). Any other field is rejected.

## Codes

| Code | The office shows | State |
| --- | --- | --- |
| `working` | Working on a task | working |
| `reviewing` | Reviewing a file | working |
| `drafting` | Drafting a document | working |
| `messaging` | Preparing a message | working |
| `researching` | Researching | working |
| `building` | Building or fixing something | working |
| `testing` | Running tests | working |
| `auditing` | Running an audit | working |
| `updating_records` | Updating records | working |
| `scheduling` | Updating the calendar | working |
| `handing_off` | Handing work to another bot | working |
| `waiting_approval` | Waiting for approval | waiting |
| `waiting_answer` | Waiting for an answer | waiting |
| `waiting_review` | Waiting for a review | waiting |
| `error` | Hit a problem | error |
| `error_login` | A connection lost its login | error |
| `error_blocked` | Blocked, needs help | error |
| `idle` | Idle | idle |
| `done` | Finished a task | idle |
| `in_meeting` | In a meeting | meeting |

The list lives in `shared/status.js`; the Worker and the page both read it.

Use `in_meeting` while the bot is sitting in a live meeting or call (for example Ai-drian in Adrian's Teams call). The office seats it in the Meeting Room. Send it again at least every 4 hours while the call goes on.

**Expiry.** A status nobody refreshes turns into "Quiet for a while": working after 10 minutes, waiting and in_meeting after 4 hours, error after 2 hours. Idle and done never expire, except for cloud slots (below).

**Short turns.** The feed also gives each bot a `lastWorkAt` time: the last time it sent a working code. A bot that sends `done` or `idle` less than 2 minutes after working keeps typing at its desk until those 2 minutes are up, so quick tasks still show. The page checks the feed every 12 seconds while it is open and visible.

**Limits.** 60 pings a minute per IP address, 120 a minute per team key, 1 KB per ping. 20 wrong keys from one IP within 10 minutes block that IP for 15 minutes, even with the right key, so fix a bot with a stale key quickly.

## Bot slugs

Adrian's team: `grace`, `eng-lead`, `audit-eng`, `tinkabot`, `dr-eggbot`, `sales-audit`, `sora`, `donald`, `goofy`, `mickey`, `dialer`, `marketing`, `ad-watch`, `campaign`, `content`, `listings`, `claire`, `nora`, `pc-help`, `ai-drian`, `track-record`, `photo`, `recon`, `planner`, and the cloud slots `cloud-1` to `cloud-8`. The list is `src/team.js`; other teams' slugs go in `shared/teams.js`.

## Cloud slots

`cloud-1`, `cloud-2`, `cloud-3`, `cloud-4`, `cloud-5`, `cloud-6`, `cloud-7` and `cloud-8` are generic slots for the cloud agents Engineering Lead runs. They sit in Engineering and use the same team key and the same codes as every other bot. Pick a free slot when an agent starts and keep it until the agent finishes.

A slot may add one more field, `pr`, naming the pull request it is working on as the repo's short name, one space, `#` and the PR number:

```json
{"bot":"cloud-3","code":"building","pr":"leadbase #159"}
```

The Worker checks `pr` against `^[a-z0-9-]{1,30} #\d{1,6}$` and rejects anything else with a 400: PR titles, branch names, `owner/repo`, URLs, capitals, extra spaces or a longer name. Only `cloud-1` to `cloud-8` may send `pr`; any other bot that sends it gets a 400. Leave `pr` out when there is no PR yet. The page shows the label next to the slot's name as plain text.

A slot that has not reported for 2 hours turns quiet, whatever its last code: its desk shows empty and its label disappears. An idle or done slot also shows as an empty desk.

## Rule to add to every bot's instructions

> **Status ping.** Tell the virtual office what you are doing by running the status ping command with this bot's slug (`<THIS_BOT_SLUG>`) and one code from the code list. The ping takes only a code: never add any other text or field. Run it: (1) when you start a task, with the working code that fits best (for example `reviewing`, `drafting` or `building`; use `working` if none fits); (2) at each milestone, with the code for the new step; (3) when you need Adrian, with `waiting_approval`, `waiting_answer` or `waiting_review`; while you are in a live meeting or call, with `in_meeting`; (4) when something fails, with `error`, `error_login` or `error_blocked`; (5) when you finish, with `done`, or with `handing_off` plus `"handoffTo":"<slug>"` if you passed the work to another bot. Keep `VO_KEY` in your secrets and only pass it the way the command does; never paste it into chat, a file, or a command line. If the ping does not print `status ping: 200`, note it in your own log and carry on with your task. If Adrian asks about the ping, tell him.

## Status branch fallback

The page falls back to `status.json` on the `status` branch. Write that file only with `node scripts/write-status.mjs --out status.json grace=reviewing nora=waiting_approval ...` (each argument is `<bot>=<code>` or `<bot>=handing_off:<other bot>`). The script refuses anything that isn't a listed bot and code. The "Status feed check" workflow validates the branch every hour.
