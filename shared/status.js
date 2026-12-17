// The only status wording the office can ever show. Bots send a code; nobody sends text.
// from: 'bot' = bots may send it, 'system' = the Worker may serve it, 'page' = the page sets it itself, 'demo' = Simulate Work only.
import { CLOUD_SLOTS } from './teams.js';

/** @typedef {'working' | 'waiting' | 'error' | 'idle' | 'meeting'} State */
/** @typedef {{ state: State, text: string, from: 'bot' | 'system' | 'page' | 'demo' }} CodeInfo */

/** @type {Readonly<Record<string, CodeInfo>>} */
export const CODES = Object.freeze({
  working:          { state: 'working', text: 'Working on a task', from: 'bot' },
  reviewing:        { state: 'working', text: 'Reviewing a file', from: 'bot' },
  drafting:         { state: 'working', text: 'Drafting a document', from: 'bot' },
  messaging:        { state: 'working', text: 'Preparing a message', from: 'bot' },
  researching:      { state: 'working', text: 'Researching', from: 'bot' },
  building:         { state: 'working', text: 'Building or fixing something', from: 'bot' },
  testing:          { state: 'working', text: 'Running tests', from: 'bot' },
  auditing:         { state: 'working', text: 'Running an audit', from: 'bot' },
  updating_records: { state: 'working', text: 'Updating records', from: 'bot' },
  scheduling:       { state: 'working', text: 'Updating the calendar', from: 'bot' },
  handing_off:      { state: 'working', text: 'Handing work to another bot', from: 'bot' },
  waiting_approval: { state: 'waiting', text: 'Waiting for approval', from: 'bot' },
  waiting_answer:   { state: 'waiting', text: 'Waiting for an answer', from: 'bot' },
  waiting_review:   { state: 'waiting', text: 'Waiting for a review', from: 'bot' },
  error:            { state: 'error', text: 'Hit a problem', from: 'bot' },
  error_login:      { state: 'error', text: 'A connection lost its login', from: 'bot' },
  error_blocked:    { state: 'error', text: 'Blocked, needs help', from: 'bot' },
  idle:             { state: 'idle', text: 'Idle', from: 'bot' },
  done:             { state: 'idle', text: 'Finished a task', from: 'bot' },
  in_meeting:       { state: 'meeting', text: 'In a meeting', from: 'bot' },
  quiet:            { state: 'idle', text: 'Quiet for a while', from: 'system' },
  no_report:        { state: 'idle', text: 'No report yet', from: 'page' },
  demo_coffee:      { state: 'working', text: 'Grabbing a coffee', from: 'demo' },
  demo_break:       { state: 'idle', text: 'Taking a short break', from: 'demo' },
  demo_research:    { state: 'working', text: 'Checking the research screens', from: 'demo' },
});

/** A status older than this turns into "quiet". Idle never expires. */
export const TTL_MS = Object.freeze({ working: 10 * 60_000, waiting: 4 * 3_600_000, error: 2 * 3_600_000, meeting: 4 * 3_600_000 });
/** A cloud slot older than this turns into "quiet" whatever its code, idle included. */
export const SLOT_TTL_MS = 2 * 3_600_000;
/** The only extra a cloud slot may send: repo short name and PR number, e.g. "leadbase #159". */
export const PR_LABEL = /^[a-z0-9-]{1,30} #\d{1,6}$/;

const REPORT_KEYS = new Set(['bot', 'code', 'handoffTo', 'pr']);
const FEED_ENTRY_KEYS = new Set(['bot', 'code', 'handoffTo', 'updatedAt']);
const FEED_KEYS = new Set(['updatedAt', 'lastReportAt', 'bots']);

/** @param {unknown} code @param {ReadonlyArray<CodeInfo['from']>} from */
const isCode = (code, from) => typeof code === 'string' && Object.hasOwn(CODES, code) && from.includes(CODES[code].from);
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v */
const isTime = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v) && !Number.isNaN(Date.parse(v));

/** Wording for a code, or null when the page must not show anything. @param {unknown} code @returns {string | null} */
export function lineFor(code) {
  return typeof code === 'string' && Object.hasOwn(CODES, code) ? CODES[code].text : null;
}

/** @param {string} code @returns {State} */
export const stateOf = (code) => CODES[code].state;

/** @param {unknown} bot */
export const isCloudSlot = (bot) => typeof bot === 'string' && CLOUD_SLOTS.includes(bot);
/** @param {unknown} bot @param {unknown} pr */
const isPrLabel = (bot, pr) => isCloudSlot(bot) && typeof pr === 'string' && PR_LABEL.test(pr);

/**
 * Parse one bot report: exactly {bot, code, handoffTo?}, plus pr? for cloud slots only, nothing else.
 * @param {unknown} body @param {ReadonlyArray<string>} bots this team's allowed bot slugs
 * @returns {{ ok: true, report: { bot: string, code: string, handoffTo: string | null, pr: string | null } } | { ok: false, error: string }}
 */
