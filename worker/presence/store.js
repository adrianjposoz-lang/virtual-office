// PresenceStore: staff Teams presence in one SQLite Durable Object. Only Entra user ids, codes, times and the daily
// rollups made from them are stored; names stay in the Worker's roster and never reach this object.
import { DurableObject } from 'cloudflare:workers';
import { fetchPresencesByUserIds } from './graph.js';
import { RETENTION_DAYS, addDays, dailyRollup, dayOf, recordTransitions, startOfDay } from './history.js';

/** @typedef {import('./map.js').PresenceCode} PresenceCode */
/** @typedef {import('./history.js').DayRollup} DayRollup */
/** @typedef {Omit<DayRollup, 'userId'>} StaffDay */
/** @typedef {{ tenantId: string, clientId: string, clientSecret: string }} GraphCreds */

/** @param {number} t */
const iso = (t) => new Date(t).toISOString();

/** @param {SqlStorage} sql @param {string} key @returns {string | null} */
const getMeta = (sql, key) => /** @type {{ value: string } | undefined} */ (sql.exec('SELECT value FROM meta WHERE key = ?', key).toArray()[0])?.value ?? null;

/** @param {SqlStorage} sql @returns {number | null} ms of the last poll that got any presence back */
const polledAt = (sql) => { const v = getMeta(sql, 'polled_at'); return v === null ? null : Number(v); };

/** @param {string} day @param {DayRollup} [r] @returns {StaffDay} */
const staffDay = (day, r) => ({ day, firstSeenAt: r?.firstSeenAt ?? null, lastSeenAt: r?.lastSeenAt ?? null, onlineMinutes: r?.onlineMinutes ?? 0, meetingMinutes: r?.meetingMinutes ?? 0, segments: r?.segments ?? [] });

/** A day is closed this long after the next one starts, so a slow last poll still lands in it. */
const CLOSE_GRACE_MS = 10 * 60_000;
/** Five missed polls. Nothing is known across a longer gap, so everyone still online is offline from the poll before it. */
const STALE_AFTER_MS = 10 * 60_000;

/**
 * The same rule as pruneTransitions: keep RETENTION_DAYS local days, today included. Each roster user's newest older
 * row is re-dated to the cutoff so the oldest day knows its starting code; all other older rows and stored days are
 * deleted, as is the `latest` row of anyone off the roster with nothing newer, so removed staff age out. No `since` is
 * older than the cutoff. Idempotent. @param {SqlStorage} sql @param {string} firstDay the oldest day kept @param {string[]} userIds the roster
 */
function prune(sql, firstDay, userIds) {
  const cutoff = startOfDay(firstDay), roster = JSON.stringify(userIds);
  sql.exec(`DELETE FROM transitions WHERE rowid IN (SELECT id FROM (SELECT rowid AS id, user_id, row_number() OVER (PARTITION BY user_id ORDER BY changed_at DESC, rowid DESC) AS n
    FROM transitions WHERE changed_at < ?) WHERE n > 1 OR user_id NOT IN (SELECT value FROM json_each(?)))`, cutoff, roster);
  sql.exec('UPDATE transitions SET changed_at = ? WHERE changed_at < ?', cutoff, cutoff);
  sql.exec('DELETE FROM latest WHERE since < ? AND user_id NOT IN (SELECT value FROM json_each(?))', cutoff, roster);
  sql.exec('UPDATE latest SET since = ? WHERE since < ?', cutoff, cutoff);
  sql.exec('DELETE FROM days WHERE day < ?', firstDay);
}

/**
 * userIds' rollups of one local day: each user's last code before it (one indexed row each) plus the day's changes,
 * counted up to `until`, the last successful poll.
 * @param {SqlStorage} sql @param {string[]} userIds @param {string} day @param {number} until @returns {Map<string, StaffDay>}
 */
