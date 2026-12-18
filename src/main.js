import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DEPARTMENTS, TEAM } from './team.js';
import { buildOffice, buildStaffArea } from './office.js';
import { Bot } from './bot.js';
import { keepOut, roamTick } from './ambient.js';
import { desks, breakSlots, researchSlots, loungeSeats, seatStaff, STAFF_ZONE } from './layout.js';
import { FEED_TIMEOUT_MS, STAFF_POLL_MS, pollDelay } from './poll.js';
import { lineFor, stateOf } from '../shared/status.js';
import { loadFeed } from './feed.js';
import { PRESENCE, lookFor, parseStaffStatus, sinceCT, timeCT } from './staff.js';
import { historyDrawer, staffPanel } from './staff-ui.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const WORKER = 'https://virtual-office-status.adrianposoz.workers.dev';
const WORKER_FEED = WORKER + '/status.json';   // live pushes from the bots
const GITHUB_FEED = 'https://raw.githubusercontent.com/adrianjposoz-lang/virtual-office/status/status.json';   // fallback
const feedUrls = params.get('demo') === '1' ? [] : [WORKER_FEED, GITHUB_FEED];
const phone = () => innerWidth < 700;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
Bot.still = reduceMotion.matches; reduceMotion.addEventListener('change', (e) => { Bot.still = e.matches; });

// ---------- renderer / camera
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));   // never below the screen's own resolution
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.5, 300);
const controls = new OrbitControls(camera, renderer.domElement);
controls.maxPolarAngle = Math.PI / 2.2; controls.minDistance = 8; controls.maxDistance = 200; controls.enableDamping = true;
function frameCamera() {
  const aspect = innerWidth / innerHeight, k = Math.tan(THREE.MathUtils.degToRad(19));
  let target, dist;
  if (phone() && aspect < 1) { target = new THREE.Vector3(-5, 0, -7); dist = 9.5 / (k * aspect); }   // closer: desks fill the screen, drag to look around
  else { target = new THREE.Vector3(0, 0, 1.5); dist = Math.max(36.7 / (k * aspect), 52.5); }
  const tilt = (phone() && aspect < 1) ? [0.78, 0.63] : [0.6, 0.8]; camera.position.copy(target).add(new THREE.Vector3(0, tilt[0] * dist, tilt[1] * dist)); controls.target.copy(target); camera.lookAt(target); controls.update();
}
frameCamera();
if (params.get('cam')) { const c = params.get('cam').split(',').map(Number); if (c.length === 6) { camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); controls.update(); } }

const office = buildOffice(scene);
office.setNight(false);

// ---------- bots
const bots = TEAM.map((t, i) => new Bot(t, scene, i)); Bot.all = bots;
const byId = new Map(bots.map((b) => [b.info.id, b]));
const ROSTER = TEAM.map((t) => t.id);

// ---------- time helpers (Central Time)
const fmtCT = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }) + ' CT';
function afterHours() { const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false })) % 24; return h < 7 || h >= 22; }

// ---------- feed log (plain text only, and only wording from the code list)
const feedEl = $('feedlist');
function log(bot, code, tag) {
  const text = lineFor(code); if (!text) return;
  const d = document.createElement('div'); d.className = 'e';
  const t = document.createElement('span'); t.style.opacity = '.55'; t.textContent = new Date().toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }) + ' ';
  const n = document.createElement('b'); n.textContent = bot.info.name;
  d.append(t, n, document.createTextNode((tag ? ' (' + tag + ')' : '') + ': ' + text));
  feedEl.prepend(d); while (feedEl.children.length > 40) feedEl.lastChild.remove();
}
$('feed').querySelector('h4').onclick = () => { feedEl.style.display = feedEl.style.display === 'none' ? 'block' : 'none'; };
if (phone()) feedEl.style.display = 'none';

// ---------- status handling: a status is a code; the shown line is that code's fixed wording
function setStatus(bot, target, code, tag, silent) {
  const line = lineFor(code); if (!line) return;
  const s = stateOf(code), changed = target.state !== s || target.line !== line;
  target.state = s; target.line = line; target.code = code;
  if (changed && !silent) log(bot, code, tag);
}

