// Where things are in the office. x = east/west, z = north(-)/south(+). One unit is roughly a metre.
import { DEPARTMENTS, TEAM } from './team.js';

export const FLOOR = { w: 46, d: 30 };
export const CORRIDOR_X = 12.5;
export const AISLE_N = -4.5;   // walkway between the two rows of desks
export const AISLE_S = 3.5;    // walkway south of the second row
export const LEAD_BOX = { x0: -21.5, x1: -12, z0: -14.5, z1: -5 };
export const DOOR = { x: -15, zIn: -6.3, zOut: AISLE_N };

export function inLead(x, z) { return x > LEAD_BOX.x0 && x < LEAD_BOX.x1 && z > LEAD_BOX.z0 && z < LEAD_BOX.z1; }

// face = direction the bot looks when it arrives
const north = Math.PI, east = Math.PI / 2, west = -Math.PI / 2, south = 0;
export const FACE = { north, east, west, south };

export const desks = {};   // botId -> { desk:{x,z}, seat:{x,z,face,sit,aisle,area}, stand:{...} }
export function buildDesks() {
  const perDept = {};
  for (const b of TEAM) {
    const d = DEPARTMENTS[b.dept];
    const i = perDept[b.dept] = (perDept[b.dept] ?? -1) + 1;
    if (b.dept === 'lead') {
      const desk = { x: -18, z: -11 };
      desks[b.id] = { desk,
        seat:  { x: -18, z: -9.2, face: north, sit: true, aisle: AISLE_N, area: 'lead' },
        stand: { x: -16.2, z: -9.2, face: west, sit: false, aisle: AISLE_N, area: 'lead' } };
      continue;
    }
    const x = d.center[0] + (i - 1) * 2.6;
    const row1 = d.center[1] < -5;
    const desk = { x, z: d.center[1] - 1 };
    desks[b.id] = { desk,
      seat:  { x, z: desk.z + 1.9, face: north, sit: true, aisle: row1 ? AISLE_N : AISLE_S, area: row1 ? 'row1' : 'row2' },
      stand: { x: x + 1.3, z: desk.z, face: west, sit: false, aisle: AISLE_N, area: 'stand' } };
  }
}
buildDesks();

// Lounge poufs: a ring around the coffee table
export const LOUNGE_CENTER = { x: 18, z: 4 };
export const loungeSeats = TEAM.map((b, i) => {
  const a = (i / TEAM.length) * Math.PI * 2 + 0.3;
  const x = LOUNGE_CENTER.x + Math.cos(a) * 3.4, z = LOUNGE_CENTER.z + Math.sin(a) * 3.9;
  return { x, z, face: Math.atan2(LOUNGE_CENTER.x - x, LOUNGE_CENTER.z - z), sit: true, aisle: AISLE_S, area: 'lounge' };
});

// Waiting bench ("needs you") just outside the lead's door
export const benchSeats = [];
for (let i = 0; i < 4; i++) benchSeats.push({ x: -20.5 + i * 1.3, z: -2.7, face: north, sit: true, aisle: AISLE_N, area: 'bench' });
for (let i = 0; i < 4; i++) benchSeats.push({ x: -20.5 + i * 1.3, z: -1.3, face: north, sit: false, aisle: AISLE_N, area: 'bench' });

// Build the list of points a bot walks through to get from A to B.
export function route(A, B) {
  const pts = [];
  const leave = (P) => {
    if (P.area === 'lead') { pts.push([DOOR.x, DOOR.zIn], [DOOR.x, DOOR.zOut]); }
    else if (P.area === 'lounge') { pts.push([CORRIDOR_X, P.aisle]); }
    else pts.push([P.x, P.aisle]);
  };
  if (A.area === B.area && A.area !== 'stand') { pts.push([B.x, B.z]); return pts; }
  const near = (A.aisle === B.aisle) && A.area !== 'lounge' && B.area !== 'lounge';
  if (A.area === 'lead') pts.push([DOOR.x, DOOR.zIn], [DOOR.x, DOOR.zOut]);
  else if (A.area === 'lounge') pts.push([CORRIDOR_X, A.aisle]);
  else pts.push([A.x, A.aisle]);
  if (!near) {
    pts.push([CORRIDOR_X, A.aisle], [CORRIDOR_X, B.aisle]);
  }
  if (B.area === 'lead') pts.push([DOOR.x, DOOR.zOut], [DOOR.x, DOOR.zIn]);
  else if (B.area !== 'lounge') pts.push([B.x, B.aisle]);
  pts.push([B.x, B.z]);
  return pts;
}
