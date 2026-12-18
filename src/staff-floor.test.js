import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Bot } from './bot.js';
import { awaySpots, seatStaff } from './layout.js';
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
    const staff = floor([...many(14, 'in_meeting'), ...many(10, 'away')]);
    expect(staff.filter((b) => b.loc.area === 'meeting')).toEqual(staff.slice(0, 13));
    expect(staff[13].loc).toBe(staff[13].seats.seat);
    expect(staff.slice(14).every((b) => awaySpots.includes(b.loc))).toBe(true);
  });

  it('stands 12 Away people in the break room and shows the 13th as away from an empty desk', () => {
    const staff = floor([...many(13, 'away'), ...many(11, 'in_meeting')]);
    expect(new Set(staff.slice(0, 12).map((b) => b.loc))).toEqual(new Set(awaySpots));
    expect(staff[12].group.visible).toBe(false);
    expect(staff.slice(13).every((b) => b.loc.area === 'meeting')).toBe(true);
  });
});
