// Live-mode ambient life: bots with nothing to report pick small activities on their own.
// Browser only. It never touches a bot's status, so the board, cards and labels keep showing the feed.
import { AISLE_S, FACE, breakSlots, loungeSeats } from './layout.js';

/**
 * A bot may roam only while every rule says yes; a feature that needs to keep bots put adds a rule.
 * @type {Array<(bot: any) => boolean>}
 */
export const roamRules = [
  (b) => !b.simulating,          // the demo and Simulate Work run their own trips
  (b) => b.spot === 'lounge',    // so never a fixed seat, a lingering or working bot, a meeting, the door queue or a hidden cloud slot
];
export const canRoam = (b) => roamRules.every((rule) => rule(b));

const MAX_ROAMING = 3;   // and only while at most one other bot is walking, so real status moves keep a free slot
const GAP_MS = 1500;   // at most one new activity this often, so a returning tab doesn't start a crowd at once
const spot = (x, z, face, aisle) => ({ x, z, face, sit: false, aisle, area: 'ambient' });
const WINDOW = spot(-26.3, -0.9, FACE.west, AISLE_S);
const WANDER = [spot(-13, 6.5, FACE.south, AISLE_S), spot(-1, 7, FACE.east, AISLE_S), spot(8, 6.5, FACE.west, AISLE_S), spot(-16, 8.5, FACE.west, AISLE_S)];
/** Floor rectangles idle bots keep out of, such as the staff desks while anyone sits there. @type {Array<{ x: number, z: number, w: number, d: number }>} */
export const keepOut = [];
const clear = (loc) => !keepOut.some((r) => Math.abs(loc.x - r.x) < r.w / 2 && Math.abs(loc.z - r.z) < r.d / 2);

// Stand in the walkway just in front of a seated friend's sofa, facing them.
const beside = (seat) => ({ x: seat.x, z: seat.z + 1.5, face: FACE.north, sit: false, aisle: AISLE_S, area: 'lounge', gapZ: seat.z + 1.5 });

/** kind -> weight and a planner returning { loc, seconds, partner? } or null when it can't happen now */
const ACTIVITIES = {
  chat:    { weight: 3, plan: (b, free, rand) => { const o = pickFrom(free.filter((o) => o !== b && o.sitting && o.loc?.area === 'lounge'), rand); return o && { loc: beside(o.loc), seconds: 7 + rand() * 5, partner: o }; } },
  coffee:  { weight: 2, plan: (_b, _f, rand, open) => { const loc = pickFrom(breakSlots.filter(open), rand); return loc && { loc, seconds: 4 + rand() * 4 }; } },
  wander:  { weight: 2, plan: (_b, _f, rand, open) => { const loc = pickFrom(WANDER.filter((l) => open(l) && clear(l)), rand); return loc && { loc, seconds: 1.5 + rand() * 2.5 }; } },
  window:  { weight: 1.5, plan: (_b, _f, rand, open) => open(WINDOW) && { loc: WINDOW, seconds: 5 + rand() * 4 } },
  stretch: { weight: 2, plan: (b, _f, rand) => ({ loc: b.dest, seconds: 2.5 + rand() * 1.5 }) },
};
const pickFrom = (a, rand) => (a.length ? a[Math.floor(rand() * a.length)] : null);

function pickKind(rand) {
  const entries = Object.entries(ACTIVITIES), total = entries.reduce((n, [, a]) => n + a.weight, 0);
  let r = rand() * total;
  for (const [kind, a] of entries) if ((r -= a.weight) < 0) return kind;
  return entries[0][0];
}

let lastStart = -Infinity;

/** Called every frame in live mode. Bots only start trips while free; Bot.update cancels them when a real status arrives. */
export function roamTick(bots, now, rand = Math.random) {
  const free = bots.filter((b) => canRoam(b) && !b.busy && !b.roaming && b.loc === loungeSeats[b.index] && !bots.some((o) => o.exc?.partner === b));
  let roaming = bots.filter((b) => b.roaming).length;   // out on an activity or walking back from one
  const walkers = bots.filter((b) => b.path.length).length;
  const taken = new Set(bots.map((b) => b.exc?.loc)), open = (loc) => !taken.has(loc);
  for (const b of bots) {
    if (!canRoam(b)) { b.roamAt = 0; continue; }
    b.roamAt ||= now + 3000 + rand() * 15000;
    if (now < b.roamAt || b.busy || !free.includes(b) || roaming >= MAX_ROAMING || walkers > 1 || now - lastStart < GAP_MS) continue;
    const kind = pickKind(rand), p = ACTIVITIES[kind].plan(b, free, rand, open);
    b.roamAt = now + 12000 + rand() * 30000;
    if (!p) continue;
    b.startExcursion(kind, p.loc, p.seconds, false, { ambient: true, partner: p.partner });
    roaming++; lastStart = now; taken.add(p.loc);
  }
}