function rollupDay(sql, userIds, day, until) {
  const start = startOfDay(day), wanted = new Set(userIds), rows = /** @type {Array<{ user_id: string, code: PresenceCode, changed_at: number }>} */ ([]);
  for (const id of userIds) rows.push(.../** @type {typeof rows} */ (sql.exec('SELECT user_id, code, changed_at FROM transitions WHERE user_id = ? AND changed_at < ? ORDER BY changed_at DESC, rowid DESC LIMIT 1', id, start).toArray()));
  // Filtering ids in SQL would pick the per-user index and a sort, which counts every row read twice.
  const ofDay = /** @type {typeof rows} */ (sql.exec('SELECT user_id, code, changed_at FROM transitions WHERE changed_at >= ? AND changed_at < ? ORDER BY changed_at, rowid', start, startOfDay(addDays(day, 1))).toArray());
  rows.push(...ofDay.filter((r) => wanted.has(r.user_id)));
  const transitions = rows.map((r) => ({ userId: r.user_id, code: r.code, changedAt: iso(r.changed_at) }));
  return new Map(dailyRollup(transitions, day, { until: iso(until) }).map((r) => [r.userId, staffDay(day, r)]));
}

/**
 * Store the served JSON of every finished day from max(closed_through + 1, firstDay) on, for everyone in `latest`, so
 * history reads one row per person per finished day. Idempotent; before any successful poll it only moves closed_through.
 * @param {SqlStorage} sql @param {number} now @param {string} firstDay
 */
function closeDays(sql, now, firstDay) {
  const last = addDays(dayOf(iso(now - CLOSE_GRACE_MS)), -1), through = getMeta(sql, 'closed_through'), until = polledAt(sql);
  const after = through === null ? firstDay : addDays(through, 1), from = after > firstDay ? after : firstDay;
  if (from > last) return;
  if (until !== null) {
    const ids = /** @type {Array<{ user_id: string }>} */ (sql.exec('SELECT user_id FROM latest').toArray()).map((r) => r.user_id);
    for (let day = from; day <= last; day = addDays(day, 1)) {
      const byId = rollupDay(sql, ids, day, until);
      for (const id of ids) sql.exec('INSERT OR REPLACE INTO days VALUES (?, ?, ?)', day, id, JSON.stringify(byId.get(id) ?? staffDay(day)));
    }
  }
  sql.exec("INSERT OR REPLACE INTO meta VALUES ('closed_through', ?)", last);
}

/**
 * One instance ("staff"): a change-only transition log, each user's latest code, each finished day's rollup, the last
 * poll time and the Graph token.
 */
export class PresenceStore extends DurableObject {
  /** @type {{ key: string, result: { updatedAt: number | null, perUser: string[] } } | null} */
  memo = null;

