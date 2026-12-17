import { describe, expect, it } from 'vitest';
import { DOOR, LEAD_BOX, LINGER_MS, MEETING, ZONES, desks, doorQueue, loungeSeats, meetingSeats, placeFor, route } from '../src/layout.js';
import { POLL_MS, pollDelay } from '../src/poll.js';
import { TEAM } from '../src/team.js';

const NOW = Date.parse('2026-12-17T15:40:00Z');
const info = (/** @type {string} */ id) => /** @type {(typeof TEAM)[number]} */ (TEAM.find((b) => b.id === id));
/** @param {{ x: number, z: number }} p @param {{ x: number, z: number, w: number, d: number }} r */
const inside = (p, r) => Math.abs(p.x - r.x) < r.w / 2 && Math.abs(p.z - r.z) < r.d / 2;
/** @param {{ x: number, z: number, w: number, d: number }} a @param {{ x: number, z: number, w: number, d: number }} b */
const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2;

describe('Meeting Room', () => {
  it('seats an in_meeting bot in the Meeting Room', () => {
    expect(placeFor(info('ai-drian'), { code: 'in_meeting' }, NOW)).toBe('meeting');
    for (const s of meetingSeats) expect(inside(s, MEETING)).toBe(true);
  });

  it('leaves other codes where they were', () => {
    expect(placeFor(info('ai-drian'), { code: 'reviewing' }, NOW)).toBe('desk');
    expect(placeFor(info('ai-drian'), { code: 'error_login' }, NOW)).toBe('desk');
    expect(placeFor(info('ai-drian'), { code: 'done' }, NOW)).toBe('lounge');
    expect(placeFor(info('ai-drian'), { code: 'quiet' }, NOW)).toBe('lounge');
  });
});

describe('Engineering with cloud slots', () => {
  it('gives all eight cloud slots, Recon, Planner and the other engineering bots a desk inside the Engineering area', () => {
    const eng = TEAM.filter((b) => b.dept === 'eng');
    expect(eng.filter((b) => b.cloud)).toHaveLength(8);
    expect(eng.map((b) => b.id)).toEqual(expect.arrayContaining(['recon', 'planner']));
    for (const b of eng) { expect(inside(desks[b.id].desk, ZONES.eng), b.id).toBe(true); expect(inside(desks[b.id].seat, ZONES.eng), b.id).toBe(true); }
  });

  it('keeps every desk, chair and area clear of the others', () => {
    const things = [
      ...TEAM.map((b) => ({ id: b.id + ' desk', x: desks[b.id].desk.x, z: desks[b.id].desk.z, w: b.dept === 'lead' ? 3 : 1.6, d: 1 })),
      ...TEAM.map((b) => ({ id: b.id + ' chair', x: desks[b.id].seat.x, z: desks[b.id].seat.z - 0.05, w: 0.8, d: 0.9 })),
      ...doorQueue.map((p, i) => ({ id: 'queue ' + i, x: p.x, z: p.z, w: 0.8, d: 0.6 })),
      { id: 'meeting', ...MEETING },
    ];
    for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) expect(overlap(things[i], things[j]), things[i].id + ' / ' + things[j].id).toBe(false);
    const zones = Object.entries(ZONES).concat([['meeting', { ...MEETING, labelZ: 0 }]]);
    for (let i = 0; i < zones.length; i++) for (let j = i + 1; j < zones.length; j++) expect(overlap(zones[i][1], zones[j][1]), zones[i][0] + ' / ' + zones[j][0]).toBe(false);
  });

  it('shows an idle or stale cloud slot as an empty desk', () => {
    for (const code of ['idle', 'done', 'quiet', 'no_report']) expect(placeFor(info('cloud-3'), { code }, NOW)).toBe('hidden');
    expect(placeFor(info('cloud-3'), { code: 'building' }, NOW)).toBe('desk');
    expect(placeFor(info('cloud-3'), { code: 'waiting_review' }, NOW)).toBe('door');
  });
});

