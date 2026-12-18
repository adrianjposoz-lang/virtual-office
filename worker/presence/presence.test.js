import { beforeEach, describe, expect, it } from 'vitest';
import { GRAPH_PRESENCE_URL, MAX_IDS_PER_REQUEST, TOKEN_EXPIRY_BUFFER_MS, clearTokenCache, fetchPresencesByUserIds, getGraphToken } from './graph.js';
import { dailyRollup, dayOf, latestCodes, pruneTransitions, recordTransitions, startOfDay } from './history.js';
import { PRESENCE_CODES, presenceCode, toPresence } from './map.js';

/** Synthetic Entra-style ids, never real ones. @param {number} n */
const guid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CREDS = { tenantId: '11111111-1111-4111-8111-111111111111', clientId: '22222222-2222-4222-8222-222222222222', clientSecret: 'synthetic-secret' };
const TOKEN_URL = `https://login.microsoftonline.com/${CREDS.tenantId}/oauth2/v2.0/token`;

describe('presenceCode and toPresence', () => {
  it('maps all 13 Graph availability values onto the five codes', () => {
    const expected = {
      Available: 'available', AvailableIdle: 'away', Away: 'away', BeRightBack: 'away', Busy: 'busy', BusyIdle: 'busy', DoNotDisturb: 'busy', Focusing: 'busy',
      InACall: 'in_meeting', InAMeeting: 'in_meeting', Offline: 'offline', Presenting: 'in_meeting', PresenceUnknown: 'offline',
    };
    for (const [availability, code] of Object.entries(expected)) {
      expect(presenceCode(availability, availability)).toBe(code);
      expect(PRESENCE_CODES).toContain(code);
    }
  });

  it('counts a calendar-block meeting, a call and presenting as in_meeting', () => {
    expect(presenceCode('Busy', 'InAMeeting')).toBe('in_meeting');
    expect(presenceCode('Busy', 'InACall')).toBe('in_meeting');
    expect(presenceCode('Busy', 'InAConferenceCall')).toBe('in_meeting');
    expect(presenceCode('DoNotDisturb', 'Presenting')).toBe('in_meeting');
    expect(presenceCode('BusyIdle', 'InAMeeting')).toBe('in_meeting');
    expect(presenceCode('Busy', 'Busy')).toBe('busy');
  });

  it('never lets an activity override away, available or offline', () => {
    expect(presenceCode('Away', 'OutOfOffice')).toBe('away');
    expect(presenceCode('Away', 'InAMeeting')).toBe('away');
    expect(presenceCode('Available', 'InACall')).toBe('available');
    expect(presenceCode('Offline', 'OffWork')).toBe('offline');
  });

  it('rejects unknown or missing availability', () => {
    for (const a of ['available', 'OutOfOffice', '', null, undefined, 3]) expect(presenceCode(a, 'Available')).toBeNull();
    expect(toPresence({ id: guid(1), availability: 'Lunch' })).toBeNull();
    expect(toPresence({ availability: 'Available' })).toBeNull();
    expect(toPresence(null)).toBeNull();
  });

  it('keeps only the user id and code, dropping status messages and every other field', () => {
    const raw = {
      id: guid(1), availability: 'Busy', activity: 'InAMeeting',
      statusMessage: { message: { content: 'SECRET-NOTE at the clinic' } },
      outOfOfficeSettings: { message: 'SECRET-OOO', isOutOfOffice: true },
      workLocation: { workLocationType: 'remote', placeId: 'SECRET-PLACE' },
      sequenceNumber: 'C1_SECRET', freeText: 'SECRET',
    };
    const presence = toPresence(raw);
    expect(presence).toEqual({ userId: guid(1), code: 'in_meeting' });
    expect(Object.keys(presence ?? {})).toEqual(['userId', 'code']);
    expect(JSON.stringify(presence)).not.toContain('SECRET');
  });
});

/**
 * A fake Graph + Entra. `presence` decides each presence reply from the ids sent and the call number.
 * Like the Workers runtime's fetch, it refuses to be called as a method.
 * @param {{ presence?: (ids: string[], n: number) => Response | Promise<Response>, token?: (n: number) => Response }} [handlers]
 */
