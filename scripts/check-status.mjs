#!/usr/bin/env node
// Validates a status.json file (the status-branch feed): node scripts/check-status.mjs status.json
import { readFileSync } from 'node:fs';
import { checkFeedFile } from '../shared/status.js';
import { DEFAULT_TEAM, TEAM_BOTS } from '../shared/teams.js';

const file = process.argv[2];
if (!file) { console.error('usage: check-status.mjs <status.json>'); process.exit(2); }
let feed, raw = '';
try { raw = readFileSync(file, 'utf8'); feed = JSON.parse(raw); } catch { console.error(`${file}: not readable JSON`); process.exit(1); }
const problems = checkFeedFile(feed, TEAM_BOTS[DEFAULT_TEAM]);
// Byte-for-byte what write-status.mjs writes, so nothing can hide in duplicate keys or unparsed text.
if (!problems.length && raw !== JSON.stringify(feed, null, 2) + '\n') problems.push('file is not in the exact format write-status.mjs writes');
for (const p of problems) console.error(`${file}: ${p}`);
if (problems.length) process.exit(1);
console.log(`${file}: ok`);
