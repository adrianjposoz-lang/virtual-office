import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JWKS_TTL_MS, KID_REFETCH_MS, MAX_TOKEN_LENGTH, clearJwksCache } from '../access.js';
import worker from '../index.js';

const env = /** @type {import('../index.js').Env} */ (/** @type {unknown} */ (bindings));
const BASE = 'https://virtual-office-staff.example.workers.dev';
const TEAM = 'example-team.cloudflareaccess.com', AUD = 'test-aud-0000', KID = 'test-kid-1';
const CERTS_URL = `https://${TEAM}/cdn-cgi/access/certs`;
const STAFF = 'staff-001@example.com', MANAGER = 'manager@example.com';
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

/** @type {CryptoKeyPair} */ let signer;
/** @type {CryptoKeyPair} */ let stranger;
/** @type {{ keys: Array<Record<string, unknown>> }} */ let certs;
/** @type {import('vitest').MockInstance<typeof fetch>} */ let certsFetch;

const nowS = () => Math.floor(Date.now() / 1000);
const b64url = (/** @type {Uint8Array} */ bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const segment = (/** @type {object} */ o) => b64url(new TextEncoder().encode(JSON.stringify(o)));

/** A signed Access-style JWT. header and claims override valid defaults; an undefined value drops the field. @param {{ header?: object, claims?: object, key?: CryptoKey }} [o] */
async function token({ header = {}, claims = {}, key = signer.privateKey } = {}) {
  const body = `${segment({ alg: 'RS256', kid: KID, typ: 'JWT', ...header })}.${segment({ iss: `https://${TEAM}`, aud: [AUD], email: STAFF, iat: nowS(), exp: nowS() + 3600, ...claims })}`;
  return `${body}.${b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body))))}`;
}

/** @param {string} path @param {{ jwt?: string, method?: string, headers?: Record<string, string>, env?: import('../index.js').Env }} [o] */
const call = (path, o = {}) => worker.fetch(new Request(BASE + path, { method: o.method, headers: { ...(o.jwt && { 'cf-access-jwt-assertion': o.jwt }), ...o.headers } }), o.env ?? env);

/** Every response is private and grants no CORS. @param {Response} r @param {number} status */
function expectPrivate(r, status) {
  expect(r.status).toBe(status);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect([...r.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([]);
}

/** Error bodies are only {error}: no token, email or claim. @param {Response} r @param {number} status */
async function expectError(r, status) {
  expectPrivate(r, status);
  const text = await r.text();
  expect(Object.keys(JSON.parse(text))).toEqual(['error']);
  expect(text).not.toMatch(/@|eyJ|example-team|test-aud/);
}

beforeAll(async () => {
  const pair = () => /** @type {Promise<CryptoKeyPair>} */ (crypto.subtle.generateKey(RSA, true, ['sign', 'verify']));
  [signer, stranger] = await Promise.all([pair(), pair()]);
  const { n, e } = /** @type {JsonWebKey} */ (await crypto.subtle.exportKey('jwk', signer.publicKey));
  certs = { keys: [{ kid: KID, kty: 'RSA', alg: 'RS256', use: 'sig', n, e }] };
});

beforeEach(() => {
  clearJwksCache();
  certsFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(certs));
});

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('not signed in', () => {
  it.each(['/staff/', '/staff/assets/anything.js', '/api/staff/status', '/api/staff/history', '/api/staff/nope'])('401s %s', async (path) => {
    await expectError(await call(path), 401);
    await expectError(await call(path, { method: 'POST' }), 401);
    expect(certsFetch).not.toHaveBeenCalled();
  });
});

describe('invalid tokens', () => {
  it.each([
    ['a signature from another key with the same kid', () => token({ key: stranger.privateKey })],
    ['a payload swapped under a valid signature', async () => { const [h, , s] = (await token()).split('.'); return `${h}.${(await token({ claims: { email: MANAGER } })).split('.')[1]}.${s}`; }],
    ['an expired token', () => token({ claims: { exp: nowS() - 60 } })],
    ['no exp', () => token({ claims: { exp: undefined } })],
    ['a future nbf', () => token({ claims: { nbf: nowS() + 600 } })],
    ['another audience', () => token({ claims: { aud: ['other-aud'] } })],
    ['another issuer', () => token({ claims: { iss: 'https://other-team.cloudflareaccess.com' } })],
    ['alg none', () => token({ header: { alg: 'none' } })],
    ['alg none without a signature', async () => (await token({ header: { alg: 'none' } })).replace(/[^.]+$/, '')],
    ['alg HS256', () => token({ header: { alg: 'HS256' } })],
    ['no kid', () => token({ header: { kid: undefined } })],
    ['an unknown kid', () => token({ header: { kid: 'forged-kid' } })],
    ['no email', () => token({ claims: { email: undefined } })],
    ['an empty email', () => token({ claims: { email: '' } })],
    ['garbage', async () => 'not-a-token'],
    ['segments that are not JSON', async () => 'a.b.c'],
    ['four segments', async () => `${await token()}.AAAA`],
    ['a token over the length cap', () => token({ claims: { pad: 'x'.repeat(MAX_TOKEN_LENGTH) } })],
  ])('403s %s', async (_name, make) => {
    await expectError(await call('/api/staff/status', { jwt: await make() }), 403);
  });

  it.each(['https://evil.example', 'null', 'http://virtual-office-staff.example.workers.dev'])('403s a valid token sent from origin %s', async (origin) => {
    await expectError(await call('/api/staff/status', { jwt: await token(), headers: { origin } }), 403);
  });

  it('still 401s a foreign origin that sends no token', async () => {
    await expectError(await call('/api/staff/status', { headers: { origin: 'https://evil.example' } }), 401);
  });
});

describe('signed in', () => {
  it('serves the built staff page and its assets, with a self-only CSP', async () => {
    const jwt = await token(), r = await call('/staff/', { jwt, headers: { origin: BASE } });
    expectPrivate(r, 200);
    const html = await r.text();
    expect(html).toContain('<title>Staff office</title>');
    expect(html).toMatch(/http-equiv="Content-Security-Policy" content="[^"]*connect-src 'self';/);
    expect(html).not.toMatch(/githubusercontent|workers\.dev/);
    const js = await call(/** @type {string} */ (html.match(/src="(\/staff\/assets\/[^"]+\.js)"/)?.[1]), { jwt });
    expectPrivate(js, 200);
    expect(js.headers.get('content-type')).toMatch(/javascript/);
  });

  it('serves the status stub to staff', async () => {
    const r = await call('/api/staff/status', { jwt: await token() });
    expectPrivate(r, 200);
    expect(await r.json()).toEqual({ updatedAt: null, staff: [] });
  });

  it.each([['aud as a string', { aud: AUD }], ['aud among others', { aud: ['other-aud', AUD] }], ['a past nbf', { nbf: nowS() - 60 }]])('accepts %s', async (_name, claims) => {
    expectPrivate(await call('/api/staff/status', { jwt: await token({ claims }) }), 200);
  });

  it('404s unknown staff API paths and 405s writes', async () => {
    const jwt = await token();
    await expectError(await call('/api/staff/nope', { jwt }), 404);
    await expectError(await call('/api/staff', { jwt }), 404);
    await expectError(await call('/api/staff/status', { jwt, method: 'POST' }), 405);
    await expectError(await call('/staff/', { jwt, method: 'DELETE' }), 405);
  });
});

describe('manager routes', () => {
  it.each(['/api/staff/history', '/api/staff/history/2026-12-01', '/api/staff/history.json'])('403s staff on %s', async (path) => {
    await expectError(await call(path, { jwt: await token() }), 403);
  });

  it.each(['MANAGER@example.COM', 'manager@example.com', 'Other-Manager@Example.com'])('serves history to %s', async (email) => {
    for (const path of ['/api/staff/history', '/api/staff/history/2026-12-01']) {
      const r = await call(path, { jwt: await token({ claims: { email } }) });
      expectPrivate(r, 200);
      expect(await r.json()).toEqual({ entries: [] });
    }
  });

  it('403s a look-alike address that only Unicode case folding would match', async () => {
    await expectError(await call('/api/staff/history', { jwt: await token({ claims: { email: '\u212Aate@example.com' } }), env: { ...env, MANAGER_EMAILS: 'kate@example.com' } }), 403);
  });

  it.each([undefined, '', ' , '])('403s everyone when MANAGER_EMAILS is %j', async (MANAGER_EMAILS) => {
    await expectError(await call('/api/staff/history', { jwt: await token({ claims: { email: MANAGER } }), env: { ...env, MANAGER_EMAILS } }), 403);
  });
});

describe('configuration', () => {
  it.each([
    ['no team domain', { ACCESS_TEAM_DOMAIN: undefined }],
    ['a blank team domain', { ACCESS_TEAM_DOMAIN: ' ' }],
    ['a team domain that is not Access', { ACCESS_TEAM_DOMAIN: 'example.com' }],
    ['a look-alike team domain', { ACCESS_TEAM_DOMAIN: `${TEAM}.example.net` }],
    ['a team domain with a path', { ACCESS_TEAM_DOMAIN: `https://${TEAM}/certs` }],
    ['a team domain over http', { ACCESS_TEAM_DOMAIN: `http://${TEAM}` }],
    ['a team domain that is only a hyphen', { ACCESS_TEAM_DOMAIN: '-.cloudflareaccess.com' }],
    ['no AUD', { ACCESS_AUD: undefined }],
    ['a blank AUD', { ACCESS_AUD: '  ' }],
    ['an AUD that is a URL', { ACCESS_AUD: `https://${TEAM}` }],
    ['an AUD list', { ACCESS_AUD: `${AUD},other-aud` }],
  ])('503s with %s, with or without a valid token', async (_name, patch) => {
    const jwt = await token({ claims: { email: MANAGER } });
    for (const path of ['/staff/', '/api/staff/status', '/api/staff/history']) {
      await expectError(await call(path, { env: { ...env, ...patch } }), 503);
      await expectError(await call(path, { jwt, env: { ...env, ...patch } }), 503);
    }
    expect(certsFetch).not.toHaveBeenCalled();
  });

  it.each([`https://Example-Team.cloudflareaccess.com/`, `${TEAM}/`, ` https://${TEAM} `])('accepts the team domain written as %j', async (ACCESS_TEAM_DOMAIN) => {
    expectPrivate(await call('/api/staff/status', { jwt: await token(), env: { ...env, ACCESS_TEAM_DOMAIN } }), 200);
    expect(certsFetch.mock.calls[0][0]).toBe(CERTS_URL);
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('network down'))],
    ['a 500', async () => new Response('down', { status: 500 })],
    ['a body that is not JSON', async () => new Response('<html>', { status: 200 })],
    ['JSON without keys', async () => Response.json({ nope: [] })],
  ])('503s when the certs fetch hits %s, and does not cache it', async (_name, impl) => {
    certsFetch.mockImplementationOnce(impl);
    await expectError(await call('/api/staff/status', { jwt: await token() }), 503);
    expectPrivate(await call('/api/staff/status', { jwt: await token() }), 200);
    expect(certsFetch).toHaveBeenCalledTimes(2);
  });
});

