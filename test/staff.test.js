import { describe, expect, it } from 'vitest';
import { MEETING, STAFF_DESK_W, STAFF_ZONE, meetingStands, ZONES, awaySpots, breakSlots, desks, loungeSeats, meetingSeats, placeFor, researchSlots, route, seatStaff, staffDesks } from '../src/layout.js';
import { PRESENCE, duration, hours, parseStaffHistory, parseStaffStatus, sinceCT, timeline } from '../src/staff.js';
import { DEMO_STAFF, demoHistory, demoStatus } from '../src/staff-demo.js';
import { TEAM } from '../src/team.js';

const NOW = Date.parse('2026-12-17T21:40:00Z');
const STAFF = { staff: true };
/** @param {{ x: number, z: number, w: number, d: number }} a @param {{ x: number, z: number, w: number, d: number }} b */
const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2;
/** @param {{ x: number, z: number }} p */
const chair = (p) => ({ x: p.x, z: p.z, w: 0.8, d: 0.9 });
const desk = (/** @type {{ x: number, z: number }} */ p, w = STAFF_DESK_W) => ({ x: p.x, z: p.z, w, d: 1 });

describe('parseStaffStatus', () => {
  it('keeps each valid person and only the fields the page shows', () => {
    const { staff } = parseStaffStatus({ updatedAt: '2026-12-17T21:38:00.000Z', staff: [{ slug: 'alex-rivera', name: 'Alex Rivera', role: 'Office manager', code: 'busy', since: '2026-12-17T20:00:00.000Z', id: '00000000-0000-4000-8000-000000000001' }] });
    expect(staff).toEqual([{ slug: 'alex-rivera', name: 'Alex Rivera', role: 'Office manager', code: 'busy', since: '2026-12-17T20:00:00.000Z' }]);
  });

  it('drops bad or repeated entries and shows someone Teams has not answered for as offline', () => {
    const { staff } = parseStaffStatus({ staff: [
      { slug: 'sam-chen', name: 'Sam Chen', code: null, since: null }, { slug: 'sam-chen', name: 'Sam Again', code: 'busy' },
      { slug: 'Bad Slug', name: 'X', code: 'busy' }, { slug: 'no-name', code: 'busy' }, { slug: 'odd-code', name: 'Odd', code: 'DoNotDisturb' }, 'text', null,
    ] });
    expect(staff.map((s) => [s.slug, s.code])).toEqual([['sam-chen', 'offline'], ['odd-code', 'offline']]);
  });

  it.each([[{ updatedAt: null, staff: [] }], [{}], [null], ['<html>'], [{ staff: 'none' }]])('reads %j as nobody, without throwing', (reply) => {
    expect(parseStaffStatus(reply).staff).toEqual([]);
  });
});

