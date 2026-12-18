import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { Bot } from './bot.js';
import { keepOut, roamRules, roamTick } from './ambient.js';
import { STAFF_ZONE, desks, loungeSeats } from './layout.js';
import { TEAM } from './team.js';
import { lineFor, stateOf } from '../shared/status.js';

// Sprite textures draw on a canvas; node has none, so hand them one that ignores drawing.
const noop = new Proxy({}, { get: () => () => {} });
globalThis.document ??= /** @type {any} */ ({ createElement: () => ({ getContext: () => noop }) });

const COFFEE = () => 0.4;   // a fixed draw that picks the coffee activity
const seeded = (n) => () => ((n = (n * 1664525 + 1013904223) >>> 0) / 2 ** 32);
let bots, now = 0;

function live(b, code, extra = {}) { b.simulating = false; b.live = { state: stateOf(code), line: lineFor(code), code, pr: null, lastWorkAt: null, ...extra }; }
const byId = (id) => bots.find((b) => b.info.id === id);
const step = (dt, rand = Math.random) => { now += dt * 1000; roamTick(bots, now, rand); for (const b of bots) b.update(dt); };
/** Run the live-mode loop until some bot heads off on an ambient activity. */
function startOne() {
  for (let i = 0; i < 20; i++) { now += 10_000; roamTick(bots, now, COFFEE); const b = bots.find((o) => o.exc?.ambient); if (b) return b; }
  throw new Error('nobody roamed');
}

beforeEach(() => {
  const scene = new THREE.Scene();
  bots = TEAM.map((t, i) => new Bot(t, scene, i)); Bot.all = bots;
  for (const b of bots) { live(b, 'idle'); b.snap(); }
});

