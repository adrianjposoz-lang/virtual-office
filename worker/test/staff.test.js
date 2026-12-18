import { createExecutionContext, createScheduledController, reset, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GRAPH_PRESENCE_URL } from '../presence/graph.js';
import { RETENTION_DAYS, dayOf, startOfDay } from '../presence/history.js';
import worker from '../index.js';

const BASE = 'https://vo.test';
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** Synthetic Entra-style ids, never real ones. @param {number} n */
const guid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ROSTER = [
  { id: guid(1), slug: 'person-a', name: 'Test Person A', role: 'Test Role A' },
  { id: guid(2), slug: 'person-b', name: 'Test Person B', role: 'Test Role B' },
  { id: guid(3), slug: 'person-c', name: 'Test Person C' },
];
const staffEnv = {
  ...env,
  MS_TENANT_ID: '11111111-1111-4111-8111-111111111111', MS_CLIENT_ID: '22222222-2222-4222-8222-222222222222',
  MS_CLIENT_SECRET: 'synthetic-secret', STAFF_ROSTER_JSON: JSON.stringify(ROSTER),
};
/** Never in a response or a log: any GUID (user, tenant or client id), the secret, the token, or Graph's free text. */
const LEAK = /[0-9a-f]{8}-[0-9a-f]{4}-|synthetic-secret|fake-token|Fake /i;
const FREE_TEXT = /Fake /;

/** @param {number} t */
const iso = (t) => new Date(t).toISOString();
/** Start of the Central day `back` days before the one t falls on. @param {number} t @param {number} back */
function localDayStart(t, back) {
  let day = dayOf(iso(t));
  for (let i = 0; i < back; i++) day = dayOf(iso(startOfDay(day) - 1));
  return startOfDay(day);
}

/** One Graph presence entry, with the free-text fields that must never be kept. @param {number} n @param {string} availability @param {string} [activity] */
const presence = (n, availability, activity = availability) => ({
  id: guid(n), availability, activity, statusMessage: { message: { content: `Fake status for ${n}` } }, outOfOfficeSettings: { message: 'Fake OOO', isOutOfOffice: false },
});

/** A fake Entra + Graph on globalThis.fetch. `reply` is the presence list Graph returns; `sent` records the ids it was asked for. @param {unknown[]} reply */
function mockGraph(reply) {
  const graph = { reply, tokenStatus: 200, tokenCalls: 0, sent: /** @type {string[][]} */ ([]) };
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith('https://login.microsoftonline.com/')) {
      graph.tokenCalls++;
      return graph.tokenStatus === 200 ? Response.json({ access_token: 'fake-token', expires_in: 3600 }) : new Response(null, { status: graph.tokenStatus });
    }
    if (url === GRAPH_PRESENCE_URL) {
      graph.sent.push(JSON.parse(String(init?.body)).ids);
      return Response.json({ value: graph.reply });
    }
    throw new Error('unexpected request');
  });
  return { graph, spy };
}

/** The i-th (1 to 20) of a seeded day's changes: available and in_meeting by turns, then offline. @param {number} i */
const seededCode = (i) => (i === 20 ? 'offline' : i % 2 ? 'available' : 'in_meeting');
/**
 * What history must serve for a day that starts offline and has seededCode(i) from base + i * step: 19 steps online,
 * 9 of them in meetings, then offline until `end`. @param {number} dayStart @param {number} base @param {number} step @param {number} end
 */
const seededDay = (dayStart, base, step, end) => ({
  day: dayOf(iso(dayStart)), firstSeenAt: iso(base + step), lastSeenAt: iso(base + 20 * step), onlineMinutes: Math.round((19 * step) / MIN), meetingMinutes: Math.round((9 * step) / MIN),
  segments: [{ code: 'offline', start: iso(dayStart), end: iso(base + step) }, ...Array.from({ length: 20 }, (_, k) => ({ code: seededCode(k + 1), start: iso(base + (k + 1) * step), end: iso(k === 19 ? end : base + (k + 2) * step) }))],
});

/** @param {number} scheduledTime @param {Cloudflare.Env} [e] @param {string} [cron] */
async function tick(scheduledTime, e = staffEnv, cron = '*/2 * * * *') {
  const ctx = createExecutionContext();
  await worker.scheduled(createScheduledController({ cron, scheduledTime }), e, ctx);
  await waitOnExecutionContext(ctx);
}

