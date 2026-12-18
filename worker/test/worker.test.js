import { createExecutionContext, createScheduledController, reset, runDurableObjectAlarm, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import { CODES, SLOT_TTL_MS, TTL_MS } from '../../shared/status.js';
import { FUZZ } from '../../test/fuzz-corpus.js';
import { TEST_KEYS } from './keys.js';
import worker, { LIMITS, clientKey } from '../index.js';

const BASE = 'https://vo.test';
let ipSeq = 0;
const freshIp = () => `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

/** @param {unknown} body @param {{ key?: string | null, ip?: string, raw?: BodyInit, headers?: Record<string, string>, path?: string }} [o] */
function post(body, o = {}) {
  /** @type {Record<string, string>} */
  const headers = { 'content-type': 'application/json', 'cf-connecting-ip': o.ip ?? freshIp(), ...o.headers };
  const key = o.key === undefined ? TEST_KEYS.adrian : o.key;
  if (key !== null) headers.authorization = `Bearer ${key}`;
  return exports.default.fetch(BASE + (o.path ?? '/status'), { method: 'POST', headers, body: o.raw ?? JSON.stringify(body) });
}
const getFeed = async (/** @type {string} */ query = '') => /** @type {Promise<any>} */ ((await exports.default.fetch(`${BASE}/status.json${query}`)).json());
const store = (/** @type {string} */ team) => env.STORE.get(env.STORE.idFromName(team));
/** The limits use one-minute windows; start a burst well inside one so it can't straddle two. */
async function freshMinute() {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100));
}

afterEach(() => reset());

describe('auth', () => {
  it('accepts the team key and stores only the code', async () => {
    const r = await post({ bot: 'grace', code: 'reviewing' });
    expect(r.status).toBe(200);
    const feed = await getFeed();
    expect(feed.bots).toEqual([{ bot: 'grace', code: 'reviewing', handoffTo: null, pr: null, updatedAt: expect.any(String), lastWorkAt: expect.any(String) }]);
    expect(feed.team).toBe('adrian');
  });

  it.each([
    ['no key', { key: null }],
    ['a wrong key of the same length', { key: 'x'.repeat(40) }],
    ['a prefix of the real key', { key: TEST_KEYS.adrian.slice(0, 39) }],
    ['the real key plus one character', { key: TEST_KEYS.adrian + 'a' }],
    ['a key shorter than the minimum, even if configured', { key: TEST_KEYS.dan }],
    ['a lowercase scheme', { key: null, headers: { authorization: `bearer ${TEST_KEYS.adrian}` } }],
  ])('rejects %s with 401', async (_name, o) => {
    expect((await post({ bot: 'grace', code: 'reviewing' }, o)).status).toBe(401);
  });

  it('ignores a key in the query string', async () => {
    expect((await post({ bot: 'grace', code: 'reviewing' }, { key: null, path: `/status?key=${TEST_KEYS.adrian}` })).status).toBe(401);
  });

  it("limits each key to its own team's bots", async () => {
    expect((await post({ bot: 'grace', code: 'reviewing' }, { key: TEST_KEYS.aidan })).status).toBe(400);
    expect((await getFeed('?team=aidan')).bots).toEqual([]);
  });
});

describe('free text', () => {
  it('rejects every fuzz string as a code, a bot, a handoff or an extra field, and none of it reaches the feed', async () => {
    for (const s of FUZZ) {
      for (const body of [{ bot: 'grace', code: s }, { bot: s, code: 'reviewing' }, { bot: 'grace', code: 'handing_off', handoffTo: s }, { bot: 'grace', code: 'reviewing', line: s }, { bot: 'grace', code: 'reviewing', text: s }]) {
        const r = await post(body);
        expect([400, 413], JSON.stringify(body).slice(0, 80)).toContain(r.status);
        expect(await r.text()).not.toContain(s || '\u0001');
      }
    }
    expect((await getFeed()).bots).toEqual([]);
  });

  it('serves only codes from the list, whatever is in storage', async () => {
    await runInDurableObject(store('adrian'), async (_i, state) => {
      await state.storage.put('bots', {
        '00000000-1111-4222-8333-444444444444': { state: 'working', line: 'Reviewing Smith loan RSC-1042', updatedAt: Date.now() },
        grace: { state: 'working', line: 'John Smith', updatedAt: Date.now() },
        nora: { code: 'Waiting on Jane Doe', updatedAt: Date.now() },
        claire: { code: 'drafting', handoffTo: null, updatedAt: Date.now() },
      });
      await state.storage.put('usage', { percentLeft: 12 });
    });
    const feed = await getFeed();
    expect(feed.bots.map((/** @type {any} */ b) => [b.bot, b.code])).toEqual([['claire', 'drafting']]);
    expect(JSON.stringify(feed)).not.toMatch(/Smith|RSC|Jane|00000000-1111|usage/);
  });

  it('survives corrupt stored entries and never serves an unchecked handoff', async () => {
    await runInDurableObject(store('adrian'), (_i, state) => state.storage.put('bots', {
      grace: { code: 'handing_off', handoffTo: 'John Smith, loan RSC-1042', updatedAt: Date.now() },
      nora: { code: 'drafting', handoffTo: null, updatedAt: 'yesterday' },
      claire: null,
      sora: { code: 'testing', handoffTo: null, updatedAt: Date.now() },
    }));
    const r = await exports.default.fetch(`${BASE}/status.json`);
    expect(r.status).toBe(200);
    const feed = /** @type {any} */ (await r.json());
    expect(feed.bots.map((/** @type {any} */ b) => b.bot)).toEqual(['sora']);
  });
});

describe('bad bodies', () => {
  it.each([['null', 'null'], ['an array', '[]'], ['a string', '"reviewing"'], ['a number', '7'], ['not JSON', '{bot:'], ['empty', '']])('returns 400, not 500, for %s', async (_name, raw) => {
    expect((await post(null, { raw })).status).toBe(400);
  });

  it('accepts a body at the cap and rejects one byte over', async () => {
    const body = JSON.stringify({ bot: 'grace', code: 'reviewing' });
    expect((await post(null, { raw: body.padEnd(LIMITS.bodyBytes, ' ') })).status).toBe(200);
    expect((await post(null, { raw: body.padEnd(LIMITS.bodyBytes + 1, ' ') })).status).toBe(413);
  });

  it('rejects an oversized streamed body that has no content-length', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(600));
    const stream = new ReadableStream({ start(c) { c.enqueue(chunk); c.enqueue(chunk); c.close(); } });
    expect((await post(null, { raw: stream })).status).toBe(413);
  });

  it('checks the size before the key', async () => {
    expect((await post(null, { key: null, raw: 'x'.repeat(LIMITS.bodyBytes + 1) })).status).toBe(413);
  });
});

describe('allowlist', () => {
  it.each([[{ bot: 'stranger', code: 'reviewing' }], [{ bot: 'grace', code: 'handing_off', handoffTo: 'stranger' }], [{ bot: 'grace', code: 'handing_off', handoffTo: 'grace' }], [{ bot: 'grace', code: 'quiet' }], [{ bot: 'grace', code: 'demo_coffee' }]])('rejects %j', async (body) => {
    expect((await post(body)).status).toBe(400);
  });

  it('accepts every bot code and a handoff to a teammate', async () => {
    for (const code of Object.keys(CODES).filter((c) => CODES[c].from === 'bot')) expect((await post({ bot: 'grace', code })).status).toBe(200);
    expect((await post({ bot: 'grace', code: 'handing_off', handoffTo: 'nora' })).status).toBe(200);
    expect((await getFeed()).bots).toEqual([{ bot: 'grace', code: 'handing_off', handoffTo: 'nora', pr: null, updatedAt: expect.any(String), lastWorkAt: expect.any(String) }]);
  });
});

describe('in_meeting', () => {
  it('accepts in_meeting from Ai-drian and serves it, and still rejects an unknown code', async () => {
    expect((await post({ bot: 'ai-drian', code: 'in_meeting' })).status).toBe(200);
    expect((await post({ bot: 'ai-drian', code: 'in_a_meeting' })).status).toBe(400);
    expect((await getFeed()).bots.map((/** @type {any} */ b) => [b.bot, b.code])).toEqual([['ai-drian', 'in_meeting']]);
  });
});

describe('Recon and Planner', () => {
  it('accepts their pings with the team key and serves them', async () => {
    expect((await post({ bot: 'recon', code: 'researching' })).status).toBe(200);
    expect((await post({ bot: 'planner', code: 'drafting' })).status).toBe(200);
    expect((await post({ bot: 'planner', code: 'drafting', pr: 'leadbase #159' })).status).toBe(400);
    expect((await getFeed()).bots.map((/** @type {any} */ b) => [b.bot, b.code])).toEqual([['recon', 'researching'], ['planner', 'drafting']]);
  });
});

describe('cloud slots', () => {
  it('accepts a slot with a "repo #123" label and serves only slot, code, label and times', async () => {
    expect((await post({ bot: 'cloud-1', code: 'building', pr: 'leadbase #159' })).status).toBe(200);
    expect((await post({ bot: 'cloud-2', code: 'testing' })).status).toBe(200);
    const bots = (await getFeed()).bots;
    expect(bots).toEqual([
      { bot: 'cloud-1', code: 'building', handoffTo: null, pr: 'leadbase #159', updatedAt: expect.any(String), lastWorkAt: expect.any(String) },
      { bot: 'cloud-2', code: 'testing', handoffTo: null, pr: null, updatedAt: expect.any(String), lastWorkAt: expect.any(String) },
    ]);
  });

  it.each([
    ['a PR title', { bot: 'cloud-1', code: 'building', pr: 'Fix login redirect for SSO users' }],
    ['a branch name', { bot: 'cloud-1', code: 'building', pr: 'cursor/fix-login-99c9' }],
    ['owner/repo', { bot: 'cloud-1', code: 'building', pr: 'adrian/leadbase #159' }],
    ['a URL', { bot: 'cloud-1', code: 'building', pr: 'https://github.com/adrian/leadbase/pull/159' }],
    ['an over-length label', { bot: 'cloud-1', code: 'building', pr: 'a'.repeat(31) + ' #159' }],
    ['uppercase', { bot: 'cloud-1', code: 'building', pr: 'Leadbase #159' }],
    ['extra whitespace', { bot: 'cloud-1', code: 'building', pr: 'leadbase  #159 ' }],
    ['cloud-9', { bot: 'cloud-9', code: 'building' }],
    ['a label from a bot that is not a cloud slot', { bot: 'grace', code: 'reviewing', pr: 'leadbase #159' }],
    ['an extra free-text field from a slot', { bot: 'cloud-1', code: 'building', task: 'Fix the login page' }],
    ['a repo field from a slot', { bot: 'cloud-1', code: 'building', repo: 'leadbase' }],
  ])('rejects %s with 400 and stores nothing', async (_name, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect((await getFeed()).bots).toEqual([]);
  });

  it('rejects every fuzz string as a slot label', async () => {
    for (const pr of FUZZ) expect((await post({ bot: 'cloud-1', code: 'building', pr })).status, JSON.stringify(pr).slice(0, 60)).not.toBe(200);
    expect((await getFeed()).bots).toEqual([]);
  });

  it('turns a slot that has not reported for SLOT_TTL_MS quiet and drops its label, even from done', async () => {
    const at = Date.now();
    await runInDurableObject(store('adrian'), (_i, state) => state.storage.put('bots', {
      'cloud-1': { code: 'done', handoffTo: null, pr: 'leadbase #159', updatedAt: at - SLOT_TTL_MS + 60_000, lastWorkAt: at - SLOT_TTL_MS },
      'cloud-2': { code: 'done', handoffTo: null, pr: 'leadbase #160', updatedAt: at - SLOT_TTL_MS - 60_000, lastWorkAt: at - SLOT_TTL_MS - 60_000 },
      sora: { code: 'done', handoffTo: null, updatedAt: at - SLOT_TTL_MS - 60_000 },
    }));
    expect((await getFeed()).bots.map((/** @type {any} */ b) => [b.bot, b.code, b.pr, b.lastWorkAt === null])).toEqual([
      ['cloud-1', 'done', 'leadbase #159', false], ['cloud-2', 'quiet', null, true], ['sora', 'done', null, true],
    ]);
  });
});

describe('lastWorkAt', () => {
  const lastWork = async () => Date.parse((await getFeed()).bots[0].lastWorkAt);

  it('is set by a work code and kept through done and idle', async () => {
    expect((await post({ bot: 'sora', code: 'idle' })).status).toBe(200);
    expect((await getFeed()).bots[0].lastWorkAt).toBeNull();
    await post({ bot: 'sora', code: 'testing' });
    const worked = await lastWork();
    expect(worked).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 5));
    await post({ bot: 'sora', code: 'done' });
    expect(await lastWork()).toBe(worked);
    await post({ bot: 'sora', code: 'idle' });
    expect(await lastWork()).toBe(worked);
    await post({ bot: 'sora', code: 'in_meeting' });
    expect(await lastWork()).toBe(worked);
    await new Promise((r) => setTimeout(r, 5));
    await post({ bot: 'sora', code: 'reviewing' });
    expect(await lastWork()).toBeGreaterThan(worked);
  });
});

describe('rate limits', () => {
  it('limits requests per IP', { timeout: 30_000 }, async () => {
    await freshMinute();
    const ip = freshIp();
    for (let i = 0; i < LIMITS.perIpPerMinute; i++) expect((await post({ bot: 'grace', code: 'idle' }, { ip })).status).toBe(200);
    expect((await post({ bot: 'grace', code: 'idle' }, { ip })).status).toBe(429);
    expect((await post({ bot: 'grace', code: 'idle' })).status).toBe(200);
  });

  it('limits accepted reports per team key across IPs', { timeout: 30_000 }, async () => {
    await freshMinute();
    for (let i = 0; i < LIMITS.perTeamPerMinute; i++) expect((await post({ bot: 'grace', code: 'idle' })).status).toBe(200);
    const r = await post({ bot: 'grace', code: 'idle' });
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('60');
  });

  it('blocks an IP after repeated wrong keys, even when it then sends the right key', async () => {
    const ip = freshIp();
    for (let i = 0; i < LIMITS.failsBeforeBlock; i++) expect((await post({ bot: 'grace', code: 'idle' }, { ip, key: `wrong-${i}`.padEnd(40, 'z') })).status).toBe(401);
    expect((await post({ bot: 'grace', code: 'idle' }, { ip })).status).toBe(429);
    expect((await post({ bot: 'grace', code: 'idle' })).status).toBe(200);
  });

  it('treats every address in one IPv6 /64 as one client', async () => {
    expect(clientKey('2001:db8:1:2::1')).toBe(clientKey('2001:0db8:0001:0002:ffff:ffff:ffff:ffff'));
    expect(clientKey('2001:db8:1:2::1')).not.toBe(clientKey('2001:db8:1:3::1'));
    expect(clientKey('::1')).toBe('0:0:0:0::/64');
    for (let i = 0; i < LIMITS.failsBeforeBlock; i++) expect((await post({}, { ip: `2001:db8:7:7::${(i + 1).toString(16)}`, key: null })).status).toBe(401);
    expect((await post({ bot: 'grace', code: 'idle' }, { ip: '2001:db8:7:7:abcd::99' })).status).toBe(429);
  });

  it('forgets a blocked IP once its cleanup alarm runs', async () => {
    const ip = freshIp();
    for (let i = 0; i < LIMITS.failsBeforeBlock; i++) await post({}, { ip, key: null });
    expect((await post({ bot: 'grace', code: 'idle' }, { ip })).status).toBe(429);
    expect(await runDurableObjectAlarm(env.GUARD.get(env.GUARD.idFromName(ip)))).toBe(true);
    expect((await post({ bot: 'grace', code: 'idle' }, { ip })).status).toBe(200);
  });
});

describe('expiry', () => {
  /** @param {string} code @param {number} age */
  async function seed(code, age) {
    await runInDurableObject(store('adrian'), (_i, state) => state.storage.put('bots', { grace: { code, handoffTo: code === 'handing_off' ? 'nora' : null, updatedAt: Date.now() - age } }));
    return (await getFeed()).bots[0];
  }

  it.each([['handing_off', TTL_MS.working], ['waiting_approval', TTL_MS.waiting], ['error_login', TTL_MS.error]])('shows %s until its TTL, then quiet', async (code, ttl) => {
    expect((await seed(code, ttl - 60_000)).code).toBe(code);
    expect(await seed(code, ttl + 60_000)).toMatchObject({ code: 'quiet', handoffTo: null });
  });

  it('keeps idle codes indefinitely', async () => {
    expect((await seed('done', 30 * 86_400_000)).code).toBe('done');
  });
});

describe('cron', () => {
  it('updates the heartbeat and purges old free-text entries and usage data', async () => {
    await runInDurableObject(store('adrian'), async (_i, state) => {
      await state.storage.put({ bots: { '00000000-1111-4222-8333-444444444444': { state: 'waiting', line: "Waiting on Adrian's OK", updatedAt: 1 }, grace: { code: 'reviewing', handoffTo: null, updatedAt: Date.now() } }, usage: { percentLeft: 5 }, heartbeatAt: 1 });
    });
    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), env, ctx);
    await waitOnExecutionContext(ctx);
    const stored = await runInDurableObject(store('adrian'), async (_i, state) => ({ bots: await state.storage.get('bots'), usage: await state.storage.get('usage'), heartbeatAt: await state.storage.get('heartbeatAt') }));
    expect(Object.keys(/** @type {object} */ (stored.bots))).toEqual(['grace']);
    expect(stored.usage).toBeUndefined();
    expect(stored.heartbeatAt).toBeGreaterThan(1);
    expect(Date.parse((await getFeed()).updatedAt)).toBe(stored.heartbeatAt);
  });
});

describe('routes', () => {
  it('serves the feed with open CORS and a short public cache', async () => {
    const r = await exports.default.fetch(`${BASE}/status.json`);
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('cache-control')).toBe('public, max-age=5');
  });

  it.each(['?team=nobody', '?team=__proto__', '?team=constructor'])('404s unknown teams (%s)', async (q) => {
    expect((await exports.default.fetch(`${BASE}/status.json${q}`)).status).toBe(404);
  });

  it('no longer has a /usage endpoint', async () => {
    expect((await post({ percentLeft: 50 }, { path: '/usage' })).status).toBe(404);
  });

  it.each(['/staff/', '/api/staff/status', '/api/staff/history'])('has no staff route at %s', async (path) => {
    expect((await exports.default.fetch(`${BASE}${path}`)).status).toBe(404);
  });

  it('serves only the public feed fields', async () => {
    await post({ bot: 'cloud-1', code: 'building', pr: 'leadbase #159' });
    await post({ bot: 'grace', code: 'handing_off', handoffTo: 'nora' });
    const feed = await getFeed();
    expect(Object.keys(feed).sort()).toEqual(['bots', 'lastReportAt', 'team', 'updatedAt']);
    expect(feed.bots).toHaveLength(2);
    for (const b of feed.bots) expect(Object.keys(b).sort()).toEqual(['bot', 'code', 'handoffTo', 'lastWorkAt', 'pr', 'updatedAt']);
  });

  it('does not allow cross-origin POSTs with credentials', async () => {
    const r = await exports.default.fetch(`${BASE}/status`, { method: 'OPTIONS' });
    expect(r.headers.get('access-control-allow-headers')).not.toMatch(/authorization/i);
    expect(r.headers.get('access-control-allow-methods')).not.toMatch(/POST/);
  });
});
