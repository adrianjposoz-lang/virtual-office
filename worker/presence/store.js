// PresenceStore: staff Teams presence in one SQLite Durable Object. Only Entra user ids, codes and times are stored;
// names stay in the Worker's roster and never reach this object.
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

/**
 * The same rule as pruneTransitions: keep RETENTION_DAYS local days, today included. Each user's newest older row is
 * re-dated to the cutoff so the oldest day knows its starting code; the user's other older rows are deleted. Idempotent.
 * @param {SqlStorage} sql @param {number} now
 */
function prune(sql, now) {
  const cutoff = startOfDay(addDays(dayOf(iso(now)), 1 - RETENTION_DAYS));
  sql.exec(`DELETE FROM transitions WHERE rowid IN (SELECT id FROM (SELECT rowid AS id, row_number() OVER (PARTITION BY user_id ORDER BY changed_at DESC, rowid DESC) AS n
    FROM transitions WHERE changed_at < ?) WHERE n > 1)`, cutoff);
  sql.exec('UPDATE transitions SET changed_at = ? WHERE changed_at < ?', cutoff, cutoff);
}

/** One instance ("staff"): a change-only transition log, each user's latest code, the last poll time and the Graph token. */
export class PresenceStore extends DurableObject {
  /** @param {DurableObjectState} ctx @param {Cloudflare.Env} env */
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS transitions (user_id TEXT NOT NULL, code TEXT NOT NULL, changed_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS transitions_changed_at ON transitions (changed_at);
      CREATE TABLE IF NOT EXISTS latest (user_id TEXT PRIMARY KEY, code TEXT NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  }

  /**
   * Poll Graph for userIds as of `now` (ms), record only changes, keep the token for the next poll, then prune.
   * The summary holds counts and status-only errors, never ids.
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
      if (token !== stored) {
        if (token === null) sql.exec("DELETE FROM meta WHERE key = 'graph_token'");
        else sql.exec("INSERT OR REPLACE INTO meta VALUES ('graph_token', ?)", token);
      }
      // A tick that finishes after a newer one must not overwrite the newer data.
      if (presences.length > 0 && now > Number(getMeta(sql, 'polled_at'))) {
        const latest = /** @type {Array<{ user_id: string, code: PresenceCode }>} */ (sql.exec('SELECT user_id, code FROM latest').toArray());
        const { transitions } = recordTransitions(new Map(latest.map((r) => [r.user_id, r.code])), presences, iso(now));
        for (const t of transitions) {
          sql.exec('INSERT INTO transitions VALUES (?, ?, ?)', t.userId, t.code, now);
          sql.exec('INSERT OR REPLACE INTO latest VALUES (?, ?, ?)', t.userId, t.code, now);
        }
        sql.exec("INSERT OR REPLACE INTO meta VALUES ('polled_at', ?)", String(now));
        changed = transitions.length;
      }
      prune(sql, now);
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
   * For each of userIds, in order, a rollup of each of the `days` local days ending today, oldest first.
   * Runs here rather than in the Worker, whose CPU limit is far lower.
   * @param {string[]} userIds @param {number} days @param {number} now
   */
  history(userIds, days, now) {
    const sql = this.ctx.storage.sql, updatedAt = polledAt(sql), today = dayOf(iso(now));
    const dayList = Array.from({ length: days }, (_, i) => addDays(today, i + 1 - days));
    if (updatedAt === null) return { updatedAt, perUser: userIds.map(() => dayList.map((day) => staffDay(day))) };
    const rows = /** @type {Array<{ user_id: string, code: PresenceCode, changed_at: number }>} */ (sql.exec('SELECT user_id, code, changed_at FROM transitions WHERE user_id IN (SELECT value FROM json_each(?)) ORDER BY changed_at, rowid', JSON.stringify(userIds)).toArray());
    const transitions = rows.map((r) => ({ userId: r.user_id, code: r.code, changedAt: iso(r.changed_at) }));
    const byDay = dayList.map((day) => new Map(dailyRollup(transitions, day, { until: iso(updatedAt) }).map((r) => [r.userId, r])));
    return { updatedAt, perUser: userIds.map((id) => dayList.map((day, i) => staffDay(day, byDay[i].get(id)))) };
  }
}