describe('walking routes', () => {
  const BODY = 0.3;
  const chairs = [...TEAM.map((b) => ({ id: b.id, x: desks[b.id].seat.x, z: desks[b.id].seat.z - 0.05, w: 0.8, d: 0.9 })), ...meetingSeats.map((s, i) => ({ id: 'meeting chair ' + i, x: s.x, z: s.z + (s.face === 0 ? -0.05 : 0.05), w: 0.8, d: 0.9 }))];
  const obstacles = [...TEAM.map((b) => ({ id: b.id, x: desks[b.id].desk.x, z: desks[b.id].desk.z, w: b.dept === 'lead' ? 3 : 1.6, d: 1 })), ...chairs, { id: 'meeting table', x: MEETING.x, z: MEETING.z, ...MEETING.table }];
  /** @param {any} A @param {any} B @param {string[]} own */
  function clashes(A, B, own) {
    const pts = [[A.x, A.z], ...route(A, B)], hits = new Set();
    for (let k = 1; k < pts.length; k++) {
      const [x0, z0] = pts[k - 1], [x1, z1] = pts[k], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.05);
      for (let t = 0; t <= n; t++) {
        const p = { x: x0 + (x1 - x0) * t / n, z: z0 + (z1 - z0) * t / n };
        for (const o of obstacles) if (!own.includes(o.id) && Math.abs(p.x - o.x) < o.w / 2 + BODY && Math.abs(p.z - o.z) < o.d / 2 + BODY) hits.add(o.id);
      }
    }
    return [...hits];
  }

  it('takes every desk bot to the lounge and back without crossing another desk, chair or the meeting table', () => {
    for (const b of TEAM.filter((t) => t.dept !== 'lead')) {
      expect(clashes(desks[b.id].seat, loungeSeats[0], [b.id]), b.id + ' out').toEqual([]);
      expect(clashes(loungeSeats[0], desks[b.id].seat, [b.id]), b.id + ' in').toEqual([]);
    }
  });

  it('takes Engineering bots to the knock queue and every meeting chair without crossing anything', () => {
    for (const b of TEAM.filter((t) => t.dept === 'eng')) {
      for (const q of doorQueue) expect(clashes(desks[b.id].seat, q, [b.id]), b.id + ' to queue').toEqual([]);
      meetingSeats.forEach((s, i) => {
        expect(clashes(desks[b.id].seat, s, [b.id, 'meeting chair ' + i]), b.id + ' to meeting chair ' + i).toEqual([]);
        expect(clashes(s, desks[b.id].seat, [b.id, 'meeting chair ' + i]), b.id + ' from meeting chair ' + i).toEqual([]);
      });
    }
  });

  it('leaves room for seated legs (about 1 m) between every meeting chair and the table', () => {
    for (const s of meetingSeats) expect(Math.abs(s.z - MEETING.z) - MEETING.table.d / 2).toBeGreaterThanOrEqual(1.0);
  });

  it('keeps the knocker, skirt included (0.5 m), clear of the glass wall and the door posts', () => {
    const k = /** @type {any} */ (doorQueue[0]);
    expect(Math.abs(k.z - LEAD_BOX.z1)).toBeGreaterThanOrEqual(0.5);
    for (const postX of [DOOR.x - 1, DOOR.x + 1, LEAD_BOX.x1]) expect(Math.abs(k.x - postX)).toBeGreaterThan(0.5 + 0.075);
  });

  it('keeps the knocker off the way into the Lead Office', () => {
    const knocker = /** @type {any} */ (doorQueue[0]);
    const path = route(desks['eng-lead'].stand, desks.grace.stand);
    for (const [x, z] of path) expect(Math.hypot(x - knocker.x, z - knocker.z)).toBeGreaterThan(0.72);
  });
});

describe('knock queue', () => {
  it('sends every waiting code to the Lead Office door, with one knocking spot and no two spots on top of each other', () => {
    for (const code of ['waiting_approval', 'waiting_answer', 'waiting_review']) expect(placeFor(info('nora'), { code }, NOW)).toBe('door');
    expect(doorQueue.filter((s) => s.knock)).toEqual([doorQueue[0]]);
    for (let i = 0; i < doorQueue.length; i++) for (let j = i + 1; j < doorQueue.length; j++) expect(Math.hypot(doorQueue[i].x - doorQueue[j].x, doorQueue[i].z - doorQueue[j].z)).toBeGreaterThan(1.2);
  });
});

describe('Recon and Planner', () => {
  it('get regular Engineering desks: seated while working, lounge when idle', () => {
    for (const id of ['recon', 'planner']) {
      expect(info(id)).toMatchObject({ dept: 'eng' });
      expect(info(id).cloud).toBeUndefined();
      expect(desks[id].seat.area).toBe('row1');
      expect(placeFor(info(id), { code: 'researching' }, NOW)).toBe('desk');
      expect(placeFor(info(id), { code: 'idle' }, NOW)).toBe('lounge');
    }
  });
});

describe('Grace\'s fixed seat', () => {
  it.each(['idle', 'done', 'waiting_approval', 'error', 'in_meeting', 'quiet', 'no_report'])('keeps Grace at her Lead Office seat with %s', (code) => {
    expect(placeFor(info('grace'), { code }, NOW)).toBe('desk');
    expect(inside(desks.grace.seat, ZONES.lead)).toBe(true);
  });
});

describe('linger after short turns', () => {
  it.each(['done', 'idle'])('keeps a bot at its desk 1:59 after work with %s, then sends it to the lounge at 2:01', (code) => {
    expect(LINGER_MS).toBe(120_000);
    expect(placeFor(info('sora'), { code, lastWorkAt: NOW - 119_000 }, NOW)).toBe('desk');
    expect(placeFor(info('sora'), { code, lastWorkAt: NOW - 121_000 }, NOW)).toBe('lounge');
    expect(placeFor(info('cloud-1'), { code, lastWorkAt: NOW - 119_000 }, NOW)).toBe('desk');
    expect(placeFor(info('cloud-1'), { code, lastWorkAt: NOW - 121_000 }, NOW)).toBe('hidden');
  });

  it('never lingers on a stale (quiet) status', () => {
    expect(placeFor(info('sora'), { code: 'quiet', lastWorkAt: NOW - 1000 }, NOW)).toBe('lounge');
  });
});

describe('feed polling', () => {
  it('polls every 12 s while visible, pauses while hidden, and backs off after repeated errors', () => {
    expect(pollDelay(false, 0)).toBe(POLL_MS.visible);
    expect(POLL_MS.visible).toBe(12_000);
    expect(pollDelay(true, 0)).toBeNull();
    expect(pollDelay(true, 5)).toBeNull();
    expect(pollDelay(false, 2)).toBe(12_000);
    expect(pollDelay(false, 3)).toBe(60_000);
  });
});
