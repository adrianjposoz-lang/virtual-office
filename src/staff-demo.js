// Made-up staff for local dev (?staff=demo) and tests. Never bundled into the production build.
import { TIME_ZONE } from './staff.js';

/** @type {ReadonlyArray<{ slug: string, name: string, role: string, code: import('./staff.js').PresenceCode }>} */
export const DEMO_STAFF = [
  { slug: 'alex-rivera', name: 'Alex Rivera', role: 'Office manager', code: 'available' },
  { slug: 'jordan-patel', name: 'Jordan Patel', role: 'Sales lead', code: 'busy' },
  { slug: 'sam-chen', name: 'Sam Chen', role: 'Account manager', code: 'in_meeting' },
  { slug: 'taylor-brooks', name: 'Taylor Brooks', role: 'Field technician', code: 'away' },
  { slug: 'morgan-lee', name: 'Morgan Lee', role: 'Bookkeeper', code: 'offline' },
  { slug: 'casey-nguyen', name: 'Casey Nguyen', role: 'Marketing coordinator', code: 'in_meeting' },
  { slug: 'riley-kim', name: 'Riley Kim', role: 'Support specialist', code: 'busy' },
];

const H = 3_600_000;
/** A /api/staff/status reply. @param {number} now */
export const demoStatus = (now) => ({
  updatedAt: new Date(now - 40_000).toISOString(),
  staff: DEMO_STAFF.map((p, i) => ({ ...p, since: new Date(now - (i + 1) * 0.4 * H).toISOString() })),
});

/** A /api/staff/history?days=30 reply: weekdays online roughly 8 to 5 with a meeting and a break, weekends offline. @param {number} now */
export function demoHistory(now) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(now));
  const days = Array.from({ length: 30 }, (_, k) => new Date(Date.parse(`${today}T12:00:00Z`) - (29 - k) * 24 * H).toISOString().slice(0, 10));
  return {
    updatedAt: new Date(now - 40_000).toISOString(),
    timeZone: TIME_ZONE,
    days: 30,
    staff: DEMO_STAFF.map(({ slug, name, role }, i) => ({ slug, name, role, days: days.map((day, k) => demoDay(day, i, k, now)) })),
  };
}

/** @param {string} day @param {number} i @param {number} k @param {number} now */
function demoDay(day, i, k, now) {
  const midnight = Date.parse(`${day}T06:00:00Z`), weekend = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
  const at = (/** @type {number} */ h) => Math.min(now, midnight + h * H);
  const start = 7.5 + ((i + k) % 4) * 0.25, stop = 16.5 + ((i + 2 * k) % 5) * 0.25;
  /** @type {Array<[import('./staff.js').PresenceCode, number]>} */
  const blocks = [['available', 1.5 + ((i + k) % 3) * 0.5], ['in_meeting', 1 + (i % 2) * 0.5], ['busy', 1.25], ['away', 0.75], ['available', 1.5], ['busy', 24]];
  let t = start;
  const plan = weekend || (i === 4 && k % 3 === 0) ? [] : blocks.map(([code, h]) => ({ code, start: t, end: (t = Math.min(stop, t + h)) }));
  const online = plan.map((s) => ({ code: s.code, start: at(s.start), end: at(s.end) })).filter((s) => s.end > s.start);
  const minutes = (/** @type {typeof online} */ ss) => Math.round(ss.reduce((n, s) => n + s.end - s.start, 0) / 60_000);
  const segments = online.length ? [{ code: 'offline', start: midnight, end: online[0].start }, ...online, { code: 'offline', start: online.at(-1)?.end ?? 0, end: Math.min(now, midnight + 24 * H) }] : [{ code: 'offline', start: midnight, end: Math.min(now, midnight + 24 * H) }];
  const iso = (/** @type {number} */ t) => new Date(t).toISOString();
  return {
    day, firstSeenAt: online.length ? iso(online[0].start) : null, lastSeenAt: online.length ? iso(/** @type {any} */ (online.at(-1)).end) : null,
    onlineMinutes: minutes(online.filter((s) => s.code !== 'offline')), meetingMinutes: minutes(online.filter((s) => s.code === 'in_meeting')),
    segments: segments.filter((s) => s.end > s.start).map((s) => ({ code: s.code, start: iso(s.start), end: iso(s.end) })),
  };
}
