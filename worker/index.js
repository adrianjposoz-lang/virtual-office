// virtual-office-status: keeps each bot's latest status code. Bots never send text.
//   POST /status       Authorization: Bearer <team key>, body {bot, code, handoffTo?, pr? (cloud slots only)}
//   GET  /status.json[?team=name]  -> {updatedAt, lastReportAt, team, bots: [{bot, code, handoffTo, pr, updatedAt, lastWorkAt}]}
// Secret KEYS = JSON {"team": "key", ...}; keys shorter than 32 characters are ignored.
import { DurableObject } from 'cloudflare:workers';
import { effectiveCode, parseReport, stateOf } from '../shared/status.js';
import { DEFAULT_TEAM, TEAM_BOTS } from '../shared/teams.js';

export const LIMITS = Object.freeze({
  bodyBytes: 1024,
  perIpPerMinute: 60,
  perTeamPerMinute: 120,
  failsBeforeBlock: 20,
  failWindowMs: 10 * 60_000,
  blockMs: 15 * 60_000,
  minKeyLength: 32,
});

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' };
/** @param {unknown} obj @param {number} [status] @param {Record<string, string>} [extra] */
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const tooMany = () => json({ error: 'too many requests' }, 429, { 'retry-after': '60' });

/** @typedef {{ code: string, handoffTo: string | null, pr?: string | null, updatedAt: number, lastWorkAt?: number | null }} Entry */
/** @typedef {{ KEYS?: string, STORE: DurableObjectNamespace<StatusStore>, GUARD: DurableObjectNamespace<Guard> }} Env */

/** @param {Env} env @returns {Array<[string, string]>} */
function teamKeys(env) {
  let parsed;
  try { parsed = JSON.parse(env.KEYS || '{}'); } catch { return []; }
  if (typeof parsed !== 'object' || parsed === null) return [];
  return Object.entries(parsed).filter(([team, key]) => Object.hasOwn(TEAM_BOTS, team) && typeof key === 'string' && key.length >= LIMITS.minKeyLength);
}

/** @param {string} s */
const sha256 = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));

/** Compares hashes so neither the key nor its length leaks through timing. Checks every team. @param {Env} env @param {string} key */
async function teamForKey(env, key) {
  const given = await sha256(key);
  let found = null;
  for (const [team, k] of teamKeys(env)) if (crypto.subtle.timingSafeEqual(given, await sha256(k)) && found === null) found = team;
  return found;
}

