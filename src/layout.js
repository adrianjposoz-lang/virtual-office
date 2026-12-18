// Where things are in the office. x = east/west, z = north(-)/south(+). One unit is roughly a metre.
import { DEPARTMENTS, TEAM } from './team.js';
import { stateOf } from '../shared/status.js';
import { PRESENCE } from './staff.js';

export const FLOOR = { w: 56, d: 34 };
export const CORRIDOR_X = 13;
export const AISLE_N = -6;     // walkway between the desks and the lead's office wall
export const AISLE_S = 3.2;    // walkway south of the second row of desks
export const LEAD_BOX = { x0: -27.5, x1: -18, z0: -16.5, z1: -7 };
export const DOOR = { x: -21, zIn: -8, zOut: AISLE_N };
export const FACE = { north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2, south: 0 };
const WRAP_DZ = 3.4;           // a wrapped department's second desk row sits this far south of its first; its name goes on the north wall

/** @type {Record<string, { x: number, z: number, w: number, d: number, labelZ: number, wallLabel?: boolean }>} */
export const ZONES = {};   // dept -> carpet rectangle
/** @type {Record<string, { col?: number, desk: { x: number, z: number }, seat: any, stand: any }>} */
export const desks = {};   // botId -> { desk, seat, stand }
(function build() {
  /** @type {Record<string, number>} */ const counts = {};
  /** @type {Record<string, number>} */ const idx = {};
  for (const b of TEAM) counts[b.dept] = (counts[b.dept] || 0) + 1;
  for (const b of TEAM) {
    const dep = /** @type {any} */ (DEPARTMENTS)[b.dept]; const i = (idx[b.dept] = (idx[b.dept] ?? -1) + 1);
    if (b.dept === 'lead') {
      ZONES.lead = { x: (LEAD_BOX.x0 + LEAD_BOX.x1) / 2, z: (LEAD_BOX.z0 + LEAD_BOX.z1) / 2, w: 9, d: 9, labelZ: (LEAD_BOX.z0 + LEAD_BOX.z1) / 2 + 3.2 };
      desks[b.id] = { desk: { x: -24, z: -13.6 },
        seat:  { x: -24, z: -15.5, face: FACE.south, sit: true, drop: 0.1, aisle: AISLE_N, area: 'lead', via: [[-21.8, -15.5]] },
        stand: { x: -21.8, z: -13.6, face: FACE.west, sit: false, aisle: AISLE_N, area: 'lead' } };
      continue;
    }
    const cols = dep.cols ?? counts[b.dept], n = Math.min(cols, counts[b.dept]), wrapped = counts[b.dept] > cols;
    const col = i % cols, x = dep.cx + 2.4 * (col - (n - 1) / 2);
    const row1 = dep.row === 1, baseZ = row1 ? -11 : -1, deskZ = baseZ + (i >= cols ? WRAP_DZ : 0);
    ZONES[b.dept] = wrapped
      ? { x: dep.cx, z: baseZ + (WRAP_DZ - 3.5) / 2, w: n * 2.4 + 1.4, d: WRAP_DZ + 5.3, labelZ: baseZ - 3.6, wallLabel: true }
      : { x: dep.cx, z: baseZ - 1.0, w: n * 2.4 + 1.4, d: 6.4, labelZ: baseZ + 1.5 };
    desks[b.id] = { col, desk: { x, z: deskZ },
      seat:  { x, z: deskZ - 1.9, face: FACE.south, sit: true, drop: 0.1, aisle: AISLE_N, area: row1 ? 'row1' : 'row2', via: row1 ? [[x + 1.2, deskZ - 1.9]] : null },
      stand: { x: x + 1.2, z: deskZ, face: FACE.west, sit: false, aisle: AISLE_N, area: 'stand' } };
  }
})();

// Lounge: 8 sofas (2 columns x 4 rows), 3 seats each, facing south
/** @type {Array<{ cx: number, z: number }>} */
export const SOFAS = [];
for (const z of [-3, 0, 3, 6]) for (const cx of [19.5, 24.5]) SOFAS.push({ cx, z });
/** @type {any[]} */
const slots = [];
for (const s of SOFAS) for (let j = 0; j < 3; j++) slots.push({ x: s.cx + (j - 1) * 1.35, z: s.z, face: FACE.south, sit: true, drop: 0.42, aisle: AISLE_S, gapZ: s.z - 1.5, area: 'lounge' });
export const loungeSeats = TEAM.map((_, i) => slots[(i * 5) % slots.length]);

// Meeting room (north-east): a long table with four chairs on each side, far enough out for seated legs; the north side is reached around the east end, behind the chairs
export const MEETING = { x: 19.5, z: -11, w: 10, d: 8, table: { w: 8, d: 1.6 } };
/** @type {any[]} */
export const meetingSeats = [];
for (const x of [16.5, 18.5, 20.5, 22.5]) {
  meetingSeats.push({ x, z: -12.9, face: FACE.south, sit: true, drop: 0.1, aisle: AISLE_N, area: 'meeting', via: [[24.3, -13.9], [x, -13.9]] });
  meetingSeats.push({ x, z: -9.1, face: FACE.north, sit: true, drop: 0.1, aisle: AISLE_N, area: 'meeting', via: null });
}
// When all eight chairs are taken, the rest stand in along the south side, between the chairs.
export const meetingStands = [15.5, 17.5, 19.5, 21.5, 23.5].map((x) => ({ x, z: -7.8, face: FACE.north, sit: false, aisle: AISLE_N, area: 'meeting', via: null }));