function fakeGraph({ presence, token } = {}) {
  const calls = { token: /** @type {URLSearchParams[]} */ ([]), presence: /** @type {Array<{ ids: string[], auth: string }>} */ ([]) };
  const presenceReply = presence ?? ((ids) => Response.json({ value: ids.map((id) => ({ id, availability: 'Available', activity: 'Available' })) }));
  /** @this {unknown} @param {string} url @param {RequestInit} [init] @returns {Promise<Response>} */
  const fetchImpl = async function (url, init) {
    if (this !== undefined) throw new TypeError('Illegal invocation');
    if (url === TOKEN_URL) {
      calls.token.push(new URLSearchParams(String(init?.body)));
      return token ? token(calls.token.length) : Response.json({ access_token: `token-${calls.token.length}`, expires_in: 3600 });
    }
    if (url === GRAPH_PRESENCE_URL) {
      const { ids } = JSON.parse(String(init?.body));
      calls.presence.push({ ids, auth: new Headers(init?.headers).get('authorization') ?? '' });
      return presenceReply(ids, calls.presence.length);
    }
    throw new Error(`unexpected request to ${url}`);
  };
  return { fetchImpl, calls };
}

const noSleep = async () => {};

describe('getGraphToken', () => {
  beforeEach(clearTokenCache);

  it('requests a client-credentials token for the Graph default scope', async () => {
    const { fetchImpl, calls } = fakeGraph();
    expect(await getGraphToken({ ...CREDS, fetchImpl })).toBe('token-1');
    expect(Object.fromEntries(calls.token[0])).toEqual({
      grant_type: 'client_credentials', client_id: CREDS.clientId, client_secret: CREDS.clientSecret, scope: 'https://graph.microsoft.com/.default',
    });
  });

  it('reuses the cached token until the expiry buffer, then fetches a new one', async () => {
    const { fetchImpl, calls } = fakeGraph();
    let t = 0;
    const now = () => t;
    expect(await getGraphToken({ ...CREDS, fetchImpl, now })).toBe('token-1');
    t = 3600_000 - TOKEN_EXPIRY_BUFFER_MS - 1;
    expect(await getGraphToken({ ...CREDS, fetchImpl, now })).toBe('token-1');
    t += 1;
    expect(await getGraphToken({ ...CREDS, fetchImpl, now })).toBe('token-2');
    expect(calls.token).toHaveLength(2);
  });

  it('throws an error that carries only the status, not the credentials', async () => {
    const { fetchImpl } = fakeGraph({ token: () => Response.json({ error_description: `bad secret for ${CREDS.clientId}` }, { status: 401 }) });
    const err = await getGraphToken({ ...CREDS, fetchImpl }).catch((e) => e);
    expect(err.message).toBe('token request failed (401)');
  });

  it('rejects a token response without a usable token or lifetime', async () => {
    for (const body of ['null', '[]', '{"access_token":"t"}', '{"access_token":"t","expires_in":0}', '{"access_token":"t","expires_in":"3600"}', '{"expires_in":3600}']) {
      clearTokenCache();
      const { fetchImpl } = fakeGraph({ token: () => new Response(body, { headers: { 'content-type': 'application/json' } }) });
      const err = await getGraphToken({ ...CREDS, fetchImpl }).catch((e) => e);
      expect(err.message).toBe('token response is malformed');
    }
  });
});

