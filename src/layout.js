// Where things are in the office. x = east/west, z = north(-)/south(+). One unit is roughly a metre.
import { DEPARTMENTS, TEAM } from './team.js';

export const FLOOR = { w: 56, d: 34 };
export const CORRIDOR_X = 13;
export const AISLE_N = -6;     // walkway between the desks and the lead's office wall
export const AISLE_S = 3.2;    // walkway south of the second row of desks
export const LEAD_BOX = { x0: -27.5, x1: -18, z0: -16.5, z1: -7 };
export const DOOR = { x: -21, zIn: -8, zOut: AISLE_N };
export const FACE = { north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2, south: 0 };

export const ZONES = {};   // dept -> carpet rectangle
export const desks = {};   // botId -> { desk, seat, stand }
(function build() {
  const counts = {}, idx = {};
  for (const b of TEAM) counts[b.dept] = (counts[b.dept] || 0) + 1;
  for (const b of TEAM) {
    const dep = DEPARTMENTS[b.dept]; const i = (idx[b.dept] = (idx[b.dept] ?? -1) + 1), n = counts[b.dept];
    if (b.dept === 'lead') {
      ZONES.lead = { x: (LEAD_BOX.x0 + LEAD_BOX.x1) / 2, z: (LEAD_BOX.z0 + LEAD_BOX.z1) / 2, w: 9, d: 9 };
      desks[b.id] = { desk: { x: -24, z: -13.6 },
        seat:  { x: -24, z: -15.5, face: FACE.south, sit: true, drop: 0.1, aisle: AISLE_N, area: 'lead', via: [-21.8, -15.5] },
        stand: { x: -21.8, z: -13.6, face: FACE.west, sit: false, aisle: AISLE_N, area: 'lead' } };
      continue;
    }
    const x = dep.cx + 2.4 * (i - (n - 1) / 2);
    const row1 = dep.row === 1, deskZ = row1 ? -11 : -1;
    ZONES[b.dept] = { x: dep.cx, z: deskZ - 1.0, w: n * 2.4 + 1.4, d: 6.4 };
    desks[b.id] = { desk: { x, z: deskZ },
      seat:  { x, z: deskZ - 1.9, face: FACE.south, sit: true, drop: 0.1, aisle: AISLE_N, area: row1 ? 'row1' : 'row2', via: row1 ? [x + 1.2, deskZ - 1.9] : null },
      stand: { x: x + 1.2, z: deskZ, face: FACE.west, sit: false, aisle: AISLE_N, area: 'stand' } };
  }
})();

// Lounge: 8 sofas (2 columns x 4 rows), 3 seats each, facing south
export const SOFAS = [];
for (const z of [-3, 0, 3, 6]) for (const cx of [19.5, 24.5]) SOFAS.push({ cx, z });
const slots = [];
for (const s of SOFAS) for (let j = 0; j < 3; j++) slots.push({ x: s.cx + (j - 1) * 1.35, z: s.z, face: FACE.south, sit: true, drop: 0.42, aisle: AISLE_S, gapZ: s.z - 1.5, area: 'lounge' });
export const loungeSeats = TEAM.map((_, i) => slots[(i * 5) % slots.length]);

// "Waiting on you" bench west of the lead's door (4 seats + 4 standing spots), reached from the south walkway
export const benchSeats = [];
for (let i = 0; i < 4; i++) benchSeats.push({ x: -26.5 + i * 1.3, z: -3.4, face: FACE.south, sit: true, drop: 0.32, aisle: AISLE_S, area: 'bench' });
for (let i = 0; i < 4; i++) benchSeats.push({ x: -26.5 + i * 1.3, z: -1.6, face: FACE.south, sit: false, aisle: AISLE_S, area: 'bench' });

// Coffee machine spots (break room) and research-screen spots
export const breakSlots = [0, 1.5, 3, 4.5].map((x) => ({ x, z: 15.1, face: FACE.south, sit: false, aisle: AISLE_S, area: 'break' }));
export const researchSlots = [5.5, 9.5, 13].map((z) => ({ x: -25.3, z, face: FACE.west, sit: false, aisle: AISLE_S, area: 'research' }));

// The list of points a bot walks through to get from A to B (along the aisles, through doors).
export function route(A, B) {
  const pts = [];
  if (A.area === B.area && !['lounge', 'stand', 'free'].includes(A.area)) { pts.push([B.x, B.z]); return pts; }
  if (A.area === 'lead') { if (A.via) pts.push(A.via); pts.push([DOOR.x, DOOR.zIn], [DOOR.x, AISLE_N]); }
  else if (A.area === 'lounge') pts.push([A.x, A.gapZ], [CORRIDOR_X, A.gapZ], [CORRIDOR_X, AISLE_S]);
  else { if (A.via) pts.push(A.via); pts.push([A.x, A.aisle]); }
  const same = A.aisle === B.aisle && A.area !== 'lounge' && B.area !== 'lounge';
  if (!same) pts.push([CORRIDOR_X, A.aisle], [CORRIDOR_X, B.aisle]);
  if (B.area === 'lead') { pts.push([DOOR.x, AISLE_N], [DOOR.x, DOOR.zIn]); if (B.via) pts.push([B.via[0], DOOR.zIn], B.via); }
  else if (B.area === 'lounge') pts.push([CORRIDOR_X, B.gapZ], [B.x, B.gapZ]);
  else { pts.push([B.via ? B.via[0] : B.x, B.aisle]); if (B.via) pts.push(B.via); }
  pts.push([B.x, B.z]);
  return pts;
}
