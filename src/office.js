import * as THREE from 'three';
import { DEPARTMENTS, TEAM } from './team.js';
import { FLOOR, LEAD_BOX, DOOR, desks, loungeSeats, benchSeats, LOUNGE_CENTER } from './layout.js';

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

export function buildOffice(scene) {
  const updaters = [];
  const monitors = {};

  // ---- floor + outer walls
  box(scene, FLOOR.w, 0.3, FLOOR.d, '#8c93a0', 0, -0.15, 0);
  box(scene, FLOOR.w, 4.2, 0.3, '#aab2bf', 0, 2.1, -FLOOR.d / 2);       // north wall
  box(scene, 0.3, 4.2, FLOOR.d, '#a3abb8', -FLOOR.w / 2, 2.1, 0);       // west wall

  // ---- carpets with department names lettered in
  for (const [key, d] of Object.entries(DEPARTMENTS)) {
    const [cx, cz] = d.center;
    const w = key === 'lead' ? 9 : 9, h = key === 'lead' ? 8 : 6.8;
    const px = key === 'lead' ? -16.8 : cx, pz = key === 'lead' ? -9.8 : cz;
    const carpet = box(scene, w, 0.04, h, d.color, px, 0.02, pz);
    carpet.castShadow = false;
    const t = canvasTex(1024, 256, (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H); ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '700 120px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(d.name, W / 2, H / 2);
    });
    const lp = new THREE.Mesh(new THREE.PlaneGeometry(w - 1.4, (w - 1.4) / 4), new THREE.MeshBasicMaterial({ map: t.tex, transparent: true, depthWrite: false }));
    lp.rotation.x = -Math.PI / 2;
    lp.position.set(px, 0.05, key === 'lead' ? pz + 2.6 : pz + h / 2 - 0.9);
    scene.add(lp);
  }

  // ---- desks, chairs, monitors
  for (const b of TEAM) {
    const L = desks[b.id], dk = L.desk, st = L.seat;
    const g = new THREE.Group(); scene.add(g);
    const big = b.dept === 'lead';
    const wDesk = big ? 3 : 2;
    box(g, wDesk, 0.1, 1, '#a98660', dk.x, 1.0, dk.z);
    box(g, 0.1, 1.0, 0.9, '#8d6e4d', dk.x - wDesk / 2 + 0.1, 0.5, dk.z);
    box(g, 0.1, 1.0, 0.9, '#8d6e4d', dk.x + wDesk / 2 - 0.1, 0.5, dk.z);
    // monitor
    const screenMat = new THREE.MeshStandardMaterial({ color: '#202632', emissive: '#27415f', emissiveIntensity: 0.0, roughness: 1 });
    box(g, 0.9, 0.55, 0.05, '#222', dk.x, 1.5, dk.z - 0.25);
    const scr = box(g, 0.82, 0.47, 0.02, '#000', dk.x, 1.5, dk.z - 0.22, { material: screenMat });
    box(g, 0.1, 0.25, 0.1, '#333', dk.x, 1.2, dk.z - 0.25);
    monitors[b.id] = screenMat;
    // chair (backrest on the side away from the desk)
    box(g, 0.8, 0.1, 0.8, '#3b4252', st.x, 0.75, st.z);
    box(g, 0.1, 0.75, 0.1, '#2a2f3b', st.x, 0.37, st.z);
    box(g, 0.8, 0.9, 0.1, '#3b4252', st.x, 1.25, st.z + 0.42);
    // nameplate colour strip so every desk is clearly someone's
    box(g, 0.5, 0.04, 0.16, b.color, dk.x + 0.6, 1.07, dk.z + 0.3);
  }

  // ---- lead's glass-walled corner office
  const glass = new THREE.MeshStandardMaterial({ color: '#9ec5e0', transparent: true, opacity: 0.22, roughness: 0.2, depthWrite: false });
  const frame = '#59626f';
  const gx0 = LEAD_BOX.x0, gx1 = LEAD_BOX.x1, gz1 = LEAD_BOX.z1, gz0 = LEAD_BOX.z0;
  const mkGlass = (x0, z0, x1, z1) => {
    const w = Math.abs(x1 - x0) || 0.08, d = Math.abs(z1 - z0) || 0.08;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), glass);
    m.position.set((x0 + x1) / 2, 1.6, (z0 + z1) / 2); scene.add(m);
    box(scene, w, 0.12, d, frame, (x0 + x1) / 2, 3.2, (z0 + z1) / 2);
  };
  mkGlass(gx1, gz0, gx1, gz1);                      // east wall
  mkGlass(gx0, gz1, DOOR.x - 1, gz1);               // south wall, west of the door
  mkGlass(DOOR.x + 1, gz1, gx1, gz1);               // south wall, east of the door
  box(scene, 0.15, 3.2, 0.15, frame, gx1, 1.6, gz1);
  box(scene, 0.15, 3.2, 0.15, frame, DOOR.x - 1, 1.6, gz1);
  box(scene, 0.15, 3.2, 0.15, frame, DOOR.x + 1, 1.6, gz1);
  // sofa + plant inside the lead office
  box(scene, 2.4, 0.5, 0.9, '#6d5a78', -13.5, 0.25, -13.4); box(scene, 2.4, 0.5, 0.25, '#5d4c68', -13.5, 0.75, -13.8);

  // ---- lounge (poufs + sofas + coffee table)
  const lc = LOUNGE_CENTER;
  box(scene, 7.6, 0.04, 8.8, '#76707f', lc.x, 0.02, lc.z).castShadow = false;
  const lt = canvasTex(1024, 256, (ctx, W, H) => { ctx.fillStyle = 'rgba(255,255,255,0.38)'; ctx.font = '700 120px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('LOUNGE', W / 2, H / 2); });
  const llp = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: lt.tex, transparent: true, depthWrite: false }));
  llp.rotation.x = -Math.PI / 2; llp.position.set(lc.x, 0.05, lc.z + 5.6); scene.add(llp);
  const cyl = (r, h, color, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), mat(color)); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; };
  cyl(1.0, 0.45, '#5b5f6b', lc.x, 0.22, lc.z);
  for (const s of loungeSeats) cyl(0.42, 0.55, '#7d6d9a', s.x, 0.27, s.z);

  // ---- waiting bench
  box(scene, 5.4, 0.1, 0.8, '#b08a52', -18.4, 0.55, -2.7);
  box(scene, 5.4, 0.8, 0.1, '#8b6b3b', -18.4, 0.95, -2.2);
  box(scene, 0.1, 0.55, 0.7, '#6d532f', -21.0, 0.27, -2.7); box(scene, 0.1, 0.55, 0.7, '#6d532f', -15.8, 0.27, -2.7);
  const bt = canvasTex(512, 128, (ctx, W, H) => { ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = '700 56px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('WAITING ON YOU', W / 2, H / 2); });
  const blp = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: bt.tex, transparent: true, depthWrite: false }));
  blp.rotation.x = -Math.PI / 2; blp.position.set(-18.4, 0.05, -0.2); scene.add(blp);

  // ---- break room (south wall): counter, fridge, round table
  box(scene, 8, 1.1, 1.0, '#9aa3a8', 2, 0.55, 14.3); box(scene, 1.2, 2.6, 1.0, '#c4c9cc', -2.8, 1.3, 14.3);
  box(scene, 0.6, 0.35, 0.5, '#2f3640', 0.5, 1.28, 14.3);               // coffee machine
  cyl(1.1, 0.1, '#b39b78', 2, 1.0, 11.4); cyl(0.12, 1.0, '#7d6a4a', 2, 0.5, 11.4);
  for (const a of [0, 1.6, 3.2, 4.8]) cyl(0.35, 0.5, '#c46b5a', 2 + Math.cos(a) * 1.8, 0.25, 11.4 + Math.sin(a) * 1.8);
  const bkt = canvasTex(512, 128, (ctx, W, H) => { ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = '700 70px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('BREAK ROOM', W / 2, H / 2); });
  const bkp = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: bkt.tex, transparent: true, depthWrite: false }));
  bkp.rotation.x = -Math.PI / 2; bkp.position.set(2, 0.05, 8.2); scene.add(bkp);

  // ---- research area (west, south): table + three animated wall screens
  box(scene, 3.6, 0.1, 1.4, '#a98660', -17, 1.0, 10); box(scene, 0.1, 1.0, 1.2, '#8d6e4d', -18.6, 0.5, 10); box(scene, 0.1, 1.0, 1.2, '#8d6e4d', -15.4, 0.5, 10);
  const rt = canvasTex(512, 128, (ctx, W, H) => { ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = '700 70px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('RESEARCH', W / 2, H / 2); });
  const rlp = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: rt.tex, transparent: true, depthWrite: false }));
  rlp.rotation.x = -Math.PI / 2; rlp.position.set(-16, 0.05, 12.7); scene.add(rlp);
  const makeScreen = (z, kind) => {
    const t = canvasTex(512, 320, () => {});
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.5), new THREE.MeshBasicMaterial({ map: t.tex, toneMapped: false }));
    m.rotation.y = Math.PI / 2; m.position.set(-FLOOR.w / 2 + 0.2, 2.4, z); scene.add(m);
    box(scene, 0.1, 2.7, 4.2, '#1d222b', -FLOOR.w / 2 + 0.12, 2.4, z);
    return { t, kind };
  };
  const screens = [makeScreen(5.5, 'chart'), makeScreen(10, 'map'), makeScreen(14.5 - 0.5, 'term')];
  const termLines = ['> checking loan files...', '> 12 conditions open', '> drafting email (needs approval)', '> sync complete', '> waiting on borrower docs', '> all systems nominal'];
  let screenT = 0;
  updaters.push((dt, now) => {
    screenT += dt; if (screenT < 0.25) return; screenT = 0;
    for (const s of screens) {
      const { ctx, tex } = s.t; const W = 512, H = 320;
      ctx.fillStyle = '#0f1620'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#2b3a4d'; ctx.lineWidth = 2; ctx.strokeRect(6, 6, W - 12, H - 12);
      if (s.kind === 'chart') {
        for (let i = 0; i < 14; i++) {
          const v = 0.25 + 0.7 * Math.abs(Math.sin(now / 1500 + i * 0.7));
          ctx.fillStyle = i % 2 ? '#4f86c6' : '#4e9a6a'; ctx.fillRect(30 + i * 33, H - 30 - v * 220, 22, v * 220);
        }
        ctx.fillStyle = '#9fb0c4'; ctx.font = '16px system-ui'; ctx.fillText('Weekly throughput (demo)', 24, 28);
      } else if (s.kind === 'map') {
        ctx.fillStyle = '#26364a'; ctx.beginPath();
        const pts = [[40,90],[120,70],[250,80],[380,70],[470,110],[455,170],[420,200],[400,260],[350,250],[300,285],[250,260],[200,240],[130,225],[80,190],[50,140]];
        ctx.moveTo(...pts[0]); for (const p of pts.slice(1)) ctx.lineTo(...p); ctx.closePath(); ctx.fill();
        for (let i = 0; i < 6; i++) {
          const p = pts[(i * 2) % pts.length]; const r = 5 + 4 * Math.abs(Math.sin(now / 700 + i));
          ctx.fillStyle = 'rgba(232,170,60,0.85)'; ctx.beginPath(); ctx.arc(p[0] + 20 - i * 3, p[1] + 40 + i * 6, r, 0, 7); ctx.fill();
        }
        ctx.fillStyle = '#9fb0c4'; ctx.font = '16px system-ui'; ctx.fillText('Markets (demo)', 24, 28);
      } else {
        ctx.fillStyle = '#7bd88f'; ctx.font = '17px ui-monospace, monospace';
        const n = Math.floor(now / 900) % termLines.length;
        for (let i = 0; i < 7; i++) ctx.fillText(termLines[(n + i) % termLines.length], 22, 44 + i * 36);
        if (Math.floor(now / 400) % 2) ctx.fillRect(22, 44 + 7 * 36 - 18, 10, 18);
      }
      tex.needsUpdate = true;
    }
  });

  // ---- server racks with blinking lights
  const leds = [];
  for (let r = 0; r < 4; r++) {
    const z = -12.5 + r * 1.3, x = FLOOR.w / 2 - 1;
    box(scene, 1.0, 2.6, 1.1, '#1f242d', x, 1.3, z);
    for (let k = 0; k < 8; k++) {
      const lm = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#3ddc84', emissiveIntensity: 1 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.5), lm); led.position.set(x - 0.52, 0.4 + k * 0.28, z); scene.add(led); leds.push(lm);
    }
  }
  let ledT = 0;
  updaters.push((dt) => { ledT += dt; if (ledT < 0.35) return; ledT = 0; for (const l of leds) { const on = Math.random() > 0.35; l.emissiveIntensity = on ? 1.1 : 0.05; l.emissive.set(Math.random() > 0.9 ? '#e8aa3c' : '#3ddc84'); } });

  // ---- usage board on the north wall
  const usage = canvasTex(1024, 512, () => {});
  const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.5), new THREE.MeshBasicMaterial({ map: usage.tex, toneMapped: false }));
  board.position.set(7, 2.6, -FLOOR.d / 2 + 0.2); scene.add(board);
  box(scene, 7.3, 3.8, 0.1, '#1d222b', 7, 2.6, -FLOOR.d / 2 + 0.14);
  function drawUsage(u) {
    const { ctx, tex } = usage; const W = 1024, H = 512;
    ctx.fillStyle = '#10161f'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#9fb0c4'; ctx.font = '600 40px system-ui'; ctx.fillText('WEEKLY USAGE LEFT', 40, 70);
    if (!u) {
      ctx.fillStyle = '#c0cad8'; ctx.font = '600 52px system-ui'; ctx.fillText('No reading yet', 40, 240);
      ctx.fillStyle = '#7c8a9c'; ctx.font = '34px system-ui'; ctx.fillText('Your feed can send {"usage":', 40, 330); ctx.fillText('{"percentLeft":62,"resetsAt":"..."}}', 40, 380);
    } else {
      const pct = Math.max(0, Math.min(100, u.percentLeft));
      ctx.fillStyle = pct < 20 ? '#e05d4f' : pct < 45 ? '#e8aa3c' : '#4e9a6a';
      ctx.font = '700 170px system-ui'; ctx.fillText(Math.round(pct) + '%', 40, 270);
      ctx.fillStyle = '#26303d'; ctx.fillRect(40, 310, W - 80, 44); ctx.fillStyle = pct < 20 ? '#e05d4f' : pct < 45 ? '#e8aa3c' : '#4e9a6a'; ctx.fillRect(40, 310, (W - 80) * pct / 100, 44);
      ctx.fillStyle = '#9fb0c4'; ctx.font = '36px system-ui';
      const r = u.resetsAt ? new Date(u.resetsAt) : null;
      ctx.fillText(r && !isNaN(r) ? 'Resets ' + r.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'Reset time unknown', 40, 420);
      if (u.sim) { ctx.fillStyle = '#c98a1b'; ctx.fillText('SIMULATION VALUE', 40, 475); }
    }
    tex.needsUpdate = true;
  }
  drawUsage(null);

  // ---- plants & decor
  const plant = (x, z) => { cyl(0.35, 0.5, '#7a5a3c', x, 0.25, z); const l = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), mat('#4c8a55')); l.position.set(x, 1.0, z); l.castShadow = true; scene.add(l); };
  [[-22, -0.5], [12, -12.5], [-9.5, -13.5], [-11.2, -4], [21.5, 12.5], [14, 12.5], [-22, 13.5], [21.5, -1.5], [-9, 6]].forEach(([x, z]) => plant(x, z));
  box(scene, 1.6, 1.0, 0.4, '#8c6a46', 21.5, 0.5, 9.5); // sideboard
  box(scene, 0.04, 1.2, 1.8, '#d9d3c4', 22.5, 2.2, 4); // whiteboard

  // ---- lights
  const hemi = new THREE.HemisphereLight('#dfe8f5', '#59606d', 0.75); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3df', 1.25); sun.position.set(-14, 30, 18); sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096); const sc = sun.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 80; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun);

  function setNight(on) {
    hemi.intensity = on ? 0.32 : 0.75; sun.intensity = on ? 0.18 : 1.25; sun.color.set(on ? '#8fa8d8' : '#fff3df');
    scene.background = new THREE.Color(on ? '#0b0e15' : '#262c38');
    for (const m of Object.values(monitors)) m.userData.night = on;
  }
  return { updaters, monitors, drawUsage, setNight };
}
