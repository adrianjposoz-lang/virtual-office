// Bulk Teams presence from Microsoft Graph with an app-only (client credentials) token.
// Never throws for Graph trouble: ids whose chunk failed come back in failedUserIds, never as "offline".
import { toPresence } from './map.js';

/** @typedef {import('./map.js').Presence} Presence */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} FetchLike */
/** @typedef {Map<string, { token: string, refreshAt: number }>} TokenCache */
/** @typedef {{ tenantId: string, clientId: string, clientSecret: string, fetchImpl?: FetchLike, now?: () => number, tokenCache?: TokenCache }} Credentials */
/** @typedef {{ presences: Presence[], failedUserIds: string[], errors: string[] }} PollResult */

export const GRAPH_PRESENCE_URL = 'https://graph.microsoft.com/v1.0/communications/getPresencesByUserId';
export const MAX_IDS_PER_REQUEST = 650;
/** A cached token is replaced this long before Entra says it expires. */
export const TOKEN_EXPIRY_BUFFER_MS = 5 * 60_000;
/** A longer Retry-After ends the poll: the rest of the ids are reported failed rather than sent early. */
export const MAX_WAIT_MS = 60_000;
const MAX_ATTEMPTS = 4;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @type {TokenCache} */
const memoryTokenCache = new Map();

export const clearTokenCache = () => memoryTokenCache.clear();

/** @param {number} ms */
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Messages carry only a status: Entra and Graph error bodies can echo ids.
class GraphError extends Error {
  /** @param {string} message @param {{ retryable?: boolean, throttled?: boolean, retryAfter?: string | null }} [info] */
  constructor(message, { retryable = false, throttled = false, retryAfter = null } = {}) {
    super(message);
    this.retryable = retryable;
    this.throttled = throttled;
    this.retryAfter = retryAfter;
  }
}

/** @param {string} what @param {Response} res */
const httpError = (what, res) => new GraphError(`${what} failed (${res.status})`, { retryable: RETRY_STATUSES.has(res.status), throttled: res.status === 429, retryAfter: res.headers.get('retry-after') });

/** @param {Response} res @returns {Promise<Record<string, unknown>>} */
async function jsonObject(res) {
  const body = await res.json().catch(() => null);
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {};
}

/**
 * An app-only Graph token, cached (in memory unless tokenCache is given) until TOKEN_EXPIRY_BUFFER_MS before it expires.
 * @param {Credentials & { forceRefresh?: boolean }} creds @returns {Promise<string>}
 */
export async function getGraphToken({ tenantId, clientId, clientSecret, fetchImpl = fetch, now = Date.now, tokenCache = memoryTokenCache, forceRefresh = false }) {
  const key = `${tenantId}\n${clientId}`;
  const cached = tokenCache.get(key);
  if (!forceRefresh && cached && now() < cached.refreshAt) return cached.token;
  tokenCache.delete(key);
  const res = await fetchImpl(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: 'https://graph.microsoft.com/.default' }).toString(),
  });
  if (!res.ok) throw httpError('token request', res);
  const { access_token: token, expires_in: expiresIn } = await jsonObject(res);
  if (typeof token !== 'string' || token === '' || typeof expiresIn !== 'number' || !(expiresIn > 0)) throw new GraphError('token response is malformed');
  tokenCache.set(key, { token, refreshAt: now() + expiresIn * 1000 - TOKEN_EXPIRY_BUFFER_MS });
  return token;
}

/** Retry-After in ms (whole seconds or an HTTP date), or the fallback when absent or unreadable. @param {string | null} header @param {number} now @param {number} fallback */
function retryAfterMs(header, now, fallback) {
  if (header === null || header.trim() === '') return fallback;
  const ms = /^\d+$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.max(ms, 0) : fallback;
}

/**
 * Post one chunk. Transient failures (network, 429, 5xx, from Graph or the token endpoint) are retried with backoff
 * or Retry-After; a 401 is retried once with a fresh token.
 * @param {string[]} ids @param {Required<Credentials>} creds @param {(ms: number) => Promise<void>} sleep @returns {Promise<unknown[]>}
 */
async function postChunk(ids, creds, sleep) {
  const { fetchImpl } = creds;
  let refreshed = false, forceRefresh = false;
  for (let attempt = 1; ; attempt++) {
    let res, failure;
    try {
      const token = await getGraphToken({ ...creds, forceRefresh });
      forceRefresh = false;
      res = await fetchImpl(GRAPH_PRESENCE_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
    } catch (err) {
      failure = err instanceof GraphError ? err : new GraphError('network error', { retryable: true });
    }
    if (res?.status === 401 && !refreshed) {
      refreshed = forceRefresh = true;
      attempt--;
      continue;
    }
    if (res?.ok) {
      const { value } = await jsonObject(res);
      if (!Array.isArray(value)) throw new GraphError('presence response is malformed');
      return value;
    }
    failure ??= httpError('presence request', /** @type {Response} */ (res));
    if (!failure.retryable || attempt >= MAX_ATTEMPTS) throw failure;
    const wait = retryAfterMs(failure.retryAfter, creds.now(), 1000 * 2 ** (attempt - 1));
    if (wait > MAX_WAIT_MS) throw failure;
    await sleep(wait);
  }
}

/**
 * Presence for the allow-listed users only. Nothing outside allowedUserIds is sent or returned.
 * @param {Credentials & { allowedUserIds: ReadonlyArray<string>, sleep?: (ms: number) => Promise<void> }} options
 * @returns {Promise<PollResult>}
 */
export async function fetchPresencesByUserIds({ tenantId, clientId, clientSecret, allowedUserIds, fetchImpl = fetch, now = Date.now, tokenCache = memoryTokenCache, sleep = defaultSleep }) {
  const creds = { tenantId, clientId, clientSecret, fetchImpl, now, tokenCache };
  /** @type {Map<string, string>} lowercased id -> id as the caller wrote it */
  const allowed = new Map();
  /** @type {PollResult} */
  const result = { presences: [], failedUserIds: [], errors: [] };
  for (const id of allowedUserIds) {
    if (typeof id === 'string' && GUID.test(id)) { if (!allowed.has(id.toLowerCase())) allowed.set(id.toLowerCase(), id); }
    else result.errors.push('skipped an allow-list entry that is not a user id');
  }
  const ids = [...allowed.values()];
  const seen = new Set();
  for (let i = 0; i < ids.length; i += MAX_IDS_PER_REQUEST) {
    const chunk = ids.slice(i, i + MAX_IDS_PER_REQUEST);
    let value;
    try {
      value = await postChunk(chunk, creds, sleep);
    } catch (err) {
      result.errors.push(err instanceof GraphError ? err.message : 'unexpected error');
      if (err instanceof GraphError && err.throttled) {
        result.failedUserIds.push(...ids.slice(i));
        break;
      }
      result.failedUserIds.push(...chunk);
      continue;
    }
    const sent = new Set(chunk.map((id) => id.toLowerCase()));
    for (const raw of value) {
      const presence = toPresence(raw);
      if (!presence) continue;
      const key = presence.userId.toLowerCase();
      if (!sent.has(key) || seen.has(key)) continue;
      seen.add(key);
      result.presences.push({ userId: /** @type {string} */ (allowed.get(key)), code: presence.code });
    }
  }
  return result;
}
