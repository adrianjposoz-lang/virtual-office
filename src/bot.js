import * as THREE from 'three';
import { desks, loungeSeats, meetingSeats, doorQueue, route, placeFor, lingering, AISLE_N, AISLE_S } from './layout.js';
import { lineFor } from '../shared/status.js';

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0, ...o });
const SPEED = 3.0;
const MAX_WALKERS = 3;      // never more than this many people walking at once
const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)');

function markerTexture(txt, bg) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = bg; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '700 84px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {};

export class Bot {
  constructor(info, scene, index) {
    this.info = info; this.index = index;
    this.live = { state: 'idle', line: lineFor('no_report'), code: 'no_report', pr: null, lastWorkAt: null };
    this.sim = { state: 'idle', line: lineFor('idle'), code: 'idle', revertAt: 0 };
    this.simulating = false;
    /** @type {HTMLDivElement | null} */ this.tag = null; /** @type {HTMLDivElement | null} */ this.tagPr = null; this.tagLift = 0;
    this.path = []; this.loc = null; this.dest = null; this.exc = null; this.moving = false; this.sitting = false; this.v = 0;
    this.meetingSeat = null; this.waitSince = 0; this.state = undefined;
    this.build(scene);
    this.place(loungeSeats[index]);
    this.applyPose();
  }

  build(scene) {
    const L = this.info.look, fem = L.g === 'f';
    const g = this.group = new THREE.Group();
    const skin = mat(L.skin), outfit = mat(L.outfit), hair = mat(L.hair);
    const pantsC = L.pants || '#2c313c', shoe = mat('#1d2027');
    const part = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.userData.botId = this.info.id; return o; };
    const add = (o) => { g.add(o); return o; };
    const tw = fem ? 0.54 : 0.72, td = fem ? 0.32 : 0.4, aw = fem ? 0.17 : 0.24;

