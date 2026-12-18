// virtual-office-staff: the private staff view, a separate Worker so Cloudflare Access can guard all of it.
// Access signs staff in; this Worker checks Access's JWT again on every request and never serves bot data.
//   /staff, /staff/*            staff    the built staff page (dist-staff/staff)
//   GET /api/staff/status       staff    {updatedAt, staff}
//   GET /api/staff/history[/*]  manager  {entries}
// Secrets: ACCESS_TEAM_DOMAIN (<team>.cloudflareaccess.com), ACCESS_AUD (the Access application's AUD tag), MANAGER_EMAILS (comma-separated).
import { isManager, parseAccessConfig, verifyAccessJwt } from './access.js';

/** @typedef {{ ACCESS_TEAM_DOMAIN?: string, ACCESS_AUD?: string, MANAGER_EMAILS?: string, ASSETS: Fetcher }} Env */
/** @typedef {'staff' | 'manager'} Role */
/** @typedef {{ match: (path: string) => boolean, role: Role, handle: (request: Request, env: Env) => Response | Promise<Response> }} Route */

/** @param {unknown} obj @param {number} [status] */
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
/** @param {number} status @param {string} error */
const fail = (status, error) => json({ error }, status);
/** @param {string} prefix */
const under = (prefix) => (/** @type {string} */ path) => path === prefix || path.startsWith(prefix + '/');
const isStaffPath = (/** @type {string} */ path) => under('/staff')(path) || under('/api/staff')(path);

/** Access only issues this application's token to the staff policy, so any valid token is staff. @type {Record<Role, (env: Env, email: string) => boolean>} */
const HAS_ROLE = { staff: () => true, manager: isManager };

/** @type {ReadonlyArray<Route>} */
const ROUTES = [
  { match: under('/staff'), role: 'staff', handle: (request, env) => env.ASSETS.fetch(request) },
  { match: (path) => path === '/api/staff/status', role: 'staff', handle: () => json({ updatedAt: null, staff: [] }) },
  { match: (path) => path.startsWith('/api/staff/history'), role: 'manager', handle: () => json({ entries: [] }) },
];

/** @param {Request} request @param {Env} env @returns {Promise<Response>} */
async function respond(request, env) {
  const url = new URL(request.url);
  if (!isStaffPath(url.pathname)) return fail(404, 'not found');
  const cfg = parseAccessConfig(env);
  if (!cfg.ok) return fail(503, 'staff access is not configured');
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) return fail(401, 'sign in through Cloudflare Access');
  const who = await verifyAccessJwt(token, cfg, Date.now());
  if (!who.ok) return fail(who.status, who.status === 503 ? 'sign-in cannot be checked right now' : 'sign-in is not valid');
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== url.origin) return fail(403, 'cross-origin requests are not allowed');
  const route = ROUTES.find((r) => r.match(url.pathname));
  if (!route) return fail(404, 'not found');
  if (!HAS_ROLE[route.role](env, who.email)) return fail(403, 'not allowed');
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'method not allowed');
  return route.handle(request, env);
}

/** Asset responses carry their own cache and CORS headers, so every response is rewritten here. @param {Response} r */
function privateResponse(r) {
  const out = new Response(r.body, r);
  for (const name of [...out.headers.keys()]) if (name.startsWith('access-control-')) out.headers.delete(name);
  out.headers.set('cache-control', 'private, no-store');
  return out;
}

export default {
  /** @param {Request} request @param {Env} env */
  async fetch(request, env) {
    return privateResponse(await respond(request, env));
  },
};
