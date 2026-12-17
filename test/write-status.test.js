import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FUZZ } from './fuzz-corpus.js';

const run = (/** @type {string} */ script, /** @type {string[]} */ args) => spawnSync(process.execPath, [join('scripts', script), ...args], { encoding: 'utf8' });
const tmp = () => mkdtempSync(join(tmpdir(), 'vo-'));

describe('scripts/write-status.mjs', () => {
  it('writes a codes-only status.json that the checker accepts', () => {
    const out = join(tmp(), 'status.json');
    execFileSync(process.execPath, ['scripts/write-status.mjs', '--out', out, 'grace=reviewing', 'nora=waiting_approval', 'sora=handing_off:donald']);
    const feed = JSON.parse(readFileSync(out, 'utf8'));
    expect(feed.bots.map((/** @type {{bot: string, code: string}} */ e) => [e.bot, e.code])).toEqual([['grace', 'reviewing'], ['nora', 'waiting_approval'], ['sora', 'handing_off']]);
    expect(feed.bots[2].handoffTo).toBe('donald');
    expect(run('check-status.mjs', [out]).status).toBe(0);
  });

  it('writes nothing when any argument carries free text', () => {
    const corpus = FUZZ.filter((f) => !f.includes('\0'));
    for (const form of [(/** @type {string} */ s) => `grace=${s}`, (/** @type {string} */ s) => `${s}=reviewing`, (/** @type {string} */ s) => `grace=handing_off:${s}`]) {
      const out = join(tmp(), 'status.json');
      const r = run('write-status.mjs', ['--out', out, 'nora=idle', ...corpus.map(form)]);
      expect(r.status).toBe(1);
      expect(r.stderr.split('\n').filter((l) => l.startsWith('argument ')).length).toBe(corpus.length);
      expect(existsSync(out)).toBe(false);
    }
  });
});

describe('scripts/check-status.mjs', () => {
  it('fails the old free-text format without printing its contents', () => {
    const file = join(tmp(), 'status.json');
    writeFileSync(file, JSON.stringify({ updatedAt: '2026-12-17T15:05:44.662Z', bots: [{ id: '13cc608f-5a27-4c98-83d4-96e965ad4472', name: 'Grace', state: 'working', line: 'Reviewing Smith loan RSC-1042' }] }));
    const r = run('check-status.mjs', [file]);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toMatch(/Smith|RSC|13cc608f|Grace/);
  });

  it('fails a file that is not JSON without printing it', () => {
    const file = join(tmp(), 'status.json');
    writeFileSync(file, 'John Smith, loan RSC-1042');
    const r = run('check-status.mjs', [file]);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toMatch(/Smith|RSC/);
  });
});
