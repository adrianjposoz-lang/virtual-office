// Private staff page, served by the virtual-office-staff Worker behind Cloudflare Access. It only reads its own origin.
const line = /** @type {HTMLElement} */ (document.getElementById('status'));

async function load() {
  let r;
  try { r = await fetch('/api/staff/status', { cache: 'no-store' }); } catch { line.textContent = 'Could not load staff status. Reload the page to sign in again.'; return; }
  if (r.status === 401 || r.status === 403) { line.textContent = 'Your sign-in has expired or lacks access. Reload the page to sign in again.'; return; }
  const body = r.ok ? await r.json().catch(() => null) : null;
  if (!body || !Array.isArray(body.staff)) { line.textContent = 'Staff status is unavailable right now.'; return; }
  line.textContent = body.staff.length ? `${body.staff.length} staff online` : 'No live presence yet';
}

load();