/** @param {string} path @param {Cloudflare.Env} [e] */
const get = (path, e = staffEnv) => worker.fetch(new Request(BASE + path), e);
/** @param {string} path @param {Cloudflare.Env} [e] */
const getJson = async (path, e = staffEnv) => /** @type {any} */ (await (await get(path, e)).json());
const staffStore = () => env.PRESENCE.get(env.PRESENCE.idFromName('staff'));
/** Every row of every table, as stored. */
const dump = () => runInDurableObject(staffStore(), (_i, state) => {
  const all = (/** @type {string} */ table, /** @type {string} */ order) => state.storage.sql.exec(`SELECT * FROM ${table} ORDER BY ${order}`).toArray();
  return { transitions: all('transitions', 'rowid'), latest: all('latest', 'user_id'), meta: all('meta', 'key'), days: all('days', 'day, user_id') };
});
const EMPTY = { transitions: [], latest: [], meta: [], days: [] };

/** @type {import('vitest').MockInstance<typeof console.log>} */
let log;
beforeEach(() => { log = vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(async () => { vi.restoreAllMocks(); await reset(); });

describe('staff poll', () => {
  it('asks Graph for exactly the roster, keeps only roster ids and codes, and writes only changes', async () => {
    const { graph } = mockGraph([presence(1, 'Available'), presence(2, 'Busy', 'InAMeeting'), presence(3, 'Away'), presence(99, 'Available')]);
    const t = Date.now() - 10 * MIN;
    await tick(t);
    expect(graph.sent).toEqual([ROSTER.map((p) => p.id)]);
    expect((await dump()).transitions).toEqual([
      { user_id: guid(1), code: 'available', changed_at: t },
      { user_id: guid(2), code: 'in_meeting', changed_at: t },
      { user_id: guid(3), code: 'away', changed_at: t },
    ]);

    await tick(t + 2 * MIN);
    expect((await dump()).transitions).toHaveLength(3);

    graph.reply = [presence(1, 'Available'), presence(2, 'Offline'), presence(3, 'Away')];
    await tick(t + 4 * MIN);
    const db = await dump();
    expect(db.transitions.slice(3)).toEqual([{ user_id: guid(2), code: 'offline', changed_at: t + 4 * MIN }]);
    expect(db.latest).toEqual([
      { user_id: guid(1), code: 'available', since: t },
      { user_id: guid(2), code: 'offline', since: t + 4 * MIN },
      { user_id: guid(3), code: 'away', since: t },
    ]);
    expect(db.meta.map((r) => r.key).sort()).toEqual(['closed_through', 'graph_token', 'polled_at']);
    expect(JSON.stringify(db)).not.toMatch(FREE_TEXT);
    expect(JSON.stringify(db)).not.toContain(guid(99));
    expect(graph.sent).toHaveLength(3);
    expect(graph.tokenCalls).toBe(1);
    expect(log.mock.calls.flat().join('\n')).not.toMatch(LEAK);
  });

  it('keeps the Graph token in the Durable Object between polls', async () => {
    const { graph } = mockGraph([presence(1, 'Available')]);
    const t = Date.now();
    await tick(t);
    await tick(t + 2 * MIN);
    expect(graph.tokenCalls).toBe(1);
    await runInDurableObject(staffStore(), (_i, state) => { state.storage.sql.exec("DELETE FROM meta WHERE key = 'graph_token'"); });
    await tick(t + 4 * MIN);
    expect(graph.tokenCalls).toBe(2);
  });

  it('ignores a tick older than the last poll, so a late overlapping tick cannot overwrite newer data', async () => {
    const { graph } = mockGraph([presence(1, 'Available')]);
    const t = Date.now();
    await tick(t);
    graph.reply = [presence(1, 'Offline')];
    await tick(t - 2 * MIN);
    expect((await dump()).transitions).toEqual([['available', 1], ['offline', 2], ['offline', 3]].map(([code, n]) => ({ user_id: guid(+n), code, changed_at: t })));
    expect((await getJson('/api/staff/status')).updatedAt).toBe(iso(t));
  });

  it('keeps the newer token when a slower overlapping poll finishes last', async () => {
    let tokens = 0, polls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: `fake-token-${++tokens}`, expires_in: 3600 });
      if (++polls === 1) await new Promise((r) => setTimeout(r, 100));
      return Response.json({ value: [presence(1, 'Available')] });
    });
    const t = Date.now(), slow = tick(t);
    await new Promise((r) => setTimeout(r, 30));
    await tick(t + 2 * MIN);
    await slow;
    expect(JSON.parse(String((await dump()).meta.find((r) => r.key === 'graph_token')?.value)).token).toBe('fake-token-2');
  });

  it('records someone taken off the roster as offline, so a re-add carries nothing across the gap', async () => {
    const { graph } = mockGraph([presence(1, 'Available'), presence(2, 'Busy', 'InAMeeting'), presence(3, 'Away')]);
    const t = Date.now() - 4 * MIN, without = { ...staffEnv, STAFF_ROSTER_JSON: JSON.stringify(ROSTER.filter((p) => p.id !== guid(2))) };
    await tick(t);
    graph.reply = [presence(1, 'Available'), presence(3, 'Away')];
    await tick(t + 2 * MIN, without);
    await tick(t + 4 * MIN, without);
    expect((await dump()).transitions.slice(3)).toEqual([{ user_id: guid(2), code: 'offline', changed_at: t + 2 * MIN }]);
  });

  it('records anyone a successful poll leaves out as offline, once', async () => {
    const { graph } = mockGraph([presence(1, 'Available'), presence(2, 'Busy')]);
    const t = Date.now() - 4 * MIN;
    await tick(t);
    graph.reply = [presence(1, 'Available')];
    await tick(t + 2 * MIN);
    await tick(t + 4 * MIN);
    expect((await dump()).transitions).toEqual([
      { user_id: guid(1), code: 'available', changed_at: t }, { user_id: guid(2), code: 'busy', changed_at: t }, { user_id: guid(3), code: 'offline', changed_at: t },
      { user_id: guid(2), code: 'offline', changed_at: t + 2 * MIN },
    ]);
  });

  it('after more than 10 minutes without a successful poll, records everyone still online as offline from the last one', async () => {
    const reply = [presence(1, 'Available'), presence(2, 'Offline'), presence(3, 'Busy')], { graph } = mockGraph(reply);
    const t = Date.now() - 11 * HOUR, back = t + 10 * MIN + 10 * HOUR;
    await tick(t);
    await tick(t + 10 * MIN);
    graph.reply = [];
    await tick(t + 12 * MIN);
    graph.reply = reply;
    await tick(back);
    expect((await dump()).transitions).toEqual([
      { user_id: guid(1), code: 'available', changed_at: t }, { user_id: guid(2), code: 'offline', changed_at: t }, { user_id: guid(3), code: 'busy', changed_at: t },
      { user_id: guid(1), code: 'offline', changed_at: t + 10 * MIN }, { user_id: guid(3), code: 'offline', changed_at: t + 10 * MIN },
      { user_id: guid(1), code: 'available', changed_at: back }, { user_id: guid(3), code: 'busy', changed_at: back },
    ]);
  });

  it('parses the roster: drops invalid entries, keeps the first of a repeated id or slug, lowercases ids', async () => {
    const roster = [
      { id: '0000000A-0000-4000-8000-00000000000A', slug: 'person-a', name: 'Test Person A' },
      { id: '0000000a-0000-4000-8000-00000000000a', slug: 'person-dup-id', name: 'Test Person Dup' },
      { id: guid(2), slug: 'person-a', name: 'Test Person Dup Slug' },
      { id: guid(3), slug: 'Person-C', name: 'Test Person C' },
      { id: guid(4), slug: 'person-d', name: '' },
      { id: guid(5), slug: 'person-e', name: 'Test Person E', role: 7 },
      { id: 'not-a-guid', slug: 'person-f', name: 'Test Person F' },
      null,
      'person-g',
      { id: guid(8), slug: 'person-h', name: 'Test Person H', role: 'Test Role H' },
    ];
    const { graph } = mockGraph([]);
    const e = { ...staffEnv, STAFF_ROSTER_JSON: JSON.stringify(roster) };
    await tick(Date.now(), e);
    expect(graph.sent).toEqual([['0000000a-0000-4000-8000-00000000000a', guid(8)]]);
    expect((await getJson('/api/staff/status', e)).staff).toEqual([
      { slug: 'person-a', name: 'Test Person A', role: '', code: null, since: null },
      { slug: 'person-h', name: 'Test Person H', role: 'Test Role H', code: null, since: null },
    ]);
  });
});