describe('live-mode ambient activities', () => {
  it('sends an idle bot off on its own, without changing its reported status', () => {
    const b = startOne();
    b.update(0.016);
    expect(b.path.length).toBeGreaterThan(0);
    expect(b.status.code).toBe('idle');
  });

  it('drops the activity and routes the bot to its desk once its real code is a work code', () => {
    const b = startOne();
    b.update(0.016);
    live(b, 'building');
    b.update(0.016);
    const seat = desks[b.info.id].seat;
    expect(b.exc).toBeNull();
    expect(b.dest).toBe(seat);
    expect(b.path.at(-1)).toMatchObject({ x: seat.x, z: seat.z });
  });

  it('leaves the board counts to the feed status only', () => {
    live(byId('sora'), 'reviewing'); live(byId('donald'), 'waiting_approval'); live(byId('goofy'), 'error'); live(byId('ai-drian'), 'in_meeting');
    const before = Bot.counts(bots);
    const b = startOne(); b.update(0.016);
    expect(b.exc?.ambient).toBe(true);
    expect(Bot.counts(bots)).toEqual(before);
    const shown = bots.filter((o) => o.group.visible).length;
    expect(before).toEqual({ working: 1, waiting: 1, error: 1, meeting: 1, idle: shown - 4 });
  });

  it('never moves Grace, a lingering bot, a bot in a meeting, simulated bots, or a bot another rule keeps put', () => {
    const grace = byId('grace'), linger = byId('nora'), meeting = byId('ai-drian'), kept = byId('photo'), simmed = [byId('sora'), byId('mickey')];
    live(linger, 'done', { lastWorkAt: Date.now() - 1000 }); live(meeting, 'in_meeting');
    for (const b of simmed) b.simulating = true;
    for (const b of bots) b.snap();
    const rule = (b) => b !== kept; roamRules.push(rule);
    try {
      let roamed = 0;
      for (let i = 0; i < 4000; i++) { step(0.05); roamed += bots.filter((b) => b.exc?.ambient).length; }
      expect(roamed).toBeGreaterThan(0);
      for (const b of [grace, linger, meeting, kept, ...simmed]) { expect(b.roaming, b.info.id).toBe(false); expect(b.loc, b.info.id).toBe(b.dest); }
      expect(grace.loc).toBe(desks.grace.seat);
      expect(linger.loc).toBe(desks.nora.seat);
      expect(kept.loc).toBe(loungeSeats[kept.index]);
    } finally { roamRules.splice(roamRules.indexOf(rule), 1); }
  });

  it('never makes a real move wait behind bots out on ambient trips', () => {
    const [a, b, c, d] = ['eng-lead', 'sales-audit', 'claire', 'dialer'].map(byId);
    for (const [k, r] of [a, b, c].entries()) r.startExcursion('wander', { x: -13 + k * 3, z: 6.5, face: 0, sit: false, aisle: 3.2, area: 'ambient' }, 3, false, { ambient: true });
    for (const r of [a, b, c]) r.update(0.016);
    expect([a, b, c].every((r) => r.path.length > 0)).toBe(true);
    live(d, 'reviewing'); d.update(0.016);
    expect(d.path.at(-1)).toMatchObject({ x: desks.dialer.seat.x, z: desks.dialer.seat.z });
  });

  it('keeps at most three bots away from their sofa, and never two on one spot', () => {
    const rand = seeded(7);
    let most = 0;
    for (let i = 0; i < 12_000; i++) {
      step(1 / 20, rand);
      const away = bots.filter((b) => b.group.visible && b.info.id !== 'grace' && (b.path.length || b.loc !== loungeSeats[b.index]));
      most = Math.max(most, away.length);
      const at = bots.filter((b) => b.exc?.ambient && b.exc.arrived && b.exc.kind !== 'stretch');
      for (const x of at) for (const y of at) if (x !== y) expect(Math.hypot(x.x - y.x, x.z - y.z), `${x.info.id} and ${y.info.id}`).toBeGreaterThan(0.5);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(3);
  });

  it('drops the walk home, mug and all, when a real status arrives on the way back from coffee', () => {
    const b = byId('sora');
    b.startExcursion('coffee', { x: 1.5, z: 15.1, face: 0, sit: false, aisle: 3.2, area: 'break' }, 0.5, false, { ambient: true });
    for (let i = 0; i < 2000 && !(b.roaming && !b.exc && b.path.length); i++) b.update(0.05);
    for (let i = 0; i < 10; i++) b.update(0.05);
    expect(b.mug.visible).toBe(true);
    live(b, 'reviewing'); b.update(0.05);
    expect(b.roaming).toBe(false);
    expect(b.mug.visible).toBe(false);
    expect(b.path.at(-1)).toMatchObject({ x: desks.sora.seat.x, z: desks.sora.seat.z });
  });

  it('sends only one bot at a time to the window, however many want to go', () => {
    const WINDOW = () => 0.75;   // a fixed draw that picks the window activity
    let seen = 0;
    for (let i = 0; i < 3000; i++) { step(0.05, WINDOW); const n = bots.filter((b) => b.exc?.kind === 'window').length; seen = Math.max(seen, n); }
    expect(seen).toBe(1);
  });

  it('ends a chat, bubble and all, when the friend gets a real status', () => {
    const [chatter, friend] = ['eng-lead', 'photo'].map(byId);
    friend.update(0.016);
    chatter.startExcursion('chat', { x: friend.loc.x, z: friend.loc.z + 1.5, face: Math.PI, sit: false, aisle: 3.2, area: 'lounge', gapZ: friend.loc.z + 1.5 }, 10, false, { ambient: true, partner: friend });
    for (let i = 0; i < 2000 && !chatter.exc?.arrived; i++) chatter.update(0.05);
    friend.update(0.016);
    expect(friend.bubble.visible).toBe(true);
    live(friend, 'error');
    for (let i = 0; i < 3; i++) { friend.update(0.016); chatter.update(0.016); }
    expect(chatter.exc).toBeNull();
    expect(friend.bubble.visible).toBe(false);
    expect(chatter.bubble.visible).toBe(false);
  });
});

describe('idle bots wandering', () => {
  /** Every spot the wander activity can pick. roamTick remembers its last start, so each sweep runs later. @param {number} t0 */
  function wanderSpots(t0) {
    const spots = new Set();
    for (let k = 0; k < 200; k++) {
      const bot = { roamAt: 1, simulating: false, spot: 'lounge', busy: false, roaming: false, index: 0, path: [], exc: null, loc: loungeSeats[0], dest: loungeSeats[0],
        startExcursion(/** @type {string} */ kind, /** @type {any} */ loc) { if (kind === 'wander') spots.add(`${loc.x},${loc.z}`); } };
      const draws = [0.62, k / 200, 0]; let i = 0;
      roamTick([bot], t0 + k * 1e6, () => draws[i++] ?? 0);
    }
    return [...spots].sort();
  }

  it('keeps the usual spots with no staff, and stays off the staff desks while anyone sits there', () => {
    expect(wanderSpots(1e9)).toEqual(['-1,7', '-13,6.5', '-16,8.5', '8,6.5']);
    keepOut.push(STAFF_ZONE);
    try { expect(wanderSpots(2e9)).toEqual(['-1,7', '8,6.5']); } finally { keepOut.length = 0; }
  });
});