describe('where staff appear', () => {
  it('maps the five presence codes to a desk, a typing desk, the Meeting Room, the break room and out of the office', () => {
    expect(Object.fromEntries(Object.keys(PRESENCE).map((code) => [code, placeFor(STAFF, { code }, NOW)]))).toEqual({ available: 'desk', busy: 'desk', in_meeting: 'meeting', away: 'away', offline: 'hidden' });
    expect([PRESENCE.busy.state, PRESENCE.available.state, PRESENCE.in_meeting.state]).toEqual(['working', 'idle', 'meeting']);
    expect(placeFor(STAFF, { code: 'reviewing' }, NOW)).toBe('hidden');
  });

  it('puts every staff desk and chair inside the staff area, clear of every bot desk, chair, area and the meeting room', () => {
    const things = staffDesks.flatMap((s) => [desk(s.desk), chair(s.seat)]);
    for (const t of things) expect(overlap(t, { ...STAFF_ZONE, w: STAFF_ZONE.w - 0.6, d: STAFF_ZONE.d - 0.6 }) && Math.abs(t.x - STAFF_ZONE.x) <= STAFF_ZONE.w / 2 && Math.abs(t.z - STAFF_ZONE.z) <= STAFF_ZONE.d / 2).toBe(true);
    for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) expect(overlap(things[i], things[j])).toBe(false);
    for (const z of [...Object.values(ZONES), MEETING, { x: -0.5, z: 13.3, w: 17, d: 7.4 }, { x: -8, z: 8, w: 0.8, d: 0.8 }, ...researchSlots.map((s) => ({ ...s, w: 0.72, d: 0.72 }))]) expect(overlap(STAFF_ZONE, z)).toBe(false);   // plus the break-room tile, the plant and the bots reading the research screens
    for (const b of TEAM) expect(overlap(STAFF_ZONE, desk(desks[b.id].desk, 1.6))).toBe(false);
  });

  it('lets five more stand in the Meeting Room once its eight chairs are taken, clear of the chairs and the table', () => {
    expect(meetingStands).toHaveLength(5);
    for (const s of meetingStands) {
      expect(Math.abs(s.x - MEETING.x) < MEETING.w / 2 && Math.abs(s.z - MEETING.z) < MEETING.d / 2).toBe(true);
      expect(overlap({ x: s.x, z: s.z, w: 0.72, d: 0.72 }, { x: MEETING.x, z: MEETING.z, ...MEETING.table })).toBe(false);
      for (const c of meetingSeats) expect(overlap({ x: s.x, z: s.z, w: 0.72, d: 0.72 }, chair(c))).toBe(false);
    }
  });

  describe('walking routes', () => {
    // A walking figure's arms reach 0.62 m either side of its path (1.24 m across); its body reaches 0.3 m ahead and behind.
    const ARMS = 0.62, BODY = 0.3;
    const furniture = [
      { id: 'plant', x: -8, z: 8.05, w: 1.1, d: 0.8 }, { id: 'research table', x: -26.7, z: 9.5, w: 1.4, d: 3.6 }, { id: 'break table', x: -6, z: 12.5, w: 2.2, d: 2.2 },
      ...[0, 1.6, 3.2, 4.8].map((a) => ({ id: 'stool', x: -6 + Math.cos(a) * 1.8, z: 12.5 + Math.sin(a) * 1.8, w: 0.7, d: 0.7 })),
      { id: 'fridge', x: -3.6, z: 16.3, w: 1.2, d: 1 }, { id: 'counter', x: 2.5, z: 16.3, w: 9, d: 1 },
    ];   // as office.js draws them; the plant by its leaves
    /** @type {Array<{ id: string | number, x: number, z: number, w: number, d: number }>} */
    const obstacles = [...staffDesks.flatMap((s, i) => [{ id: i, ...desk(s.desk) }, { id: i, ...chair(s.seat) }]), ...furniture];
    const standing = (/** @type {{ x: number, z: number }} */ p) => ({ x: p.x, z: p.z, w: 2 * ARMS, d: 2 * ARMS });
    /** Ids of the things a walk from A to B passes through, other than the walker's own. @param {any} A @param {any} B @param {Array<{ id: string | number, x: number, z: number, w: number, d: number }>} things @param {string | number} [own] */
    function crossed(A, B, own, things = obstacles) {
      const pts = [[A.x, A.z], ...route(A, B)], hits = new Set();
      for (let k = 1; k < pts.length; k++) {
        const [x0, z0] = pts[k - 1], [x1, z1] = pts[k], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.05);
        const [hx, hz] = Math.abs(x1 - x0) > Math.abs(z1 - z0) ? [BODY, ARMS] : [ARMS, BODY];
        for (let t = 0; t <= n; t++) {
          const p = { x: x0 + (x1 - x0) * t / n, z: z0 + (z1 - z0) * t / n };
          for (const o of things) if (o.id !== own && Math.abs(p.x - o.x) < o.w / 2 + hx && Math.abs(p.z - o.z) < o.d / 2 + hz) hits.add(o.id);
        }
      }
      return [...hits];
    }

    it('walks staff to each Away spot, and bots to the coffee and research spots, without passing through anyone standing at an Away or wander spot', () => {
      const away = awaySpots.map((s, i) => ({ id: 'away ' + i, ...standing(s) })), wander = [[-1, 7], [8, 6.5]].map(([x, z]) => ({ id: `wander ${x},${z}`, ...standing({ x, z }) }));
      for (const s of staffDesks) awaySpots.forEach((to, i) => expect(crossed(s.seat, to, 'away ' + i, [...away, ...wander]), `to away ${i}`).toEqual([]));
      for (const to of [...breakSlots, ...researchSlots]) for (const from of [loungeSeats[0], ...TEAM.filter((t) => t.dept !== 'lead').map((t) => desks[t.id].seat)]) {
        expect(crossed(from, to, undefined, away), `to ${to.x},${to.z}`).toEqual([]);
      }
    });

    it('walks staff to the Meeting Room, the break room and the lounge without crossing another staff desk or furniture', () => {
      staffDesks.forEach((s, i) => {
        for (const to of [meetingSeats[0], meetingSeats[7], ...meetingStands, ...awaySpots, loungeSeats[0]]) {
          expect(crossed(s.seat, to, i), `desk ${i} out`).toEqual([]);
          expect(crossed(to, s.seat, i), `desk ${i} back`).toEqual([]);
        }
      });
    });

    it('keeps the bots\u2019 coffee, research and lounge trips clear of the staff desks', () => {
      for (const b of TEAM.filter((t) => t.dept !== 'lead')) for (const to of [...breakSlots, ...researchSlots]) expect(crossed(loungeSeats[0], to), b.id).toEqual([]);
      for (const b of TEAM.filter((t) => t.dept !== 'lead')) expect(crossed(desks[b.id].seat, loungeSeats[0]), b.id).toEqual([]);
    });
  });
});

