import * as THREE from 'three';
import { DEPARTMENTS } from './team.js';
import { desks, loungeSeats, benchSeats, route, AISLE_N, AISLE_S } from './layout.js';

const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0 });
const SPEED = 3.4;

function markerTexture(txt, bg) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = bg; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '700 84px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = { waiting: null, error: null };

export class Bot {
  constructor(info, scene, index) {
    this.info = info; this.index = index;
    this.live = { state: 'idle', line: 'No report yet', updatedAt: null };
    this.sim = { state: 'idle', line: 'Resting', updatedAt: null };
    this.simulating = false;
    this.path = []; this.loc = null; this.dest = null; this.handoff = null; this.moving = false; this.sitting = false;
    this.benchSeat = null;

    const g = this.group = new THREE.Group();
    const body = mat(info.color), skin = mat('#e6c9a8'), dark = mat('#2c313c');
    const part = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.userData.botId = info.id; return o; };
    this.torso = part(0.7, 0.85, 0.4, body, 0, 1.33, 0); g.add(this.torso);
    this.head = part(0.55, 0.55, 0.55, skin, 0, 2.03, 0); g.add(this.head);
    const eyes = new THREE.MeshBasicMaterial({ color: '#222' });
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.02), eyes); e.position.set(s * 0.14, 2.07, 0.28); g.add(e); }
    const limb = (w, h, d, m, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); const o = part(w, h, d, m, 0, -h / 2, 0); p.add(o); g.add(p); return p; };
    this.legL = limb(0.3, 0.9, 0.3, dark, -0.18, 0.9, 0); this.legR = limb(0.3, 0.9, 0.3, dark, 0.18, 0.9, 0);
    this.armL = limb(0.22, 0.75, 0.25, body, -0.47, 1.7, 0); this.armR = limb(0.22, 0.75, 0.25, body, 0.47, 1.7, 0);
    // accessory that fits the department
    const acc = DEPARTMENTS[info.dept].accessory;
    if (acc === 'headset') { const t = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.04, 8, 20, Math.PI), mat('#222')); t.position.set(0, 2.1, 0); g.add(t); g.add(part(0.1, 0.18, 0.1, mat('#222'), 0.31, 2.03, 0.05)); }
    if (acc === 'tie') g.add(part(0.12, 0.5, 0.04, mat('#7b2d2d'), 0, 1.4, 0.21));
    if (acc === 'glasses') { g.add(part(0.2, 0.14, 0.03, mat('#111'), -0.14, 2.07, 0.29)); g.add(part(0.2, 0.14, 0.03, mat('#111'), 0.14, 2.07, 0.29)); }
    if (acc === 'cap') { g.add(part(0.6, 0.14, 0.6, mat('#2d5aa0'), 0, 2.36, 0)); g.add(part(0.5, 0.04, 0.3, mat('#2d5aa0'), 0, 2.31, 0.38)); }
    if (acc === 'bowtie') { g.add(part(0.34, 0.12, 0.05, mat('#d1b04a'), 0, 1.7, 0.21)); g.add(part(0.5, 0.1, 0.5, mat('#d1b04a'), 0, 2.37, 0)); }
    // envelope carried during hand-offs
    this.envelope = new THREE.Group(); this.envelope.add(part(0.5, 0.05, 0.34, mat('#f2f2ee'), 0, 0, 0)); this.envelope.add(part(0.22, 0.06, 0.12, mat('#c9453b'), 0, 0.01, 0));
    this.envelope.position.set(0, 1.35, 0.6); this.envelope.visible = false; g.add(this.envelope);
    // status marker (amber "!" = waiting on you, red "x" = error)
    TEX.waiting ??= markerTexture('!', '#e8aa3c'); TEX.error ??= markerTexture('x', '#d9453a');
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.waiting, depthTest: false })); this.marker.scale.set(0.7, 0.7, 1); this.marker.position.set(0, 3.0, 0); this.marker.visible = false; this.marker.renderOrder = 10; g.add(this.marker);
    scene.add(g);
    this.place(loungeSeats[index]); this.applyPose(true);
  }
  get status() { return this.simulating ? this.sim : this.live; }
  get x() { return this.group.position.x; } get z() { return this.group.position.z; }

  place(P) { this.group.position.set(P.x, 0, P.z); this.group.rotation.y = P.face; this.loc = P; this.dest = P; this.sitting = P.sit; }

  desiredLocation() {
    const s = this.status.state, d = desks[this.info.id];
    if (s === 'working' || s === 'error') return d.seat;
    if (s === 'waiting') {
      if (!this.benchSeat) this.benchSeat = Bot.claimBench(this);
      return this.benchSeat;
    }
    return loungeSeats[this.index];
  }
  static claimBench(bot) { const used = new Set(Bot.all.map((b) => b.benchSeat).filter(Boolean)); return benchSeats.find((s) => !used.has(s)) || benchSeats[0]; }

  goTo(P) {
    let from = { x: this.x, z: this.z, aisle: this.loc?.aisle ?? 3.5, area: this.loc?.area ?? 'lounge' };
    if (this.moving || this.path.length) from = { x: this.x, z: this.z, area: 'free', aisle: Math.abs(this.z - AISLE_N) < Math.abs(this.z - AISLE_S) ? AISLE_N : AISLE_S };
    this.path = route(from, P).map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.dest = P; this.sitting = false;
  }

  update(dt) {
    const st = this.status;
    // reached the end of a hand-off visit?
    if (this.handoff && this.handoff.arrived) {
      this.handoff.timer -= dt;
      if (this.handoff.timer <= 0) { this.handoff = null; this.envelope.visible = false; this.dest = null; }
    }
    if (!this.handoff && st.pendingHandoff) {
      const target = desks[st.pendingHandoff];
      st.pendingHandoff = null;
      if (target) { this.handoff = { arrived: false, timer: 2.2 }; this.envelope.visible = true; this.goTo(target.stand); }
    }
    if (!this.handoff) {
      if (this.state !== st.state) { this.state = st.state; if (st.state !== 'waiting') this.benchSeat = null; }
      const want = this.desiredLocation();
      if (this.dest !== want) this.goTo(want);
    }
    // walk along the path
    this.moving = false;
    if (this.path.length) {
      const t = this.path[0]; const dx = t.x - this.x, dz = t.z - this.z; const dist = Math.hypot(dx, dz);
      const step = SPEED * dt;
      if (dist <= step) { this.group.position.x = t.x; this.group.position.z = t.z; this.path.shift(); }
      else {
        this.group.position.x += dx / dist * step; this.group.position.z += dz / dist * step; this.moving = true;
        const want = Math.atan2(dx, dz); let d = want - this.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.group.rotation.y += d * Math.min(1, dt * 12);
      }
      if (!this.path.length) { this.loc = this.dest; this.sitting = !!this.dest.sit; if (this.handoff) this.handoff.arrived = true; this.arrivedFace = this.dest.face; }
    } else if (this.arrivedFace !== undefined) {
      let d = this.arrivedFace - this.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.group.rotation.y += d * Math.min(1, dt * 10); if (Math.abs(d) < 0.01) this.arrivedFace = undefined;
    }
    this.applyPose(false, dt);
    const m = this.marker; const s = st.state;
    m.visible = (s === 'waiting' || s === 'error') && !this.moving;
    if (m.visible) m.material.map = s === 'waiting' ? TEX.waiting : TEX.error;
  }

  applyPose(snap, dt = 0) {
    const t = performance.now() / 1000;
    const sw = this.moving ? Math.sin(t * 9) * 0.7 : 0;
    const typing = !this.moving && this.sitting && this.status.state === 'working';
    const legTarget = this.sitting && !this.moving ? -Math.PI / 2 : sw;
    this.legL.rotation.x = legTarget; this.legR.rotation.x = this.sitting && !this.moving ? -Math.PI / 2 : -sw;
    this.armL.rotation.x = typing ? -1.1 + Math.sin(t * 14) * 0.08 : -sw;
    this.armR.rotation.x = typing ? -1.1 + Math.sin(t * 14 + 2) * 0.08 : sw;
    if (this.envelope.visible) { this.armL.rotation.x = -1.0; this.armR.rotation.x = -1.0; }
    this.group.position.y = this.sitting && !this.moving ? -0.1 : 0;
  }
}
Bot.all = [];