describe('retention', () => {
  it('keeps RETENTION_DAYS Central days and carries each user\'s last older code to the cutoff, even when Graph fails', async () => {
    const now = Date.now(), cutoff = localDayStart(now, RETENTION_DAYS - 1);
    await runInDurableObject(staffStore(), (_i, state) => {
      const sql = state.storage.sql;
      for (const [id, code, at] of [[guid(1), 'busy', now - 40 * DAY], [guid(1), 'away', now - 35 * DAY], [guid(1), 'available', now - HOUR], [guid(2), 'offline', now - 40 * DAY]]) {
        sql.exec('INSERT INTO transitions VALUES (?, ?, ?)', id, code, at);
      }
      sql.exec('INSERT INTO latest VALUES (?, ?, ?), (?, ?, ?)', guid(1), 'available', now - HOUR, guid(2), 'offline', now - 40 * DAY);
    });
    const expected = [
      { user_id: guid(1), code: 'away', changed_at: cutoff },
      { user_id: guid(1), code: 'available', changed_at: now - HOUR },
      { user_id: guid(2), code: 'offline', changed_at: cutoff },
    ];

    const { graph } = mockGraph([presence(1, 'Available'), presence(2, 'Offline')]);
    graph.tokenStatus = 400;
    await tick(now);
    expect(graph.tokenCalls).toBe(1);
    expect(graph.sent).toEqual([]);
    const db = await dump();
    expect(db.transitions).toEqual(expected);
    expect(db.meta.map((r) => r.key)).not.toContain('polled_at');

    graph.tokenStatus = 200;
    await tick(now + 1);
    expect(graph.sent).toHaveLength(1);
    expect((await dump()).transitions).toEqual([...expected, { user_id: guid(3), code: 'offline', changed_at: now + 1 }]);
  });

  it('ages out someone removed from the roster, keeping their recent data, and never serves a since older than the window', async () => {
    const now = Date.now(), cutoff = localDayStart(now, RETENTION_DAYS - 1);
    await runInDurableObject(staffStore(), (_i, state) => {
      const sql = state.storage.sql;
      for (const [id, code, at] of [[guid(1), 'busy', now - 40 * DAY], [guid(8), 'away', now - 40 * DAY], [guid(8), 'available', now - HOUR], [guid(9), 'away', now - 40 * DAY]]) {
        sql.exec('INSERT INTO transitions VALUES (?, ?, ?)', id, code, at);
      }
      sql.exec('INSERT INTO latest VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)', guid(1), 'busy', now - 40 * DAY, guid(8), 'available', now - HOUR, guid(9), 'away', now - 40 * DAY);
      sql.exec("INSERT INTO days VALUES (?, ?, '{}')", dayOf(iso(cutoff - 1)), guid(1));
    });
    mockGraph([]);
    await tick(now);
    const db = await dump();
    expect(db.transitions).toEqual([{ user_id: guid(1), code: 'busy', changed_at: cutoff }, { user_id: guid(8), code: 'available', changed_at: now - HOUR }]);
    expect(db.latest).toEqual([{ user_id: guid(1), code: 'busy', since: cutoff }, { user_id: guid(8), code: 'available', since: now - HOUR }]);
    expect(db.days).toEqual([]);
    expect((await getJson('/api/staff/status')).staff[0]).toMatchObject({ code: 'busy', since: iso(cutoff) });
  });
});

