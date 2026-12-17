// virtual-office-status: a tiny Cloudflare Worker + Durable Object that keeps each bot's latest status.
//   POST /status      (Authorization: Bearer <team key>)  {id, state, line, handoffTo?}   -> store one status
//   POST /usage       (Authorization: Bearer <team key>)  {percentLeft, resetsAt}          -> store a usage reading
//   GET  /status.json[?team=name]                          -> {updatedAt, lastReportAt, team, usage, bots:[...]}  (CORS open)
// Secrets: KEYS = JSON {"teamname":"key", ...}. Each team has its own store. Cron every 5 min = heartbeat.

const STATES = ['working', 'idle', 'waiting', 'error', 'done'];
const STALE_MS = 10 * 60 * 1000;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });

function teamsOf(env) { try { return JSON.parse(env.KEYS || '{}'); } catch { return {}; } }
function safeEq(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
function teamForKey(env, key) { const t = teamsOf(env); let found = null; for (const [name, k] of Object.entries(t)) if (typeof k === 'string' && safeEq(k, key)) found = name; return found; }

// A status line must stay short and generic: no emails, links, money, or long numbers.
export function checkLine(raw) {
  if (typeof raw !== 'string') return { error: 'line must be text' };
  const line = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (line.length > 80) return { error: 'line is longer than 80 characters' };
  if (/[^\s@]+@[^\s@]+/.test(line)) return { error: 'line looks like it has an email address' };
  if (/https?:\/\/|www\./i.test(line)) return { error: 'line has a link' };
  if (/[$\u20ac\u00a3]\s?\d|\d\s?(usd|dollars?|bucks|k\b)|\d+(\.\d+)?\s?%/i.test(line)) return { error: 'line looks like it has an amount' };
  if (/\d{5,}|\d[\d,.\- ]{5,}\d|#\s?\d/.test(line)) return { error: 'line has a long number (use generic wording)' };
  if (/\b\d{1,5}\s+[A-Za-z]+(\s+[A-Za-z]+)?\s+(st|street|rd|road|ave|avenue|dr|drive|ln|lane|blvd|boulevard|way|ct|court|pl|place|cir|circle)\b/i.test(line)) return { error: 'line looks like a street address' }; // street-address
  return { line };
}
const checkId = (s) => typeof s === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(s);

export class StatusStore {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const url = new URL(request.url); const s = this.state.storage;
    const now = Date.now();
    if (url.pathname === '/put') {
      const e = await request.json(); const bots = (await s.get('bots')) || {};
      bots[e.id] = { state: e.state, line: e.line, handoffTo: e.handoffTo || null, updatedAt: now };
      await s.put('bots', bots); await s.put('lastReportAt', now); await s.put('heartbeatAt', now);
      return json({ ok: true });
    }
    if (url.pathname === '/usage') { const u = await request.json(); await s.put('usage', { percentLeft: u.percentLeft, resetsAt: u.resetsAt, updatedAt: now }); return json({ ok: true }); }
    if (url.pathname === '/heartbeat') { await this.expire(); await s.put('heartbeatAt', now); return json({ ok: true }); }
    if (url.pathname === '/get') {
      await this.expire();
      const bots = (await s.get('bots')) || {};
      const heartbeatAt = (await s.get('heartbeatAt')) || null, lastReportAt = (await s.get('lastReportAt')) || null;
      return json({ heartbeatAt, lastReportAt, usage: (await s.get('usage')) || null,
        bots: Object.entries(bots).map(([id, b]) => ({ id, state: b.state, line: b.line, handoffTo: b.handoffTo, updatedAt: new Date(b.updatedAt).toISOString() })) });
    }
    return json({ error: 'not found' }, 404);
  }
  // a "working" status nobody has refreshed for 10 minutes is shown as idle
  async expire() {
    const s = this.state.storage, now = Date.now(); const bots = (await s.get('bots')) || {}; let changed = false;
    for (const b of Object.values(bots)) if (b.state === 'working' && now - b.updatedAt > STALE_MS) { b.state = 'idle'; b.line = 'Quiet for 10+ minutes'; b.handoffTo = null; changed = true; }
    if (changed) await s.put('bots', bots);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const store = (team) => env.STORE.get(env.STORE.idFromName(team));

    if (url.pathname === '/status.json' && request.method === 'GET') {
      const teams = teamsOf(env); const team = url.searchParams.get('team') || Object.keys(teams)[0] || 'default';
      if (!(team in teams)) return json({ error: 'unknown team' }, 404, CORS);
      const d = await (await store(team).fetch('https://do/get')).json();
      const now = Date.now();
      return json({ updatedAt: new Date(d.heartbeatAt || now).toISOString(), lastReportAt: d.lastReportAt ? new Date(d.lastReportAt).toISOString() : null, team, usage: d.usage, bots: d.bots }, 200, CORS);
    }

    if ((url.pathname === '/status' || url.pathname === '/usage') && request.method === 'POST') {
      const auth = request.headers.get('authorization') || ''; const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      const team = key ? teamForKey(env, key) : null;
      if (!team) return json({ error: 'bad or missing key' }, 401);
      let body; try { body = await request.json(); } catch { return json({ error: 'body must be JSON' }, 400); }
      if (url.pathname === '/usage') {
        const p = Number(body.percentLeft); if (!(p >= 0 && p <= 100)) return json({ error: 'percentLeft must be 0-100' }, 400);
        const r = body.resetsAt ? new Date(body.resetsAt) : null; if (r && isNaN(r)) return json({ error: 'resetsAt must be a date' }, 400);
        return await store(team).fetch('https://do/usage', { method: 'POST', body: JSON.stringify({ percentLeft: p, resetsAt: r ? r.toISOString() : null }) });
      }
      if (!checkId(body.id)) return json({ error: 'id must be 1-64 letters, numbers, dot, dash or underscore' }, 400);
      if (!STATES.includes(body.state)) return json({ error: 'state must be one of ' + STATES.join(', ') }, 400);
      const c = checkLine(body.line == null ? '' : body.line); if (c.error) return json({ error: c.error }, 400);
      if (body.handoffTo != null && !checkId(body.handoffTo)) return json({ error: 'handoffTo must be a bot id' }, 400);
      const state = body.state === 'done' ? 'idle' : body.state;
      return await store(team).fetch('https://do/put', { method: 'POST', body: JSON.stringify({ id: body.id, state, line: c.line, handoffTo: body.handoffTo || null }) });
    }
    return new Response('virtual-office-status: GET /status.json, POST /status\n', { status: 200, headers: { 'content-type': 'text/plain' } });
  },
  async scheduled(event, env, ctx) {
    for (const team of Object.keys(teamsOf(env))) ctx.waitUntil(env.STORE.get(env.STORE.idFromName(team)).fetch('https://do/heartbeat', { method: 'POST' }));
  },
};
