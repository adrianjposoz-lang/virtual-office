import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TEAM } from './team.js';
import { buildOffice } from './office.js';
import { Bot } from './bot.js';
import { desks, breakSlots, researchSlots, loungeSeats } from './layout.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const WORKER_FEED = 'https://virtual-office-status.adrianposoz.workers.dev/status.json';   // live pushes from the bots
const GITHUB_FEED = 'https://raw.githubusercontent.com/adrianjposoz-lang/virtual-office/status/status.json';   // fallback
const feedUrls = params.get('demo') === '1' ? [] : params.get('feed') ? [params.get('feed')] : [WORKER_FEED, GITHUB_FEED];
const phone = () => innerWidth < 700;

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
  else { target = new THREE.Vector3(0, 0, 0); dist = Math.max(35 / (k * aspect), 50); }
  const tilt = (phone() && aspect < 1) ? [0.78, 0.63] : [0.6, 0.8]; camera.position.copy(target).add(new THREE.Vector3(0, tilt[0] * dist, tilt[1] * dist)); controls.target.copy(target); camera.lookAt(target); controls.update();
}
frameCamera();
if (params.get('cam')) { const c = params.get('cam').split(',').map(Number); if (c.length === 6) { camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); controls.update(); } }

const office = buildOffice(scene);
office.setNight(false);

// ---------- bots
const bots = TEAM.map((t, i) => new Bot(t, scene, i)); Bot.all = bots;
const byKey = {}; for (const b of bots) { byKey[b.info.id.toLowerCase()] = b; byKey[b.info.name.toLowerCase()] = b; byKey[b.info.tag.toLowerCase()] = b; }

// ---------- time helpers (Central Time)
const fmtCT = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }) + ' CT';
function afterHours() { const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false })) % 24; return h < 7 || h >= 22; }

// ---------- feed log (plain text only)
const feedEl = $('feedlist');
function log(bot, text, tag) {
  const d = document.createElement('div'); d.className = 'e';
  const t = document.createElement('span'); t.style.opacity = '.55'; t.textContent = new Date().toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }) + ' ';
  const n = document.createElement('b'); n.textContent = bot.info.name;
  d.append(t, n, document.createTextNode((tag ? ' (' + tag + ')' : '') + ': ' + text));
  feedEl.prepend(d); while (feedEl.children.length > 40) feedEl.lastChild.remove();
}
$('feed').querySelector('h4').onclick = () => { feedEl.style.display = feedEl.style.display === 'none' ? 'block' : 'none'; };
if (phone()) feedEl.style.display = 'none';

// ---------- status handling: only the state and the short line are ever read from a report
const STATES = ['working', 'idle', 'waiting', 'error', 'done'];
function setStatus(bot, target, ev, tag, silent) {
  const state = STATES.includes(ev.state) ? ev.state : 'idle';
  const s = state === 'done' ? 'idle' : state;
  const line = String(ev.line == null ? '' : ev.line).slice(0, 90);
  const changed = target.state !== s || target.line !== line;
  target.state = s; target.line = line; target.updatedAt = ev.updatedAt || Date.now();
  if (changed && !silent) log(bot, (state === 'done' ? 'Done. ' : '') + (line || s), tag);
}

// ---------- modes: 'demo' (not connected), 'live' (real feed), plus the Simulate Work overlay
let feedMode = 'demo', feedUpdatedAt = null, firstLive = true;
const sim = { on: false };
function applyMode() { for (const b of bots) b.simulating = feedMode === 'demo' || sim.on; }

let feedFails = 0, heartbeatAt = null; const seenReport = {};
async function fetchFeed(base) {
  const url = base + (base.includes('?') ? '&' : '?') + 't=' + Date.now();
  const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status));
  const j = await r.json(); if (!j || !Array.isArray(j.bots)) throw new Error('bad format'); return j;
}
async function pollFeed() {
  let j = null, fromWorker = false;
  for (const u of feedUrls) { try { j = await fetchFeed(u); fromWorker = u === WORKER_FEED; break; } catch (e) { /* try the next source */ } }
  if (!j) { feedFails++; return; }
  feedFails = 0;
  const wasDemo = feedMode === 'demo';
  feedMode = 'live';
  heartbeatAt = Date.parse(j.updatedAt) || heartbeatAt || Date.now();
  feedUpdatedAt = Date.parse(j.lastReportAt) || Date.parse(j.updatedAt) || feedUpdatedAt || Date.now();   // time of the latest report
  const seen = new Set(), handoffs = [];
  for (const e of j.bots) {
    const b = byKey[String(e.id || '').toLowerCase()] || byKey[String(e.name || '').toLowerCase()]; if (!b) continue; seen.add(b);
    setStatus(b, b.live, { state: e.state, line: e.line, updatedAt: feedUpdatedAt }, null, firstLive);
    // hand-offs are only drawn for the validated push feed, and only for new reports
    const at = Date.parse(e.updatedAt) || 0, to = fromWorker && e.handoffTo ? byKey[String(e.handoffTo).toLowerCase()] : null;
    if (to && to !== b && at > (seenReport[b.info.id] || 0) && !firstLive && wasDemo === false) handoffs.push([b, to]);
    if (at) seenReport[b.info.id] = at;
  }
  for (const b of bots) if (!seen.has(b) && firstLive) setStatus(b, b.live, { state: 'idle', line: 'No report yet' }, null, true);
  applyMode();
  if (firstLive || wasDemo) { for (const b of bots) b.snap(); firstLive = false; }
  else for (const [from, to] of handoffs) if (!from.busy && from.atDesk && !to.simulating) from.startExcursion('handoff', desks[to.info.id].stand, 2.4, true);
  updateNote();
}
if (feedUrls.length) { pollFeed(); setInterval(pollFeed, 60000); }