// ---------- modes: 'demo' (not connected), 'live' (real feed), plus the Simulate Work overlay
let feedMode = 'demo', feedUpdatedAt = null, firstLive = true;
const sim = { on: false };
function applyMode() { for (const b of bots) b.simulating = feedMode === 'demo' || sim.on; }

let feedFails = 0, workerMisses = 0, heartbeatAt = null; const seenReport = {};
async function fetchFeed(base) {
  const url = base + (base.includes('?') ? '&' : '?') + 't=' + Date.now();
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(FEED_TIMEOUT_MS) }); if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
async function pollFeed() {
  const loaded = await loadFeed(feedUrls, ROSTER, Date.now(), fetchFeed);
  workerMisses = loaded.url === WORKER_FEED ? 0 : workerMisses + 1;   // the fallback answering doesn't stop the backoff
  if (!loaded.feed && !loaded.reached) { feedFails++; return; }
  feedFails = 0;
  if (!loaded.feed) {   // the feeds answered but nobody has reported: back to the demo view
    if (feedMode === 'live') { feedMode = 'demo'; firstLive = true; applyMode(); for (const b of bots) b.snap(); updateNote(); }
    return;
  }
  const j = loaded.feed, fromWorker = loaded.url === WORKER_FEED;
  const wasDemo = feedMode === 'demo';
  feedMode = 'live';
  heartbeatAt = j.updatedAt || heartbeatAt || Date.now();
  feedUpdatedAt = j.lastReportAt || j.updatedAt || feedUpdatedAt || Date.now();   // time of the latest report
  const seen = new Set(), handoffs = [];
  for (const e of j.bots) {
    const b = byId.get(e.bot); seen.add(b);
    setStatus(b, b.live, e.code, null, firstLive);
    b.live.pr = e.pr; b.live.lastWorkAt = e.lastWorkAt;
    // hand-offs are only drawn for the push feed, and only for new reports
    const at = e.updatedAt || 0, to = fromWorker && e.handoffTo && !b.info.fixedSeat ? byId.get(e.handoffTo) : null;
    if (to && to !== b && at > (seenReport[b.info.id] || 0) && !firstLive && wasDemo === false) handoffs.push([b, to]);
    if (at) seenReport[b.info.id] = at;
  }
  for (const b of bots) if (!seen.has(b)) { setStatus(b, b.live, 'no_report', null, true); b.live.pr = null; b.live.lastWorkAt = null; }   // only the current feed counts
  applyMode();
  if (firstLive || wasDemo) { for (const b of bots) b.snap(); firstLive = false; }
  else for (const [from, to] of handoffs) if (!from.busy && from.atDesk && !to.simulating) from.startExcursion('handoff', desks[to.info.id].stand, 2.4, true);
  updateNote();
}
/** @type {ReturnType<typeof setTimeout> | undefined} */ let pollTimer;
function schedulePoll() {
  clearTimeout(pollTimer);
  const delay = pollDelay(document.hidden, Math.max(feedFails, workerMisses));
  if (delay !== null) pollTimer = setTimeout(() => pollFeed().finally(schedulePoll), delay);
}
if (feedUrls.length) {
  pollFeed().finally(schedulePoll);
  document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(pollTimer) : pollFeed().finally(schedulePoll)));
}

