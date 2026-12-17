import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { Bot } from './bot.js';
import { roamRules, roamTick } from './ambient.js';
import { desks, loungeSeats } from './layout.js';
import { TEAM } from './team.js';

// Sprite textures draw on a canvas; node has none, so hand them one that ignores drawing.
const noop = new Proxy({}, { get: () => () => {} });
globalThis.document ??= /** @type {any} */ ({ createElement: () => ({ getContext: () => noop }) });

const COFFEE = () => 0.4;   // a fixed draw that picks the coffee activity
let bots, now = 0;

function live(b, state) { b.simulating = false; b.live = { state, line: state }; }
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
    expect(b.status.state).toBe('idle');
  });

  it('drops the activity and routes the bot to its desk once its real code is a work code', () => {
    const b = startOne();
    b.update(0.016);
    live(b, 'working');
    b.update(0.016);
    const seat = desks[b.info.id].seat;
    expect(b.exc).toBeNull();
    expect(b.dest).toBe(seat);
    expect(b.path.at(-1)).toMatchObject({ x: seat.x, z: seat.z });
  });

  it('leaves the board counts to the feed status only', () => {
    live(bots[5], 'working'); live(bots[6], 'waiting'); live(bots[7], 'error');
    const before = Bot.counts(bots);
    const b = startOne(); b.update(0.016);
    expect(b.exc?.ambient).toBe(true);
    expect(Bot.counts(bots)).toEqual(before);
    expect(before).toEqual({ working: 1, waiting: 1, error: 1, idle: TEAM.length - 3 });
  });

  it('never moves the lead, simulated bots, or a bot another rule keeps put', () => {
    const lead = bots.find((b) => b.info.dept === 'lead');
    const kept = bots.find((b) => b.info.id === 'ai-drian');
    for (const b of bots.slice(1, 4)) b.simulating = true;
    const rule = (b) => b !== kept; roamRules.push(rule);
    try {
      let roamed = 0;
      for (let i = 0; i < 200; i++) { now += 5_000; roamTick(bots, now, Math.random); for (const b of bots) b.update(0.5); roamed += bots.filter((b) => b.exc?.ambient).length; }
      expect(roamed).toBeGreaterThan(0);
      expect(lead.loc).toBe(loungeSeats[lead.index]);
      expect(kept.loc).toBe(loungeSeats[kept.index]);
      for (const b of bots.slice(1, 4)) expect(b.exc?.ambient ?? false).toBe(false);
    } finally { roamRules.splice(roamRules.indexOf(rule), 1); }
  });
});
