// Admin panel: /admin (page) + /admin/api/* (JSON)
import { view } from './view.js';
import { healthPage, healthApi } from './health.js';
import { send, json, readJson, esc } from './util.js';
import { page } from './ui.js';
import crypto from 'node:crypto';
import * as data from './data.js';
import { deleteSaves, renameSaves } from './saves.js';
import { validWebhook } from './discord.js';
import * as ud from './userdata.js';
import { dataPage, apiFiles, apiFile } from './adminfiles.js';
import { insightApi, userPage, logPage } from './insight.js';
import * as extras from './extras.js';

export const state = { shutdown: false, kick: () => {}, dropSse: () => {}, dropNonAdmin: () => {} }; // server.js fills these in

function snapshot() {
  const now = Date.now(), S = data.settings();
  const accounts = data.listUsers().map((a) => {
    const p = data.presence.get(a.name) || {};
    const limit = a.role === 'admin' || a.ytUnlimited ? null : (a.ytDailyLimit ?? S.ytDailyLimit);
    return { name: a.name, display: a.display || a.name, role: a.role, perms: a.perms, block: a.block, ytUnlimited: a.ytUnlimited, ytDailyLimit: a.ytDailyLimit, noteMax: a.noteMax, noteChars: a.noteChars, note: a.note, created: a.created,
      online: now - (p.seen || 0) < 90e3, seen: p.seen || 0, doing: p.d ? `${p.k}: ${p.d}` : '', doingT: p.t || 0, ip: p.ip || '', dev: state.deviceOf?.(a.name) || '', ytUsed: data.ytUsed(a.name), ytLimit: limit };
  });
  const guests = [...data.presence.entries()].filter(([n, p]) => p.guest && now - (p.seen || 0) < 30 * 60e3).map(([n, p]) => ({ name: n, seen: p.seen, ip: p.ip, doing: p.d ? `${p.k}: ${p.d}` : '', online: now - p.seen < 90e3 }));
  const gblocks = Object.keys(S.guestBlocks || {}).filter((ip) => data.guestBlockOf(ip)).map((ip) => ({ ip, until: S.guestBlocks[ip] }));
  return { now, stale: state.stale?.() || false, shutdown: state.shutdown, settings: S, gblocks, accounts, guests, activity: data.recentActivity(120), pending: data.listPending(), invites: extras.listInvites(), suggestions: extras.allSuggestions().slice(0, 100), requests: extras.allRequests().slice(0, 80), movieRequests: extras.allMovieRequests().slice(0, 80) };
}

// Records every successful admin action in the admin log (never passwords, keys or webhook addresses).
function describe(act, j, name) {
  const t = (v) => String(v ?? '').slice(0, 70);
  if (act === 'update') return name + ': ' + Object.entries(j.patch || {}).map(([k, v]) => k === 'perms' ? Object.entries(v).map(([f, b]) => `${f} ${b ? 'on' : 'off'}`).join(', ') : k === 'block' ? 'block ' + JSON.stringify(v) : `${k}=${t(v)}`).join('; ');
  if (act === 'settings') return Object.keys(j).map((k) => k === 'announcement' ? `announcement "${t(j[k])}"` : k).join(', ');
  if (act === 'webhook') return j.test ? 'sent a test message' : j.summary ? 'sent the daily summary' : j.url ? 'saved the Discord webhook' : 'removed the Discord webhook';
  if (act === 'klipy') return j.key ? 'saved the Klipy key' : 'removed the Klipy key';
  if (act === 'invite') return 'changed the shared invite password';
  if (act === 'invitecode') return `created an invite code${j.label ? ' "' + t(j.label) + '"' : ''} for ${Math.max(1, Math.floor(Number(j.uses)) || 1)} people`;
  if (act === 'password') return name + ': set a new password';
  if (act === 'rename') return `${name} -> ${t(j.to)}`;
  if (act === 'create') return `${name}${j.role === 'admin' ? ' (admin)' : ''}`;
  if (act === 'shutdown') return j.on ? 'shut the site down' : 'turned the site back on';
  return [name || j.ip || j.name || '', j.status || ''].filter(Boolean).join(' ');
}
function track(res, id, act, j, name) {
  if (['activity', 'logins'].includes(act)) return;
  res.on('finish', () => { if (res.statusCode < 400) extras.logAdmin(id.name, act, describe(act, j, name)); });
}

