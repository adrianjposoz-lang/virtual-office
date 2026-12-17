import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODES, SLOT_TTL_MS, TTL_MS, checkFeedFile, effectiveCode, lineFor, parseFeed, parseReport } from '../shared/status.js';
import { CLOUD_SLOTS, TEAM_BOTS } from '../shared/teams.js';
import { FUZZ } from './fuzz-corpus.js';

const BOTS = TEAM_BOTS.adrian;
const NOW = Date.parse('2026-12-17T15:40:00Z');
const BOT_CODES = Object.keys(CODES).filter((c) => CODES[c].from === 'bot');
const WORDING = new Set(Object.values(CODES).map((c) => c.text));

describe('the code list', () => {
  it('has only short, plain wording with no digits or symbols that could carry private data', () => {
    for (const { text } of Object.values(CODES)) expect(text).toMatch(/^[A-Za-z][A-Za-z ,']{0,39}$/);
  });

  it('matches the table in STATUS-PING.md exactly', () => {
    const rows = [...readFileSync('STATUS-PING.md', 'utf8').matchAll(/^\| `([a-z_]+)` \| (.+?) \| (\w+) \|$/gm)].map((m) => [m[1], m[2], m[3]]);
    expect(rows).toEqual(BOT_CODES.map((c) => [c, CODES[c].text, CODES[c].state]));
  });

  it('gives every bot code a state the page can draw', () => {
    for (const c of BOT_CODES) expect(['working', 'waiting', 'error', 'idle', 'meeting']).toContain(CODES[c].state);
  });
});

describe('parseReport (what the Worker accepts)', () => {
  it('accepts every bot code for a bot on the team', () => {
    for (const code of BOT_CODES) expect(parseReport({ bot: 'grace', code }, BOTS)).toEqual({ ok: true, report: { bot: 'grace', code, handoffTo: null, pr: null } });
  });

  it('rejects every fuzz string as a code', () => {
    for (const code of FUZZ) expect(parseReport({ bot: 'grace', code }, BOTS).ok, JSON.stringify(code)).toBe(false);
  });

  it('rejects any free-text field next to a valid code', () => {
    for (const text of FUZZ) {
      for (const field of ['line', 'text', 'note', 'state', 'message']) expect(parseReport({ bot: 'grace', code: 'reviewing', [field]: text }, BOTS).ok).toBe(false);
    }
  });

  it('rejects fuzz strings as bot or handoffTo', () => {
    for (const s of FUZZ) {
      expect(parseReport({ bot: s, code: 'reviewing' }, BOTS).ok).toBe(false);
      expect(parseReport({ bot: 'grace', code: 'handing_off', handoffTo: s }, BOTS).ok).toBe(false);
    }
  });

  it('rejects bodies that are not a plain object', () => {
    for (const body of [null, undefined, [], ['grace'], 'reviewing', 42, true]) expect(parseReport(body, BOTS)).toEqual({ ok: false, error: 'body must be a JSON object' });
  });

  it('only allows handoffTo to another bot on the same team', () => {
    expect(parseReport({ bot: 'grace', code: 'handing_off', handoffTo: 'nora' }, BOTS).ok).toBe(true);
    expect(parseReport({ bot: 'grace', code: 'handing_off', handoffTo: 'grace' }, BOTS).ok).toBe(false);
    expect(parseReport({ bot: 'grace', code: 'reviewing' }, TEAM_BOTS.aidan).ok).toBe(false);
  });
});

describe('in_meeting', () => {
  it('is accepted by the Worker validator and kept by the feed parser', () => {
    expect(parseReport({ bot: 'ai-drian', code: 'in_meeting' }, BOTS)).toEqual({ ok: true, report: { bot: 'ai-drian', code: 'in_meeting', handoffTo: null, pr: null } });
    expect(parseFeed({ bots: [{ bot: 'ai-drian', code: 'in_meeting', updatedAt: new Date(NOW - 60_000).toISOString() }] }, BOTS, NOW)?.bots[0].code).toBe('in_meeting');
    expect(lineFor('in_meeting')).toBe('In a meeting');
  });

  it('still rejects an unknown code, and a feed of only unknown codes is no feed', () => {
    expect(parseReport({ bot: 'ai-drian', code: 'in_a_meeting' }, BOTS)).toEqual({ ok: false, error: 'code is not on the list' });
    expect(parseFeed({ bots: [{ bot: 'ai-drian', code: 'in_a_meeting' }] }, BOTS, NOW)).toBeNull();
  });
});

describe('Recon and Planner', () => {
  it('are on Adrian\'s team and report codes only', () => {
    for (const bot of ['recon', 'planner']) {
      expect(parseReport({ bot, code: 'researching' }, BOTS).ok).toBe(true);
      expect(parseReport({ bot, code: 'drafting', pr: 'leadbase #159' }, BOTS).ok).toBe(false);
    }
  });
});

describe('cloud slots and PR labels', () => {
  it('lists exactly cloud-1 to cloud-8 on Adrian\'s team', () => {
    expect(CLOUD_SLOTS).toEqual(['cloud-1', 'cloud-2', 'cloud-3', 'cloud-4', 'cloud-5', 'cloud-6', 'cloud-7', 'cloud-8']);
    for (const s of CLOUD_SLOTS) expect(BOTS).toContain(s);
  });

  it('accepts a slot with a code and a "repo #123" label, or with no label', () => {
    expect(parseReport({ bot: 'cloud-1', code: 'building', pr: 'leadbase #159' }, BOTS)).toEqual({ ok: true, report: { bot: 'cloud-1', code: 'building', handoffTo: null, pr: 'leadbase #159' } });
    expect(parseReport({ bot: 'cloud-8', code: 'testing', pr: 'a #1' }, BOTS).ok).toBe(true);
    expect(parseReport({ bot: 'cloud-2', code: 'done' }, BOTS).ok).toBe(true);
  });

  it.each([
    ['a PR title', 'Fix login redirect for SSO users'], ['a title with the number', 'leadbase #159 fix login'], ['a branch name', 'cursor/fix-login-99c9'],
    ['owner/repo', 'adrian/leadbase #159'], ['a URL', 'https://github.com/adrian/leadbase/pull/159'], ['uppercase', 'LeadBase #159'],
    ['two spaces', 'leadbase  #159'], ['a leading space', ' leadbase #159'], ['a trailing newline', 'leadbase #159\n'], ['a tab', 'leadbase\t#159'],
    ['no number', 'leadbase #'], ['a 7-digit number', 'leadbase #1234567'], ['a 31-character repo', 'a'.repeat(31) + ' #1'], ['an underscore', 'lead_base #1'],
    ['null', null], ['a number', 159], ['an empty string', ''],
  ])('rejects %s as a label', (_name, pr) => {
    expect(parseReport({ bot: 'cloud-1', code: 'building', pr }, BOTS).ok).toBe(false);
  });

  it('rejects every fuzz string as a label', () => {
    for (const pr of FUZZ) expect(parseReport({ bot: 'cloud-1', code: 'building', pr }, BOTS).ok, JSON.stringify(pr)).toBe(false);
  });

  it('rejects cloud-9, a label from any other bot, and any other extra field from a slot', () => {
    expect(parseReport({ bot: 'cloud-9', code: 'building' }, BOTS).ok).toBe(false);
    expect(parseReport({ bot: 'cloud-0', code: 'building', pr: 'leadbase #159' }, BOTS).ok).toBe(false);
    expect(parseReport({ bot: 'grace', code: 'reviewing', pr: 'leadbase #159' }, BOTS).ok).toBe(false);
    for (const field of ['repo', 'branch', 'title', 'task', 'line', 'text']) expect(parseReport({ bot: 'cloud-1', code: 'building', [field]: 'leadbase' }, BOTS).ok).toBe(false);
  });

  it('the feed parser keeps a valid slot label and drops a label on any other bot or in any other shape', () => {
    const feed = parseFeed({ bots: [
      { bot: 'cloud-1', code: 'building', pr: 'leadbase #159' },
      { bot: 'cloud-2', code: 'testing', pr: 'adrian/leadbase #160' },
      { bot: 'grace', code: 'reviewing', pr: 'leadbase #161' },
    ] }, BOTS, NOW);
    expect(feed?.bots.map((e) => [e.bot, e.pr])).toEqual([['cloud-1', 'leadbase #159'], ['cloud-2', null], ['grace', null]]);
  });

  it('turns a slot quiet after SLOT_TTL_MS whatever its code, and drops its label and lastWorkAt', () => {
    const at = (/** @type {number} */ ms) => new Date(NOW - ms).toISOString();
    const feed = parseFeed({ bots: [
      { bot: 'cloud-1', code: 'done', pr: 'leadbase #159', updatedAt: at(SLOT_TTL_MS - 60_000), lastWorkAt: at(SLOT_TTL_MS) },
      { bot: 'cloud-2', code: 'done', pr: 'leadbase #160', updatedAt: at(SLOT_TTL_MS + 60_000), lastWorkAt: at(SLOT_TTL_MS + 60_000) },
      { bot: 'cloud-3', code: 'waiting_review', pr: 'leadbase #161', updatedAt: at(SLOT_TTL_MS + 60_000) },
      { bot: 'sora', code: 'done', updatedAt: at(SLOT_TTL_MS + 60_000) },
    ] }, BOTS, NOW);
    expect(feed?.bots.map((e) => [e.bot, e.code, e.pr, e.lastWorkAt !== null])).toEqual([
      ['cloud-1', 'done', 'leadbase #159', true], ['cloud-2', 'quiet', null, false], ['cloud-3', 'quiet', null, false], ['sora', 'done', null, false],
    ]);
  });
});

describe('effectiveCode (expiry)', () => {
  const t0 = 1_000_000_000_000;
  it.each([['reviewing', TTL_MS.working], ['waiting_approval', TTL_MS.waiting], ['error_login', TTL_MS.error], ['in_meeting', TTL_MS.meeting]])('%s turns quiet after its TTL', (code, ttl) => {
    expect(effectiveCode(code, t0, t0 + ttl)).toBe(code);
    expect(effectiveCode(code, t0, t0 + ttl + 1)).toBe('quiet');
  });

  it('never expires idle codes', () => {
    expect(effectiveCode('done', t0, t0 + 365 * 86_400_000)).toBe('done');
  });
});

describe('parseFeed (what the page will render)', () => {
  const hostile = {
    updatedAt: '2026-12-17T15:00:00Z',
    lastReportAt: 'John Smith',
    bots: [
      { bot: 'nora', code: 'waiting_approval', line: 'loan RSC-1042', handoffTo: 'John Smith' },
      ...FUZZ.map((s) => ({ bot: 'grace', code: s, line: s, text: s, name: s })),
      ...FUZZ.map((s) => ({ bot: s, code: 'reviewing', line: s })),
      { id: '00000000-1111-4222-8333-444444444444', name: 'Grace', state: 'working', line: 'Reviewing Smith loan RSC-1042' },
      null, 'grace', 7,
    ],
  };

  it('keeps only known bots with known codes, and drops every other field', () => {
    const feed = parseFeed(hostile, BOTS, NOW);
    expect(feed?.bots.every((e) => BOTS.includes(e.bot) && Object.hasOwn(CODES, e.code))).toBe(true);
    expect(feed?.bots.find((e) => e.bot === 'nora')).toEqual({ bot: 'nora', code: 'waiting_approval', handoffTo: null, pr: null, updatedAt: null, lastWorkAt: null });
    expect(feed?.lastReportAt).toBeNull();
  });

  it('never yields text outside the code list, whatever the feed says', () => {
    const shown = (parseFeed(hostile, BOTS, NOW)?.bots ?? []).map((e) => lineFor(e.code));
    for (const line of shown) expect(WORDING.has(/** @type {string} */ (line))).toBe(true);
    const out = JSON.stringify(parseFeed(hostile, BOTS, NOW));
    for (const s of ['Smith', 'RSC', '1042', '＄', '＠', '<script', '1980', 'Main St']) expect(out).not.toContain(s);
  });

  it('treats a feed whose entries are all unrecognised as no feed, so the page falls back', () => {
    const old = { updatedAt: '2026-12-17T15:35:00Z', bots: [{ id: '00000000-1111-4222-8333-444444444444', name: 'Grace', state: 'idle', line: 'Idle' }] };
    expect(parseFeed(old, BOTS, NOW)).toBeNull();
    expect(parseFeed({ updatedAt: '2026-12-17T15:35:00Z', bots: [] }, BOTS, NOW)?.bots).toEqual([]);
  });

  it('expires stale entries the way the Worker does', () => {
    const at = (/** @type {number} */ ms) => new Date(NOW - ms).toISOString();
    const feed = parseFeed({ bots: [
      { bot: 'grace', code: 'handing_off', handoffTo: 'nora', updatedAt: at(TTL_MS.working + 1000) },
      { bot: 'nora', code: 'waiting_approval', updatedAt: at(TTL_MS.waiting + 1000) },
      { bot: 'claire', code: 'error_login', updatedAt: at(TTL_MS.error - 1000) },
      { bot: 'sora', code: 'done', updatedAt: at(30 * 86_400_000) },
    ] }, BOTS, NOW);
    expect(feed?.bots.map((e) => [e.bot, e.code, e.handoffTo])).toEqual([['grace', 'quiet', null], ['nora', 'quiet', null], ['claire', 'error_login', null], ['sora', 'done', null]]);
  });

  it('keeps one entry per bot', () => {
    expect(parseFeed({ bots: [{ bot: 'grace', code: 'reviewing' }, { bot: 'grace', code: 'done' }] }, BOTS, NOW)?.bots.map((e) => e.code)).toEqual(['reviewing']);
  });

  it('rejects feeds without a bots list', () => {
    for (const f of [null, [], 'x', { bots: 'grace' }]) expect(parseFeed(f, BOTS, NOW)).toBeNull();
  });

  it('maps unknown codes to no line at all', () => {
    for (const s of FUZZ.filter((s) => !Object.hasOwn(CODES, s))) expect(lineFor(s)).toBeNull();
  });
});

describe('checkFeedFile (status-branch CI check)', () => {
  it('accepts a codes-only file', () => {
    expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', bots: [{ bot: 'grace', code: 'reviewing', updatedAt: '2026-12-17T15:00:00Z' }, { bot: 'nora', code: 'handing_off', handoffTo: 'claire' }] }, BOTS)).toEqual([]);
  });

  it('rejects the old free-text format and never repeats its contents', () => {
    const old = { updatedAt: '2026-12-17T15:05:44.662Z', bots: [{ id: '00000000-1111-4222-8333-444444444444', name: 'Grace', state: 'working', line: 'Reviewing Smith loan RSC-1042' }] };
    const problems = checkFeedFile(old, BOTS);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).not.toMatch(/Smith|RSC|00000000-1111|Grace/);
  });

  it('rejects free text hidden in timestamps or a team field', () => {
    const entry = { bot: 'grace', code: 'reviewing' };
    for (const t of ['Acme Capital LLC 2020', 'Borrower Smith (555-123-4567) 12', 'DOB 01/02/1980', '2026-12-17T15:00:00Z Smith']) {
      expect(checkFeedFile({ updatedAt: t, bots: [entry] }, BOTS).length, t).toBeGreaterThan(0);
      expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', lastReportAt: t, bots: [entry] }, BOTS).length, t).toBeGreaterThan(0);
      expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', bots: [{ ...entry, updatedAt: t }] }, BOTS).length, t).toBeGreaterThan(0);
    }
    for (const s of FUZZ) expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', team: s, bots: [entry] }, BOTS).length).toBeGreaterThan(0);
  });

  it('rejects a bot listed twice', () => {
    expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', bots: [{ bot: 'grace', code: 'reviewing' }, { bot: 'grace', code: 'done' }] }, BOTS)).toEqual(['bots[1].bot appears more than once']);
  });

  it('rejects every fuzz string as a code, bot or extra field', () => {
    for (const s of FUZZ) {
      if (CODES[s]?.from !== 'system') expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', bots: [{ bot: 'grace', code: s }] }, BOTS).length, JSON.stringify(s)).toBeGreaterThan(0);
      expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', bots: [{ bot: s, code: 'idle' }] }, BOTS).length).toBeGreaterThan(0);
      expect(checkFeedFile({ updatedAt: '2026-12-17T15:00:00Z', bots: [{ bot: 'grace', code: 'idle', line: s }] }, BOTS).length).toBeGreaterThan(0);
    }
  });
});
