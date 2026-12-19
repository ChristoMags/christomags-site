// Admin "account details": /admin/user/<name> (page) + JSON/CSV endpoints used by it and by the admin panel.
// Shows what the activity log records for one account: time on the site, counts, devices, logins and a full timeline.
// It never shows DM text or the account's own browsing history.
import { view } from './view.js';
import { send, json, esc } from './util.js';
import { page, avatarImg } from './ui.js';
import * as data from './data.js';
import * as ud from './userdata.js';
import * as extras from './extras.js';
import { userSaveBytes } from './saves.js';

const cell = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };

export function insightApi(req, res, url, state) {
  const p = url.pathname, q = url.searchParams;
  if (p === '/admin/api/user') {
    const n = String(q.get('name') || '').toLowerCase(), a = data.listUsers().find((x) => x.name === n);
    if (!a) return json(res, { error: 'No such account' }, 404);
    const pr = data.presence.get(n) || {}, st = ud.statsOf(n), days = [];
    for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toLocaleDateString('en-CA'); days.push({ day: d, ...{ ms: 0, chat: 0, dm: 0, yt: 0 }, ...(st[d] || {}) }); }
    const sum = (k, last) => days.slice(-last).reduce((t, d) => t + (d[k] || 0), 0);
    const play = Object.entries(ud.playtimeOf(n)).map(([game, ms]) => ({ game, ms })).sort((x, y) => y.ms - x.ms).slice(0, 8);
    return json(res, {
      name: n, display: a.display || n, role: a.role, created: a.created, note: a.note || '', online: Date.now() - (pr.seen || 0) < 90e3, seen: pr.seen || 0, doing: pr.d ? `${pr.k}: ${pr.d}` : '', ip: pr.ip || '',
      days, totals: { ms7: sum('ms', 7), ms30: sum('ms', 30), chat30: sum('chat', 30), dm30: sum('dm', 30), yt30: sum('yt', 30), today: days[days.length - 1] },
      play, storage: userSaveBytes(n), ytUsed: data.ytUsed(n), sessions: state.sessionsOf?.(n) || [], ...ud.loginsOf(n),
    });
  }
  if (p === '/admin/api/timeline') {
    const r = data.queryActivity({ user: String(q.get('user') || '').toLowerCase(), kind: q.get('kind') || '', q: q.get('q') || '', before: Number(q.get('before')) || 0, limit: 100 });
    return json(res, { items: r.items, more: r.more, kinds: data.activityKinds() });
  }
  if (p === '/admin/api/export') {
    const r = data.queryActivity({ user: String(q.get('user') || '').toLowerCase(), kind: q.get('kind') || '', q: q.get('q') || '', limit: 10000 });
    const csv = 'time,account,type,detail\r\n' + r.items.map((a) => [new Date(a.t).toISOString(), a.u, a.k, a.d].map(cell).join(',')).join('\r\n') + '\r\n';
    return send(res, 200, '\ufeff' + csv, 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="activity-' + new Date().toISOString().slice(0, 10) + '.csv"' });
  }
  if (p === '/admin/api/adminlog') return json(res, extras.queryAdminLog({ q: q.get('q') || '', before: Number(q.get('before')) || 0, limit: 100 }));
  return false;
}

const CSS = view('account-details.css');

const JS = view('account-details.js');

export function userPage(id, rawName) {
  const n = String(rawName || '').toLowerCase(), a = data.listUsers().find((x) => x.name === n);
  if (!a) return page({ title: 'Not found', id, active: 'admin', body: '<div class="card"><p>No such account. <a href="/admin">Back to admin</a></p></div>' });
  const av = avatarImg(n, 52);
  const body = view('account-details.html', {
  avatar: av || '',
  name: a.display || n,
  adminTag: a.role === 'admin' ? 'admin' : '',
  note: a.note ? `<p class="mu" style="margin:0 0 14px">Note: ${esc(a.note)}</p>` : ''
});
  return page({ title: (a.display || n) + ' · details', id, active: 'admin', head: `<style>${CSS}</style>`, body: body + `<script>${JS.replace('__NAME__', JSON.stringify(n).replace(/</g, '\\u003c'))}</script>` });
}

// /admin/log: what the admin(s) changed, and when.
export function logPage(id) {
  const js = view('admin-log.js');
  const body = view('admin-log.html');
  return page({ title: 'Admin log', id, active: 'admin', head: `<style>${CSS}</style>`, body: body + `<script>${js}</script>` });
}