// ---------- demo / Simulate Work: mostly seated and typing, now and then someone gets up for a short trip
const WORK = ['reviewing', 'drafting', 'messaging', 'researching', 'testing', 'updating_records', 'scheduling', 'auditing'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const IDLE_AT_START = [3, 8, 13, 18];           // these sit on the lounge sofas in the demo view
let nextAmbient = 0;
function seedDemo() {
  bots.forEach((b, i) => { const idle = IDLE_AT_START.includes(i); setStatus(b, b.sim, idle ? 'idle' : pick(WORK), null, true); b.sim.revertAt = 0; b.snap(); });
}
const seated = (b) => b.sim.state === 'working' && !b.busy && b.atDesk && !b.info.fixedSeat && !b.info.cloud;
function ambientTick() {
  if (!(feedMode === 'demo' || sim.on)) return;
  const now = Date.now(), fast = sim.on;
  for (const b of bots) if (b.sim.revertAt && now >= b.sim.revertAt) { b.sim.revertAt = 0; setStatus(b, b.sim, pick(WORK), 'demo'); }
  if (now < nextAmbient) return;
  const away = bots.filter((b) => b.busy || b.sim.state === 'waiting').length;
  if (away >= (fast ? 3 : 2)) return;
  nextAmbient = now + (fast ? 2200 + Math.random() * 2500 : 5500 + Math.random() * 6000);
  const ready = bots.filter(seated); if (ready.length < 4) return;
  const b = pick(ready), r = Math.random();
  if (r < 0.28) { const others = ready.filter((o) => o !== b); const o = pick(others); b.startExcursion('handoff', desks[o.info.id].stand, 2.4, true); log(b, 'handing_off', 'demo'); }
  else if (r < 0.46) { b.startExcursion('coffee', breakSlots[b.index % breakSlots.length], 5, false); log(b, 'demo_coffee', 'demo'); }
  else if (r < 0.58) { b.startExcursion('lounge', loungeSeats[b.index], 9, false); log(b, 'demo_break', 'demo'); }
  else if (r < 0.68) { b.startExcursion('research', researchSlots[b.index % researchSlots.length], 5, false); log(b, 'demo_research', 'demo'); }
  else if (r < 0.8) { setStatus(b, b.sim, 'waiting_approval', 'demo'); b.sim.revertAt = now + 14000; }
  else if (r < 0.88) { setStatus(b, b.sim, 'error_login', 'demo'); b.sim.revertAt = now + 10000; }
  else {   // swap: someone heads to the lounge sofas for the day, or a rested one comes back to work
    const idleBots = bots.filter((o) => o.sim.state === 'idle' && !o.busy);
    if (idleBots.length >= 4) { const w = pick(idleBots); setStatus(w, w.sim, pick(WORK), 'demo'); }
    else setStatus(b, b.sim, 'done', 'demo');
  }
}
setInterval(ambientTick, 1000);
applyMode(); seedDemo();

function startSim() { sim.on = true; applyMode(); nextAmbient = 0; $('sim').style.display = 'block'; $('bSim').textContent = 'Stop Simulation'; $('bSim').classList.add('on'); if (feedMode === 'live') seedDemo(); updateNote(); }
function stopSim() { sim.on = false; applyMode(); for (const b of bots) { b.exc = null; b.envelope.visible = false; if (feedMode === 'live') b.snap(); } $('sim').style.display = 'none'; $('bSim').textContent = 'Simulate Work'; $('bSim').classList.remove('on'); updateNote(); }
$('bSim').onclick = () => (sim.on ? stopSim() : startSim());

// ---------- labels
function updateNote() {
  const n = $('note'); n.className = '';
  if (sim.on) n.textContent = staffBots.length ?   // staff presence stays live in every mode, so the warnings name the bots
    'Simulation: bots only, in your browser. Staff presence is live.' : 'Simulation: runs in your browser only. Nothing here is real.';
  else if (feedMode === 'live') { n.className = 'live'; n.textContent = (feedStale() ? 'Last update: ' : 'LIVE \u00b7 updated ') + (feedUpdatedAt ? fmtCT(feedUpdatedAt) : '(time unknown)'); }
  else { n.className = 'demo'; n.textContent = staffBots.length ? 'DEMO VIEW \u00b7 bot feed not connected. The bots here are not real yet.' : 'DEMO VIEW \u00b7 not connected. Nothing here is real yet.'; }
}
const feedStale = () => feedMode === 'live' && feedUpdatedAt && Date.now() - feedUpdatedAt > 60 * 60 * 1000;

// ---------- day / night, camera lock
let night = false;
if (params.get('night') === '1') { night = true; office.setNight(true); $('bDay').textContent = 'Day'; }
$('bDay').onclick = () => { night = !night; office.setNight(night); $('bDay').textContent = night ? 'Day' : 'Night'; };
$('bLock').onclick = () => { controls.enabled = !controls.enabled; $('bLock').textContent = controls.enabled ? 'Lock camera' : 'Unlock camera'; $('bLock').classList.toggle('on', !controls.enabled); };

// ---------- name tags + hover card
const tagLayer = $('tags');
const SHORT = { 'Eng Lead': 'Eng', 'Audit Eng': 'Audit', 'dr eggbot': 'eggbot', 'Sales Audit': 'Sales', 'Marketing': 'Mktg', 'Ad Watch': 'Ads', 'Campaign': 'Camp', 'Listings': 'List', 'PC Help': 'PC', 'Track Rec': 'Track' };
/** @param {any} b @param {string} text @param {string} color */
function addTag(b, text, color) {
  const d = document.createElement('div'); d.className = 'tag'; d.style.setProperty('--dept', color);
  b.tagDot = document.createElement('span'); b.tagDot.className = 'dot';
  if (b.info.staff) d.append(b.tagDot);
  d.append(text);
  const pr = document.createElement('div'); pr.style.cssText = 'display:none;font-size:.9em;text-align:center;opacity:.9'; d.appendChild(pr);
  tagLayer.appendChild(d); b.tag = d; b.tagPr = pr;
}
for (const b of bots) {
  addTag(b, phone() ? (SHORT[b.info.tag] || b.info.tag) : b.info.tag, DEPARTMENTS[b.info.dept].color);
  b.tagLift = b.info.cloud ? [0, -30, -60][(desks[b.info.id].col ?? 0) % 3] : 0;   // neighbouring labelled cloud tags sit at three heights
}
const measure = (b) => ({ w: b.tag.offsetWidth + 4, h: b.tag.offsetHeight });
/** @type {Map<any, { w: number, h: number }>} */ const tagSize = new Map();   // measured while shown; dropped when the PR label changes
const v = new THREE.Vector3();
// Tags of bots that have stood still longest are placed first and keep their line while it is free,
// so walkers' tags move to make room; otherwise a tag takes the closest free line above or below.
const LINES = [0, -1, 1, -2, 2, -3];
function placeTags() {
  const shown = [];
  for (const b of Bot.all) {
    const ghost = b.info.staff && !b.group.visible, at = ghost ? b.seats.seat : b;   // an offline person's name stays over their empty desk
    v.set(at.x, ghost ? 1.9 : 2.9, at.z).project(camera); const vis = v.z < 1 && (b.group.visible || ghost);
    b.tag.classList.toggle('off', !!ghost);
    const pr = b.status.pr || ''; if (b.tagPr.textContent !== pr) { b.tagPr.textContent = pr; b.tagPr.style.display = pr ? 'block' : 'none'; tagSize.delete(b); }
    b.tag.style.display = vis ? 'block' : 'none';
    b.stillFor = b.moving ? 0 : b.stillFor + 1;
    if (!vis) continue;
    if (!tagSize.has(b)) tagSize.set(b, measure(b));
    shown.push({ b, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight - (pr ? b.tagLift : 0), ...tagSize.get(b) });
  }
  shown.sort((a, c) => c.b.stillFor - a.b.stillFor || c.y - a.y);
  const placed = [];
  for (const t of shown) {   // tags hang above their anchor, so a box spans [y - h, y]
    const hits = (y) => placed.some((p) => Math.abs(p.x - t.x) < (p.w + t.w) / 2 && Math.abs(p.y - p.h / 2 - (y - t.h / 2)) < (p.h + t.h) / 2);
    const line = [t.b.tagLine, ...LINES].find((k) => !hits(t.y + k * t.h)) ?? -1; t.b.tagLine = line; t.y += line * t.h;
    placed.push(t); t.b.tag.style.transform = `translate(${t.x}px,${t.y}px) translate(-50%,-100%)`;
  }
}
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
const ago = (ms) => { if (!ms) return 'no report yet'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m + ' min ago'; };
function showCard(b, x, y) {
  const c = $('card'), s = b.status; c.textContent = '';
  const mk = (tag, text, style) => { const e = document.createElement(tag); e.textContent = text; if (style) e.style.cssText = style; return e; };
  if (b.info.staff) c.append(mk('b', b.info.name), document.createElement('br'), mk('span', b.info.role, 'opacity:.7'), document.createElement('br'),
    document.createTextNode('Teams: '), mk('b', s.line), document.createElement('br'), ...(s.since ? [document.createTextNode('Since ' + sinceCT(s.since, Date.now()) + ' CT'), document.createElement('br')] : []),
    mk('span', 'Teams presence \u00b7 updated ' + (staffUpdatedAt ? timeCT(staffUpdatedAt) + ' CT' : 'never'), 'opacity:.6'));
  else c.append(mk('b', b.info.name), document.createElement('br'), mk('span', b.info.role, 'opacity:.7'), document.createElement('br'),
    document.createTextNode('Status: '), mk('b', s.state), document.createElement('br'), document.createTextNode(s.line || ''), document.createElement('br'),
    ...(s.pr ? [document.createTextNode('PR: ' + s.pr), document.createElement('br')] : []),
    mk('span', (b.simulating ? 'Demo data' : 'Last update: ' + ago(feedUpdatedAt)), 'opacity:.6'));
  c.style.display = 'block'; c.style.left = Math.max(4, Math.min(x + 14, innerWidth - 240)) + 'px'; c.style.top = Math.max(4, Math.min(y + 14, innerHeight - 150)) + 'px';
}
function pointerAt(ev) {
  ptr.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(Bot.all.filter((b) => b.group.visible).map((b) => b.group), true).find((h) => h.object.userData.botId);
  const hovered = hit ? Bot.all.find((b) => b.info.id === hit.object.userData.botId) : null;
  if (hovered) showCard(hovered, ev.clientX, ev.clientY); else $('card').style.display = 'none';
}
renderer.domElement.addEventListener('pointermove', pointerAt);
renderer.domElement.addEventListener('pointerdown', pointerAt);

// ---------- staff Teams presence: read from the Worker at runtime; an empty or unreachable list leaves the office as it is
const STAFF_DEMO = import.meta.env.DEV && params.get('staff') === 'demo';   // made-up people, dev server only
/** @param {string} path */
async function fetchStaff(path) {
  if (STAFF_DEMO) { const demo = await import('./staff-demo.js'); return path.startsWith('/api/staff/history') ? demo.demoHistory(Date.now()) : demo.demoStatus(Date.now()); }
  const r = await fetch(WORKER + path, { cache: 'no-store', signal: AbortSignal.timeout(FEED_TIMEOUT_MS) }); if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const history = historyDrawer(() => fetchStaff('/api/staff/history?days=30'));
const roster = staffPanel(() => history.open());
/** @type {Bot[]} */ let staffBots = [];
/** @type {ReturnType<typeof buildStaffArea> | null} */ let staffArea = null;
let staffKey = '', staffUpdatedAt = null;
/** @param {any} g @param {boolean} maps */
function drop(g, maps) { scene.remove(g); g.traverse((o) => { o.geometry?.dispose(); if (maps) o.material?.map?.dispose(); o.material?.dispose?.(); }); }
/** @param {ReturnType<typeof parseStaffStatus>} reply */
function showStaff({ updatedAt, staff }) {
  staffUpdatedAt = updatedAt;
  roster.render(staff, updatedAt);
  const seated = seatStaff(staff), key = JSON.stringify(seated.map(({ person: s }) => [s.slug, s.name, s.role])), moved = key !== staffKey;
  if (moved) {   // someone joined, left or was renamed: rebuild the staff area, so desks always follow roster order
    staffKey = key;
    for (const b of staffBots) { drop(b.group, false); b.tag.remove(); tagSize.delete(b); }
    if (staffArea) drop(staffArea.group, true);
    staffBots = seated.map(({ person: s, seats }, i) => new Bot({ id: 'staff:' + s.slug, name: s.name, tag: s.name, role: s.role, staff: true, look: lookFor(s.slug), seats }, scene, TEAM.length + i));
    staffArea = seated.length ? buildStaffArea(scene, staffBots.map((b) => b.info)) : null;
    Bot.all = [...bots, ...staffBots];
    keepOut.length = 0; if (staffArea) keepOut.push(STAFF_ZONE);
    for (const b of staffBots) addTag(b, phone() ? b.info.name.split(' ')[0] : b.info.name, '#5f8fa8');
    updateNote();
  }
  staffBots.forEach((b, i) => {
    const { code, since } = seated[i].person, p = PRESENCE[code];
    b.live = { state: p.state, line: p.label, code, since, pr: null, lastWorkAt: null };
    b.tagDot.style.background = p.color;
    if (moved) b.snap();
  });
}
/** @type {ReturnType<typeof setTimeout> | undefined} */ let staffTimer;
async function pollStaff() {
  let reply;
  try { reply = await fetchStaff('/api/staff/status'); } catch { return; }   // unreachable: keep what is shown
  showStaff(parseStaffStatus(reply));
}
function scheduleStaff() { clearTimeout(staffTimer); if (!document.hidden) staffTimer = setTimeout(() => pollStaff().finally(scheduleStaff), STAFF_POLL_MS); }
if (params.get('demo') !== '1') {
  pollStaff().finally(scheduleStaff);
  document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(staffTimer) : pollStaff().finally(scheduleStaff)));
}

