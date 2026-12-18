// The staff roster panel and the 30-day history drawer. Plain DOM, text only: names arrive from the Worker at runtime.
import { PRESENCE, dayLabel, duration, hours, parseStaffHistory, timeCT, timeline } from './staff.js';

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
/** @param {string} code */
const dot = (code) => { const d = el('span', 'dot'); d.style.background = PRESENCE[/** @type {keyof typeof PRESENCE} */ (code)].color; return d; };

/**
 * The roster panel, grouped by the five presence codes. Hidden while the list is empty.
 * @param {() => void} onHistory
 */
export function staffPanel(onHistory) {
  const root = el('section'); root.id = 'staff'; root.hidden = true;
  const head = el('h4', '', 'Staff \u00b7 Teams'), updated = el('span', 'upd'), body = el('div'), button = el('button', '', '30-day history');
  head.append(updated);
  head.onclick = () => { body.hidden = !body.hidden; };
  button.onclick = onHistory;
  root.append(head, body, button);
  document.getElementById('left')?.append(root);   // under the status note, however many lines it wraps to
  if (innerWidth < 1600 || innerHeight < 1000) body.hidden = true;   // on smaller screens the open list would cover the staff desks
  return {
    /** @param {ReadonlyArray<import('./staff.js').StaffMember>} staff @param {string | null} updatedAt */
    render(staff, updatedAt) {
      root.hidden = staff.length === 0;
      updated.textContent = updatedAt ? ' \u00b7 updated ' + timeCT(updatedAt) + ' CT' : '';
      body.textContent = '';
      for (const [code, p] of Object.entries(PRESENCE)) {
        const people = staff.filter((s) => s.code === code), group = el('div', 'grp');
        group.append(dot(code), document.createTextNode(`${p.label} (${people.length})`));
        if (people.length) group.append(el('div', 'who', people.map((s) => s.name).join(', ')));
        body.append(group);
      }
    },
  };
}

const CAVEAT = 'Online hours are time signed in to Teams, not hours worked. Mobile or field work can show as Away or Offline, and calendar blocks count as In a meeting.';

/**
 * The history drawer. It fetches only when opened, never on the status poll.
 * @param {() => Promise<unknown>} fetchHistory
 */
export function historyDrawer(fetchHistory) {
  const root = el('aside'); root.id = 'history'; root.hidden = true;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Staff accountability, last 30 days');
  const close = el('button', 'close', '\u00d7'); close.setAttribute('aria-label', 'Close');
  const head = el('header'); head.append(el('h3', '', 'Staff accountability \u00b7 last 30 days'), close);
  const content = el('div', 'content');
  root.append(head, el('p', 'caveat', CAVEAT), content);
  document.body.append(root);
  /** @type {HTMLElement | null} */ let opener = null;
  /** @type {ReturnType<typeof parseStaffHistory>['staff']} */ let staff = [];
  let picked = '', request = 0;

  function hide() { root.hidden = true; request++; opener?.focus(); }
  close.onclick = hide;
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) hide(); });

  function show() {
    content.textContent = '';
    if (!staff.length) { content.append(el('p', 'msg', 'No staff history yet.')); return; }
    const tabs = el('div', 'tabs');
    for (const s of staff) {
      const t = el('button', s.slug === picked ? 'on' : '', s.name);
      t.onclick = () => { picked = s.slug; show(); };
      tabs.append(t);
    }
    const person = staff.find((s) => s.slug === picked) ?? staff[0];
    const online = person.days.reduce((n, d) => n + d.onlineMinutes, 0), meeting = person.days.reduce((n, d) => n + d.meetingMinutes, 0);
    const summary = el('p', 'summary', `${person.role ? person.role + ' \u00b7 ' : ''}${person.days.length} days: ${hours(online)} online hours, ${duration(meeting)} in meetings or calls, online on ${person.days.filter((d) => d.onlineMinutes > 0).length} days`);
    const legend = el('div', 'legend');
    for (const [code, p] of Object.entries(PRESENCE)) legend.append(dot(code), document.createTextNode(p.label + ' '));
    const table = el('table'), headRow = el('tr');
    for (const h of ['Day', 'First seen', 'Last seen', 'Online hours', 'Meeting / call', 'Timeline (CT, midnight to midnight)']) headRow.append(el('th', '', h));
    table.append(headRow);
    for (const d of person.days) {
      const row = el('tr'), bar = el('div', 'bar');
      for (const s of timeline(d.segments, d.day)) {
        const seg = el('span');
        seg.style.left = s.left + '%'; seg.style.width = s.width + '%'; seg.style.background = PRESENCE[s.code].color;
        bar.append(seg);
      }
      bar.title = d.segments.filter((s) => s.code !== 'offline').map((s) => `${PRESENCE[s.code].label} ${timeCT(s.start)}\u2013${timeCT(s.end)}`).join('\n');
      const cell = el('td'); cell.append(bar);
      row.append(el('td', '', dayLabel(d.day)), el('td', '', timeCT(d.firstSeenAt)), el('td', '', timeCT(d.lastSeenAt)), el('td', 'num', hours(d.onlineMinutes)), el('td', 'num', duration(d.meetingMinutes)), cell);
      table.append(row);
    }
    content.append(tabs, summary, legend, table);
  }

  return {
    async open() {
      if (!root.contains(document.activeElement)) opener = /** @type {HTMLElement | null} */ (document.activeElement);
      root.hidden = false; close.focus();
      content.textContent = ''; content.append(el('p', 'msg', 'Loading\u2026'));
      const mine = ++request;
      try {
        const parsed = parseStaffHistory(await fetchHistory());
        if (mine !== request) return;
        staff = parsed.staff;
        if (!staff.some((s) => s.slug === picked)) picked = staff[0]?.slug ?? '';
        show();
      } catch {
        if (mine !== request) return;
        content.textContent = '';
        const retry = el('button', '', 'Try again'); retry.onclick = () => this.open();
        content.append(el('p', 'msg', 'Could not load the history.'), retry);
      }
    },
  };
}