describe('fetchPresencesByUserIds', () => {
  beforeEach(clearTokenCache);

  it('returns mapped presence for allow-listed users and caches the token across polls', async () => {
    const { fetchImpl, calls } = fakeGraph();
    const first = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1), guid(2)], fetchImpl, sleep: noSleep });
    await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: noSleep });
    expect(first).toEqual({ presences: [{ userId: guid(1), code: 'available' }, { userId: guid(2), code: 'available' }], failedUserIds: [], errors: [] });
    expect(calls.token).toHaveLength(1);
    expect(calls.presence.map((c) => c.auth)).toEqual(['Bearer token-1', 'Bearer token-1']);
  });

  it('splits more than 650 ids into chunks and sends each allowed id exactly once', async () => {
    const allowedUserIds = Array.from({ length: 1301 }, (_, i) => guid(i + 1));
    const { fetchImpl, calls } = fakeGraph();
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [...allowedUserIds, guid(5)], fetchImpl, sleep: noSleep });
    expect(calls.presence.map((c) => c.ids.length)).toEqual([MAX_IDS_PER_REQUEST, MAX_IDS_PER_REQUEST, 1]);
    expect(calls.presence.flatMap((c) => c.ids)).toEqual(allowedUserIds);
    expect(result.presences).toHaveLength(1301);
  });

  it('drops anyone Graph returns who was not on the allow-list, and skips malformed allow-list entries', async () => {
    const { fetchImpl, calls } = fakeGraph({
      presence: () => Response.json({ value: [
        { id: guid(1).toUpperCase(), availability: 'Busy', activity: 'InAMeeting' },
        { id: guid(99), availability: 'Available' },
        { id: guid(1), availability: 'Away' },
      ] }),
    });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1), 'staff-001', 'someone@example.com'], fetchImpl, sleep: noSleep });
    expect(calls.presence[0].ids).toEqual([guid(1)]);
    expect(result.presences).toEqual([{ userId: guid(1), code: 'in_meeting' }]);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.join(' ')).not.toContain('example.com');
  });

  it('refreshes the token and retries once on 401', async () => {
    const { fetchImpl, calls } = fakeGraph({
      presence: (ids, n) => (n === 1 ? new Response(null, { status: 401 }) : Response.json({ value: ids.map((id) => ({ id, availability: 'Busy' })) })),
    });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: noSleep });
    expect(result.presences).toEqual([{ userId: guid(1), code: 'busy' }]);
    expect(calls.presence.map((c) => c.auth)).toEqual(['Bearer token-1', 'Bearer token-2']);
  });

  it('uses the refreshed token even when it is already inside the expiry buffer', async () => {
    const { fetchImpl, calls } = fakeGraph({
      token: (n) => Response.json({ access_token: `token-${n}`, expires_in: 60 }),
      presence: (ids, n) => (n === 1 ? new Response(null, { status: 401 }) : Response.json({ value: ids.map((id) => ({ id, availability: 'Busy' })) })),
    });
    await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: noSleep });
    expect(calls.presence.map((c) => c.auth)).toEqual(['Bearer token-1', 'Bearer token-2']);
  });

  it('gives up after a second 401 and reports the ids as failed', async () => {
    const { fetchImpl, calls } = fakeGraph({ presence: () => new Response(null, { status: 401 }) });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: noSleep });
    expect(result).toEqual({ presences: [], failedUserIds: [guid(1)], errors: ['presence request failed (401)'] });
    expect(calls.presence).toHaveLength(2);
    expect(calls.token).toHaveLength(2);
  });

  it('waits for Retry-After on 429, then succeeds', async () => {
    /** @type {number[]} */
    const waits = [];
    const { fetchImpl } = fakeGraph({
      presence: (ids, n) => (n === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '7' } }) : Response.json({ value: ids.map((id) => ({ id, availability: 'Offline' })) })),
    });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: async (ms) => { waits.push(ms); } });
    expect(waits).toEqual([7000]);
    expect(result.presences).toEqual([{ userId: guid(1), code: 'offline' }]);
  });

  it('stops polling, without sending early, when Retry-After is longer than it will wait', async () => {
    /** @type {number[]} */
    const waits = [];
    const allowedUserIds = Array.from({ length: 651 }, (_, i) => guid(i + 1));
    const { fetchImpl, calls } = fakeGraph({ presence: () => new Response(null, { status: 429, headers: { 'retry-after': '300' } }) });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds, fetchImpl, sleep: async (ms) => { waits.push(ms); } });
    expect(calls.presence).toHaveLength(1);
    expect(waits).toEqual([]);
    expect(result).toEqual({ presences: [], failedUserIds: allowedUserIds, errors: ['presence request failed (429)'] });
  });

  it('retries a throttled or failing token endpoint like Graph itself', async () => {
    /** @type {number[]} */
    const waits = [];
    const { fetchImpl, calls } = fakeGraph({
      token: (n) => {
        if (n === 1) return new Response(null, { status: 429, headers: { 'retry-after': '5' } });
        if (n === 2) return new Response(null, { status: 503 });
        return Response.json({ access_token: 'token-ok', expires_in: 3600 });
      },
    });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: async (ms) => { waits.push(ms); } });
    expect(waits).toEqual([5000, 2000]);
    expect(calls.presence.map((c) => c.auth)).toEqual(['Bearer token-ok']);
    expect(result.presences).toEqual([{ userId: guid(1), code: 'available' }]);
  });

  it('reports a malformed presence response as failed', async () => {
    const { fetchImpl } = fakeGraph({ presence: () => new Response('null', { headers: { 'content-type': 'application/json' } }) });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: noSleep });
    expect(result).toEqual({ presences: [], failedUserIds: [guid(1)], errors: ['presence response is malformed'] });
  });

  it('retries transient 5xx and network errors with backoff', async () => {
    /** @type {number[]} */
    const waits = [];
    const { fetchImpl } = fakeGraph({
      presence: (ids, n) => {
        if (n === 1) return new Response(null, { status: 503 });
        if (n === 2) throw new TypeError('connection reset');
        return Response.json({ value: ids.map((id) => ({ id, availability: 'Available' })) });
      },
    });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1)], fetchImpl, sleep: async (ms) => { waits.push(ms); } });
    expect(waits).toEqual([1000, 2000]);
    expect(result.presences).toEqual([{ userId: guid(1), code: 'available' }]);
  });

  it('keeps polling other chunks when one keeps failing, without throwing', async () => {
    const allowedUserIds = Array.from({ length: 651 }, (_, i) => guid(i + 1));
    const { fetchImpl, calls } = fakeGraph({
      presence: (ids) => (ids.length > 1 ? new Response(null, { status: 500 }) : Response.json({ value: [{ id: ids[0], availability: 'Away' }] })),
    });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds, fetchImpl, sleep: noSleep });
    expect(calls.presence).toHaveLength(5);
    expect(result.failedUserIds).toEqual(allowedUserIds.slice(0, 650));
    expect(result.presences).toEqual([{ userId: guid(651), code: 'away' }]);
    expect(result.errors).toEqual(['presence request failed (500)']);
  });

  it('reports every id as failed when no token can be had', async () => {
    const { fetchImpl, calls } = fakeGraph({ token: () => new Response('nope', { status: 400 }) });
    const result = await fetchPresencesByUserIds({ ...CREDS, allowedUserIds: [guid(1), guid(2)], fetchImpl, sleep: noSleep });
    expect(result).toEqual({ presences: [], failedUserIds: [guid(1), guid(2)], errors: ['token request failed (400)'] });
    expect(calls.presence).toHaveLength(0);
  });
});

