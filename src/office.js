import * as THREE from 'three';
import { DEPARTMENTS, TEAM } from './team.js';
import { FLOOR, LEAD_BOX, DOOR, ZONES, desks, SOFAS, MEETING, meetingSeats, STAFF_DESK_W, STAFF_ZONE, staffDesks } from './layout.js';

const NORTH = FLOOR.z - FLOOR.d / 2;
const SOUTH_LABEL_Z = FLOOR.z + FLOOR.d / 2 - 1.4;   // wing names on the wood past the staff desks
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0, ...o });
function box(parent, w, h, d, color, x, y, z, o) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), o && o.material ? o.material : mat(color, o));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { canvas: c, ctx, tex: t };
}
function patternTex(size, draw, rx, ry) {
  const { tex } = canvasTex(size, size, draw); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(rx, ry); return tex;
}
const speckle = (ctx, W, H, n, colors) => { for (let i = 0; i < n; i++) { ctx.fillStyle = colors[i % colors.length]; ctx.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1 + Math.random() * 2); } };
// Oak planks: two alternating boards per row so the tile wraps without a visible seam.
const woodTex = (rx, ry) => patternTex(256, (ctx, W, H) => {
  const h = H / 8;
  for (let r = 0; r < 8; r++) {
    const off = -((r * 53) % 128), cols = [0, 1].map(() => 'hsl(' + (28 + Math.random() * 6) + ',38%,' + (60 + Math.random() * 9) + '%)');
    for (let k = 0; k < 3; k++) {
      const x = off + k * 128; ctx.fillStyle = cols[k % 2]; ctx.fillRect(x, r * h, 128, h);
      ctx.strokeStyle = 'rgba(110,70,35,.13)';
      for (let g = 0; g < 4; g++) { const y = r * h + 3 + Math.random() * (h - 6); ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + 40, y - 3, x + 80, y + 3, x + 128, y); ctx.stroke(); }
      ctx.fillStyle = 'rgba(70,40,18,.35)'; ctx.fillRect(x, r * h, 1.5, h);
    }
    ctx.fillStyle = 'rgba(70,40,18,.45)'; ctx.fillRect(0, r * h, W, 1.5);
  }
}, rx, ry);
const carpetTex = (rx, ry) => patternTex(128, (ctx, W, H) => { ctx.fillStyle = '#ececec'; ctx.fillRect(0, 0, W, H); speckle(ctx, W, H, 2600, ['rgba(0,0,0,.10)', 'rgba(255,255,255,.9)', 'rgba(0,0,0,.05)']); }, rx, ry);
const tileTex = (rx, ry) => patternTex(128, (ctx, W, H) => {
  ctx.fillStyle = '#b9ab98'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? '#efe6d8' : '#d9b596'; ctx.fillRect(i * 64 + 2, j * 64 + 2, 60, 60); }
  speckle(ctx, W, H, 500, ['rgba(0,0,0,.06)', 'rgba(255,255,255,.25)']);
}, rx, ry);
const INK = 'rgba(84,52,30,.62)';   // floor lettering on wood and tile; carpets keep white
function floorLabel(scene, text, x, z, w, size, ink, wall) {
  const t = canvasTex(1024, 256, (ctx, W, H) => {
    ctx.fillStyle = wall ? wall.color : ink || 'rgba(255,255,255,.5)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let px = 170; ctx.font = '700 ' + px + 'px system-ui, sans-serif';
    const tw = ctx.measureText(text).width; if (tw > W * 0.94) { px = Math.floor(px * W * 0.94 / tw); ctx.font = '700 ' + px + 'px system-ui, sans-serif'; }
    ctx.fillText(text, W / 2, H / 2);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false }));
  if (wall) m.position.set(x, wall.y, z); else { m.rotation.x = -Math.PI / 2; m.position.set(x, 0.05, z); }
  scene.add(m);
}

/**
 * A desk with its monitor, chair and nameplate; returns the screen material so the page can light it while someone types.
 * The monitor and chair back sit on the seat's side of the desk, so a seat south of its desk mirrors them.
 */
