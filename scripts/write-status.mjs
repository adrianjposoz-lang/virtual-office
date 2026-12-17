#!/usr/bin/env node
// Writes status.json for the status-branch feed from codes only.
//   node scripts/write-status.mjs [--out status.json] grace=reviewing nora=waiting_approval sora=handing_off:donald
// Each argument is <bot>=<code>[:<handoffTo>]. Any bad argument writes nothing and exits 1.
import { writeFileSync } from 'node:fs';
import { checkFeedFile, parseReport } from '../shared/status.js';
import { DEFAULT_TEAM, TEAM_BOTS } from '../shared/teams.js';

const args = process.argv.slice(2);
let out = 'status.json';
const errors = [], bots = [], now = new Date().toISOString();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') { out = args[++i] ?? ''; continue; }
  const m = /^([^=]+)=([^:]+)(?::(.+))?$/.exec(args[i]);
  if (!m) { errors.push(`argument ${i + 1}: expected <bot>=<code>`); continue; }
  const parsed = parseReport({ bot: m[1], code: m[2], ...(m[3] ? { handoffTo: m[3] } : {}) }, TEAM_BOTS[DEFAULT_TEAM]);
  if (parsed.ok) bots.push({ bot: parsed.report.bot, code: parsed.report.code, ...(parsed.report.handoffTo ? { handoffTo: parsed.report.handoffTo } : {}), updatedAt: now });
  else errors.push(`argument ${i + 1}: ${parsed.error}`);
}
const feed = { updatedAt: now, bots };
errors.push(...checkFeedFile(feed, TEAM_BOTS[DEFAULT_TEAM]));
if (!out) errors.push('--out needs a file name');
if (errors.length) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
writeFileSync(out, JSON.stringify(feed, null, 2) + '\n');
console.log(`wrote ${bots.length} statuses to ${out}`);