describe('recordTransitions', () => {
  it('records only changes, so repeating a poll adds nothing', () => {
    const poll = [{ userId: 'staff-001', code: /** @type {const} */ ('available') }, { userId: 'staff-002', code: /** @type {const} */ ('busy') }];
    const first = recordTransitions(new Map(), poll, '2026-12-17T15:00:00.000Z');
    expect(first.transitions).toEqual([
      { userId: 'staff-001', code: 'available', changedAt: '2026-12-17T15:00:00.000Z' },
      { userId: 'staff-002', code: 'busy', changedAt: '2026-12-17T15:00:00.000Z' },
    ]);
    expect(recordTransitions(first.lastCodes, poll, '2026-12-17T15:05:00.000Z').transitions).toEqual([]);
    const changed = recordTransitions(first.lastCodes, [{ userId: 'staff-001', code: 'in_meeting' }], '2026-12-17T15:10:00.000Z');
    expect(changed.transitions).toEqual([{ userId: 'staff-001', code: 'in_meeting', changedAt: '2026-12-17T15:10:00.000Z' }]);
    expect(changed.lastCodes.get('staff-002')).toBe('busy');
  });

  it('stays idempotent after a restart by rebuilding the last codes from stored transitions', () => {
    const stored = [
      { userId: 'staff-001', code: /** @type {const} */ ('available'), changedAt: '2026-12-17T15:00:00.000Z' },
      { userId: 'staff-001', code: /** @type {const} */ ('away'), changedAt: '2026-12-17T16:00:00.000Z' },
    ];
    expect(recordTransitions(latestCodes(stored), [{ userId: 'staff-001', code: 'away' }], '2026-12-17T16:05:00.000Z').transitions).toEqual([]);
  });
});