function workstation(parent, dk, st, wDesk, chair, plate) {
  const s = st.z < dk.z ? 1 : -1;
  box(parent, wDesk, 0.1, 1, '#c09468', dk.x, 1.0, dk.z);
  box(parent, 0.1, 1.0, 0.9, '#8d6748', dk.x - wDesk / 2 + 0.1, 0.5, dk.z);
  box(parent, 0.1, 1.0, 0.9, '#8d6748', dk.x + wDesk / 2 - 0.1, 0.5, dk.z);
  // the monitor glows on both faces, so it reads as "on" from the camera side too
  const screenMat = new THREE.MeshStandardMaterial({ color: '#202632', emissive: '#4f9dff', emissiveIntensity: 0.0, roughness: 1 });
  box(parent, 0.9, 0.55, 0.06, '#1c1f26', dk.x, 1.5, dk.z - s * 0.15);
  box(parent, 0.8, 0.46, 0.1, '#000', dk.x, 1.5, dk.z - s * 0.15, { material: screenMat });
  box(parent, 0.1, 0.25, 0.1, '#333', dk.x, 1.2, dk.z - s * 0.15);
  box(parent, 0.8, 0.1, 0.8, chair, st.x, 0.75, st.z);
  box(parent, 0.1, 0.75, 0.1, '#2a2f3b', st.x, 0.37, st.z);
  box(parent, 0.8, 0.9, 0.1, chair, st.x, 1.25, st.z - s * 0.42);
  box(parent, 0.5, 0.04, 0.16, plate, dk.x + Math.min(0.55, wDesk / 2 - 0.3), 1.07, dk.z + s * 0.3);   // nameplate strip in the owner's colour
  return screenMat;
}

/**
 * The staff area for the first n desks of staffDesks: carpet, label and workstations, in one group the page can drop.
 * @param {THREE.Scene} scene @param {ReadonlyArray<{ look: { outfit: string } }>} people
 */
export function buildStaffArea(scene, people) {
  const group = new THREE.Group(), z = STAFF_ZONE, color = '#5f8fa8';
  box(group, z.w, 0.03, z.d, new THREE.Color(color).multiplyScalar(0.62), z.x, 0.015, z.z).castShadow = false;
  box(group, z.w - 0.3, 0.04, z.d - 0.3, color, z.x, 0.02, z.z, { map: carpetTex(z.w / 2, z.d / 2) }).castShadow = false;
  floorLabel(group, 'STAFF \u00b7 TEAMS', z.x, SOUTH_LABEL_Z, 4.4, 70, INK);
  const monitors = people.map((p, i) => workstation(group, staffDesks[i].desk, staffDesks[i].seat, STAFF_DESK_W, new THREE.Color(color).multiplyScalar(0.55), p.look.outfit));
  scene.add(group);
  return { group, monitors };
}