// ---------- demo / Simulate Work: mostly seated and typing, now and then someone gets up for a short trip
const WORK = ['Reviewing a loan file', 'Drafting a short summary', 'Checking lender conditions', 'Running tests', 'Updating the pipeline', 'Preparing a draft for approval', 'Syncing the calendar', 'Cleaning up notes'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const IDLE_AT_START = [3, 8, 13, 18];           // these sit on the lounge sofas in the demo view
let nextAmbient = 0;
function seedDemo() {
  bots.forEach((b, i) => { const idle = IDLE_AT_START.includes(i); setStatus(b, b.sim, { state: idle ? 'idle' : 'working', line: idle ? 'Resting' : pick(WORK) }, null, true); b.sim.revertAt = 0; b.snap(); });
}
const seated = (b) => b.sim.state === 'working' && !b.busy && b.atDesk;
function ambientTick() {
  if (!(feedMode === 'demo' || sim.on)) return;
  const now = Date.now(), fast = sim.on;
  for (const b of bots) if (b.sim.revertAt && now >= b.sim.revertAt) { b.sim.revertAt = 0; setStatus(b, b.sim, { state: 'working', line: b.sim.state === 'waiting' ? 'Got the OK, continuing' : 'Retrying' }, 'demo'); }
  if (now < nextAmbient) return;
  const away = bots.filter((b) => b.busy || b.sim.state === 'waiting').length;
  if (away >= (fast ? 3 : 2)) return;
  nextAmbient = now + (fast ? 2200 + Math.random() * 2500 : 5500 + Math.random() * 6000);
  const ready = bots.filter(seated); if (ready.length < 4) return;
  const b = pick(ready), r = Math.random();
  if (r < 0.28) { const others = ready.filter((o) => o !== b); const o = pick(others); b.startExcursion('handoff', desks[o.info.id].stand, 2.4, true); log(b, 'Handing work to ' + o.info.name, 'demo'); }
  else if (r < 0.46) { b.startExcursion('coffee', breakSlots[b.index % breakSlots.length], 5, false); log(b, 'Grabbing a coffee', 'demo'); }
  else if (r < 0.58) { b.startExcursion('lounge', loungeSeats[b.index], 9, false); log(b, 'Taking a short break', 'demo'); }
  else if (r < 0.68) { b.startExcursion('research', researchSlots[b.index % researchSlots.length], 5, false); log(b, 'Checking the research screens', 'demo'); }
  else if (r < 0.8) { setStatus(b, b.sim, { state: 'waiting', line: 'Needs your OK before sending' }, 'demo'); b.sim.revertAt = now + 14000; }
  else if (r < 0.88) { setStatus(b, b.sim, { state: 'error', line: 'A connector lost its login' }, 'demo'); b.sim.revertAt = now + 10000; }
  else {   // swap: someone heads to the lounge sofas for the day, or a rested one comes back to work
    const idleBots = bots.filter((o) => o.sim.state === 'idle' && !o.busy);
    if (idleBots.length >= 4) { const w = pick(idleBots); setStatus(w, w.sim, { state: 'working', line: pick(WORK) }, 'demo'); }
    else setStatus(b, b.sim, { state: 'idle', line: 'Done for now' }, 'demo');
  }
}
setInterval(ambientTick, 1000);
applyMode(); seedDemo();

function startSim() { sim.on = true; applyMode(); nextAmbient = 0; $('sim').style.display = 'block'; $('bSim').textContent = 'Stop Simulation'; $('bSim').classList.add('on'); for (const b of bots) if (feedMode === 'live') { b.sim = { state: 'idle', line: 'Resting', updatedAt: null }; } if (feedMode === 'live') { seedDemo(); } updateNote(); }
function stopSim() { sim.on = false; applyMode(); for (const b of bots) { b.exc = null; b.envelope.visible = false; if (feedMode === 'live') b.snap(); } $('sim').style.display = 'none'; $('bSim').textContent = 'Simulate Work'; $('bSim').classList.remove('on'); updateNote(); }
$('bSim').onclick = () => (sim.on ? stopSim() : startSim());

// ---------- labels
function updateNote() {
  const n = $('note'); n.className = '';
  if (sim.on) n.textContent = 'Simulation: runs in your browser only. Nothing here is real.';
  else if (feedMode === 'live') { n.className = 'live'; n.textContent = (feedStale() ? 'Last update: ' : 'LIVE \u00b7 updated ') + (feedUpdatedAt ? fmtCT(feedUpdatedAt) : '(time unknown)'); }
  else { n.className = 'demo'; n.textContent = 'DEMO VIEW \u00b7 not connected. Nothing here is real yet.'; }
}
const feedStale = () => feedMode === 'live' && feedUpdatedAt && Date.now() - feedUpdatedAt > 60 * 60 * 1000;

// ---------- day / night, camera lock
let night = false;
if (params.get('night') === '1') { night = true; office.setNight(true); $('bDay').textContent = 'Day'; }
$('bDay').onclick = () => { night = !night; office.setNight(night); $('bDay').textContent = night ? 'Day' : 'Night'; };
$('bLock').onclick = () => { controls.enabled = !controls.enabled; $('bLock').textContent = controls.enabled ? 'Lock camera' : 'Unlock camera'; $('bLock').classList.toggle('on', !controls.enabled); };

// ---------- name tags + hover card
const tagLayer = $('tags');
const SHORT = { 'Eng Lead': 'Eng', 'Audit Eng': 'Audit', 'dr eggbot': 'eggbot', 'GHL Audit': 'GHL', 'Marketing': 'Mktg', 'Ad Watch': 'Ads', 'Campaign': 'Camp', 'Listings': 'List', 'Cloud PC': 'CloudPC', 'Track Rec': 'Track' };
for (const b of bots) { const d = document.createElement('div'); d.className = 'tag'; d.textContent = phone() ? (SHORT[b.info.tag] || b.info.tag) : b.info.tag; tagLayer.appendChild(d); b.tag = d; }
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
const ago = (ms) => { if (!ms) return 'no report yet'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m + ' min ago'; };
function showCard(b, x, y) {
  const c = $('card'), s = b.status; c.textContent = '';
  const mk = (tag, text, style) => { const e = document.createElement(tag); e.textContent = text; if (style) e.style.cssText = style; return e; };
  c.append(mk('b', b.info.name), document.createElement('br'), mk('span', b.info.role, 'opacity:.7'), document.createElement('br'),
    document.createTextNode('Status: '), mk('b', s.state), document.createElement('br'), document.createTextNode(s.line || ''), document.createElement('br'),
    mk('span', (b.simulating ? 'Demo data' : 'Last update: ' + ago(feedUpdatedAt)), 'opacity:.6'));
  c.style.display = 'block'; c.style.left = Math.max(4, Math.min(x + 14, innerWidth - 240)) + 'px'; c.style.top = Math.max(4, Math.min(y + 14, innerHeight - 150)) + 'px';
}
function pointerAt(ev) {
  ptr.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(bots.map((b) => b.group), true).find((h) => h.object.userData.botId);
  const hovered = hit ? bots.find((b) => b.info.id === hit.object.userData.botId) : null;
  if (hovered) showCard(hovered, ev.clientX, ev.clientY); else $('card').style.display = 'none';
}
renderer.domElement.addEventListener('pointermove', pointerAt);
renderer.domElement.addEventListener('pointerdown', pointerAt);

// ---------- loop
const clock = new THREE.Clock(); const v = new THREE.Vector3(); let boardKey = '', noteT = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1), now = performance.now();
  for (const u of office.updaters) u(dt, now);
  const counts = { working: 0, waiting: 0, error: 0, idle: 0 };
  for (const b of bots) {
    b.update(dt); counts[b.status.state] = (counts[b.status.state] || 0) + 1;
    office.monitors[b.info.id].emissiveIntensity = b.atDesk && b.status.state === 'working' ? 1.1 : 0;
    v.set(b.x, 2.9, b.z).project(camera); const vis = v.z < 1;
    b.tag.style.display = vis ? 'block' : 'none'; b.tag.style.left = (v.x * 0.5 + 0.5) * innerWidth + 'px'; b.tag.style.top = (-v.y * 0.5 + 0.5) * innerHeight + 'px';
  }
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
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(frame);
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
window.__office = { bots, startSim, stopSim, poll: pollFeed, mode: () => feedMode, errors: [] };
updateNote(); frame();
if (params.get('simulate') === '1') startSim();