/** @param {string} userId @param {Array<[string, import('./map.js').PresenceCode]>} steps */
const history = (userId, steps) => steps.map(([changedAt, code]) => ({ userId, code, changedAt }));

describe('Central time days', () => {
  it('starts days at local midnight across both DST changes', () => {
    expect(new Date(startOfDay('2026-12-17')).toISOString()).toBe('2026-12-17T06:00:00.000Z');
    expect(new Date(startOfDay('2026-03-08')).toISOString()).toBe('2026-03-08T06:00:00.000Z');
    expect(new Date(startOfDay('2026-03-09')).toISOString()).toBe('2026-03-09T05:00:00.000Z');
    expect(new Date(startOfDay('2026-11-01')).toISOString()).toBe('2026-11-01T05:00:00.000Z');
    expect(new Date(startOfDay('2026-11-02')).toISOString()).toBe('2026-11-02T06:00:00.000Z');
    expect(dayOf('2026-03-09T04:59:59Z')).toBe('2026-03-08');
    expect(dayOf('2026-03-09T05:00:00Z')).toBe('2026-03-09');
    for (const day of ['12/17/2026', '2026-02-29', '2026-04-31', '2026-13-01']) expect(() => startOfDay(day)).toThrow(RangeError);
    expect(new Date(startOfDay('2028-02-29')).toISOString()).toBe('2028-02-29T06:00:00.000Z');
  });
});

describe('dailyRollup', () => {
  it('computes first/last seen, online and meeting minutes, and the timeline', () => {
    const transitions = history('staff-001', [
      ['2026-12-16T23:00:00.000Z', 'offline'],
      ['2026-12-17T14:30:00.000Z', 'available'],
      ['2026-12-17T16:00:00.000Z', 'in_meeting'],
      ['2026-12-17T17:00:00.000Z', 'busy'],
      ['2026-12-17T18:00:00.000Z', 'away'],
      ['2026-12-17T23:15:00.000Z', 'offline'],
    ]);
    expect(dailyRollup(transitions, '2026-12-17')).toEqual([{
      userId: 'staff-001',
      day: '2026-12-17',
      firstSeenAt: '2026-12-17T14:30:00.000Z',
      lastSeenAt: '2026-12-17T23:15:00.000Z',
      onlineMinutes: 525,
      meetingMinutes: 60,
      segments: [
        { code: 'offline', start: '2026-12-17T06:00:00.000Z', end: '2026-12-17T14:30:00.000Z' },
        { code: 'available', start: '2026-12-17T14:30:00.000Z', end: '2026-12-17T16:00:00.000Z' },
        { code: 'in_meeting', start: '2026-12-17T16:00:00.000Z', end: '2026-12-17T17:00:00.000Z' },
        { code: 'busy', start: '2026-12-17T17:00:00.000Z', end: '2026-12-17T18:00:00.000Z' },
        { code: 'away', start: '2026-12-17T18:00:00.000Z', end: '2026-12-17T23:15:00.000Z' },
        { code: 'offline', start: '2026-12-17T23:15:00.000Z', end: '2026-12-18T06:00:00.000Z' },
      ],
    }]);
  });

  it('counts a 23-hour spring-forward day and a 25-hour fall-back day', () => {
    const allDay = history('staff-001', [['2026-03-01T00:00:00.000Z', 'available']]);
    expect(dailyRollup(allDay, '2026-03-08')[0].onlineMinutes).toBe(23 * 60);
    expect(dailyRollup(allDay, '2026-11-01')[0].onlineMinutes).toBe(25 * 60);
    expect(dailyRollup(allDay, '2026-11-01')[0].segments).toEqual([{ code: 'available', start: '2026-11-01T05:00:00.000Z', end: '2026-11-02T06:00:00.000Z' }]);
  });

  it('splits a meeting that crosses local midnight on a DST day between the two days', () => {
    const transitions = history('staff-001', [['2026-03-09T04:30:00.000Z', 'in_meeting'], ['2026-03-09T05:30:00.000Z', 'offline']]);
    expect(dailyRollup(transitions, '2026-03-08')[0]).toMatchObject({ meetingMinutes: 30, lastSeenAt: '2026-03-09T05:00:00.000Z' });
    expect(dailyRollup(transitions, '2026-03-09')[0]).toMatchObject({ meetingMinutes: 30, firstSeenAt: '2026-03-09T05:00:00.000Z' });
  });

  it('stops counting at the last successful poll and skips people with no data yet', () => {
    const transitions = [
      ...history('staff-001', [['2026-12-17T15:00:00.000Z', 'available']]),
      ...history('staff-002', [['2026-12-18T15:00:00.000Z', 'available']]),
    ];
    const [rollup, ...rest] = dailyRollup(transitions, '2026-12-17', { until: '2026-12-17T16:00:00.000Z' });
    expect(rest).toEqual([]);
    expect(rollup).toMatchObject({ userId: 'staff-001', onlineMinutes: 60, lastSeenAt: '2026-12-17T16:00:00.000Z' });
  });

  it('reports no online time for someone offline all day', () => {
    const [rollup] = dailyRollup(history('staff-001', [['2026-12-10T00:00:00.000Z', 'offline']]), '2026-12-17');
    expect(rollup).toMatchObject({ firstSeenAt: null, lastSeenAt: null, onlineMinutes: 0, meetingMinutes: 0 });
  });
});

