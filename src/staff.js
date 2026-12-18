// Staff Teams presence, as served by the Worker's /api/staff/status and /api/staff/history.
// Names and roles only ever arrive at runtime from those replies; nothing about real staff lives in the repo.

/** @typedef {'available' | 'busy' | 'in_meeting' | 'away' | 'offline'} PresenceCode */
/** @typedef {{ slug: string, name: string, role: string, code: PresenceCode, since: string | null }} StaffMember */
/** @typedef {{ code: PresenceCode, start: string, end: string }} Segment */
/** @typedef {{ day: string, firstSeenAt: string | null, lastSeenAt: string | null, onlineMinutes: number, meetingMinutes: number, segments: Segment[] }} StaffDay */
/** @typedef {{ slug: string, name: string, role: string, days: StaffDay[] }} StaffHistory */

/**
 * Each code: its label and colour, the pose a figure takes (a bot state: 'working' types, 'meeting' takes a meeting chair)
 * and where the figure goes.
 * @type {Readonly<Record<PresenceCode, { label: string, color: string, state: string, place: 'desk' | 'meeting' | 'away' | 'hidden' }>>}
 */
export const PRESENCE = Object.freeze({
  available:  { label: 'Available', color: '#5bbf74', state: 'idle', place: 'desk' },
  busy:       { label: 'Busy', color: '#e0605a', state: 'working', place: 'desk' },
  in_meeting: { label: 'In a meeting', color: '#9a7fe0', state: 'meeting', place: 'meeting' },
  away:       { label: 'Away', color: '#e8aa3c', state: 'away', place: 'away' },
  offline:    { label: 'Offline', color: '#8b8f98', state: 'offline', place: 'hidden' },
});
export const TIME_ZONE = 'America/Chicago';

const SLUG = /^[a-z0-9-]{1,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
/** @param {unknown} v @returns {v is PresenceCode} */
const isCode = (v) => typeof v === 'string' && Object.hasOwn(PRESENCE, v);
/** @param {unknown} v @returns {v is number} */
const isMinutes = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1500;
/** @param {unknown} v */
const text = (v) => (typeof v === 'string' && v.length <= 80 ? v.trim() : '');

/** Name, role and slug of one entry, or null when it isn't a valid person. @param {unknown} e */
function person(e) {
  if (!isObject(e) || typeof e.slug !== 'string' || !SLUG.test(e.slug) || !text(e.name)) return null;
  return { slug: e.slug, name: text(e.name), role: text(e.role) };
}
/** @template {{ slug: string }} T @param {Array<T | null>} list @returns {T[]} */
function unique(list) {
  const seen = new Set();
  return /** @type {T[]} */ (list.filter((p) => p && !seen.has(p.slug) && seen.add(p.slug)));
}
/** @param {unknown} v @returns {string | null} */
const timeOrNull = (v) => (isTime(v) ? v : null);

/** Every valid person in a /api/staff/status reply. Someone Teams hasn't answered for yet counts as offline. @param {unknown} reply */
export function parseStaffStatus(reply) {
  const list = isObject(reply) && Array.isArray(reply.staff) ? reply.staff : [];
  const staff = unique(list.map((e) => {
    const p = person(e);
    return p && { ...p, code: isCode(/** @type {any} */ (e).code) ? /** @type {PresenceCode} */ (/** @type {any} */ (e).code) : 'offline', since: timeOrNull(/** @type {any} */ (e).since) };
  }));
  return { updatedAt: isObject(reply) ? timeOrNull(reply.updatedAt) : null, staff: /** @type {StaffMember[]} */ (staff) };
}

/** @param {unknown} d @returns {StaffDay | null} */
function staffDay(d) {
  if (!isObject(d) || typeof d.day !== 'string' || !DAY.test(d.day) || !isMinutes(d.onlineMinutes) || !isMinutes(d.meetingMinutes)) return null;
  const segments = (Array.isArray(d.segments) ? d.segments : [])
    .filter((s) => isObject(s) && isCode(s.code) && isTime(s.start) && isTime(s.end) && Date.parse(s.end) > Date.parse(s.start))
    .map((s) => ({ code: s.code, start: s.start, end: s.end }));
  return { day: d.day, firstSeenAt: timeOrNull(d.firstSeenAt), lastSeenAt: timeOrNull(d.lastSeenAt), onlineMinutes: d.onlineMinutes, meetingMinutes: d.meetingMinutes, segments };
}

/** Every valid person and day in a /api/staff/history reply; days come back newest first. @param {unknown} reply */
export function parseStaffHistory(reply) {
  const list = isObject(reply) && Array.isArray(reply.staff) ? reply.staff : [];
  const staff = unique(list.map((e) => {
    const p = person(e);
    const days = p && Array.isArray(/** @type {any} */ (e).days) ? /** @type {unknown[]} */ (/** @type {any} */ (e).days).map(staffDay).filter((d) => d !== null) : [];
    return p && { ...p, days: days.sort((a, b) => (a.day < b.day ? 1 : -1)) };
  }));
  return { updatedAt: isObject(reply) ? timeOrNull(reply.updatedAt) : null, staff: /** @type {StaffHistory[]} */ (staff) };
}

const clock = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });
const parts = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' });