export function parseReport(body, bots) {
  if (!isObject(body)) return { ok: false, error: 'body must be a JSON object' };
  const extra = Object.keys(body).filter((k) => !REPORT_KEYS.has(k));
  if (extra.length) return { ok: false, error: 'only bot, code and handoffTo are allowed' };
  const { bot, code, handoffTo, pr } = body;
  if (typeof bot !== 'string' || !bots.includes(bot)) return { ok: false, error: 'bot is not on this team' };
  if (!isCode(code, ['bot'])) return { ok: false, error: 'code is not on the list' };
  if (handoffTo != null && (typeof handoffTo !== 'string' || handoffTo === bot || !bots.includes(handoffTo))) return { ok: false, error: 'handoffTo must be another bot on this team' };
  if (Object.hasOwn(body, 'pr') && !isPrLabel(bot, pr)) return { ok: false, error: 'pr is only for cloud slots, as "repo #123"' };
  return { ok: true, report: { bot, code: /** @type {string} */ (code), handoffTo: /** @type {string | null} */ (handoffTo ?? null), pr: /** @type {string | null} */ (pr ?? null) } };
}

/**
 * The code to show now: stale statuses turn into "quiet". Cloud slots also go quiet after SLOT_TTL_MS.
 * @param {string} code @param {number} updatedAt @param {number} now @param {string} [bot]
 */
export function effectiveCode(code, updatedAt, now, bot) {
  const ttl = /** @type {Record<string, number | undefined>} */ (TTL_MS)[stateOf(code)] ?? Infinity;
  return now - updatedAt > (isCloudSlot(bot) ? Math.min(ttl, SLOT_TTL_MS) : ttl) ? 'quiet' : code;
}

/**
 * The page's gate: keep only entries for known bots with a known code, and only the fields the page uses.
 * A feed with no recognised reports (empty, or an old or foreign format) counts as no feed, so the page falls back.
 * Stale entries expire here too, so the status-branch fallback ages like the Worker feed.
 * @param {unknown} feed @param {ReadonlyArray<string>} bots @param {number} now
 * @returns {{ updatedAt: number | null, lastReportAt: number | null, bots: Array<FeedEntry> } | null}
 * @typedef {{ bot: string, code: string, handoffTo: string | null, pr: string | null, updatedAt: number | null, lastWorkAt: number | null }} FeedEntry
 */
export function parseFeed(feed, bots, now) {
  if (!isObject(feed) || !Array.isArray(feed.bots)) return null;
  const time = (/** @type {unknown} */ v) => (isTime(v) ? Date.parse(/** @type {string} */ (v)) : null);
  const out = [], seen = new Set();
  for (const e of feed.bots.slice(0, 200)) {
    if (!isObject(e) || typeof e.bot !== 'string' || !bots.includes(e.bot) || seen.has(e.bot) || !isCode(e.code, ['bot', 'system'])) continue;
    seen.add(e.bot);
    const updatedAt = time(e.updatedAt), code = updatedAt === null ? /** @type {string} */ (e.code) : effectiveCode(/** @type {string} */ (e.code), updatedAt, now, e.bot);
    const fresh = code === e.code;
    const to = fresh && typeof e.handoffTo === 'string' && bots.includes(e.handoffTo) && e.handoffTo !== e.bot ? e.handoffTo : null;
    out.push({ bot: e.bot, code, handoffTo: to, pr: fresh && isPrLabel(e.bot, e.pr) ? /** @type {string} */ (e.pr) : null, updatedAt, lastWorkAt: fresh ? time(e.lastWorkAt) : null });
  }
  if (out.length === 0) return null;
  return { updatedAt: time(feed.updatedAt), lastReportAt: time(feed.lastReportAt), bots: out };
}

/**
 * Strict check for a status.json file (the status-branch feed). Returns the problems; empty means valid.
 * @param {unknown} feed @param {ReadonlyArray<string>} bots @returns {string[]}
 */
export function checkFeedFile(feed, bots) {
  if (!isObject(feed)) return ['file must be a JSON object'];
  // Messages never repeat values from the file: CI logs are public.
  const problems = Object.keys(feed).some((k) => !FEED_KEYS.has(k)) ? ['file has unexpected top-level fields'] : [];
  if (!isTime(feed.updatedAt)) problems.push('updatedAt must be a date');
  if (feed.lastReportAt != null && !isTime(feed.lastReportAt)) problems.push('lastReportAt must be a date');
  if (!Array.isArray(feed.bots)) return [...problems, 'bots must be a list'];
  const seen = new Set();
  feed.bots.forEach((e, i) => {
    if (!isObject(e)) return problems.push(`bots[${i}] must be an object`);
    if (seen.has(e.bot)) problems.push(`bots[${i}].bot appears more than once`);
    seen.add(e.bot);
    if (Object.keys(e).some((k) => !FEED_ENTRY_KEYS.has(k))) problems.push(`bots[${i}] has unexpected fields`);
    if (typeof e.bot !== 'string' || !bots.includes(e.bot)) problems.push(`bots[${i}].bot is not a known bot`);
    if (!isCode(e.code, ['bot', 'system'])) problems.push(`bots[${i}].code is not on the list`);
    if (e.handoffTo != null && (typeof e.handoffTo !== 'string' || !bots.includes(e.handoffTo))) problems.push(`bots[${i}].handoffTo is not a known bot`);
    if (e.updatedAt != null && !isTime(e.updatedAt)) problems.push(`bots[${i}].updatedAt must be a date`);
  });
  return problems;
}