describe('pruneTransitions', () => {
  // Dec 31, 6 AM Central: the 30 local days kept are Dec 2 to Dec 31, starting at Dec 2 midnight Central.
  const now = '2026-12-31T12:00:00.000Z';
  const cutoff = '2026-12-02T06:00:00.000Z';
  const transitions = [
    ...history('staff-001', [['2026-11-01T12:00:00.000Z', 'available'], ['2026-11-20T12:00:00.000Z', 'busy'], ['2026-12-02T15:00:00.000Z', 'in_meeting'], ['2026-12-02T16:00:00.000Z', 'away']]),
    ...history('staff-002', [['2026-11-15T12:00:00.000Z', 'offline']]),
    ...history('staff-003', [['2026-12-02T05:59:59.000Z', 'available']]),
  ];

  it('keeps the last 30 whole Central days and re-dates each user\'s earlier code to the cutoff', () => {
    expect(pruneTransitions(transitions, { now })).toEqual([
      { userId: 'staff-001', code: 'busy', changedAt: cutoff },
      { userId: 'staff-002', code: 'offline', changedAt: cutoff },
      { userId: 'staff-003', code: 'available', changedAt: cutoff },
      ...transitions.filter((t) => t.changedAt.startsWith('2026-12-02T1')),
    ]);
  });

  it('changes nothing on a second run, for rollups, or for an unchanged poll after a restart', () => {
    const pruned = pruneTransitions(transitions, { now });
    expect(pruneTransitions(pruned, { now })).toEqual(pruned);
    expect(dailyRollup(pruned, '2026-12-02')).toEqual(dailyRollup(transitions, '2026-12-02'));
    const poll = [{ userId: 'staff-001', code: /** @type {const} */ ('away') }, { userId: 'staff-002', code: /** @type {const} */ ('offline') }];
    expect(recordTransitions(latestCodes(pruned), poll, now).transitions).toEqual([]);
  });

  it('honours a custom retention window', () => {
    const recent = history('staff-001', [['2026-12-20T12:00:00.000Z', 'available'], ['2026-12-30T12:00:00.000Z', 'offline']]);
    expect(pruneTransitions(recent, { now, retentionDays: 7 })).toEqual(history('staff-001', [['2026-12-25T06:00:00.000Z', 'available'], ['2026-12-30T12:00:00.000Z', 'offline']]));
  });
});