describe('a full staff floor of 24 (synthetic people)', () => {
  /** A /api/staff/status reply for Person 1 to Person n. @param {number} n @param {(i: number) => string} code */
  const reply = (n, code) => ({ updatedAt: '2026-12-17T21:38:00.000Z', staff: Array.from({ length: n }, (_, i) => ({ slug: `person-${i + 1}`, name: `Person ${i + 1}`, role: 'Tester', code: code(i), since: null })) });
  const CODES = Object.keys(PRESENCE);

  it('gives each of 24 people a desk and chair of their own, none sliced off and none touching another', () => {
    const seated = seatStaff(parseStaffStatus(reply(24, (i) => CODES[i % CODES.length])).staff);
    expect(seated.map((s) => s.person.name)).toEqual(Array.from({ length: 24 }, (_, i) => `Person ${i + 1}`));
    const boxes = seated.flatMap(({ seats }) => [desk(seats.desk), chair(seats.seat)]);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j]), `${i} / ${j}`).toBe(false);
  });

  it('lists a 25th person in the panel but has no desk to draw them at', () => {
    const { staff } = parseStaffStatus(reply(25, () => 'busy'));
    expect(staff).toHaveLength(25);
    expect(seatStaff(staff).map((s) => s.person.name).at(-1)).toBe('Person 24');
  });
});