/** "8:05 AM", Central time, or a dash. @param {string | null} iso */
export const timeCT = (iso) => (iso ? clock.format(new Date(iso)) : '\u2013');
const dayCT = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });
/** "8:05 AM", or "Tue, Dec 15, 8:05 AM" when it wasn't today in Central time. @param {string} iso @param {number} now */
export const sinceCT = (iso, now) => {
  const day = dayCT.format(new Date(iso));
  return day === dayCT.format(new Date(now)) ? timeCT(iso) : `${dayLabel(day)}, ${timeCT(iso)}`;
};
/** Online hours as decimal hours, "7.5". @param {number} minutes */
export const hours = (minutes) => (minutes / 60).toFixed(1);
/** "1 h 20 m", "45 m" or "0 m". @param {number} minutes */
export function duration(minutes) {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h ? `${h} h ${m} m` : `${m} m`;
}
/** "Thu, Dec 17" for a YYYY-MM-DD day. @param {string} day */
export const dayLabel = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

/** The instant a Central day (YYYY-MM-DD) starts: midnight is 05:00 or 06:00 UTC. @param {string} day */
export const midnightCT = (day) => /** @type {number} */ ([5, 6].map((h) => Date.parse(`${day}T0${h}:00:00Z`)).find((t) => {
  const p = Object.fromEntries(parts.formatToParts(t).map(({ type, value }) => [type, Number(value)]));
  return p.hour % 24 === 0 && p.minute === 0;
}));
/** @param {string} day */
const nextDay = (day) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * Where each segment sits on the day's bar, as percentages of the time from that midnight to the next.
 * Elapsed time, not wall clock, so 23- and 25-hour days have no gaps or overlaps.
 * @param {ReadonlyArray<Segment>} segments @param {string} day
 */
export function timeline(segments, day) {
  const from = midnightCT(day), length = midnightCT(nextDay(day)) - from;
  const at = (/** @type {string} */ iso) => Math.min(100, Math.max(0, ((Date.parse(iso) - from) / length) * 100));
  return segments.map((s) => ({ code: s.code, left: at(s.start), width: at(s.end) - at(s.start) })).filter((s) => s.width > 0);
}

/** A stable look for a figure, picked from the slug so the same person always looks the same. @param {string} slug */
export function lookFor(slug) {
  let h = 2166136261;
  for (const ch of slug) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const pick = (/** @type {any[]} */ a, /** @type {number} */ k) => a[(h >>> k) % a.length];
  const hs = pick(['short', 'bob', 'long', 'ponytail', 'bun', 'buzz', 'curly'], 0), g = ['bob', 'long', 'ponytail', 'bun'].includes(hs) ? 'f' : 'm';
  return {
    g, hs, skin: pick(['#f1d3b5', '#e6c09a', '#c68b5e', '#9a6240', '#6e4129', '#f4dcc6'], 3), hair: pick(['#1a1a1f', '#2a1c14', '#5a3a22', '#b3452a', '#c9a050', '#6b4226'], 6),
    outfit: pick(['#3b6fb5', '#4e8a5a', '#8a5a3a', '#7b5ea7', '#2d7a8a', '#c9703b', '#5a6478'], 9), os: g === 'f' ? pick(['blouse-skirt', 'dress'], 12) : pick(['shirt', 'hoodie'], 12),
    skirt: '#3d4a63', acc: ['lanyard'],
  };
}
