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
  it('fails a file that hides text in duplicate keys or anything write-status.mjs would not write', () => {
    const file = join(tmp(), 'status.json');
    for (const raw of [
      '{"updatedAt":"2026-12-17T15:00:00Z","bots":[{"bot":"Borrower Jane Doe","bot":"grace","code":"Wire $450,000","code":"reviewing"}]}',
      '{\n  "updatedAt": "2026-12-17T15:00:00Z",\n  "bots": []\n}\n// Jane Doe\n',
    ]) {
      writeFileSync(file, raw);
      const r = run('check-status.mjs', [file]);
      expect(r.status).toBe(1);
      expect(r.stdout + r.stderr).not.toMatch(/Jane|450/);
    }
  });

  it('fails the old free-text format without printing its contents', () => {
    const file = join(tmp(), 'status.json');
    writeFileSync(file, JSON.stringify({ updatedAt: '2026-12-17T15:05:44.662Z', bots: [{ id: '00000000-1111-4222-8333-444444444444', name: 'Grace', state: 'working', line: 'Reviewing Smith loan RSC-1042' }] }));
    const r = run('check-status.mjs', [file]);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toMatch(/Smith|RSC|00000000-1111|Grace/);
  });

  it('fails a file that is not JSON without printing it', () => {
    const file = join(tmp(), 'status.json');
    writeFileSync(file, 'John Smith, loan RSC-1042');
    const r = run('check-status.mjs', [file]);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toMatch(/Smith|RSC/);
  });
});
