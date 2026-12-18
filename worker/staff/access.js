// Cloudflare Access JWT checks for the staff Worker. Web Crypto only; fails closed.

/** @typedef {{ ok: true, teamDomain: string, aud: string } | { ok: false }} AccessConfig */
/** @typedef {{ ok: true, email: string } | { ok: false, status: 403 | 503 }} Verdict */
/** @typedef {{ at: number, checkedAt: number, keys: Promise<Map<string, CryptoKey>>, refetch?: Promise<Map<string, CryptoKey>> }} Jwks */

export const MAX_TOKEN_LENGTH = 8192;
export const JWKS_TTL_MS = 10 * 60_000;
export const KID_REFETCH_MS = 60_000;
const TEAM_DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.cloudflareaccess\.com$/;
const SEGMENT = /^[A-Za-z0-9_-]+$/;
const AUD = SEGMENT;
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
/** @type {Verdict} */
const DENY = { ok: false, status: 403 };
/** @type {Verdict} */
const UNAVAILABLE = { ok: false, status: 503 };

/** @param {{ ACCESS_TEAM_DOMAIN?: string, ACCESS_AUD?: string }} env @returns {AccessConfig} */
export function parseAccessConfig(env) {
  const teamDomain = (env.ACCESS_TEAM_DOMAIN ?? '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  const aud = (env.ACCESS_AUD ?? '').trim();
  return TEAM_DOMAIN.test(teamDomain) && AUD.test(aud) ? { ok: true, teamDomain, aud } : { ok: false };
}

/** ASCII-only, so a look-alike such as U+212A KELVIN SIGN never folds into a manager's address. @param {string} s */
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
/** @param {{ MANAGER_EMAILS?: string }} env @returns {Set<string>} */
export const managerEmails = (env) => new Set((env.MANAGER_EMAILS ?? '').split(',').map((e) => asciiLower(e.trim())).filter(Boolean));
/** @param {{ MANAGER_EMAILS?: string }} env @param {string} email */
export const isManager = (env, email) => managerEmails(env).has(asciiLower(email));

/** @param {string} s @returns {Uint8Array | null} */
function base64url(s) {
  try { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); } catch { return null; }
}

/** @param {string} s @returns {Record<string, unknown> | null} */
function jsonSegment(s) {
  const bytes = base64url(s);
  try {
    const v = bytes && JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

/** @type {Map<string, Jwks>} */
const jwksCache = new Map();
export const clearJwksCache = () => jwksCache.clear();

/** @param {string} teamDomain @returns {Promise<Map<string, CryptoKey>>} rejects when the certs can't be fetched or read */
async function fetchKeys(teamDomain) {
  const r = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5_000) });
  if (!r.ok) throw new Error(`certs returned ${r.status}`);
  const body = /** @type {{ keys?: unknown }} */ (await r.json());
  if (!Array.isArray(body?.keys)) throw new Error('certs have no keys');
  const keys = new Map();
  for (const k of body.keys) {
    if (k?.kty !== 'RSA' || typeof k.kid !== 'string') continue;
    try { keys.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e }, RS256, false, ['verify'])); } catch { /* skip a key that can't be imported */ }
  }
  return keys;
}

/** Caches the in-flight fetch so concurrent requests share it; a failed fetch is not kept. @param {string} teamDomain @param {number} now */
function loadJwks(teamDomain, now) {
  /** @type {Jwks} */
  const entry = { at: now, checkedAt: now, keys: fetchKeys(teamDomain) };
  jwksCache.set(teamDomain, entry);
  entry.keys.catch(() => { if (jwksCache.get(teamDomain) === entry) jwksCache.delete(teamDomain); });
  return entry.keys;
}

/** An unknown kid refetches at most once per KID_REFETCH_MS, concurrent requests share that refetch, and a failed refetch keeps the cached set. @param {string} teamDomain @param {string} kid @param {number} now */
async function keyFor(teamDomain, kid, now) {
  const cached = jwksCache.get(teamDomain);
  if (!cached || now - cached.at >= JWKS_TTL_MS) return (await loadJwks(teamDomain, now)).get(kid);
  const key = (await cached.keys).get(kid);
  if (key) return key;
  if (!cached.refetch && now - cached.checkedAt >= KID_REFETCH_MS) {
    cached.checkedAt = now;
    cached.refetch = fetchKeys(teamDomain).then((keys) => { Object.assign(cached, { at: now, keys: Promise.resolve(keys) }); return keys; }).finally(() => { cached.refetch = undefined; });
  }
  return (await (cached.refetch ?? cached.keys)).get(kid);
}

/**
 * Checks a Cf-Access-Jwt-Assertion against the team's Access certs. Never throws.
 * @param {string} token @param {{ teamDomain: string, aud: string }} cfg @param {number} nowMs @returns {Promise<Verdict>}
 */
export async function verifyAccessJwt(token, cfg, nowMs) {
  const parts = token.length <= MAX_TOKEN_LENGTH ? token.split('.') : [];
  if (parts.length !== 3 || !parts.every((p) => SEGMENT.test(p))) return DENY;
  const header = jsonSegment(parts[0]), claims = jsonSegment(parts[1]), signature = base64url(parts[2]);
  if (!header || !claims || !signature || header.alg !== 'RS256' || typeof header.kid !== 'string') return DENY;
  let key;
  try { key = await keyFor(cfg.teamDomain, header.kid, nowMs); } catch { return UNAVAILABLE; }
  if (!key) return DENY;
  let signed = false;
  try { signed = await crypto.subtle.verify(RS256.name, key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)); } catch { /* treated as unsigned */ }
  const now = nowMs / 1000, aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!signed || claims.iss !== `https://${cfg.teamDomain}` || !aud.includes(cfg.aud)) return DENY;
  if (typeof claims.exp !== 'number' || !(claims.exp > now)) return DENY;
  if (claims.nbf !== undefined && !(typeof claims.nbf === 'number' && claims.nbf <= now)) return DENY;
  if (typeof claims.email !== 'string' || claims.email === '') return DENY;
  return { ok: true, email: claims.email };
}