describe('history', () => {
  it('keeps valid days newest first and drops bad days and segments', () => {
    const day = (/** @type {string} */ d) => ({ day: d, firstSeenAt: null, lastSeenAt: null, onlineMinutes: 0, meetingMinutes: 0, segments: [] });
    const { staff } = parseStaffHistory({ staff: [{ slug: 'sam-chen', name: 'Sam Chen', role: '', days: [
      day('2026-12-15'), day('2026-12-17'), { ...day('2026-12-16'), onlineMinutes: -5 }, { ...day('bad'), onlineMinutes: 1 },
      { ...day('2026-12-16'), segments: [{ code: 'busy', start: '2026-12-16T15:00:00Z', end: '2026-12-16T16:00:00Z' }, { code: 'busy', start: '2026-12-16T16:00:00Z', end: '2026-12-16T15:00:00Z' }, { code: 'gone', start: '2026-12-16T15:00:00Z', end: '2026-12-16T16:00:00Z' }] },
    ] }] });
    expect(staff[0].days.map((d) => [d.day, d.segments.length])).toEqual([['2026-12-17', 0], ['2026-12-16', 1], ['2026-12-15', 0]]);
  });

  it('places segments on the day\'s bar and formats online hours and meeting time', () => {
    const [work, late] = timeline([{ code: 'busy', start: '2026-12-16T15:00:00Z', end: '2026-12-16T23:00:00Z' }, { code: 'offline', start: '2026-12-17T03:00:00Z', end: '2026-12-17T06:00:00Z' }], '2026-12-16');
    expect(work).toMatchObject({ code: 'busy', left: 37.5 });
    expect(work.width).toBeCloseTo(33.333, 2);
    expect(late.left + late.width).toBeCloseTo(100, 5);
    expect([hours(450), hours(0), duration(80), duration(45)]).toEqual(['7.5', '0.0', '1 h 20 m', '45 m']);
  });

  it.each([['2027-03-14', '2027-03-14T05:00:00Z', 23], ['2027-11-07', '2027-11-07T04:00:00Z', 25]])('fills %s (a %s-hour day) end to end with no gap or overlap', (day, _midnight, h) => {
    const t0 = Date.parse(_midnight) + 3_600_000, iso = (/** @type {number} */ hh) => new Date(t0 + hh * 3_600_000).toISOString();
    const bars = timeline([{ code: 'offline', start: iso(0), end: iso(1.5) }, { code: 'busy', start: iso(1.5), end: iso(2.25) }, { code: 'available', start: iso(2.25), end: iso(h) }], day);
    expect(bars[0].left).toBe(0);
    for (let i = 1; i < bars.length; i++) expect(bars[i].left).toBeCloseTo(bars[i - 1].left + bars[i - 1].width, 9);
    const last = bars[bars.length - 1];
    expect(last.left + last.width).toBeCloseTo(100, 9);
  });

  it('dates a "since" time that was not today', () => {
    expect(sinceCT('2026-12-17T20:00:00Z', NOW)).toBe('2:00 PM');
    expect(sinceCT('2026-12-15T20:00:00Z', NOW)).toBe('Tue, Dec 15, 2:00 PM');
  });
});

describe('demo fixture (dev server and tests only)', () => {
  it('shows someone in each of the five states', () => {
    expect(new Set(parseStaffStatus(demoStatus(NOW)).staff.map((s) => s.code))).toEqual(new Set(Object.keys(PRESENCE)));
    expect(parseStaffStatus(demoStatus(NOW)).staff).toHaveLength(DEMO_STAFF.length);
  });

  it('starts every demo day at Central midnight in daylight time too', () => {
    const july = Date.parse('2026-07-15T05:30:00Z');   // 12:30 AM CDT
    const days = parseStaffHistory(demoHistory(july)).staff[0].days;
    expect(timeline(days[1].segments, days[1].day)[0].left).toBe(0);
    expect(days[0].segments).toEqual([{ code: 'offline', start: '2026-07-15T05:00:00.000Z', end: '2026-07-15T05:30:00.000Z' }]);
  });

  it('gives everyone 30 consistent days: online hours fit between first and last seen, meetings fit in online time', () => {
    const { staff } = parseStaffHistory(demoHistory(NOW));
    expect(staff).toHaveLength(DEMO_STAFF.length);
    for (const s of staff) {
      expect(s.days).toHaveLength(30);
      for (const d of s.days) {
        const span = d.firstSeenAt && d.lastSeenAt ? (Date.parse(d.lastSeenAt) - Date.parse(d.firstSeenAt)) / 60_000 : 0;
        expect(d.onlineMinutes).toBeLessThanOrEqual(span + 1);
        expect(d.meetingMinutes).toBeLessThanOrEqual(d.onlineMinutes);
      }
    }
  });
});
