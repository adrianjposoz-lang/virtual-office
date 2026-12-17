import * as THREE from 'three';
import { DEPARTMENTS, TEAM } from './team.js';
import { FLOOR, LEAD_BOX, DOOR, ZONES, desks, SOFAS, MEETING, meetingSeats } from './layout.js';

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
function floorLabel(scene, text, x, z, w, size, alpha, wall) {
  const t = canvasTex(1024, 256, (ctx, W, H) => {
    ctx.fillStyle = wall ? wall.color : 'rgba(255,255,255,' + (alpha || 0.42) + ')'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let px = 170; ctx.font = '700 ' + px + 'px system-ui, sans-serif';
    const tw = ctx.measureText(text).width; if (tw > W * 0.94) { px = Math.floor(px * W * 0.94 / tw); ctx.font = '700 ' + px + 'px system-ui, sans-serif'; }
    ctx.fillText(text, W / 2, H / 2);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false }));
  if (wall) m.position.set(x, wall.y, z); else { m.rotation.x = -Math.PI / 2; m.position.set(x, 0.05, z); }
  scene.add(m);
}

export function buildOffice(scene) {
  const updaters = [], monitors = {};
  const cyl = (r, h, color, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), mat(color)); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; };

  // ---- floor + outer walls
  box(scene, FLOOR.w, 0.3, FLOOR.d, '#8c93a0', 0, -0.15, 0);
  box(scene, FLOOR.w, 4.2, 0.3, '#aab2bf', 0, 2.1, -FLOOR.d / 2);
  box(scene, 0.3, 4.2, FLOOR.d, '#a3abb8', -FLOOR.w / 2, 2.1, 0);

  // ---- carpets with department names lettered in (kept clear of furniture)
  for (const [key, d] of Object.entries(DEPARTMENTS)) {
    const z = ZONES[key]; if (!z) continue;
    box(scene, z.w, 0.04, z.d, d.color, z.x, 0.02, z.z).castShadow = false;
    if (z.wallLabel) floorLabel(scene, d.name, z.x, -FLOOR.d / 2 + 0.17, 7.5, 120, 1, { y: 3.0, color: d.color });
    else floorLabel(scene, d.name, z.x, z.labelZ, Math.min(z.w - 1.4, 7.5), 120);
  }

  // ---- desks, chairs, monitors
  for (const b of TEAM) {
    const L = desks[b.id], dk = L.desk, st = L.seat, big = b.dept === 'lead';
    const wDesk = big ? 3 : 1.6;
    box(scene, wDesk, 0.1, 1, '#a98660', dk.x, 1.0, dk.z);
    box(scene, 0.1, 1.0, 0.9, '#8d6e4d', dk.x - wDesk / 2 + 0.1, 0.5, dk.z);
    box(scene, 0.1, 1.0, 0.9, '#8d6e4d', dk.x + wDesk / 2 - 0.1, 0.5, dk.z);
    // the monitor glows on both faces, so it reads as "on" from the camera side too
    const screenMat = new THREE.MeshStandardMaterial({ color: '#202632', emissive: '#4f9dff', emissiveIntensity: 0.0, roughness: 1 });
    box(scene, 0.9, 0.55, 0.06, '#1c1f26', dk.x, 1.5, dk.z - 0.15);
    box(scene, 0.8, 0.46, 0.1, '#000', dk.x, 1.5, dk.z - 0.15, { material: screenMat });
    box(scene, 0.1, 0.25, 0.1, '#333', dk.x, 1.2, dk.z - 0.15);
    monitors[b.id] = screenMat;
    box(scene, 0.8, 0.1, 0.8, '#3b4252', st.x, 0.75, st.z);
    box(scene, 0.1, 0.75, 0.1, '#2a2f3b', st.x, 0.37, st.z);
    box(scene, 0.8, 0.9, 0.1, '#3b4252', st.x, 1.25, st.z - 0.42);
    box(scene, 0.5, 0.04, 0.16, b.look.outfit, dk.x + 0.55, 1.07, dk.z + 0.3);   // nameplate strip in the bot's colour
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
  box(scene, 12, 0.04, 14.5, '#76707f', 22, 0.02, 1.9).castShadow = false;
  floorLabel(scene, 'LOUNGE', 22, 9.8, 6, 120, 0.38);
  for (const s of SOFAS) {
    box(scene, 4.3, 0.45, 1.0, '#7d6d9a', s.cx, 0.22, s.z);
    box(scene, 4.3, 0.9, 0.25, '#6a5b86', s.cx, 0.7, s.z - 0.5);
    box(scene, 0.25, 0.7, 1.0, '#6a5b86', s.cx - 2.1, 0.5, s.z); box(scene, 0.25, 0.7, 1.0, '#6a5b86', s.cx + 2.1, 0.5, s.z);
  }
  box(scene, 0.04, 1.4, 1.8, '#d9d3c4', FLOOR.w / 2 - 0.2, 2.3, 3);

  // ---- meeting room (north-east): carpet, long table, chairs
  box(scene, MEETING.w, 0.04, MEETING.d, '#5f7f86', MEETING.x, 0.02, MEETING.z).castShadow = false;
  box(scene, MEETING.table.w, 0.1, MEETING.table.d, '#a98660', MEETING.x, 1.0, MEETING.z);
  for (const s of [-1, 1]) box(scene, 0.12, 1.0, MEETING.table.d - 0.2, '#8d6e4d', MEETING.x + s * (MEETING.table.w / 2 - 0.3), 0.5, MEETING.z);
  for (const s of meetingSeats) {
    const back = s.face === 0 ? -0.42 : 0.42;
    box(scene, 0.8, 0.1, 0.8, '#3b4252', s.x, 0.75, s.z); box(scene, 0.1, 0.75, 0.1, '#2a2f3b', s.x, 0.37, s.z);
    box(scene, 0.8, 0.9, 0.1, '#3b4252', s.x, 1.25, s.z + back);
  }
  floorLabel(scene, 'MEETING ROOM', MEETING.x, MEETING.z + MEETING.d / 2 - 1.1, 6, 120, 0.42);

  // ---- break room (south wall): counter, fridge, table
  box(scene, 9, 1.1, 1.0, '#9aa3a8', 2.5, 0.55, 16.3); box(scene, 1.2, 2.6, 1.0, '#c4c9cc', -3.6, 1.3, 16.3);
  box(scene, 0.6, 0.35, 0.5, '#2f3640', 2.2, 1.28, 16.3);
  cyl(1.1, 0.1, '#b39b78', -6, 1.0, 12.5); cyl(0.12, 1.0, '#7d6a4a', -6, 0.5, 12.5);
  for (const a of [0, 1.6, 3.2, 4.8]) cyl(0.35, 0.5, '#c46b5a', -6 + Math.cos(a) * 1.8, 0.25, 12.5 + Math.sin(a) * 1.8);
  floorLabel(scene, 'BREAK ROOM', 2.5, 10.5, 5.2, 70, 0.4);

  // ---- research area (west wall): table + three animated screens
  box(scene, 3.6, 0.1, 1.4, '#a98660', -20.5, 1.0, 11); box(scene, 0.1, 1.0, 1.2, '#8d6e4d', -22.1, 0.5, 11); box(scene, 0.1, 1.0, 1.2, '#8d6e4d', -18.9, 0.5, 11);
  floorLabel(scene, 'RESEARCH', -20.5, 14.2, 5.2, 70, 0.4);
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
  bm.position.set(19, 2.6, -FLOOR.d / 2 + 0.2); scene.add(bm);
  box(scene, 8.3, 4.3, 0.1, '#1d222b', 19, 2.6, -FLOOR.d / 2 + 0.14);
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

  // ---- plants & decor
  const plant = (x, z) => { cyl(0.35, 0.5, '#7a5a3c', x, 0.25, z); const l = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), mat('#4c8a55')); l.position.set(x, 1.0, z); l.castShadow = true; scene.add(l); };
  [[-27, 0.5], [13, -15.5], [-17, -15.5], [-17.2, -7.8], [27, 13.5], [14.5, 14], [-27, 15.5], [27, -0.5], [-8, 8], [16, 10]].forEach(([x, z]) => plant(x, z));

  // ---- lights
  const hemi = new THREE.HemisphereLight('#dfe8f5', '#59606d', 0.75); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3df', 1.25); sun.position.set(-16, 34, 22); sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096); const sc = sun.shadow.camera; sc.left = -36; sc.right = 36; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 100; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun);
  function setNight(on) {
    hemi.intensity = on ? 0.32 : 0.75; sun.intensity = on ? 0.18 : 1.25; sun.color.set(on ? '#8fa8d8' : '#fff3df');
    scene.background = new THREE.Color(on ? '#0b0e15' : '#262c38');
  }
  return { updaters, monitors, drawBoard, setNight };
}
