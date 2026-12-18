// Fails when the built site carries staff data: an Entra-style id (a GUID), an email address, or a name from the
// dev-only staff fixture (which would mean the fixture leaked into the production bundle). Usage: node scripts/scan-dist.mjs [dist]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_STAFF } from '../src/staff-demo.js';

const dir = process.argv[2] ?? 'dist';
const CHECKS = [
  ['an Entra-style id', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i],
  ['an email address', /\b[\w.+-]+@[\w-]+\.[\w.-]*[a-z]{2,}\b/i],
  ...DEMO_STAFF.map((p) => [`the demo name ${p.name}`, new RegExp(p.name)]),
];

/** @param {string} d @returns {string[]} */
const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
const found = files(dir).flatMap((f) => {
  const text = readFileSync(f, 'utf8');
  return CHECKS.filter(([, re]) => /** @type {RegExp} */ (re).test(text)).map(([what]) => `${f}: ${what}`);
});
if (found.length) { console.error('dist carries staff data:\n' + found.join('\n')); process.exit(1); }
console.log(`dist clean: ${files(dir).length} files, no Entra ids, email addresses or demo staff names`);