    // torso (+ outfit extras)
    add(part(tw, 0.85, td, outfit, 0, 1.33, 0));
    const skirtC = L.skirt || L.outfit;
    if (fem && (L.os === 'dress' || L.os === 'blouse-skirt')) {
      const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 0.58, 18), mat(skirtC)); sk.position.set(0, 0.8, 0); sk.castShadow = true; sk.userData.botId = this.info.id; add(sk);
      if (L.os === 'blouse-skirt') add(part(tw + 0.02, 0.12, td + 0.02, mat(skirtC), 0, 1.0, 0));   // waistband
    }
    if (L.os === 'coat') add(part(0.8, 0.95, 0.46, mat('#f2f2ee'), 0, 0.98, 0));
    if (L.os === 'hoodie') { add(part(0.5, 0.2, 0.2, outfit, 0, 1.82, -0.2)); add(part(0.3, 0.28, 0.04, mat('#3a3f50'), 0, 1.15, 0.21)); }
    if (L.os === 'shirt' && !fem) add(part(0.22, 0.1, 0.05, mat('#f4f4f0'), 0, 1.74, 0.2));   // collar

    // head
    const eggHead = (L.acc || []).includes('egg');
    if (eggHead) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.33, 20, 16), skin); h.scale.set(1, 1.28, 1); h.position.set(0, 2.08, 0); h.castShadow = true; h.userData.botId = this.info.id; add(h); }
    else add(part(0.55, 0.55, 0.55, skin, 0, 2.03, 0));
    const eyeM = new THREE.MeshBasicMaterial({ color: (L.acc || []).includes('robot') ? '#35c6ff' : '#222' });
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.02), eyeM); e.position.set(s * 0.14, 2.07, 0.28); add(e); }
    if (fem) { const lip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.02), new THREE.MeshBasicMaterial({ color: '#c4475a' })); lip.position.set(0, 1.92, 0.28); add(lip); for (const s of [-1, 1]) { const lash = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.02), new THREE.MeshBasicMaterial({ color: '#111' })); lash.position.set(s * 0.14, 2.14, 0.28); add(lash); } }

    // hair
    const hs = L.hs;
    if (hs !== 'bald') {
      const cap = (h) => add(part(0.6, h, 0.6, hair, 0, 2.3 + h / 2 - 0.02, 0));
      if (hs === 'buzz') cap(0.08); else if (hs === 'curly') { cap(0.2); add(part(0.74, 0.34, 0.74, hair, 0, 2.38, 0)); } else cap(0.16);
      if (hs === 'short') add(part(0.6, 0.3, 0.1, hair, 0, 2.15, -0.3));
      if (hs === 'bob') { add(part(0.12, 0.5, 0.56, hair, -0.32, 2.0, 0)); add(part(0.12, 0.5, 0.56, hair, 0.32, 2.0, 0)); add(part(0.64, 0.55, 0.12, hair, 0, 2.0, -0.3)); add(part(0.6, 0.12, 0.08, hair, 0, 2.3, 0.3)); }
      if (hs === 'long') { add(part(0.12, 0.85, 0.5, hair, -0.32, 1.85, -0.04)); add(part(0.12, 0.85, 0.5, hair, 0.32, 1.85, -0.04)); add(part(0.66, 1.0, 0.12, hair, 0, 1.8, -0.3)); add(part(0.6, 0.12, 0.08, hair, 0, 2.3, 0.3)); }
      if (hs === 'ponytail') { add(part(0.6, 0.35, 0.1, hair, 0, 2.12, -0.3)); add(part(0.1, 0.4, 0.5, hair, -0.32, 2.05, 0)); add(part(0.1, 0.4, 0.5, hair, 0.32, 2.05, 0)); add(part(0.16, 0.12, 0.16, mat('#e8e0d0'), 0.3, 2.0, -0.3)); const tail = add(part(0.2, 0.85, 0.18, hair, 0.36, 1.55, -0.28)); tail.rotation.z = -0.12; }
      if (hs === 'bun') { add(part(0.6, 0.3, 0.1, hair, 0, 2.12, -0.3)); const b = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), hair); b.position.set(0, 2.55, -0.18); b.castShadow = true; add(b); }
      if (hs === 'curly') { add(part(0.14, 0.45, 0.6, hair, -0.36, 2.05, 0)); add(part(0.14, 0.45, 0.6, hair, 0.36, 2.05, 0)); }
    }
    if (L.beard) add(part(0.46, 0.2, 0.1, hair, 0, 1.86, 0.27));

    // limbs
    const limb = (w, h, d, m, x, y, z, tip) => { const p = new THREE.Group(); p.position.set(x, y, z); p.add(part(w, h, d, m, 0, -h / 2, 0)); if (tip) { tip(p, h); } g.add(p); return p; };
    const legM = fem ? skin : mat(pantsC), lw = fem ? 0.2 : 0.3;
    const shoes = (p, h) => p.add(part(lw + 0.02, 0.1, lw + 0.14, shoe, 0, -h + 0.05, 0.05));
    this.legL = limb(lw, 0.9, lw, legM, fem ? -0.14 : -0.18, 0.9, 0, shoes); this.legR = limb(lw, 0.9, lw, legM, fem ? 0.14 : 0.18, 0.9, 0, shoes);
    const sleeveM = (fem && L.os === 'dress') ? skin : outfit;
    const hands = (p, h) => p.add(part(aw - 0.01, 0.16, aw + 0.01, skin, 0, -h + 0.08, 0));
    this.armL = limb(aw, 0.75, aw + 0.03, sleeveM, -(tw / 2 + aw / 2 + 0.02), 1.7, 0, hands); this.armR = limb(aw, 0.75, aw + 0.03, sleeveM, tw / 2 + aw / 2 + 0.02, 1.7, 0, hands);

    // accessories
    const A = L.acc || [];
    if (A.includes('headset')) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.035, 8, 20, Math.PI), mat('#222')); t.position.set(0, 2.1, 0); add(t); add(part(0.1, 0.18, 0.1, mat('#222'), 0.32, 2.03, 0.04)); add(part(0.05, 0.05, 0.2, mat('#222'), 0.3, 1.93, 0.18)); }
    if (A.includes('tie')) add(part(0.12, 0.5, 0.04, mat('#7b2d2d'), 0, 1.4, td / 2 + 0.01));
    if (A.includes('glasses')) { add(part(0.2, 0.14, 0.03, mat('#111'), -0.14, 2.07, 0.29)); add(part(0.2, 0.14, 0.03, mat('#111'), 0.14, 2.07, 0.29)); add(part(0.08, 0.03, 0.03, mat('#111'), 0, 2.1, 0.29)); }
    if (A.includes('pearls')) for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; const p = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mat('#f6f2ea')); p.position.set(Math.sin(a) * 0.2, 1.74 - Math.cos(a * 1.2) * 0.04 - 0.02, td / 2 + 0.02); add(p); }
    if (A.includes('lanyard')) { add(part(0.06, 0.55, 0.03, mat('#c9453b'), 0, 1.45, td / 2 + 0.01)); add(part(0.16, 0.2, 0.03, mat('#f2f2ee'), 0, 1.15, td / 2 + 0.02)); }
    if (A.includes('beret')) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.1, 18), mat('#2d2d5a')); b.position.set(0.05, 2.42, 0); b.castShadow = true; add(b); }
    if (A.includes('sailor')) { add(part(0.62, 0.12, 0.62, mat('#f2f2ee'), 0, 2.37, 0)); add(part(0.4, 0.06, 0.3, mat('#f2f2ee'), 0, 2.33, 0.36)); }
    if (A.includes('goofy')) { add(part(0.64, 0.2, 0.64, mat('#2f5d3a'), 0, 2.42, 0)); add(part(0.5, 0.04, 0.34, mat('#2f5d3a'), 0, 2.33, 0.4)); add(part(0.12, 0.42, 0.14, mat('#1a1a1f'), -0.34, 1.98, 0)); add(part(0.12, 0.42, 0.14, mat('#1a1a1f'), 0.34, 1.98, 0)); }
    if (A.includes('mickey')) for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 16), mat('#111')); e.rotation.x = Math.PI / 2; e.position.set(s * 0.3, 2.5, 0); e.castShadow = true; add(e); }
    if (A.includes('robot')) { add(part(0.04, 0.3, 0.04, mat('#555'), 0, 2.45, 0)); const bl = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: '#35c6ff' })); bl.position.set(0, 2.63, 0); add(bl); add(part(0.62, 0.12, 0.62, mat('#7d8791'), 0, 2.32, 0)); }

    // envelope carried during hand-offs
    this.envelope = new THREE.Group(); this.envelope.add(part(0.5, 0.05, 0.34, mat('#f2f2ee'), 0, 0, 0)); this.envelope.add(part(0.22, 0.06, 0.12, mat('#c9453b'), 0, 0.01, 0));
    this.envelope.position.set(0, 1.35, 0.6); this.envelope.visible = false; g.add(this.envelope);
    // status marker (amber "!" = waiting on you, red "x" = error)
    TEX.waiting ??= markerTexture('!', '#e8aa3c'); TEX.error ??= markerTexture('x', '#d9453a');
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.waiting, depthTest: false })); this.marker.scale.set(0.75, 0.75, 1); this.marker.position.set(0, 3.15, 0); this.marker.visible = false; this.marker.renderOrder = 10; g.add(this.marker);
    scene.add(g);
  }

  get status() { return this.simulating ? this.sim : this.live; }
  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  place(P) { this.group.position.set(P.x, 0, P.z); this.group.rotation.y = P.face; this.loc = P; this.dest = P; this.path = []; this.sitting = !!P.sit; this.arrivedFace = undefined; }
  snap() {
    this.exc = null; this.envelope.visible = false; this.meetingSeat = null; this.state = this.status.state; this.waitSince = performance.now();
    const want = this.desiredLocation(); this.group.visible = want !== null; this.place(want ?? desks[this.info.id].seat);
  }

  get spot() { return placeFor(this.info, this.status, Date.now()); }

  /** @returns {any} null = not in the office (an idle cloud slot) */
  desiredLocation() {
    if (this.exc) return this.exc.loc;
    switch (this.spot) {
      case 'desk': return desks[this.info.id].seat;
      case 'door': return doorQueue[Bot.queueRank(this)] ?? desks[this.info.id].seat;
      case 'meeting': return (this.meetingSeat ??= Bot.claim(meetingSeats, 'meetingSeat')) ?? desks[this.info.id].seat;
      case 'hidden': return null;
      default: return loungeSeats[this.index];
    }
  }
  /** @param {any[]} seats @param {'meetingSeat'} key */
  static claim(seats, key) { const used = new Set(Bot.all.map((b) => b[key]).filter(Boolean)); return seats.find((s) => !used.has(s)) ?? null; }
  /** Place in the knock queue: first come, first at the door. */
  static queueRank(bot) { return Bot.all.filter((b) => b.spot === 'door').sort((a, b) => a.waitSince - b.waitSince || a.index - b.index).indexOf(bot); }
  static walkers() { return Bot.all.filter((b) => b.path.length > 0).length; }

  // A short trip away from the desk: coffee, handoff, research screens, a lounge break ...
  startExcursion(kind, loc, seconds, envelope) { this.exc = { kind, loc, t: seconds, arrived: false }; this.envelope.visible = false; this.excEnvelope = !!envelope; }
  get busy() { return !!this.exc || this.path.length > 0; }

  goTo(P) {
    let from = { x: this.x, z: this.z, aisle: this.loc?.aisle ?? AISLE_S, area: this.loc?.area ?? 'lounge', gapZ: this.loc?.gapZ, via: this.loc?.via };
    if (this.path.length) from = { x: this.x, z: this.z, area: 'free', gapZ: undefined, via: undefined, aisle: Math.abs(this.z - AISLE_N) < Math.abs(this.z - AISLE_S) ? AISLE_N : AISLE_S };
    this.path = route(from, P).map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.dest = P; this.sitting = false; this.arrivedFace = undefined;
  }

  update(dt) {
    const st = this.status;
    if (this.exc && this.exc.arrived) { this.exc.t -= dt; if (this.exc.t <= 0) { this.exc = null; this.envelope.visible = false; } }
    if (this.state !== st.state) { this.state = st.state; this.waitSince = performance.now(); if (st.state !== 'meeting') this.meetingSeat = null; }
    const want = this.desiredLocation();
    if (want === null) { if (this.group.visible) { this.group.visible = false; this.place(desks[this.info.id].seat); } return; }
    if (!this.group.visible) { this.group.visible = true; this.place(desks[this.info.id].seat); }
    if (this.dest !== want && (this.path.length || Bot.walkers() < MAX_WALKERS)) { if (this.path.length === 0 || this.dest !== want) this.goTo(want); }
    if (this.exc && this.excEnvelope) this.envelope.visible = this.exc.arrived || this.path.length > 0;

    // walk along the path, accelerating and easing in smoothly
    this.moving = false;
    if (this.path.length) {
      const t = this.path[0]; const dx = t.x - this.x, dz = t.z - this.z; const dist = Math.hypot(dx, dz);
      const last = this.path[this.path.length - 1]; const toEnd = Math.hypot(last.x - this.x, last.z - this.z);
      const target = SPEED * Math.min(1, 0.3 + toEnd / 1.6);
      this.v += (target - this.v) * Math.min(1, dt * 5);
      const step = this.v * dt;
      if (dist <= step) { this.group.position.x = t.x; this.group.position.z = t.z; this.path.shift(); }
      else {
        this.group.position.x += dx / dist * step; this.group.position.z += dz / dist * step; this.moving = true;
        const want2 = Math.atan2(dx, dz); let d = want2 - this.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.group.rotation.y += d * Math.min(1, dt * 7);
      }
      if (!this.path.length) { this.loc = this.dest; this.sitting = !!this.dest.sit; this.v = 0; this.arrivedFace = this.dest.face; if (this.exc && this.exc.loc === this.dest) this.exc.arrived = true; }
    } else if (this.arrivedFace !== undefined) {
      let d = this.arrivedFace - this.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.group.rotation.y += d * Math.min(1, dt * 6); if (Math.abs(d) < 0.01) this.arrivedFace = undefined;
    }
    this.applyPose();
    const s = st.state;
    this.marker.visible = (s === 'waiting' || s === 'error') && !this.moving && !this.exc;
    if (this.marker.visible) this.marker.material.map = s === 'waiting' ? TEX.waiting : TEX.error;
  }

  get atDesk() { const a = this.loc?.area; return this.sitting && !this.moving && (a === 'row1' || a === 'row2' || a === 'lead'); }
  get typing() { return this.atDesk && (this.status.state === 'working' || lingering(this.status, Date.now())); }
  get knocking() { return !!this.loc?.knock && this.loc === this.dest && !this.moving && !this.exc && this.status.state === 'waiting' && !REDUCED_MOTION.matches; }

  applyPose() {
    const t = performance.now() / 1000;
    const sw = this.moving ? Math.sin(t * 8 * Math.min(1, this.v / SPEED + 0.2)) * 0.65 : 0;
    const seated = this.sitting && !this.moving;
    this.legL.rotation.x = seated ? -Math.PI / 2 : sw; this.legR.rotation.x = seated ? -Math.PI / 2 : -sw;
    if (this.typing) { this.armL.rotation.x = -1.15 + Math.sin(t * 13 + this.index) * 0.09; this.armR.rotation.x = -1.15 + Math.sin(t * 13 + 2 + this.index) * 0.09; }
    else if (this.knocking) { const p = t % 1.6; this.armL.rotation.x = 0; this.armR.rotation.x = -2.0 + (p < 0.75 ? Math.abs(Math.sin(p * 4 * Math.PI)) * 0.35 : 0); }
    else if (seated) { this.armL.rotation.x = -0.5; this.armR.rotation.x = -0.5; }
    else { this.armL.rotation.x = -sw; this.armR.rotation.x = sw; }
    if (this.envelope.visible) { this.armL.rotation.x = -1.0; this.armR.rotation.x = -1.0; }
    this.group.position.y = seated ? -(this.dest?.drop ?? 0.1) : 0;
  }
}
Bot.all = [];