export async function adminHandle(req, res, url, id, ip) {
  if (!id.admin) return send(res, 404, 'Not found', 'text/plain');
  const p = url.pathname;
  if (p === '/admin') return send(res, 200, page({ title: 'Admin', id, active: 'admin', head: `<style>${PANEL_CSS}</style>`, body: PANEL_HTML + `<script>${PANEL_JS}</script>` }));
  if (p === '/admin/data') return send(res, 200, dataPage(id));
  if (p === '/admin/log') return send(res, 200, logPage(id));
  if (p.startsWith('/admin/user/')) { let n = ''; try { n = decodeURIComponent(p.slice(12)); } catch {} return send(res, 200, userPage(id, n)); }
  if (p === '/admin/health') return send(res, 200, healthPage(id));
  if (p === '/admin/api/health' || p === '/admin/api/backup' || p === '/admin/api/unlock' || p === '/admin/api/cleanup') { if (req.method === 'POST' && p !== '/admin/api/cleanup') track(res, id, p.slice(11), {}, ''); return healthApi(req, res, url, state, readJson, id.name); }
  if (!p.startsWith('/admin/api/')) return send(res, 404, 'Not found', 'text/plain');
  if (p === '/admin/api/state') return json(res, { ...snapshot(), myIp: ip, webhookSet: state.webhookSet?.() || false, klipySet: state.klipySet?.() || false });
  if (p === '/admin/api/files') return apiFiles(res);
  if (p === '/admin/api/file') return apiFile(res, url);
  if (req.method === 'GET' && ['/admin/api/user', '/admin/api/timeline', '/admin/api/export', '/admin/api/adminlog'].includes(p)) return insightApi(req, res, url, state);
  if (p === '/admin/api/logins') return json(res, ud.loginsOf(String(url.searchParams.get('user') || '').toLowerCase()));
  if (p === '/admin/api/activity') return json(res, { activity: data.recentActivity(60, String(url.searchParams.get('user') || '')) });
  if (req.method !== 'POST') return send(res, 405, 'POST only', 'text/plain');
  const j = await readJson(req); if (!j) return send(res, 400, 'Bad JSON', 'text/plain');
  const name = String(j.username || '').toLowerCase();
  track(res, id, p.slice(11), j, name);

  if (p === '/admin/api/reload') { json(res, { ok: true }); setTimeout(() => state.reload?.(), 300); return; }
  if (p === '/admin/api/shutdown') { const was = state.shutdown; state.shutdown = !!j.on; if (state.shutdown) state.dropNonAdmin(); if (was !== state.shutdown) state.statusChanged?.(state.shutdown); return json(res, { ok: true, shutdown: state.shutdown }); }
  if (p === '/admin/api/invite') { // change the shared invite password (needed for guests and for creating accounts)
    const pw = String(j.password || ''); if (pw.length < 6 || pw.length > 100) return json(res, { error: 'Invite password must be 6-100 characters' }, 400);
    state.setInvite(pw); return json(res, { ok: true });
  }
  if (p === '/admin/api/klipy') { // set / clear the Klipy GIF key (kept in config.json, never sent to the browser)
    const k = String(j.key || '').trim(); if (k && !/^[A-Za-z0-9_-]{10,200}$/.test(k)) return json(res, { error: 'That does not look like a Klipy API key' }, 400);
    state.setKlipy(k); return json(res, { ok: true, set: !!k });
  }
  if (p === '/admin/api/webhook') { // set / clear the Discord status webhook, or send a test message
    if (j.test) return json(res, { ok: await state.testWebhook() });
    if (j.summary) return json(res, { ok: await state.sendSummary() });
    const u = String(j.url || '').trim(); if (u && !validWebhook(u)) return json(res, { error: 'That is not a Discord webhook URL (it starts with https://discord.com/api/webhooks/)' }, 400);
    state.setWebhook(u); return json(res, { ok: true, set: !!u });
  }
  if (p === '/admin/api/guestkick') { state.kickGuests(String(j.name || '')); return json(res, { ok: true }); }
  if (p === '/admin/api/guestsout') { state.kickGuests(''); return json(res, { ok: true }); }
  if (p === '/admin/api/guestblock') { const ms = Number(j.ms); if (!j.ip) return json(res, { error: 'No address' }, 400); data.blockGuestIp(String(j.ip), ms === -1 ? -1 : Date.now() + Math.max(60e3, ms)); state.kickGuests(String(j.name || '')); return json(res, { ok: true }); }
  if (p === '/admin/api/guestunblock') { data.unblockGuestIp(String(j.ip || '')); return json(res, { ok: true }); }
  if (p === '/admin/api/home') { // skip the login from this network (signs in as the admin who pressed the button)
    if (j.on) { // everyone on this network gets a normal "family" account (no admin powers); you sign in as admin by logging out first
      if (!data.getUser('family')) { const r = await data.createUser('family', crypto.randomBytes(18).toString('base64url'), { role: 'user' }); if (r.error) return json(res, { error: r.error }, 400); }
      if (data.getUser('family').role === 'admin') return json(res, { error: 'The account "family" is an admin; rename or change it first.' }, 400);
      data.setHome([...new Set([...data.settings().homeIps, ip])], 'family');
    } else data.setHome([], '');
    return json(res, { ok: true });
  }
  if (p === '/admin/api/settings') { data.saveSettings(j); return json(res, { ok: true }); }
  if (p === '/admin/api/create') {
    const r = await data.createUser(j.username, j.password, { role: j.role }); if (r.error) return json(res, { error: r.error }, 400);
    return json(res, { ok: true });
  }
  if (p === '/admin/api/invitecode') { const inv = extras.createInvite({ label: j.label, uses: j.uses, days: j.days, by: id.name, code: j.code }); if (inv.error) return json(res, { error: inv.error }, 400); return json(res, { ok: true, invite: inv }); }
  if (p === '/admin/api/invitecodedel') return json(res, { ok: extras.deleteInvite(String(j.id || '')) });
  if (p === '/admin/api/reqstatus') return json(res, { ok: extras.setRequestStatus(String(j.id || ''), String(j.status || '')) });
  if (p === '/admin/api/moviereqstatus') return json(res, { ok: extras.setMovieRequestStatus(String(j.id || ''), String(j.status || '')) });
  if (p === '/admin/api/moviereqdel') return json(res, { ok: extras.deleteMovieRequest(String(j.id || '')) });
  if (p === '/admin/api/sugstatus') return json(res, { ok: extras.setSuggestionStatus(String(j.id || ''), String(j.status || '')) });
  if (p === '/admin/api/sugdel') return json(res, { ok: extras.deleteSuggestion(String(j.id || '')) });
  if (p === '/admin/api/reqdel') return json(res, { ok: extras.deleteRequest(String(j.id || '')) });
  const a = data.getUser(name); if (!a) return json(res, { error: 'No such account' }, 404);
  if (p === '/admin/api/approve') { if (!a.pending) return json(res, { error: 'That account is not waiting' }, 400); data.approveUser(name); return json(res, { ok: true }); }
  if (p === '/admin/api/deny') { if (!a.pending) return json(res, { error: 'That account is not waiting' }, 400); data.deleteUser(name); ud.remove(name); return json(res, { ok: true }); }
  if (p === '/admin/api/update') {
    if (j.patch?.role === 'user' && a.role === 'admin' && data.adminCount() <= 1) return json(res, { error: 'There must be at least one admin' }, 400);
    data.updateUser(name, j.patch || {}); if (j.patch?.block || j.patch?.perms) state.dropSse(name); return json(res, { ok: true });
  }
  if (p === '/admin/api/password') { const e = await data.setPassword(name, j.password); if (e) return json(res, { error: e }, 400); state.kick(name); return json(res, { ok: true }); }
  if (p === '/admin/api/delete') {
    if (a.role === 'admin' && data.adminCount() <= 1) return json(res, { error: 'Cannot delete the only admin' }, 400);
    if (name === id.name) return json(res, { error: "You can't delete the account you're signed in with" }, 400);
    data.deleteUser(name); deleteSaves(name); ud.remove(name); state.kick(name); return json(res, { ok: true });
  }
  if (p === '/admin/api/rename') {
    const r = await data.renameUser(name, String(j.to || '')); if (r.error) return json(res, { error: r.error }, 400);
    const to = r.key;
    if (name !== to) { if (name === id.name) state.renameSessions(name, to); else state.kick(name); } // renaming yourself keeps you signed in; a capitals-only change signs nobody out
    state.renamed(name, to, r.display); renameSaves(name, to);
    return json(res, { ok: true });
  }
  if (p === '/admin/api/ytreset') { data.ytReset(name); return json(res, { ok: true }); }
  if (p === '/admin/api/sessionout') { return json(res, { ok: !!state.killSession?.(name, String(j.sid || '')) }); }
  if (p === '/admin/api/signout') { state.kick(name); return json(res, { ok: true }); }
  send(res, 404, 'Not found', 'text/plain');
}

const PANEL_CSS = view('admin.css');

const PANEL_HTML = view('admin.html');

const PANEL_JS = view('admin.js');