describe('GET /api/staff/status', () => {
  it('serves the roster in order with code and since, uncached and open to any origin, and offline for someone Graph leaves out', async () => {
    const { graph } = mockGraph([presence(2, 'Busy', 'InAMeeting'), presence(1, 'Available')]);
    const t = Date.now() - 4 * MIN;
    await tick(t);
    graph.reply = [presence(2, 'Busy', 'InAMeeting'), presence(1, 'BeRightBack')];
    await tick(t + 2 * MIN);
    const r = await get('/api/staff/status');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({
      updatedAt: iso(t + 2 * MIN),
      staff: [
        { slug: 'person-a', name: 'Test Person A', role: 'Test Role A', code: 'away', since: iso(t + 2 * MIN) },
        { slug: 'person-b', name: 'Test Person B', role: 'Test Role B', code: 'in_meeting', since: iso(t) },
        { slug: 'person-c', name: 'Test Person C', role: '', code: 'offline', since: iso(t) },
      ],
    });
    expect(text).not.toMatch(LEAK);
  });
});

describe('GET /api/staff/history', () => {
  it('rolls up yesterday from ticks 10 minutes apart: first and last seen, online and meeting minutes, and segments', async () => {
    const { graph } = mockGraph([]);
    const yesterday = localDayStart(Date.now(), 1), at = (/** @type {number} */ h) => yesterday + h * HOUR;
    for (let m = 9 * 60; m <= 11 * 60; m += 10) {
      graph.reply = [m < 600 ? presence(1, 'Available') : m < 660 ? presence(1, 'Busy', 'InAMeeting') : presence(1, 'Offline')];
      await tick(yesterday + m * MIN);
    }

    const r = await get('/api/staff/history?days=30');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    const text = await r.text(), body = JSON.parse(text);
    expect(body).toMatchObject({ updatedAt: iso(at(11)), timeZone: 'America/Chicago', days: 30 });
    expect(body.staff.map((/** @type {any} */ s) => [s.slug, s.name, s.role, s.days.length])).toEqual([
      ['person-a', 'Test Person A', 'Test Role A', 30], ['person-b', 'Test Person B', 'Test Role B', 30], ['person-c', 'Test Person C', '', 30],
    ]);
    const days = body.staff[0].days;
    expect(days.at(-1).day).toBe(dayOf(iso(Date.now())));
    expect(days.at(-2)).toEqual({
      day: dayOf(iso(yesterday)), firstSeenAt: iso(at(9)), lastSeenAt: iso(at(11)), onlineMinutes: 120, meetingMinutes: 60,
      segments: [{ code: 'available', start: iso(at(9)), end: iso(at(10)) }, { code: 'in_meeting', start: iso(at(10)), end: iso(at(11)) }],
    });
    expect(days.map((/** @type {any} */ d) => d.day)).toEqual([...new Set(days.map((/** @type {any} */ d) => d.day))].sort());
    expect(body.staff[1].days.every((/** @type {any} */ d) => d.firstSeenAt === null && d.onlineMinutes === 0 && d.segments.every((/** @type {any} */ s) => s.code === 'offline'))).toBe(true);
    expect(text).not.toMatch(LEAK);
  });

  it('serves stored finished days plus today live, reading about one row per person per stored day, then one row until the next poll', async () => {
    const t = Date.now(), today = localDayStart(t, 0), step = Math.floor((t - today) / 21), ids = ROSTER.map((p) => p.id);
    await runInDurableObject(staffStore(), (_i, state) => {
      const sql = state.storage.sql;
      // Yesterday is left empty: a tick in the first minutes after midnight does not close it yet.
      for (let back = RETENTION_DAYS - 1; back >= 0; back--) {
        const start = localDayStart(t, back);
        if (back !== 1) ids.forEach((id, u) => { for (let i = 1; i <= 20; i++) sql.exec('INSERT INTO transitions VALUES (?, ?, ?)', id, seededCode(i), back ? start + u * MIN + i * HOUR : start + i * step); });
      }
      for (const id of ids) sql.exec('INSERT INTO latest VALUES (?, ?, ?)', id, 'offline', today + 20 * step);
      sql.exec("INSERT INTO meta VALUES ('polled_at', ?)", String(t));
    });
    mockGraph([]);
    await tick(t);
    const reads = await runInDurableObject(staffStore(), (instance, state) => {
      const sql = state.storage.sql, exec = sql.exec, cursors = /** @type {SqlStorageCursor<any>[]} */ ([]);
      sql.exec = /** @type {typeof exec} */ ((/** @type {[string, ...unknown[]]} */ ...args) => { const c = exec.apply(sql, args); cursors.push(c); return c; });
      const read = () => { cursors.length = 0; instance.history(ids, RETENTION_DAYS, t); return cursors.reduce((n, c) => n + c.rowsRead, 0); };
      try { return [read(), read()]; } finally { sql.exec = exec; }
    });
    expect(reads[0]).toBeLessThan((RETENTION_DAYS - 1) * ids.length + 20 * ids.length + ids.length + 10);
    expect(reads[1]).toBeLessThanOrEqual(2);

    const body = await getJson('/api/staff/history');
    const fifth = localDayStart(t, 5);
    expect(body.staff.map((/** @type {any} */ s) => s.days.at(-6))).toEqual(ids.map((_id, u) => seededDay(fifth, fifth + u * MIN, HOUR, localDayStart(t, 4))));
    expect(body.staff.map((/** @type {any} */ s) => s.days.at(-1))).toEqual(ids.map(() => seededDay(today, today, step, t)));
  });

  it.each([['days=0', 1], ['days=999', 30], ['days=abc', 30], ['days=-5', 1], ['days=7.9', 7], ['days=%20', 30], ['', 30]])('serves ?%s as %i days', async (query, n) => {
    const body = await getJson(`/api/staff/history?${query}`);
    expect(body.days).toBe(n);
    expect(body.staff.map((/** @type {any} */ s) => s.days.length)).toEqual([n, n, n]);
  });
});