// Knock queue at the lead's door: the first bot knocks on the glass beside the doorway (clear of the way in),
// the rest wait south of the walkway in two staggered rows so nobody walks through anybody. Overflow waits at its desk.
export const doorQueue = [[-19.3, -6.45], [-22.5, -5.1], [-24, -5.1], [-25.5, -5.1], [-27, -5.1], [-23.25, -3.6], [-24.75, -3.6], [-26.25, -3.6]]
  .map(([x, z], i) => ({ x, z, face: FACE.north, sit: false, aisle: AISLE_N, area: 'door', knock: i === 0 }));

// Staff desks: the open floor south of Sales, between the research table and the break room. Two rows face each other;
// the back row is reached down the gap west of each desk (the east end has a plant). Filled west to east, front row first.
export const STAFF_ZONE = { x: -15.85, z: 6.6, w: 14.7, d: 6 };   // clear of the break-room tile (x > -9, z > 9.6) and the plant at (-8, 8)
/** @type {Array<{ desk: { x: number, z: number }, seat: any, stand: any }>} */
export const staffDesks = [];
for (const back of [false, true]) for (let c = 0; c < 6; c++) {
  const x = -21.6 + 2.4 * c, deskZ = back ? 7.2 : 6.2, seatZ = back ? 9.1 : 4.3;
  staffDesks.push({ desk: { x, z: deskZ },
    seat:  { x, z: seatZ, face: back ? FACE.north : FACE.south, sit: true, drop: 0.1, aisle: AISLE_S, area: 'staff', via: back ? [[x - 1.2, seatZ]] : null },
    stand: back ? { x: x - 1.2, z: 8.2, face: FACE.east, sit: false, aisle: AISLE_S, area: 'stand', via: [[x - 1.2, 8.2]] } : { x: x + 1.2, z: 5.2, face: FACE.west, sit: false, aisle: AISLE_S, area: 'stand', via: null } });
}
// Staff who are Away stand around the break-room table and by the water cooler; anyone past these waits beside their desk.
// Each spot has its own column, so walking straight down to one never passes through another.
export const awaySpots = [[-5.2, 9.9, FACE.south], [-4, 10.6, FACE.west], [-2.8, 14.2, FACE.west], [-1.6, 12.5, FACE.west], [5.9, 15.1, FACE.south], [6.8, 13.6, FACE.south]]
  .map(([x, z, face]) => ({ x, z, face, sit: false, aisle: AISLE_S, area: 'break' }));

// Coffee machine spots (break room) and research-screen spots
export const breakSlots = [0, 1.5, 3, 4.5].map((x) => ({ x, z: 15.1, face: FACE.south, sit: false, aisle: AISLE_S, area: 'break' }));
export const researchSlots = [5.5, 9.5, 13].map((z) => ({ x: -25.3, z, face: FACE.west, sit: false, aisle: AISLE_S, area: 'research' }));

/** A bot that reported work this recently still sits and types after a done or idle report. */
export const LINGER_MS = 2 * 60_000;

/** @typedef {{ code?: string, lastWorkAt?: number | null }} Shown */
/** @param {Shown} status @param {number} now */
export const lingering = (status, now) => (status.code === 'done' || status.code === 'idle') && status.lastWorkAt != null && now - status.lastWorkAt < LINGER_MS;

/**
 * Where a bot belongs for the status it shows. 'hidden' = an idle cloud slot: its desk stays empty.
 * Staff go where their Teams presence says (PRESENCE in staff.js).
 * @param {{ fixedSeat?: boolean, cloud?: boolean, staff?: boolean }} info @param {Shown} status @param {number} now
 * @returns {'desk' | 'door' | 'meeting' | 'lounge' | 'away' | 'hidden'}
 */
export function placeFor(info, status, now) {
  if (info.staff) return Object.hasOwn(PRESENCE, status.code ?? '') ? PRESENCE[/** @type {keyof typeof PRESENCE} */ (status.code)].place : 'hidden';
  if (info.fixedSeat) return 'desk';
  const s = status.code ? stateOf(status.code) : 'idle';
  if (s === 'meeting') return 'meeting';
  if (s === 'waiting') return 'door';
  if (s === 'working' || s === 'error' || lingering(status, now)) return 'desk';
  return info.cloud ? 'hidden' : 'lounge';
}

// The list of points a bot walks through to get from A to B (along the aisles, through doors).
/** @param {any} A @param {any} B @returns {number[][]} */
export function route(A, B) {
  const pts = [];
  if (A.area === B.area && !['lounge', 'stand', 'free'].includes(A.area)) { pts.push([B.x, B.z]); return pts; }
  const out = A.via ? [...A.via].reverse() : [];
  if (A.area === 'lead') pts.push(...out, [DOOR.x, DOOR.zIn], [DOOR.x, AISLE_N]);
  else if (A.area === 'lounge') pts.push([A.x, A.gapZ], [CORRIDOR_X, A.gapZ], [CORRIDOR_X, AISLE_S]);
  else pts.push(...out, [A.via ? A.via[0][0] : A.x, A.aisle]);
  const same = A.aisle === B.aisle && A.area !== 'lounge' && B.area !== 'lounge';
  if (!same) pts.push([CORRIDOR_X, A.aisle], [CORRIDOR_X, B.aisle]);
  if (B.area === 'lead') { pts.push([DOOR.x, AISLE_N], [DOOR.x, DOOR.zIn]); if (B.via) pts.push([B.via[0][0], DOOR.zIn], ...B.via); }
  else if (B.area === 'lounge') pts.push([CORRIDOR_X, B.gapZ], [B.x, B.gapZ]);
  else pts.push([B.via ? B.via[0][0] : B.x, B.aisle], ...(B.via ?? []));
  pts.push([B.x, B.z]);
  return pts;
}