  /** @param {DurableObjectState} ctx @param {Cloudflare.Env} env */
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS transitions (user_id TEXT NOT NULL, code TEXT NOT NULL, changed_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS transitions_changed_at ON transitions (changed_at);
      CREATE INDEX IF NOT EXISTS transitions_user ON transitions (user_id, changed_at);
      CREATE TABLE IF NOT EXISTS latest (user_id TEXT PRIMARY KEY, code TEXT NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS days (day TEXT NOT NULL, user_id TEXT NOT NULL, rollup TEXT NOT NULL, PRIMARY KEY (day, user_id));
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  }

  /**
   * Poll Graph for userIds as of `now` (ms), record only changes, keep the token for the next poll, then prune and
   * close finished days. The summary holds counts and status-only errors, never ids.
   * @param {GraphCreds} creds @param {string[]} userIds @param {number} now
   */
  async poll(creds, userIds, now) {
    const sql = this.ctx.storage.sql, stored = getMeta(sql, 'graph_token');
    /** @type {import('./graph.js').TokenCache} */
    const tokenCache = new Map();
    if (stored !== null) { const { key, token, refreshAt } = JSON.parse(stored); tokenCache.set(key, { token, refreshAt }); }
    const { presences, failedUserIds, errors } = await fetchPresencesByUserIds({ ...creds, allowedUserIds: userIds, tokenCache });
    let changed = 0;
    this.ctx.storage.transactionSync(() => {
      const [key, entry] = [...tokenCache].at(-1) ?? [];
      const token = entry ? JSON.stringify({ key, ...entry }) : null;
      // A slower overlapping poll must not replace the token a newer one already stored.
      if (token !== stored && getMeta(sql, 'graph_token') === stored) {
        if (token === null) sql.exec("DELETE FROM meta WHERE key = 'graph_token'");
        else sql.exec("INSERT OR REPLACE INTO meta VALUES ('graph_token', ?)", token);
      }
      const prev = polledAt(sql);
      // A tick that finishes after a newer one must not overwrite the newer data.
      if (presences.length > 0 && now > (prev ?? 0)) {
        const write = (/** @type {string} */ id, /** @type {PresenceCode} */ code, /** @type {number} */ at) => {
          sql.exec('INSERT INTO transitions VALUES (?, ?, ?)', id, code, at);
          sql.exec('INSERT OR REPLACE INTO latest VALUES (?, ?, ?)', id, code, at);
        };
        if (prev !== null && now - prev > STALE_AFTER_MS) {
          for (const r of /** @type {Array<{ user_id: string }>} */ (sql.exec("SELECT user_id FROM latest WHERE code != 'offline'").toArray())) write(r.user_id, 'offline', prev);
        }
        // Only failedUserIds are unknown: anyone else a successful poll leaves out is offline, as PresenceUnknown is, and
        // so is anyone taken off the roster, so a later re-add doesn't carry their old code across the gap.
        const latest = /** @type {Array<{ user_id: string, code: PresenceCode }>} */ (sql.exec('SELECT user_id, code FROM latest').toArray());
        const reported = new Set([...presences.map((p) => p.userId), ...failedUserIds]);
        const gone = [...userIds.filter((id) => !reported.has(id)), ...latest.map((r) => r.user_id).filter((id) => !userIds.includes(id))];
        const offline = gone.map((userId) => ({ userId, code: /** @type {PresenceCode} */ ('offline') }));
        const { transitions } = recordTransitions(new Map(latest.map((r) => [r.user_id, r.code])), [...presences, ...offline], iso(now));
        for (const t of transitions) write(t.userId, t.code, now);
        sql.exec("INSERT OR REPLACE INTO meta VALUES ('polled_at', ?)", String(now));
        changed = transitions.length;
      }
      const firstDay = addDays(dayOf(iso(now)), 1 - RETENTION_DAYS);
      prune(sql, firstDay, userIds);
      closeDays(sql, now, firstDay);
    });
    return { polled: presences.length, changed, failed: failedUserIds.length, errors: [...new Set(errors)] };
  }

  /** @param {string[]} userIds */
  status(userIds) {
    const sql = this.ctx.storage.sql;
    const rows = /** @type {Array<{ user_id: string, code: PresenceCode, since: number }>} */ (sql.exec('SELECT user_id, code, since FROM latest WHERE user_id IN (SELECT value FROM json_each(?))', JSON.stringify(userIds)).toArray());
    return { updatedAt: polledAt(sql), rows: rows.map((r) => ({ userId: r.user_id, code: r.code, since: r.since })) };
  }

  /**
   * For each of userIds, in order, the JSON array text of its rollups of the `days` local days ending today, oldest
   * first. Closed days are stored text, joined unparsed; only days after closed_through are rolled up here. The last
   * result is reused until the next successful poll or local day, so a repeat reads one row.
   * @param {string[]} userIds @param {number} days @param {number} now
   */
  history(userIds, days, now) {
    const sql = this.ctx.storage.sql, updatedAt = polledAt(sql), today = dayOf(iso(now)), key = JSON.stringify([userIds, days, updatedAt, today]);
    if (this.memo?.key === key) return this.memo.result;
    const dayList = Array.from({ length: days }, (_, i) => addDays(today, i + 1 - days));
    /** @type {Map<string, string>} `${day} ${userId}` -> stored rollup JSON */
    const stored = new Map();
    /** @type {Map<string, Map<string, StaffDay>>} */
    const live = new Map();
    if (updatedAt !== null) {
      const rows = /** @type {Array<{ day: string, user_id: string, rollup: string }>} */ (sql.exec('SELECT day, user_id, rollup FROM days WHERE day >= ? AND user_id IN (SELECT value FROM json_each(?))', dayList[0], JSON.stringify(userIds)).toArray());
      for (const r of rows) stored.set(`${r.day} ${r.user_id}`, r.rollup);
      const closed = getMeta(sql, 'closed_through') ?? '';
      for (const day of dayList) if (day > closed) live.set(day, rollupDay(sql, userIds, day, updatedAt));
    }
    const perUser = userIds.map((id) => `[${dayList.map((day) => stored.get(`${day} ${id}`) ?? JSON.stringify(live.get(day)?.get(id) ?? staffDay(day))).join(',')}]`);
    this.memo = { key, result: { updatedAt, perUser } };
    return this.memo.result;
  }
}