export function buildOffice(scene) {
  const updaters = [], monitors = {};
  const cyl = (r, h, color, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), mat(color)); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; };

  // ---- floor + outer walls
  box(scene, FLOOR.w, 0.3, FLOOR.d, '#ffffff', 0, -0.15, FLOOR.z, { map: woodTex(FLOOR.w / 4, FLOOR.d / 4) });
  box(scene, FLOOR.w, 4.2, 0.3, '#eadccb', 0, 2.1, NORTH);
  box(scene, 0.3, 4.2, FLOOR.d, '#e2d3bf', -FLOOR.w / 2, 2.1, FLOOR.z);
  // skirting and rail, kept below the team board and the research screens
  box(scene, FLOOR.w, 0.4, 0.06, '#9b7656', 0, 0.2, NORTH + 0.17); box(scene, FLOOR.w, 0.06, 0.1, '#f5ede2', 0, 0.42, NORTH + 0.19);
  box(scene, 0.06, 0.4, FLOOR.d, '#93704f', -FLOOR.w / 2 + 0.17, 0.2, FLOOR.z); box(scene, 0.1, 0.06, FLOOR.d, '#f5ede2', -FLOOR.w / 2 + 0.19, 0.42, FLOOR.z);

  // ---- carpets with department names lettered in (kept clear of furniture)
  for (const [key, d] of Object.entries(DEPARTMENTS)) {
    const z = ZONES[key]; if (!z) continue;
    box(scene, z.w, 0.03, z.d, new THREE.Color(d.color).multiplyScalar(0.62), z.x, 0.015, z.z).castShadow = false;   // binding stays inside the zone
    box(scene, z.w - 0.3, 0.04, z.d - 0.3, d.color, z.x, 0.02, z.z, { map: carpetTex(z.w / 2, z.d / 2) }).castShadow = false;
    if (z.wallLabel) floorLabel(scene, d.name, z.x, NORTH + 0.17, 7.5, 120, undefined, { y: 3.0, color: '#' + new THREE.Color(d.color).multiplyScalar(0.62).getHexString() });
    else floorLabel(scene, d.name, z.x, z.labelZ, Math.min(z.w - 1.4, 7.5), 120);
  }

  // ---- desks, chairs, monitors
  for (const [i, b] of TEAM.entries()) {
    const L = desks[b.id], big = b.dept === 'lead';
    monitors[b.id] = workstation(scene, L.desk, L.seat, big ? 3 : 1.6, new THREE.Color(DEPARTMENTS[b.dept].color).multiplyScalar(0.55), b.look.outfit);
    if (i % 3 === 0) cyl(0.07, 0.16, b.look.outfit, L.desk.x - 0.6, 1.13, L.desk.z + 0.2).castShadow = false;   // a mug on some desks
  }

  // ---- lead's glass-walled corner office
  const glass = new THREE.MeshStandardMaterial({ color: '#9ec5e0', transparent: true, opacity: 0.22, roughness: 0.2, depthWrite: false });
  const frame = '#59626f';
  const { x0: gx0, x1: gx1, z0: gz0, z1: gz1 } = LEAD_BOX;
  const mkGlass = (xa, za, xb, zb) => {
    const w = Math.abs(xb - xa) || 0.08, d = Math.abs(zb - za) || 0.08;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), glass); m.position.set((xa + xb) / 2, 1.6, (za + zb) / 2); scene.add(m);
    box(scene, w, 0.12, d, frame, (xa + xb) / 2, 3.2, (za + zb) / 2);
  };
  mkGlass(gx1, gz0, gx1, gz1);
  mkGlass(gx0, gz1, DOOR.x - 1, gz1);
  mkGlass(DOOR.x + 1, gz1, gx1, gz1);
  for (const x of [gx1, DOOR.x - 1, DOOR.x + 1, gx0]) box(scene, 0.15, 3.2, 0.15, frame, x, 1.6, gz1);
  box(scene, 2.4, 0.5, 0.9, '#6d5a78', -20.6, 0.25, -15.5); box(scene, 2.4, 0.5, 0.25, '#5d4c68', -20.6, 0.75, -15.9);

  // ---- lounge: sofas, rug, little tables
  const rug = canvasTex(256, 310, (ctx, W, H) => {
    ctx.fillStyle = '#b46a4c'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#e9d6b8'; ctx.fillRect(10, 10, W - 20, H - 20);
    ctx.fillStyle = '#c98a5e'; ctx.fillRect(18, 18, W - 36, H - 36); ctx.fillStyle = '#d9a173';
    for (let y = 30; y < H - 30; y += 22) for (let x = 30 + ((y / 22) % 2) * 11; x < W - 30; x += 22) { ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.fill(); }
    speckle(ctx, W, H, 1500, ['rgba(0,0,0,.08)', 'rgba(255,255,255,.12)']);
  });
  box(scene, 12, 0.04, 14.5, '#ffffff', 22, 0.02, 1.9, { map: rug.tex }).castShadow = false;
  floorLabel(scene, 'LOUNGE', 22, 9.8, 6, 120, 'rgba(255,244,228,.55)');
  for (const s of SOFAS) {
    box(scene, 4.3, 0.45, 1.0, '#3f8088', s.cx, 0.22, s.z);
    box(scene, 4.3, 0.9, 0.25, '#336a72', s.cx, 0.7, s.z - 0.5);
    box(scene, 0.25, 0.7, 1.0, '#336a72', s.cx - 2.1, 0.5, s.z); box(scene, 0.25, 0.7, 1.0, '#336a72', s.cx + 2.1, 0.5, s.z);
  }
  const doodles = canvasTex(256, 200, (ctx, W, H) => {
    ctx.fillStyle = '#f7f5f0'; ctx.fillRect(0, 0, W, H); ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.strokeStyle = '#2d6cdf'; ctx.strokeRect(22, 30, 60, 40); ctx.strokeRect(150, 30, 70, 40); ctx.beginPath(); ctx.moveTo(82, 50); ctx.lineTo(150, 50); ctx.stroke();
    ctx.strokeStyle = '#e05d4f'; ctx.beginPath(); ctx.moveTo(30, 170); ctx.lineTo(80, 130); ctx.lineTo(120, 150); ctx.lineTo(200, 100); ctx.stroke();
    ctx.strokeStyle = '#4e9a6a'; ctx.beginPath(); ctx.arc(200, 150, 18, 0, 7); ctx.stroke();
  });
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.4), new THREE.MeshStandardMaterial({ map: doodles.tex, roughness: 0.6 }));
  wb.rotation.y = -Math.PI / 2; wb.position.set(FLOOR.w / 2 - 0.23, 2.3, 3); scene.add(wb);
  box(scene, 0.04, 1.5, 1.9, '#b8bcc4', FLOOR.w / 2 - 0.2, 2.3, 3);
  for (const z of [2.1, 3.9]) box(scene, 0.06, 1.55, 0.06, '#8a8f98', FLOOR.w / 2 - 0.2, 0.78, z);   // whiteboard stand

  // ---- meeting room (north-east): carpet, long table, chairs
  box(scene, MEETING.w, 0.03, MEETING.d, '#3b4f53', MEETING.x, 0.015, MEETING.z).castShadow = false;
  box(scene, MEETING.w - 0.3, 0.04, MEETING.d - 0.3, '#5f7f86', MEETING.x, 0.02, MEETING.z, { map: carpetTex(MEETING.w / 2, MEETING.d / 2) }).castShadow = false;
  box(scene, MEETING.table.w, 0.1, MEETING.table.d, '#c09468', MEETING.x, 1.0, MEETING.z);
  for (const s of [-1, 1]) box(scene, 0.12, 1.0, MEETING.table.d - 0.2, '#8d6748', MEETING.x + s * (MEETING.table.w / 2 - 0.3), 0.5, MEETING.z);
  for (const s of meetingSeats) {
    const back = s.face === 0 ? -0.42 : 0.42;
    box(scene, 0.8, 0.1, 0.8, '#34494d', s.x, 0.75, s.z); box(scene, 0.1, 0.75, 0.1, '#2a2f3b', s.x, 0.37, s.z);
    box(scene, 0.8, 0.9, 0.1, '#34494d', s.x, 1.25, s.z + back);
  }
  floorLabel(scene, 'MEETING ROOM', MEETING.x, MEETING.z + MEETING.d / 2 - 1.1, 6, 120);

  // ---- break room (south wall): tile floor, counter, coffee corner, fridge, table
  box(scene, 17, 0.04, 7.4, '#ffffff', -0.5, 0.02, 13.3, { map: tileTex(17 / 1.6, 7.4 / 1.6) }).castShadow = false;
  box(scene, 9, 1.1, 1.0, '#5f7a73', 2.5, 0.55, 16.3); box(scene, 9.1, 0.07, 1.06, '#ece4d6', 2.5, 1.13, 16.3);
  box(scene, 1.2, 2.6, 1.0, '#dfe3e4', -3.6, 1.3, 16.3); box(scene, 0.06, 0.8, 0.06, '#9aa3a8', -3.15, 1.7, 15.78);
  box(scene, 0.6, 0.55, 0.5, '#2f3640', 2.2, 1.44, 16.3); box(scene, 0.16, 0.05, 0.05, '#ff8a3d', 2.2, 1.55, 16.04, { emissive: '#ff8a3d', emissiveIntensity: 1 });
  for (const [k, c] of ['#f2efe9', '#e0706b', '#2d6cdf', '#f2efe9'].entries()) cyl(0.07, 0.16, c, 3.1 + k * 0.25, 1.25, 16.1).castShadow = false;
  cyl(0.3, 1.1, '#e8eaec', 7.6, 0.55, 16.2); cyl(0.24, 0.6, '#7fc4e8', 7.6, 1.4, 16.2);   // water cooler
  cyl(1.1, 0.1, '#c9a27a', -6, 1.0, 12.5); cyl(0.12, 1.0, '#7d6a4a', -6, 0.5, 12.5); cyl(0.3, 0.12, '#e8aa3c', -6, 1.11, 12.5);
  for (const a of [0, 1.6, 3.2, 4.8]) cyl(0.35, 0.5, '#c46b5a', -6 + Math.cos(a) * 1.8, 0.25, 12.5 + Math.sin(a) * 1.8);
  floorLabel(scene, 'BREAK ROOM', 2.5, 10.5, 5.2, 70, INK);

  // ---- research area (west wall): a table under three animated screens, west of where the bots stand to read them
  box(scene, 1.4, 0.1, 3.6, '#a98660', -26.7, 1.0, 9.5); box(scene, 1.2, 1.0, 0.1, '#8d6e4d', -26.7, 0.5, 7.9); box(scene, 1.2, 1.0, 0.1, '#8d6e4d', -26.7, 0.5, 11.1);
  floorLabel(scene, 'RESEARCH', -25.6, SOUTH_LABEL_Z, 3.6, 70, INK);
  // bookshelf: shelves and spines painted on, so it costs one draw
  const books = canvasTex(128, 140, (ctx, W, H) => {
    ctx.fillStyle = '#7a5537'; ctx.fillRect(0, 0, W, H);
    for (let r = 0; r < 4; r++) {
      const y = 6 + r * 34; ctx.fillStyle = '#4a3220'; ctx.fillRect(5, y, W - 10, 30);
      for (let x = 8, k = 0; x < W - 14; k++) { const w = 6 + ((k * 5 + r * 3) % 4) * 2, h = 18 + ((k * 7 + r) % 4) * 3; ctx.fillStyle = ['#c9453b', '#2d6cdf', '#e8aa3c', '#4e9a6a', '#f2efe9'][(k + r) % 5]; ctx.fillRect(x, y + 30 - h, w, h); x += w + 1; }
    }
  });
  const shelf = box(scene, 0.45, 2.4, 2.2, '#ffffff', -FLOOR.w / 2 + 0.4, 1.2, 1.5, { map: books.tex }); shelf.castShadow = false;
  const makeScreen = (z, kind) => {
    const t = canvasTex(512, 320, () => {});
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.5), new THREE.MeshBasicMaterial({ map: t.tex, toneMapped: false }));
    m.rotation.y = Math.PI / 2; m.position.set(-FLOOR.w / 2 + 0.2, 2.4, z); scene.add(m);
    box(scene, 0.1, 2.7, 4.2, '#1d222b', -FLOOR.w / 2 + 0.12, 2.4, z);
    return { t, kind };
  };
  const screens = [makeScreen(5.5, 'chart'), makeScreen(9.5, 'map'), makeScreen(13, 'term')];
  const termLines = ['> checking loan files...', '> 12 conditions open', '> drafting email (needs approval)', '> sync complete', '> waiting on borrower docs', '> all systems nominal'];
  let screenT = 0;
  updaters.push((dt, now) => {
    screenT += dt; if (screenT < 0.25) return; screenT = 0;
    for (const s of screens) {
      const { ctx, tex } = s.t; const W = 512, H = 320;
      ctx.fillStyle = '#0f1620'; ctx.fillRect(0, 0, W, H); ctx.strokeStyle = '#2b3a4d'; ctx.lineWidth = 2; ctx.strokeRect(6, 6, W - 12, H - 12);
      if (s.kind === 'chart') {
        for (let i = 0; i < 14; i++) { const v = 0.25 + 0.7 * Math.abs(Math.sin(now / 1500 + i * 0.7)); ctx.fillStyle = i % 2 ? '#4f86c6' : '#4e9a6a'; ctx.fillRect(30 + i * 33, H - 30 - v * 220, 22, v * 220); }
        ctx.fillStyle = '#9fb0c4'; ctx.font = '16px system-ui'; ctx.fillText('Weekly throughput (decoration)', 24, 28);
      } else if (s.kind === 'map') {
        ctx.fillStyle = '#26364a'; ctx.beginPath();
        const pts = [[40,90],[120,70],[250,80],[380,70],[470,110],[455,170],[420,200],[400,260],[350,250],[300,285],[250,260],[200,240],[130,225],[80,190],[50,140]];
        ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); ctx.fill();
        for (let i = 0; i < 6; i++) { const p = pts[(i * 2) % pts.length]; const r = 5 + 4 * Math.abs(Math.sin(now / 700 + i)); ctx.fillStyle = 'rgba(232,170,60,0.85)'; ctx.beginPath(); ctx.arc(p[0] + 20 - i * 3, p[1] + 40 + i * 6, r, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#9fb0c4'; ctx.font = '16px system-ui'; ctx.fillText('Markets (decoration)', 24, 28);
      } else {
        ctx.fillStyle = '#7bd88f'; ctx.font = '17px ui-monospace, monospace';
        const n = Math.floor(now / 900) % termLines.length;
        for (let i = 0; i < 7; i++) ctx.fillText(termLines[(n + i) % termLines.length], 22, 44 + i * 36);
        if (Math.floor(now / 400) % 2) ctx.fillRect(22, 44 + 7 * 36 - 18, 10, 18);
      }
      tex.needsUpdate = true;
    }
  });

  // ---- server racks (north-east) with blinking lights
  const leds = [];
  for (let r = 0; r < 4; r++) {
    const z = -14 + r * 1.3, x = FLOOR.w / 2 - 1;
    box(scene, 1.0, 2.6, 1.1, '#1f242d', x, 1.3, z);
    for (let k = 0; k < 8; k++) { const lm = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#3ddc84', emissiveIntensity: 1 }); const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.5), lm); led.position.set(x - 0.52, 0.4 + k * 0.28, z); scene.add(led); leds.push(lm); }
  }
  let ledT = 0;
  updaters.push((dt) => { ledT += dt; if (ledT < 0.35) return; ledT = 0; for (const l of leds) { l.emissiveIntensity = Math.random() > 0.35 ? 1.1 : 0.05; l.emissive.set(Math.random() > 0.9 ? '#e8aa3c' : '#3ddc84'); } });

  // ---- team board on the north wall: counts built only from the states bots report
  const board = canvasTex(1024, 512, () => {});
  const bm = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ map: board.tex, toneMapped: false }));
  bm.position.set(19, 2.6, NORTH + 0.2); scene.add(bm);
  box(scene, 8.3, 4.3, 0.1, '#1d222b', 19, 2.6, NORTH + 0.14);
  function drawBoard(info) {
    const { ctx, tex } = board; const W = 1024, H = 512;
    ctx.fillStyle = '#10161f'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#9fb0c4'; ctx.font = '600 44px system-ui'; ctx.fillText('TEAM STATUS', 40, 72);
    const rows = [['Working', info.counts.working, '#4e9a6a'], ['Waiting on you', info.counts.waiting, '#e8aa3c'], ['Error', info.counts.error, '#e05d4f'], ['In a meeting', info.counts.meeting ?? 0, '#5f9fb0'], ['Idle', info.counts.idle, '#7c8a9c']];
    rows.forEach((r, i) => { const y = 140 + i * 62; ctx.fillStyle = r[2]; ctx.beginPath(); ctx.arc(60, y - 14, 18, 0, 7); ctx.fill(); ctx.fillStyle = '#e8ecf2'; ctx.font = '600 52px system-ui'; ctx.fillText(r[0], 100, y); ctx.textAlign = 'right'; ctx.fillText(String(r[1]), W - 60, y); ctx.textAlign = 'left'; });
    ctx.fillStyle = info.tone || '#9fb0c4'; ctx.font = '600 38px system-ui'; ctx.fillText(info.footer || '', 40, 470);
    tex.needsUpdate = true;
  }
  drawBoard({ counts: { working: 0, waiting: 0, error: 0, idle: 0 }, footer: '' });

  // ---- plants: three kinds in terracotta pots
  const leaf = ['#4c8a55', '#5f9e4f', '#3f7a5a'].map((c) => mat(c, { flatShading: true }));
  const plant = (x, z, k) => {
    cyl(0.36, 0.55, '#c0714f', x, 0.27, z); cyl(0.4, 0.08, '#a85f40', x, 0.56, z);
    const blob = (r, y, dx, dz, m) => { const l = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), m); l.position.set(x + dx, y, z + dz); l.castShadow = true; scene.add(l); };
    if (k === 0) { blob(0.55, 1.0, 0, 0, leaf[0]); blob(0.4, 1.45, 0.15, -0.1, leaf[1]); }
    else if (k === 1) for (let j = 0; j < 5; j++) { const a = j * 1.26, c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 1.3 + (j % 2) * 0.4, 4), leaf[2]); c.position.set(x + Math.cos(a) * 0.12, 1.2, z + Math.sin(a) * 0.12); c.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); c.castShadow = true; scene.add(c); }
    else { blob(0.45, 0.95, -0.15, 0, leaf[1]); blob(0.42, 1.0, 0.2, 0.1, leaf[0]); blob(0.35, 1.35, 0, -0.05, leaf[2]); }
  };
  [[-27.2, -0.2], [13, -15.5], [-17, -15.5], [-17.2, -7.8], [27, 13.5], [14.5, 14], [-27, 15.5], [27, -0.5], [-8, 8], [16, 10]].forEach(([x, z], k) => plant(x, z, k % 3));

  // ---- soft light: additive pools under lamps and sun patches under windows (no extra lights to shade)
  const glow = (inner, outer) => canvasTex(128, 128, (ctx) => { const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, inner); g.addColorStop(1, outer); ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128); }).tex;
  const poolMat = new THREE.MeshBasicMaterial({ map: glow('rgba(255,206,140,1)', 'rgba(255,206,140,0)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.3, toneMapped: false });
  const sunMat = new THREE.MeshBasicMaterial({ map: glow('rgba(255,240,205,1)', 'rgba(255,240,205,0)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.22, toneMapped: false });
  const decal = (m, x, z, w, d) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); p.rotation.x = -Math.PI / 2; p.position.set(x, 0.07, z); p.renderOrder = 1; scene.add(p); };
  const shadeMat = mat('#f4e2c4', { emissive: '#ffcf8a', emissiveIntensity: 0.5 });
  const pendant = (x, z, r) => {
    box(scene, 0.03, 1.2, 0.03, '#3a3430', x, 4.0, z).castShadow = false;   // cord
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.48, 0.38, 20, 1, true), shadeMat); sh.position.set(x, 3.25, z); scene.add(sh);
    decal(poolMat, x, z, r * 2, r * 2);
  };
  const floorLamp = (x, z) => {
    cyl(0.28, 0.05, '#3a3430', x, 0.03, z); cyl(0.035, 2.2, '#3a3430', x, 1.1, z);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.45, 20, 1, true), shadeMat); sh.position.set(x, 2.3, z); scene.add(sh);
    decal(poolMat, x, z, 4, 4);
  };
  pendant(-6, 12.5, 2.6); pendant(-26.7, 9.5, 1.3); pendant(-24, -13.6, 2.4); pendant(0.8, 15.6, 2); pendant(4.2, 15.6, 2);
  floorLamp(27.2, -4.6); floorLamp(16.4, 8.6);

  // ---- windows: sky panes with a sun patch thrown onto the floor
  const sky = canvasTex(128, 96, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#8fc6ee'); g.addColorStop(0.75, '#d9ecf6'); g.addColorStop(1, '#fbe9c8'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(36, 30, 16, 6, 0, 0, 7); ctx.ellipse(48, 26, 12, 6, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#f6f0e6'; ctx.lineWidth = 7; ctx.strokeRect(3.5, 3.5, W - 7, H - 7); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.moveTo(0, 38); ctx.lineTo(W, 38); ctx.stroke();
  });
  const paneMat = new THREE.MeshBasicMaterial({ map: sky.tex, toneMapped: false });
  const window_ = (x, z, rotY) => {
    const g = new THREE.Group(); g.position.set(x, 2.3, z); g.rotation.y = rotY; scene.add(g);
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.95), paneMat));
    box(g, 2.8, 0.08, 0.3, '#f6f0e6', 0, -1.0, 0.12).castShadow = false;
    const n = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    decal(sunMat, x + n.x * 2.2, z + n.z * 2.2, 3 + Math.abs(n.z) * 1.5, 3 + Math.abs(n.x) * 1.5);
  };
  const north = NORTH + 0.16, west = -FLOOR.w / 2 + 0.16;
  for (const x of [-16, -1.5, 5, 11]) window_(x, north, 0);   // clear of the Engineering wall label and the team board
  window_(west, -11.5, Math.PI / 2); window_(west, -1.4, Math.PI / 2);

  // ---- lights: warm key from the windows' side, warm bounce from the wood floor
  const hemi = new THREE.HemisphereLight('#fff1dc', '#7a5c44', 0.85); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe9c8', 1.35); sun.position.set(-16, 34, 22); sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096); const sc = sun.shadow.camera; sc.left = -36; sc.right = 36; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 100; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun);
  function setNight(on) {
    hemi.intensity = on ? 0.3 : 0.85; sun.intensity = on ? 0.16 : 1.35; sun.color.set(on ? '#8fa8d8' : '#ffe9c8');
    poolMat.opacity = on ? 0.75 : 0.3; sunMat.opacity = on ? 0 : 0.22; shadeMat.emissiveIntensity = on ? 1.4 : 0.5;
    paneMat.color.set(on ? '#1f2a48' : '#ffffff');
    scene.background = new THREE.Color(on ? '#0d0b10' : '#2b2420');
  }
  return { updaters, monitors, drawBoard, setNight };
}