// ---------- loop
const clock = new THREE.Clock(); let boardKey = '', noteT = 0, stillDrawn = false, rafId = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1), now = performance.now();
  if (!Bot.still) { stillDrawn = false; for (const u of office.updaters) u(dt, now); roamTick(bots, now); }
  else if (!stillDrawn) { stillDrawn = true; for (const u of office.updaters) u(1, now); }   // draw the screens once, then hold
  for (const b of bots) {
    b.update(dt);
    office.monitors[b.info.id].emissiveIntensity = b.typing ? 1.1 : 0;
  }
  staffBots.forEach((b, i) => { b.update(dt); staffArea.monitors[i].emissiveIntensity = b.typing ? 1.1 : 0; });
  const counts = Bot.counts(bots);
  placeTags();
  noteT += dt;
  if (noteT > 1) {
    noteT = 0; updateNote();
    const w = $('warn'); const stale = feedStale() && !sim.on; let msg = '';
    if (feedMode === 'live' && !sim.on) {
      if (feedFails >= 3) msg = 'Feed unreachable';
      else if (heartbeatAt && Date.now() - heartbeatAt > 45 * 60 * 1000) msg = 'No heartbeat for 45+ minutes';
      else if (feedUpdatedAt && Date.now() - feedUpdatedAt > 45 * 60 * 1000) msg = afterHours() ? 'After hours' : 'No reports for 45+ minutes';
    }
    w.style.display = msg ? 'block' : 'none'; w.textContent = msg;
    const footer = sim.on ? 'SIMULATION' : feedMode === 'live' ? (stale ? 'Last update: ' + fmtCT(feedUpdatedAt) : 'LIVE \u00b7 updated ' + (feedUpdatedAt ? fmtCT(feedUpdatedAt) : '')) : 'DEMO \u00b7 NOT CONNECTED';
    const key = JSON.stringify([counts, footer]); if (key !== boardKey) { boardKey = key; office.drawBoard({ counts, footer, tone: sim.on ? '#c98a1b' : feedMode === 'live' ? '#4e9a6a' : '#9fb0c4' }); }
  }
  controls.update(); renderer.render(scene, camera); if (!document.hidden) rafId = requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { cancelAnimationFrame(rafId); if (!document.hidden) { clock.getDelta(); rafId = requestAnimationFrame(frame); } });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
if (import.meta.env.DEV) /** @type {any} */ (window).__office = { bots, startSim, stopSim, poll: pollFeed, mode: () => feedMode };
updateNote(); frame();
if (params.get('simulate') === '1') startSim();
