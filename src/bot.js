import * as THREE from 'three';
import { desks, loungeSeats, meetingSeats, meetingStands, awaySpots, doorQueue, route, placeFor, lingering, AISLE_N, AISLE_S, CORRIDOR_X, SOFAS, STAFF_ZONE } from './layout.js';
import { lineFor } from '../shared/status.js';
import { canRoam } from './ambient.js';

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0, ...o });
const SPEED = 3.0;
const MAX_WALKERS = 3;      // never more than this many people walking at once

function spriteTexture(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const markerTexture = (txt, bg) => spriteTexture((x) => {
  x.fillStyle = bg; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '700 84px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 64, 70);
});
// a speech bubble with three dots: chatting is shown, never said
const bubbleTexture = () => spriteTexture((x) => {
  x.fillStyle = '#fffaf2'; x.beginPath(); x.arc(43, 57, 35, Math.PI / 2, Math.PI * 1.5); x.arc(85, 57, 35, -Math.PI / 2, Math.PI / 2); x.fill();   // a pill; canvas roundRect is missing in older browsers x.beginPath(); x.moveTo(40, 88); x.lineTo(34, 112); x.lineTo(60, 90); x.fill();
  x.fillStyle = '#6b5a4a'; for (const cx of [38, 64, 90]) { x.beginPath(); x.arc(cx, 57, 9, 0, 7); x.fill(); }
});
// Textures need a DOM canvas, so they are made the first time a sprite shows.
const TEX = {};
const tex = (k) => (TEX[k] ??= k === 'bubble' ? bubbleTexture() : k === 'waiting' ? markerTexture('!', '#e8aa3c') : markerTexture('x', '#d9453a'));
const PHASE = (i) => i * 2.399;
const LOUNGE_GAPS = [...new Set(SOFAS.map((s) => s.z - 1.5)), Math.max(...SOFAS.map((s) => s.z)) + 1.5];   // walkways between sofa rows   // golden-angle spread keeps idle motion out of sync

export class Bot {
  constructor(info, scene, index) {
    this.info = info; this.index = index;
    this.live = { state: 'idle', line: lineFor('no_report'), code: 'no_report', pr: null, lastWorkAt: null };
    this.sim = { state: 'idle', line: lineFor('idle'), code: 'idle', revertAt: 0 };
    this.simulating = false;
    /** @type {HTMLDivElement | null} */ this.tag = null; /** @type {HTMLDivElement | null} */ this.tagPr = null; /** @type {HTMLSpanElement | null} */ this.tagDot = null; this.tagLift = 0; this.tagLine = 0; this.stillFor = 0;
    this.path = []; this.loc = null; this.dest = null; this.exc = null; this.moving = false; this.sitting = false; this.v = 0;
    this.meetingSeat = null; this.awaySpot = null; this.waitSince = 0; this.state = undefined;
    this.build(scene);
    this.place(loungeSeats[index] ?? this.seats.seat);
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
    if (L.os === 'hoodie') { add(part(0.5, 0.2, 0.2, outfit, 0, 1.82, -0.2)).userData.body = true; add(part(0.3, 0.28, 0.04, mat('#3a3f50'), 0, 1.15, 0.21)); }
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
      if (hs === 'ponytail') { add(part(0.6, 0.35, 0.1, hair, 0, 2.12, -0.3)); add(part(0.1, 0.4, 0.5, hair, -0.32, 2.05, 0)); add(part(0.1, 0.4, 0.5, hair, 0.32, 2.05, 0)); add(part(0.16, 0.12, 0.16, mat('#e8e0d0'), 0.3, 2.0, -0.3)); const tail = add(part(0.2, 0.85, 0.18, hair, 0.36, 1.55, -0.28)); tail.rotation.z = -0.12; tail.userData.head = true; }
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

    // everything above the neck turns together for glances
    this.head = new THREE.Group(); this.head.position.set(0, 1.78, 0); g.add(this.head);
    for (const o of [...g.children]) if (o !== this.head && o instanceof THREE.Mesh && ((o.position.y > 1.78 && !o.userData.body) || o.userData.head)) this.head.attach(o);
    this.mug = part(0.15, 0.18, 0.15, mat('#f2efe9'), 0, -0.74, 0.12); this.mug.visible = false; this.armR.add(this.mug); this.mugCarry = false; this.stride = 0; this.roaming = false;
    // envelope carried during hand-offs
    this.envelope = new THREE.Group(); this.envelope.add(part(0.5, 0.05, 0.34, mat('#f2f2ee'), 0, 0, 0)); this.envelope.add(part(0.22, 0.06, 0.12, mat('#c9453b'), 0, 0.01, 0));
    this.envelope.position.set(0, 1.35, 0.6); this.envelope.visible = false; g.add(this.envelope);
    // status marker (amber "!" = waiting on you, red "x" = error)
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false })); this.marker.scale.set(0.75, 0.75, 1); this.marker.position.set(0, 3.15, 0); this.marker.visible = false; this.marker.renderOrder = 10; g.add(this.marker);
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false })); this.bubble.position.set(0.45, 3.0, 0); this.bubble.visible = false; this.bubble.renderOrder = 10; g.add(this.bubble);
    scene.add(g);
  }

  get status() { return this.simulating ? this.sim : this.live; }
  /** Desk seat and stand spot: a staff member's come with their info, a bot's from its team.js desk. */
  get seats() { return this.info.seats ?? desks[this.info.id]; }
  get x() { return this.group.position.x; }
  get z() { return this.group.position.z; }

  place(P) { this.group.position.set(P.x, 0, P.z); this.group.rotation.y = P.face; this.loc = P; this.dest = P; this.path = []; this.sitting = !!P.sit; this.arrivedFace = undefined; }
  snap() {
    this.exc = null; this.roaming = false; this.mugCarry = false; this.mug.visible = false; this.envelope.visible = false; this.meetingSeat = null; this.awaySpot = null; this.state = this.status.state; this.waitSince = 0;
    const want = this.desiredLocation(); this.group.visible = want !== null; this.place(want ?? this.seats.seat);
  }

  get spot() { return placeFor(this.info, this.status, Date.now()); }

  /** @returns {any} null = not in the office (an idle cloud slot, or an Away person once every away spot is taken) */
  desiredLocation() {
    if (this.exc) return this.exc.loc;
    switch (this.spot) {
      case 'desk': return this.seats.seat;
      case 'door': return doorQueue[Bot.queueRank(this)] ?? this.seats.seat;
      case 'meeting': return (this.meetingSeat ??= Bot.claim(meetingSeats, 'meetingSeat', this) ?? Bot.claim(meetingStands, 'meetingSeat', this)) ?? this.seats.seat;
      case 'away': return (this.awaySpot ??= Bot.claim(awaySpots, 'awaySpot', this))
        ?? (this.group.visible && Bot.all.filter((b) => Bot.holding(b, 'awaySpot')).length < awaySpots.length ? this.dest ?? this.seats.seat : null);   // wait where you are while someone leaves a spot
      case 'hidden': return null;
      default: return loungeSeats[this.index];
    }
  }
  /** The spot a bot holds, while its status still wants one. @param {any} b @param {'meetingSeat' | 'awaySpot'} key */
  static holding(b, key) { return b.spot === (key === 'meetingSeat' ? 'meeting' : 'away') ? b[key] : null; }
  /**
   * The first spot nobody holds and nobody else still stands on: a holder whose status just changed keeps its spot until it arrives where it is going.
   * @param {any[]} seats @param {'meetingSeat' | 'awaySpot'} key @param {Bot} bot
   */
  static claim(seats, key, bot) {
    const used = new Set(Bot.all.flatMap((b) => (b === bot ? [] : [Bot.holding(b, key), b.loc])));
    return seats.find((s) => !used.has(s)) ?? null;
  }
  /** Place in the knock queue: first come, first at the door. */
  static queueRank(bot) { return Bot.all.filter((b) => b.spot === 'door').sort((a, b) => a.waitSince - b.waitSince || a.index - b.index).indexOf(bot); }
  /** Bots walking for a real reason; ambient trips never hold one of these back. */
  static walkers() { return Bot.all.filter((b) => b.path.length > 0 && !b.roaming).length; }

  // A short trip away from the desk: coffee, handoff, research screens, a lounge break ...
  startExcursion(kind, loc, seconds, envelope, extra) { this.exc = { kind, loc, t: seconds, arrived: loc === this.dest && !this.path.length, ...extra }; this.envelope.visible = false; this.excEnvelope = !!envelope; this.roaming = !!extra?.ambient; }
  get busy() { return !!this.exc || this.path.length > 0; }

  goTo(P) {
    let from = { x: this.x, z: this.z, aisle: this.loc?.aisle ?? AISLE_S, area: this.loc?.area ?? 'lounge', gapZ: this.loc?.gapZ, via: this.loc?.via };
    if (this.path.length) from = { x: this.x, z: this.z, area: 'free', gapZ: undefined, via: undefined, aisle: Math.abs(this.z - AISLE_N) < Math.abs(this.z - AISLE_S) ? AISLE_N : AISLE_S };
    if (this.path.length && this.x > CORRIDOR_X + 1 && this.z > LOUNGE_GAPS[0] - 1) from = { ...from, area: 'lounge', gapZ: LOUNGE_GAPS.reduce((a, g) => (Math.abs(g - this.z) < Math.abs(a - this.z) ? g : a)) };   // leave the lounge between sofa rows
    if (this.path.length && Math.abs(this.x - STAFF_ZONE.x) < STAFF_ZONE.w / 2 && Math.abs(this.z - STAFF_ZONE.z) < STAFF_ZONE.d / 2) from = { ...from, via: [this.dest, this.loc].find((p) => p?.area === 'staff')?.via };   // leave the staff desks down the walkway, not across them
    this.path = route(from, P).map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.dest = P; this.sitting = false; this.arrivedFace = undefined;
  }

  update(dt) {
    const st = this.status;
    if (this.exc?.ambient && !canRoam(this)) {   // a real status always beats an ambient activity: head straight there
      this.exc = null; this.roaming = false; const want = this.desiredLocation(); if (want && want !== this.dest) this.goTo(want);
    }
    if (this.roaming && !this.exc && !canRoam(this)) { this.roaming = false; this.mugCarry = false; }   // called away on the walk back
    const friend = this.exc?.partner; if (friend && (friend.busy || !canRoam(friend))) this.exc = null;   // the friend left, so the chat is over
    if (this.exc && this.exc.arrived) { this.exc.t -= dt; if (this.exc.t <= 0) { this.mugCarry = this.exc.kind === 'coffee'; this.exc = null; this.envelope.visible = false; } }
    if (this.state !== st.state) { this.state = st.state; this.waitSince = performance.now(); if (st.state !== 'meeting') this.meetingSeat = null; if (st.state !== 'away') this.awaySpot = null; }
    const want = this.desiredLocation();
    if (want === null) { if (this.group.visible) { this.group.visible = false; this.place(this.seats.seat); } return; }
    if (!this.group.visible) { this.group.visible = true; this.place(this.seats.seat); }
    if (this.dest !== want && (this.path.length || this.roaming || Bot.walkers() < MAX_WALKERS)) { if (this.path.length === 0 || this.dest !== want) this.goTo(want); }
    if (this.roaming && !this.exc && !this.path.length && this.dest === want) this.roaming = false;   // an activity done in place, like a stretch
    if (this.exc && this.excEnvelope) this.envelope.visible = this.exc.arrived || this.path.length > 0;

    // walk along the path, accelerating and easing in smoothly
    this.moving = false;
    if (Bot.still && this.path.length > 1) this.path = [this.path[this.path.length - 1]];   // reduced motion: arrive at once
    if (this.path.length) {
      const t = this.path[0]; const dx = t.x - this.x, dz = t.z - this.z; const dist = Math.hypot(dx, dz);
      const last = this.path[this.path.length - 1]; const toEnd = Math.hypot(last.x - this.x, last.z - this.z);
      const target = SPEED * Math.min(1, 0.3 + toEnd / 1.6);
      this.v += (target - this.v) * Math.min(1, dt * 5);
      const step = Bot.still ? Infinity : this.v * dt;
      if (dist <= step) { this.group.position.x = t.x; this.group.position.z = t.z; this.path.shift(); }
      else {
        this.group.position.x += dx / dist * step; this.group.position.z += dz / dist * step; this.moving = true;
        const want2 = Math.atan2(dx, dz); let d = want2 - this.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.group.rotation.y += d * Math.min(1, dt * 7);
      }
      if (!this.path.length) {
        this.loc = this.dest; this.sitting = !!this.dest.sit; this.v = 0; this.arrivedFace = this.dest.face; this.mugCarry = false;
        if (this.exc && this.exc.loc === this.dest) this.exc.arrived = true;
        if (!this.exc?.ambient) this.roaming = false;
        if (Bot.still) { this.group.rotation.y = this.dest.face; this.arrivedFace = undefined; }
      }
    } else if (this.arrivedFace !== undefined && Bot.still) { this.group.rotation.y = this.arrivedFace; this.arrivedFace = undefined; }
    else if (this.arrivedFace !== undefined) {
      let d = this.arrivedFace - this.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.group.rotation.y += d * Math.min(1, dt * 6); if (Math.abs(d) < 0.01) this.arrivedFace = undefined;
    }
    this.mug.visible = (this.exc?.kind === 'coffee' && this.exc.arrived) || (this.mugCarry && this.moving);
    this.applyPose(dt);
    const s = st.state;
    this.marker.visible = (s === 'waiting' || s === 'error') && !this.moving && !this.exc;
    if (this.marker.visible) setMap(this.marker, tex(s));
    this.bubble.visible = !this.moving && canRoam(this) && Bot.all.some((o) => o.exc?.kind === 'chat' && o.exc.arrived && (o === this || o.exc.partner === this));
    if (this.bubble.visible) setMap(this.bubble, tex('bubble'));
  }

  get atDesk() { const a = this.loc?.area; return this.sitting && !this.moving && (a === 'row1' || a === 'row2' || a === 'lead' || a === 'staff'); }
  get typing() { return this.atDesk && (this.status.state === 'working' || lingering(this.status, Date.now())); }
  get knocking() { return !!this.loc?.knock && this.loc === this.dest && !this.moving && !this.exc && this.status.state === 'waiting' && !Bot.still; }

  applyPose(dt = 0) {
    const t = Bot.still ? 0 : performance.now() / 1000, ph = PHASE(this.index);
    if (this.moving) this.stride += dt * 8 * Math.min(1, this.v / SPEED + 0.2);
    const sw = this.moving ? Math.sin(this.stride) * 0.65 : 0;
    const seated = this.sitting && !this.moving, act = this.exc?.arrived ? this.exc.kind : null;
    this.legL.rotation.x = seated ? -Math.PI / 2 : sw; this.legR.rotation.x = seated ? -Math.PI / 2 : -sw;
    if (this.typing) { this.armL.rotation.x = -1.15 + Math.sin(t * 13 + this.index) * 0.09; this.armR.rotation.x = -1.15 + Math.sin(t * 13 + 2 + this.index) * 0.09; }
    else if (this.knocking) { const p = t % 1.6; this.armL.rotation.x = 0; this.armR.rotation.x = -2.0 + (p < 0.75 ? Math.abs(Math.sin(p * 4 * Math.PI)) * 0.35 : 0); }
    else if (seated) { this.armL.rotation.x = -0.5; this.armR.rotation.x = -0.5; }
    else { this.armL.rotation.x = -sw; this.armR.rotation.x = sw; }
    if (act === 'stretch') { const r = -2.9 + Math.sin(t * 2 + ph) * 0.12; this.armL.rotation.x = r; this.armR.rotation.x = r; }
    if (this.envelope.visible) { this.armL.rotation.x = -1.0; this.armR.rotation.x = -1.0; }
    if (this.mug.visible) this.armR.rotation.x = -1.1;
    // a step bob while walking, slow breathing otherwise
    const bob = this.moving ? Math.abs(Math.sin(this.stride)) * 0.07 : Math.sin(t * 1.6 + ph) * 0.012;
    this.group.position.y = (seated ? -(this.dest?.drop ?? 0.1) : 0) + bob;
    // two slow sines rarely peak together, so each bot glances around now and then on its own clock
    const g = Math.sin(t * 0.37 + ph) * Math.sin(t * 0.23 + ph * 1.3);
    this.head.rotation.y = this.moving ? 0 : act === 'window' ? Math.sin(t * 0.5 + ph) * 0.45 : Math.sign(g) * Math.max(0, Math.abs(g) - 0.55);
    if (this.bubble.visible) { const k = 0.85 + Math.sin(t * 3 + ph) * 0.05; this.bubble.scale.set(k, k, 1); }
  }
}
Bot.all = [];
Bot.still = false;   // prefers-reduced-motion: no walking, bobbing or glancing
/** Board counts come from the reported status only; ambient activities never change them. */
Bot.counts = (bots) => { const c = { working: 0, waiting: 0, error: 0, idle: 0, meeting: 0 }; for (const b of bots) if (b.group.visible) c[b.status.state]++; return c; };
function setMap(sprite, map) { if (sprite.material.map !== map) { sprite.material.map = map; sprite.material.needsUpdate = true; } }
