// Change-only presence history and a daily rollup in Central time.
// onlineMinutes is time signed in to Teams (any code but offline). It is not hours worked.

/** @typedef {import('./map.js').PresenceCode} PresenceCode */
/** @typedef {import('./map.js').Presence} Presence */
/** @typedef {{ userId: string, code: PresenceCode, changedAt: string }} Transition */
/** @typedef {{ code: PresenceCode, start: string, end: string }} Segment */
/**
 * @typedef {{ userId: string, day: string, firstSeenAt: string | null, lastSeenAt: string | null,
 *   onlineMinutes: number, meetingMinutes: number, segments: Segment[] }} DayRollup
 */

export const TIME_ZONE = 'America/Chicago';
export const RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * The transitions one poll adds: one per user whose code differs from lastCodes. Repeating a poll adds nothing.
 * Users missing from the poll (for example in failedUserIds) keep their last code.
 * @param {ReadonlyMap<string, PresenceCode>} lastCodes @param {ReadonlyArray<Presence>} presences @param {string} changedAt
 * @returns {{ transitions: Transition[], lastCodes: Map<string, PresenceCode> }}
 */
export function recordTransitions(lastCodes, presences, changedAt) {
  const next = new Map(lastCodes);
  /** @type {Transition[]} */
  const transitions = [];
  for (const { userId, code } of presences) {
    if (next.get(userId) === code) continue;
    next.set(userId, code);
    transitions.push({ userId, code, changedAt });
  }
  return { transitions, lastCodes: next };
}

/** Each user's latest code, rebuilt from stored transitions (for a fresh start). @param {ReadonlyArray<Transition>} transitions */
export function latestCodes(transitions) {
  /** @type {Map<string, Transition>} */
  const latest = new Map();
  for (const t of transitions) {
    const prev = latest.get(t.userId);
    if (!prev || Date.parse(t.changedAt) >= Date.parse(prev.changedAt)) latest.set(t.userId, t);
  }
  return new Map([...latest].map(([userId, t]) => [userId, t.code]));
}

/** @type {Map<string, Intl.DateTimeFormat>} */
const formats = new Map();
/** @param {string} timeZone */
function formatFor(timeZone) {
  let f = formats.get(timeZone);
  if (!f) formats.set(timeZone, (f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })));
  return f;
}

/** How far the zone's wall clock is ahead of UTC at instant t. @param {number} t @param {string} timeZone */
function offsetMs(t, timeZone) {
  const p = Object.fromEntries(formatFor(timeZone).formatToParts(new Date(t)).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** The instant a local calendar day starts. @param {string} day YYYY-MM-DD @param {string} [timeZone] */
export function startOfDay(day, timeZone = TIME_ZONE) {
  const wall = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (Number.isNaN(wall) || addDays(day, 0) !== day) throw new RangeError('day must be a real YYYY-MM-DD date');
  return wall - offsetMs(wall - offsetMs(wall, timeZone), timeZone);
}

/** The local calendar day (YYYY-MM-DD) an instant falls on. @param {string} at ISO time @param {string} [timeZone] */
export function dayOf(at, timeZone = TIME_ZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

/** @param {string} day @param {number} n */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** @param {number} t */
const iso = (t) => new Date(t).toISOString();

/**
 * One rollup per user with any known presence during the local day. A code carries over from earlier days.
 * Pass `until` (the last successful poll) so a stale code isn't counted past it.
 * @param {ReadonlyArray<Transition>} transitions @param {string} day YYYY-MM-DD in timeZone
 * @param {{ until?: string, timeZone?: string }} [options] @returns {DayRollup[]}
 */
export function dailyRollup(transitions, day, { until, timeZone = TIME_ZONE } = {}) {
  const dayStart = startOfDay(day, timeZone);
  const end = Math.min(startOfDay(addDays(day, 1), timeZone), until === undefined ? Infinity : Date.parse(until));
  /** @type {Map<string, Array<{ code: PresenceCode, at: number }>>} */
  const byUser = new Map();
  for (const t of transitions) {
    const at = Date.parse(t.changedAt);
    if (at >= end) continue;
    const list = byUser.get(t.userId) ?? [];
    list.push({ code: t.code, at });
    byUser.set(t.userId, list);
  }
  /** @type {DayRollup[]} */
  const out = [];
  for (const [userId, list] of byUser) {
    list.sort((a, b) => a.at - b.at);
    /** @type {Array<{ code: PresenceCode, start: number, end: number }>} */
    const spans = [];
    list.forEach(({ code, at }, i) => {
      const start = Math.max(at, dayStart), stop = i + 1 < list.length ? list[i + 1].at : end;
      if (stop <= start) return;
      const last = spans.at(-1);
      if (last && last.code === code && last.end === start) last.end = stop;
      else spans.push({ code, start, end: stop });
    });
    if (spans.length === 0) continue;
    const online = spans.filter((s) => s.code !== 'offline');
    const minutes = (/** @type {typeof spans} */ ss) => Math.round(ss.reduce((sum, s) => sum + s.end - s.start, 0) / 60_000);
    out.push({
      userId,
      day,
      firstSeenAt: online.length ? iso(online[0].start) : null,
      lastSeenAt: online.length ? iso(/** @type {typeof spans[number]} */ (online.at(-1)).end) : null,
      onlineMinutes: minutes(online),
      meetingMinutes: minutes(spans.filter((s) => s.code === 'in_meeting')),
      segments: spans.map((s) => ({ code: s.code, start: iso(s.start), end: iso(s.end) })),
    });
  }
  return out;
}

/**
 * Keep only the last retentionDays local days, today included, so every retained day is whole and nothing is older
 * than retentionDays. Each user's last code from before the cutoff is kept, re-dated to the cutoff, so the oldest
 * day knows where it started and an unchanged poll after a restart records nothing. Running it twice changes nothing.
 * @param {ReadonlyArray<Transition>} transitions @param {{ now: string, retentionDays?: number, timeZone?: string }} options
 * @returns {Transition[]}
 */
export function pruneTransitions(transitions, { now, retentionDays = RETENTION_DAYS, timeZone = TIME_ZONE }) {
  const cutoff = startOfDay(addDays(dayOf(now, timeZone), 1 - retentionDays), timeZone);
  /** @type {Map<string, Transition>} */
  const before = new Map();
  /** @type {Transition[]} */
  const kept = [];
  for (const t of transitions) {
    const at = Date.parse(t.changedAt);
    if (at >= cutoff) kept.push(t);
    else if (!before.has(t.userId) || at >= Date.parse(/** @type {Transition} */ (before.get(t.userId)).changedAt)) before.set(t.userId, t);
  }
  const carried = [...before.values()].map((t) => ({ userId: t.userId, code: t.code, changedAt: iso(cutoff) }));
  return [...carried, ...kept];
}
