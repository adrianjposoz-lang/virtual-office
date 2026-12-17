import { describe, expect, it } from 'vitest';
import { loadFeed } from '../src/feed.js';
import { TEAM_BOTS } from '../shared/teams.js';

const BOTS = TEAM_BOTS.adrian;
const NOW = Date.parse('2026-12-17T16:40:00Z');
const WORKER = 'https://worker.test/status.json', GITHUB = 'https://github.test/status.json';
const GOOD = { updatedAt: '2026-12-17T16:35:00.000Z', bots: [{ bot: 'grace', code: 'reviewing', updatedAt: '2026-12-17T16:35:00.000Z' }] };

/** @param {Record<string, unknown>} replies url -> JSON reply, or an Error to throw */
const fetcher = (replies) => async (/** @type {string} */ url) => {
  const reply = replies[url];
  if (reply instanceof Error) throw reply;
  return reply;
};

describe('loadFeed', () => {
  it('uses the Worker when it has reports', async () => {
    expect((await loadFeed([WORKER, GITHUB], BOTS, NOW, fetcher({ [WORKER]: GOOD, [GITHUB]: { bots: [] } })))?.url).toBe(WORKER);
  });

  it('falls back to the status branch when the Worker is unreachable', async () => {
    expect((await loadFeed([WORKER, GITHUB], BOTS, NOW, fetcher({ [WORKER]: new Error('503'), [GITHUB]: GOOD })))?.url).toBe(GITHUB);
  });

  it.each([
    ['an empty list', { bots: [] }],
    ['a reply with no report fields', { updatedAt: '2026-12-17T16:39:00.000Z', lastReportAt: null, team: 'adrian', bots: [] }],
    ['entries without a code', { bots: [{ bot: 'grace' }, { bot: 'nora', updatedAt: '2026-12-17T16:39:00.000Z' }] }],
    ['only no_report entries', { bots: [{ bot: 'grace', code: 'no_report' }, { bot: 'nora', code: 'no_report' }] }],
  ])('falls back to the status branch when the Worker sends %s', async (_name, reply) => {
    const loaded = await loadFeed([WORKER, GITHUB], BOTS, NOW, fetcher({ [WORKER]: reply, [GITHUB]: GOOD }));
    expect(loaded?.url).toBe(GITHUB);
    expect(loaded.feed?.bots.map((e) => e.bot)).toEqual(['grace']);
  });

  it('returns no feed but reached, so the page shows its demo view, when every source answers empty', async () => {
    expect(await loadFeed([WORKER, GITHUB], BOTS, NOW, fetcher({ [WORKER]: { bots: [] }, [GITHUB]: { updatedAt: '2026-12-17T16:39:00.000Z', bots: [] } }))).toEqual({ url: null, feed: null, reached: true });
  });

  it('returns not reached, so the page warns the feed is unreachable, when every source fails', async () => {
    expect(await loadFeed([WORKER, GITHUB], BOTS, NOW, fetcher({ [WORKER]: new Error('503'), [GITHUB]: new Error('offline') }))).toEqual({ url: null, feed: null, reached: false });
  });
});