describe('without staff config', () => {
  it.each([
    ['MS_TENANT_ID unset', { MS_TENANT_ID: undefined }],
    ['MS_CLIENT_ID unset', { MS_CLIENT_ID: undefined }],
    ['MS_CLIENT_SECRET unset', { MS_CLIENT_SECRET: undefined }],
    ['STAFF_ROSTER_JSON unset', { STAFF_ROSTER_JSON: undefined }],
    ['an empty MS_CLIENT_SECRET', { MS_CLIENT_SECRET: '' }],
    ['a roster that is not JSON', { STAFF_ROSTER_JSON: '[{"id":' }],
    ['a roster that is not a list', { STAFF_ROSTER_JSON: JSON.stringify({ slug: 'person-a', name: 'Test Person A' }) }],
    ['a roster with no valid entry', { STAFF_ROSTER_JSON: JSON.stringify([{ id: 'not-a-guid', slug: 'person-a', name: 'Test Person A' }]) }],
  ])('with %s: skips the poll, calls nothing, stores nothing, and serves empty lists', async (_name, override) => {
    const { spy } = mockGraph([presence(1, 'Available')]);
    const e = { ...staffEnv, ...override };
    await tick(Date.now(), e);
    expect(spy).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('staff presence: not configured, skipping poll');
    const status = await get('/api/staff/status', e), history = await get('/api/staff/history', e);
    expect([status.status, history.status]).toEqual([200, 200]);
    expect(await status.json()).toEqual({ updatedAt: null, staff: [] });
    expect(await history.json()).toEqual({ updatedAt: null, timeZone: 'America/Chicago', days: 30, staff: [] });
    expect(await dump()).toEqual(EMPTY);
  });
});

