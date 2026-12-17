import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TEAM, DEPARTMENTS } from './team.js';
import { buildOffice } from './office.js';
import { Bot } from './bot.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

// ---------- renderer / camera
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));   // never below the screen's own resolution
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.5, 200);
function frameCamera() { const wide = innerWidth / innerHeight; const k = wide < 1 ? 1.7 / wide : Math.max(1, 1.7 / wide + 0.1) * 1.1; camera.position.set(0, 27 * k, 33 * k); }
frameCamera(); camera.lookAt(0, 0, 0);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0); controls.maxPolarAngle = Math.PI / 2.2; controls.minDistance = 8; controls.maxDistance = 190; controls.enableDamping = true; controls.update();

const office = buildOffice(scene);
office.setNight(false);

// ---------- bots
const bots = TEAM.map((t, i) => new Bot(t, scene, i)); Bot.all = bots;
const byKey = {}; for (const b of bots) { byKey[b.info.id] = b; byKey[b.info.name.toLowerCase()] = b; }

// ---------- feed log
const logLines = [];
function log(bot, text, sim) {
  const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  logLines.unshift('<div class="e"><span style="opacity:.55">' + t + '</span> <b>' + bot.info.name + '</b>' + (sim ? ' <i style="opacity:.6">(sim)</i>' : '') + ': ' + text.replace(/</g, '&lt;') + '</div>');
  if (logLines.length > 40) logLines.pop();
  $('feedlist').innerHTML = logLines.join('');
}

// ---------- status handling (the only way a bot's state changes)
function setStatus(bot, target, ev, sim) {
  const state = ['working', 'idle', 'waiting', 'error', 'done'].includes(ev.state) ? ev.state : 'idle';
  const s = state === 'done' ? 'idle' : state;
  const changed = target.state !== s || target.line !== ev.line || target.updatedAt !== ev.updatedAt;
  target.state = s; target.line = (ev.line || '').slice(0, 90); target.updatedAt = ev.updatedAt ? Date.parse(ev.updatedAt) : Date.now();
  if (!changed) return;
  const h = ev.handoffTo && byKey[String(ev.handoffTo).toLowerCase()];
  if (h && h !== bot) target.pendingHandoff = h.info.id;
  log(bot, (state === 'done' ? 'Done. ' : '') + (target.line || s) + (h && h !== bot ? ' \u2192 hands off to ' + h.info.name : ''), sim);
}

