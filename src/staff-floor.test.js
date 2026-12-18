import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Bot } from './bot.js';
import { STAFF_DESK_W, awaySpots, seatStaff } from './layout.js';
import { PRESENCE, lookFor, parseStaffStatus } from './staff.js';
import { TEAM } from './team.js';

/** A /api/staff/status reply with one synthetic person per code, Person 1 onwards. @param {string[]} codes */
const reply = (codes) => ({ updatedAt: '2026-12-17T21:38:00.000Z', staff: codes.map((code, i) => ({ slug: `person-${i + 1}`, name: `Person ${i + 1}`, role: 'Tester', code, since: null })) });
const many = (n, code) => Array(n).fill(code);

/** Places every bot and the staff figures the way the page does, and checks no two figures stand on each other. @param {string[]} codes */
function floor(codes) {
  const scene = new THREE.Scene(), bots = TEAM.map((t, i) => new Bot(t, scene, i));
  const staff = seatStaff(parseStaffStatus(reply(codes)).staff).map(({ person: s, seats }, i) => {
    const b = new Bot({ id: 'staff:' + s.slug, name: s.name, tag: s.name, role: s.role, staff: true, look: lookFor(s.slug), seats }, scene, TEAM.length + i), p = PRESENCE[s.code];
    b.live = { state: p.state, line: p.label, code: s.code, since: null, pr: null, lastWorkAt: null };
    return b;
  });
  Bot.all = [...bots, ...staff];
  for (const b of Bot.all) b.snap();
  const shown = Bot.all.filter((b) => b.group.visible);
  for (const a of staff) for (const b of shown) if (a !== b && a.group.visible) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.info.name} / ${b.info.name}`).toBeGreaterThan(0.72);
  return staff;
}

describe('a crowded staff floor of 24', () => {
  it('seats all 24 at their own desks when everyone is in', () => {
    const staff = floor([...many(12, 'available'), ...many(12, 'busy')]);
    expect(staff).toHaveLength(24);
    expect(new Set(staff.map((b) => b.loc)).size).toBe(24);
    for (const b of staff) expect(b.loc).toBe(b.seats.seat);
  });

  it('fits 13 of 14 people in a meeting into the Meeting Room and keeps the 14th on the call at their desk', () => {
    const staff = floor([...many(14, 'in_meeting'), ...many(10, 'busy')]);
    expect(staff.filter((b) => b.loc.area === 'meeting')).toEqual(staff.slice(0, 13));
    expect(staff[13].loc).toBe(staff[13].seats.seat);
  });

  it('stands 8 Away people at the Away spots and shows the 9th as away from an empty desk', () => {
    const staff = floor([...many(9, 'away'), ...many(15, 'in_meeting')]);
    expect(new Set(staff.slice(0, 8).map((b) => b.loc))).toEqual(new Set(awaySpots));
    expect(staff[8].group.visible).toBe(false);
  });

  it('never puts two people on one spot, or hides an Away person while a spot is free, when 24 people swap places', () => {
    const codes = [...many(12, 'away'), ...many(12, 'in_meeting')], staff = floor(codes);
    const set = (b, code) => { const p = PRESENCE[code]; b.live = { ...b.live, state: p.state, line: p.label, code }; };
    staff.forEach((b, i) => set(b, codes[i] === 'away' ? 'in_meeting' : 'away'));
    for (let frame = 0; frame < 1500; frame++) {
      for (const b of Bot.all) b.update(0.1);
      const resting = staff.filter((b) => b.group.visible && !b.path.length);
      for (const a of resting) for (const b of resting) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.info.name} / ${b.info.name} at frame ${frame}`).toBeGreaterThan(0.72);
      const hidden = staff.filter((b) => b.status.code === 'away' && !b.group.visible);
      if (hidden.length) expect(staff.filter((b) => Bot.holding(b, 'awaySpot')).length, `frame ${frame}`).toBe(awaySpots.length);
    }
    expect(staff.slice(0, 12).filter((b) => b.loc.area === 'meeting')).toHaveLength(12);
    expect(staff.slice(12).filter((b) => awaySpots.includes(b.loc))).toHaveLength(8);
  });

  it('sends someone called away halfway along their row back out down their own walkway, not across the other desks', () => {
    const staff = floor([...many(19, 'available'), 'in_meeting', ...many(4, 'available')]), b = staff[19], seat = b.seats.seat;
    const set = (code) => { const p = PRESENCE[code]; b.live = { ...b.live, state: p.state, line: p.label, code }; };
    set('available');
    for (let i = 0; i < 3000 && !(b.path.length && Math.abs(b.z - seat.z) < 0.01 && b.x > seat.x - 0.9 && b.x < seat.x - 0.4); i++) b.update(0.02);
    set('in_meeting'); b.update(0.02);
    const pts = [[b.x, b.z], ...b.path.map((p) => [p.x, p.z])];
    for (let k = 1; k < pts.length; k++) {
      const [x0, z0] = pts[k - 1], [x1, z1] = pts[k], [hx, hz] = Math.abs(x1 - x0) > Math.abs(z1 - z0) ? [0.3, 0.62] : [0.62, 0.3];
      for (let t = 0; t <= 100; t++) {
        const x = x0 + (x1 - x0) * t / 100, z = z0 + (z1 - z0) * t / 100;
        for (const o of staff) if (o !== b) expect(Math.abs(x - o.seats.desk.x) < STAFF_DESK_W / 2 + hx && Math.abs(z - o.seats.desk.z) < 0.5 + hz, `${o.info.name}'s desk at (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(false);
      }
    }
  });
});