describe('certs cache', () => {
  it('fetches the certs once for concurrent and later requests, until the TTL', async () => {
    const jwt = await token();
    for (const r of await Promise.all([call('/api/staff/status', { jwt }), call('/staff/', { jwt })])) expectPrivate(r, 200);
    expectPrivate(await call('/api/staff/status', { jwt }), 200);
    expect(certsFetch.mock.calls.map((c) => c[0])).toEqual([CERTS_URL]);
    vi.setSystemTime(Date.now() + JWKS_TTL_MS);
    expectPrivate(await call('/api/staff/status', { jwt: await token() }), 200);
    expect(certsFetch).toHaveBeenCalledTimes(2);
  });

  it('refetches for unknown kids at most once a minute, picks up a new key, and keeps the set when a refetch fails', async () => {
    const forged = () => token({ header: { kid: `forged-${crypto.randomUUID()}` } });
    expectPrivate(await call('/api/staff/status', { jwt: await token() }), 200);
    for (let i = 0; i < 5; i++) await expectError(await call('/api/staff/status', { jwt: await forged() }), 403);
    expect(certsFetch).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + KID_REFETCH_MS);
    certs = { keys: [...certs.keys, { ...certs.keys[0], kid: 'test-kid-2' }] };
    expectPrivate(await call('/api/staff/status', { jwt: await token({ header: { kid: 'test-kid-2' } }) }), 200);
    for (let i = 0; i < 5; i++) await expectError(await call('/api/staff/status', { jwt: await forged() }), 403);
    expect(certsFetch).toHaveBeenCalledTimes(2);

    vi.setSystemTime(Date.now() + KID_REFETCH_MS);
    certsFetch.mockImplementationOnce(() => Promise.reject(new TypeError('network down')));
    await expectError(await call('/api/staff/status', { jwt: await forged() }), 503);
    expectPrivate(await call('/api/staff/status', { jwt: await token() }), 200);
    expect(certsFetch).toHaveBeenCalledTimes(3);
  });

  it('lets concurrent requests share one unknown-kid refetch, whether it succeeds or fails', async () => {
    expectPrivate(await call('/api/staff/status', { jwt: await token() }), 200);
    vi.setSystemTime(Date.now() + KID_REFETCH_MS);
    const kid = `rotated-${crypto.randomUUID()}`;
    certs = { keys: [...certs.keys, { ...certs.keys[0], kid }] };
    const rotated = await token({ header: { kid } });
    for (const r of await Promise.all([call('/api/staff/status', { jwt: rotated }), call('/api/staff/status', { jwt: rotated })])) expectPrivate(r, 200);
    expect(certsFetch).toHaveBeenCalledTimes(2);

    vi.setSystemTime(Date.now() + KID_REFETCH_MS);
    certsFetch.mockImplementationOnce(() => Promise.reject(new TypeError('network down')));
    const unknown = await token({ header: { kid: `unknown-${crypto.randomUUID()}` } });
    for (const r of await Promise.all([call('/api/staff/status', { jwt: unknown }), call('/api/staff/status', { jwt: unknown })])) await expectError(r, 503);
    expect(certsFetch).toHaveBeenCalledTimes(3);
  });
});

describe('not a staff path', () => {
  it.each(['/', '/status.json', '/status.json?team=adrian', '/status', '/staffing', '/api/staffing', '/favicon.ico'])('404s %s without bot data, even signed in', async (path) => {
    await expectError(await call(path, { jwt: await token() }), 404);
    expect(certsFetch).not.toHaveBeenCalled();
  });
});