// ---------- live feed: ?feed=URL  (see README for the JSON format)
const feedUrl = params.get('feed');
let feedFails = 0, lastFeedChange = Date.now(), usageLive = null;
async function pollFeed() {
  try {
    const r = await fetch(feedUrl, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
    const j = await r.json(); feedFails = 0;
    for (const e of j.bots || []) { const b = byKey[String(e.id || e.name || '').toLowerCase()]; if (!b) continue; const before = b.live.updatedAt + b.live.state + b.live.line; setStatus(b, b.live, e, false); if (before !== b.live.updatedAt + b.live.state + b.live.line) lastFeedChange = Date.now(); }
    if (j.usage && typeof j.usage.percentLeft === 'number') { usageLive = j.usage; if (!sim.on) office.drawUsage(usageLive); }
  } catch (e) { feedFails++; }
}
if (feedUrl) { pollFeed(); setInterval(pollFeed, 15000); }

// ---------- Simulate Work (browser only, never touches the live data)
const LINES = ['Reviewing a loan file', 'Drafting a short summary', 'Checking lender conditions', 'Running tests', 'Updating the pipeline', 'Preparing a draft for approval', 'Syncing the calendar', 'Cleaning up notes'];
const sim = { on: false, timer: null };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function simTick() {
  const now = Date.now();
  for (const b of bots) {
    if (b.nextSim && b.nextSim > now) continue;
    b.nextSim = now + 3500 + Math.random() * 6000;
    const s = b.sim.state, r = Math.random(), ev = { updatedAt: new Date().toISOString() };
    if (s === 'idle') { if (r < 0.7) setStatus(b, b.sim, { ...ev, state: 'working', line: pick(LINES) }, true); }
    else if (s === 'working') {
      if (r < 0.35) setStatus(b, b.sim, { ...ev, state: 'working', line: pick(LINES) }, true);
      else if (r < 0.5) setStatus(b, b.sim, { ...ev, state: 'waiting', line: 'Needs your OK before sending' }, true);
      else if (r < 0.58) setStatus(b, b.sim, { ...ev, state: 'error', line: 'A connector lost its login' }, true);
      else { const others = bots.filter((o) => o !== b); setStatus(b, b.sim, { ...ev, state: 'done', line: 'Finished the task', handoffTo: Math.random() < 0.6 ? pick(others).info.id : undefined }, true); }
    } else if (s === 'waiting' || s === 'error') { if (r < 0.6) setStatus(b, b.sim, { ...ev, state: 'working', line: s === 'waiting' ? 'Got the OK, continuing' : 'Retrying' }, true); }
  }
  const used = Math.max(5, 62 - Math.floor((now - sim.start) / 4000)); office.drawUsage({ percentLeft: used, resetsAt: new Date(now + 3 * 864e5).toISOString(), sim: true });
}
function startSim() {
  sim.on = true; sim.start = Date.now(); for (const b of bots) { b.simulating = true; b.sim = { state: 'idle', line: 'Resting', updatedAt: null }; b.nextSim = Date.now() + Math.random() * 2500; b.state = undefined; }
  sim.timer = setInterval(simTick, 700); simTick(); $('sim').style.display = 'block'; $('bSim').textContent = 'Stop Simulation'; $('bSim').classList.add('on'); updateNote();
}
function stopSim() {
  sim.on = false; clearInterval(sim.timer); for (const b of bots) { b.simulating = false; b.handoff = null; b.envelope.visible = false; }
  office.drawUsage(usageLive); $('sim').style.display = 'none'; $('bSim').textContent = 'Simulate Work'; $('bSim').classList.remove('on'); updateNote();
}
$('bSim').onclick = () => (sim.on ? stopSim() : startSim());
function updateNote() {
  $('note').textContent = sim.on ? 'Demo day running in your browser only. Nothing here is real.' : feedUrl ? 'Showing what your bots report (feed: ' + feedUrl + ').' : 'No live feed connected, so everyone rests in the lounge. Press Simulate Work for a demo, or add ?feed=URL (see the README).';
}
updateNote();

// ---------- day / night, camera lock
let night = false;
if (params.get('night') === '1') { night = true; office.setNight(true); $('bDay').textContent = 'Day'; }
$('bDay').onclick = () => { night = !night; office.setNight(night); $('bDay').textContent = night ? 'Day' : 'Night'; };
$('bLock').onclick = () => { controls.enabled = !controls.enabled; $('bLock').textContent = controls.enabled ? 'Lock camera' : 'Unlock camera'; $('bLock').classList.toggle('on', !controls.enabled); };

// ---------- name tags + hover card
const tagLayer = $('tags');
for (const b of bots) { const d = document.createElement('div'); d.className = 'tag'; d.textContent = b.info.tag || b.info.name.split(' ')[0]; tagLayer.appendChild(d); b.tag = d; }
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let hovered = null;
function ago(ms) { if (!ms) return 'never'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m + ' min ago'; }
function showCard(b, x, y) {
  const c = $('card'), s = b.status;
  c.innerHTML = '<b>' + b.info.name + '</b><br><span style="opacity:.7">' + b.info.role + ' \u00b7 ' + DEPARTMENTS[b.info.dept].name.toLowerCase() + '</span><br>Status: <b>' + s.state + '</b><br>' + (s.line ? s.line.replace(/</g, '&lt;') : '') + '<br><span style="opacity:.6">Last report: ' + ago(s.updatedAt) + '</span>';
  c.style.display = 'block'; c.style.left = Math.min(x + 14, innerWidth - 250) + 'px'; c.style.top = Math.min(y + 14, innerHeight - 140) + 'px';
}
function pointerAt(ev) {
  ptr.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(bots.map((b) => b.group), true); const hit = hits.find((h) => h.object.userData.botId);
  hovered = hit ? byKey[hit.object.userData.botId] : null;
  if (hovered) showCard(hovered, ev.clientX, ev.clientY); else $('card').style.display = 'none';
}
renderer.domElement.addEventListener('pointermove', pointerAt);
renderer.domElement.addEventListener('pointerdown', pointerAt);

// ---------- loop
const clock = new THREE.Clock(); const v = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1), now = performance.now();
  for (const u of office.updaters) u(dt, now);
  const stale = Date.now() - 10 * 60 * 1000;
  for (const b of bots) {
    if (!b.simulating && b.live.state === 'working' && b.live.updatedAt && b.live.updatedAt < stale) { b.live.state = 'idle'; b.live.line = 'Quiet for 10+ min, so back to idle'; }
    b.update(dt);
    const lit = b.status.state === 'working' && b.sitting && !b.moving; office.monitors[b.info.id].emissiveIntensity = lit ? 1.0 : 0;
    v.set(b.x, 2.75, b.z).project(camera); const vis = v.z < 1;
    b.tag.style.display = vis ? 'block' : 'none'; b.tag.style.left = (v.x * 0.5 + 0.5) * innerWidth + 'px'; b.tag.style.top = (-v.y * 0.5 + 0.5) * innerHeight + 'px';
  }
  const warn = $('warn'); let w = '';
  if (feedUrl && feedFails >= 3) w = 'Feed unreachable'; else if (feedUrl && Date.now() - lastFeedChange > 45 * 60 * 1000) w = 'No reports for 45+ minutes';
  warn.style.display = w && !sim.on ? 'block' : 'none'; warn.textContent = w;
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(frame);
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
window.__office = { bots, startSim, stopSim, setStatus: (id, ev) => setStatus(byKey[id], byKey[id].live, ev, false) };
frame();
if (params.get('simulate') === '1') startSim();
