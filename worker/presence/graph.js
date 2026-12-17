// Bulk Teams presence from Microsoft Graph with an app-only (client credentials) token.
// Never throws for Graph trouble: ids whose chunk failed come back in failedUserIds, never as "offline".
import { toPresence } from './map.js';

/** @typedef {import('./map.js').Presence} Presence */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} FetchLike */
/** @typedef {{ tenantId: string, clientId: string, clientSecret: string, fetchImpl?: FetchLike, now?: () => number }} Credentials */
/** @typedef {{ presences: Presence[], failedUserIds: string[], errors: string[] }} PollResult */

export const GRAPH_PRESENCE_URL = 'https://graph.microsoft.com/v1.0/communications/getPresencesByUserId';
export const MAX_IDS_PER_REQUEST = 650;
/** A cached token is replaced this long before Entra says it expires. */
export const TOKEN_EXPIRY_BUFFER_MS = 5 * 60_000;
const MAX_ATTEMPTS = 4;
const MAX_WAIT_MS = 60_000;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @type {Map<string, { token: string, refreshAt: number }>} */
const tokenCache = new Map();

export const clearTokenCache = () => tokenCache.clear();

/** @param {number} ms */
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class GraphError extends Error {}

/**
 * An app-only Graph token, cached in memory until TOKEN_EXPIRY_BUFFER_MS before it expires.
 * @param {Credentials & { forceRefresh?: boolean }} creds @returns {Promise<string>}
 */
export async function getGraphToken({ tenantId, clientId, clientSecret, fetchImpl = fetch, now = Date.now, forceRefresh = false }) {
  const key = `${tenantId}\n${clientId}`;
  const cached = tokenCache.get(key);
  if (!forceRefresh && cached && now() < cached.refreshAt) return cached.token;
  tokenCache.delete(key);
  const res = await fetchImpl(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: 'https://graph.microsoft.com/.default' }).toString(),
  });
  // Error bodies from the token endpoint can echo the client id, so only the status is kept.
  if (!res.ok) throw new GraphError(`token request failed (${res.status})`);
  const body = /** @type {{ access_token?: unknown, expires_in?: unknown }} */ (await res.json().catch(() => ({})));
  const expiresIn = Number(body.expires_in);
  if (typeof body.access_token !== 'string' || body.access_token === '' || !Number.isFinite(expiresIn)) throw new GraphError('token response is malformed');
  tokenCache.set(key, { token: body.access_token, refreshAt: now() + expiresIn * 1000 - TOKEN_EXPIRY_BUFFER_MS });
  return body.access_token;
}

/** Retry-After in ms: whole seconds or an HTTP date, capped at MAX_WAIT_MS. @param {string | null} header @param {number} now @param {number} fallback */
function retryAfterMs(header, now, fallback) {
  if (header === null) return fallback;
  const seconds = Number(header);
  const ms = header.trim() !== '' && Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_WAIT_MS) : fallback;
}

/**
 * Post one chunk, retrying 429 and 5xx with backoff and a 401 once with a fresh token.
 * @param {string[]} ids @param {Required<Credentials>} creds @param {(ms: number) => Promise<void>} sleep @returns {Promise<unknown[]>}
 */
async function postChunk(ids, creds, sleep) {
  let refreshed = false;
  for (let attempt = 1; ; attempt++) {
    const token = await getGraphToken(creds);
    let res;
    try {
      res = await creds.fetchImpl(GRAPH_PRESENCE_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
    } catch {
      if (attempt >= MAX_ATTEMPTS) throw new GraphError('network error');
      await sleep(1000 * 2 ** (attempt - 1));
      continue;
    }
    if (res.status === 401 && !refreshed) {
      refreshed = true;
      await getGraphToken({ ...creds, forceRefresh: true });
      attempt--;
      continue;
    }
    if (res.ok) {
      const body = /** @type {{ value?: unknown }} */ (await res.json().catch(() => ({})));
      if (!Array.isArray(body.value)) throw new GraphError('presence response is malformed');
      return body.value;
    }
    if (!RETRY_STATUSES.has(res.status) || attempt >= MAX_ATTEMPTS) throw new GraphError(`presence request failed (${res.status})`);
    await sleep(retryAfterMs(res.headers.get('retry-after'), creds.now(), 1000 * 2 ** (attempt - 1)));
  }
}

/**
 * Presence for the allow-listed users only. Nothing outside allowedUserIds is sent or returned.
 * @param {Credentials & { allowedUserIds: ReadonlyArray<string>, sleep?: (ms: number) => Promise<void> }} options
 * @returns {Promise<PollResult>}
 */
export async function fetchPresencesByUserIds({ tenantId, clientId, clientSecret, allowedUserIds, fetchImpl = fetch, now = Date.now, sleep = defaultSleep }) {
  const creds = { tenantId, clientId, clientSecret, fetchImpl, now };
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
      result.failedUserIds.push(...chunk);
      result.errors.push(err instanceof GraphError ? err.message : 'unexpected error');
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