/** @param {Request} request @returns {Promise<string | null>} null when the body is over the cap */
async function readCapped(request) {
  if (Number(request.headers.get('content-length') || 0) > LIMITS.bodyBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMITS.bodyBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}

/** @param {Record<string, Entry>} bots @param {ReadonlyArray<string>} allowed */
const keepAllowed = (bots, allowed) => Object.fromEntries(Object.entries(bots).filter(([bot, e]) => typeof e === 'object' && e !== null && Number.isFinite(e.updatedAt) && parseReport({ bot, code: e.code, handoffTo: e.handoffTo, ...(e.pr != null && { pr: e.pr }) }, allowed).ok));

/** One per team: the latest code for each bot, plus a per-team rate limit. */
export class StatusStore extends DurableObject {
  /** @param {{ bot: string, code: string, handoffTo: string | null, pr: string | null }} report @param {number} now @returns {Promise<boolean>} false when rate limited */
  async record(report, now) {
    const s = this.ctx.storage, minute = Math.floor(now / 60_000);
    const rate = /** @type {{ minute: number, count: number } | undefined} */ (await s.get('rate')) ?? { minute, count: 0 };
    if (rate.minute !== minute) Object.assign(rate, { minute, count: 0 });
    rate.count++;
    if (rate.count > LIMITS.perTeamPerMinute) { await s.put('rate', rate); return false; }
    const bots = /** @type {Record<string, Entry> | undefined} */ (await s.get('bots')) ?? {};
    const lastWorkAt = stateOf(report.code) === 'working' ? now : bots[report.bot]?.lastWorkAt ?? null;
    bots[report.bot] = { code: report.code, handoffTo: report.handoffTo, pr: report.pr, updatedAt: now, lastWorkAt };
    await s.put({ bots, rate, lastReportAt: now, heartbeatAt: now });
    return true;
  }

  /** @param {ReadonlyArray<string>} allowed @param {number} now */
  async view(allowed, now) {
    const got = await this.ctx.storage.get(['bots', 'heartbeatAt', 'lastReportAt']);
    /** @type {Record<string, Entry>} */
    const bots = keepAllowed(/** @type {Record<string, Entry> | undefined} */ (got.get('bots')) ?? {}, allowed);
    const iso = (/** @type {unknown} */ t) => (typeof t === 'number' && Number.isFinite(t) ? new Date(t).toISOString() : null);
    return {
      heartbeatAt: /** @type {number | undefined} */ (got.get('heartbeatAt')) ?? null,
      lastReportAt: /** @type {number | undefined} */ (got.get('lastReportAt')) ?? null,
      bots: Object.entries(bots).map(([bot, e]) => {
        const code = effectiveCode(e.code, e.updatedAt, now, bot), fresh = code === e.code;
        return { bot, code, handoffTo: fresh ? e.handoffTo : null, pr: fresh ? e.pr ?? null : null, updatedAt: iso(e.updatedAt), lastWorkAt: fresh ? iso(e.lastWorkAt) : null };
      }),
    };
  }

  /** Cron: drop anything that isn't a valid code for an allowed bot (including old free-text entries) and mark the heartbeat. @param {ReadonlyArray<string>} allowed @param {number} now */
  async heartbeat(allowed, now) {
    const s = this.ctx.storage;
    await s.put({ bots: keepAllowed((await s.get('bots')) ?? {}, allowed), heartbeatAt: now });
    await s.delete('usage');
  }
}

/** One per client IP: a per-minute request limit, and a block after repeated wrong keys. */
export class Guard extends DurableObject {
  /** @param {number} now @returns {Promise<boolean>} */
  async admit(now) {
    const g = await this.load(now);
    if (now < g.blockedUntil) return false;
    g.count++;
    await this.save(g, now);
    return g.count <= LIMITS.perIpPerMinute;
  }

  /** @param {number} now */
  async fail(now) {
    const g = await this.load(now);
    g.fails = [...g.fails.filter((t) => now - t < LIMITS.failWindowMs), now];
    if (g.fails.length >= LIMITS.failsBeforeBlock) g.blockedUntil = now + LIMITS.blockMs;
    await this.save(g, now);
  }

  /** @param {number} now @returns {Promise<{ minute: number, count: number, fails: number[], blockedUntil: number }>} */
  async load(now) {
    const minute = Math.floor(now / 60_000);
    const g = /** @type {{ minute: number, count: number, fails: number[], blockedUntil: number } | undefined} */ (await this.ctx.storage.get('g')) ?? { minute, count: 0, fails: [], blockedUntil: 0 };
    if (g.minute !== minute) Object.assign(g, { minute, count: 0 });
    return g;
  }

  /** @param {{ blockedUntil: number }} g @param {number} now */
  async save(g, now) {
    await this.ctx.storage.put('g', g);
    await this.ctx.storage.setAlarm(Math.max(now + LIMITS.failWindowMs, g.blockedUntil) + 60_000);
  }

  async alarm() { await this.ctx.storage.deleteAll(); }
}

/** An IPv6 client usually owns a whole /64, so it is limited as one. @param {string} ip */
export function clientKey(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/** @param {Request} request @param {Env} env */
async function postStatus(request, env) {
  const now = Date.now();
  const guard = env.GUARD.get(env.GUARD.idFromName(clientKey(request.headers.get('cf-connecting-ip') || 'unknown')));
  if (!(await guard.admit(now))) return tooMany();
  const text = await readCapped(request);
  if (text === null) return json({ error: 'body is larger than ' + LIMITS.bodyBytes + ' bytes' }, 413);
  const auth = request.headers.get('authorization') || '';
  const team = auth.startsWith('Bearer ') ? await teamForKey(env, auth.slice(7).trim()) : null;
  if (!team) { await guard.fail(now); return json({ error: 'bad or missing key' }, 401); }
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'body must be JSON' }, 400); }
  const parsed = parseReport(body, TEAM_BOTS[team]);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const store = env.STORE.get(env.STORE.idFromName(team));
  if (!(await store.record(parsed.report, now))) return tooMany();
  return json({ ok: true });
}

/** @param {URL} url @param {Env} env */
async function getStatus(url, env) {
  const team = url.searchParams.get('team') || DEFAULT_TEAM;
  if (!Object.hasOwn(TEAM_BOTS, team)) return json({ error: 'unknown team' }, 404, CORS);
  const now = Date.now();
  const v = await env.STORE.get(env.STORE.idFromName(team)).view(TEAM_BOTS[team], now);
  const iso = (/** @type {number | null} */ t) => (t ? new Date(t).toISOString() : null);
  return json({ updatedAt: iso(v.heartbeatAt ?? now), lastReportAt: iso(v.lastReportAt), team, bots: v.bots }, 200, { ...CORS, 'cache-control': 'public, max-age=5' });
}

export default {
  /** @param {Request} request @param {Env} env */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/status.json' && request.method === 'GET') return getStatus(url, env);
    if (url.pathname === '/status' && request.method === 'POST') return postStatus(request, env);
    return new Response('virtual-office-status: GET /status.json, POST /status\n', { status: url.pathname === '/' ? 200 : 404, headers: { 'content-type': 'text/plain' } });
  },
  /** @param {ScheduledController} _controller @param {Env} env @param {ExecutionContext} ctx */
  async scheduled(_controller, env, ctx) {
    const now = Date.now();
    for (const team of Object.keys(TEAM_BOTS)) ctx.waitUntil(env.STORE.get(env.STORE.idFromName(team)).heartbeat(TEAM_BOTS[team], now));
  },
};
