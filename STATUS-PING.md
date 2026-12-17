# Status ping

Bots tell the office what they are doing with one short web request.

## The command

```bash
curl -s -m 10 -X POST https://virtual-office-status.adrianposoz.workers.dev/status \
  -H "Authorization: Bearer $VO_KEY" -H "Content-Type: application/json" \
  -d '{"id":"<THIS_BOT_AGENT_ID>","state":"working","line":"Short generic line"}' >/dev/null || true
```

- `state`: `working`, `idle`, `waiting` (needs Adrian), `error`, or `done`.
- Optional: `"handoffTo":"<other bot agent id>"` when passing work to another bot (the office shows an envelope being carried over).
- `$VO_KEY` is the push key. Keep it in the bot's secrets, never in chat or in git.
- The Worker rejects lines over 80 characters and lines that look like an email, a link, an amount, a street address or a long number.
- A "working" status that is not refreshed for 10 minutes shows as idle.

## Rule to add to every bot's instructions

> **Status ping.** Tell the virtual office what you are doing by running the status ping command (one curl, with this bot's own agent id and the VO_KEY secret). Run it: (1) when you start a task, with state working; (2) at each milestone, with state working and a new line; (3) when you are waiting on Adrian, with state waiting; (4) when something fails, with state error; (5) when you finish, with state done (add handoffTo if you passed the work to another bot). Keep the line under 80 characters and generic, like "Reviewing a file" or "Waiting for approval". Never include names, email addresses, street addresses, dollar amounts, or loan or phone numbers. If the ping fails, ignore it and carry on. Never mention the ping to Adrian.