describe('existing routes and cron', () => {
  it('keeps staff data out of /status.json', async () => {
    mockGraph([presence(1, 'Available'), presence(2, 'Busy')]);
    await tick(Date.now());
    const r = await get('/status.json');
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(JSON.parse(text)).toMatchObject({ team: 'adrian', bots: [] });
    expect(text).not.toMatch(/person-|Test Person|Test Role|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  it('runs the heartbeat, not the staff poll, on the */5 cron', async () => {
    const { spy } = mockGraph([presence(1, 'Available')]);
    const before = Date.now();
    await tick(before, staffEnv, '*/5 * * * *');
    expect(spy).not.toHaveBeenCalled();
    const heartbeatAt = await runInDurableObject(env.STORE.get(env.STORE.idFromName('adrian')), (_i, state) => state.storage.get('heartbeatAt'));
    expect(heartbeatAt).toBeGreaterThanOrEqual(before);
    expect(await dump()).toEqual(EMPTY);
  });

  it('serves the staff routes to GET only and lists them at the root', async () => {
    expect((await worker.fetch(new Request(`${BASE}/api/staff/status`, { method: 'POST' }), staffEnv)).status).toBe(404);
    expect(await (await get('/')).text()).toContain('GET /api/staff/status, GET /api/staff/history');
  });
});
