// /profile pages and /api/me/* (the signed-in account's own favourites, history and profile)
import { canEmbed } from './embed.js';
import { view } from './view.js';
import { send, json, readJson, redirect, esc } from './util.js';
import { page, ACCENTS, avatarImg } from './ui.js';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readBody } from './util.js';
const AV = fileURLToPath(new URL('../avatars/', import.meta.url));
const AV_RE = /^[a-f0-9]{16}\.(png|jpg|webp)$/;
const AV_TYPE = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
function sniffAv(b) { if (b.length < 12) return null; if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'; if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'; if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'; return null; }
import * as data from './data.js';
import * as ud from './userdata.js';
import * as extras from './extras.js';
import { playlistAction } from './playlists.js';

const ago = (t) => { if (!t) return 'never'; const s = Math.max(0, (Date.now() - t) / 1000); return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };

export const hooks = { gameRequested: null, movieRequested: null, passwordChanged: () => {}, renamed: () => {} }; // server.js fills this in
const pwTries = new Map();
function profilePage(id, who) {
  const me = who === id.name, u = ud.get(who), a = data.getUser(who);
  const seen = data.presence.get(who)?.seen || 0, online = Date.now() - seen < 90e3;
  const col = u.color || '#6d8dff', disp = a.display || who;
  const head = view('profile-header.html', {
  avatar: u.avatar ? avatarImg(who, 58) : `<div style="width:58px;height:58px;border-radius:50%;background:${esc(col)};display:grid;place-items:center;font-size:26px;font-weight:700;color:#0d1017">${esc(disp[0].toUpperCase())}</div>`,
  name: disp,
  adminTag: a.role === 'admin' ? ' <span class="tag a" style="font-size:12px">admin</span>' : '',
  status: online ? '🟢 online now' : 'last online ' + ago(seen),
  joined: new Date(a.created || Date.now()).toLocaleDateString()
});
  let body;
  if (me) {
    body = view('profile-edit.html', {
  header: head,
  colorButtons: ['', ...ud.COLORS].map((c) => `<button type="button" data-c="${c}" title="${c || 'default'}" style="width:30px;height:30px;border-radius:50%;border:2px solid ${c === u.color ? '#fff' : 'transparent'};background:${c || '#2a3043'};cursor:pointer">${c ? '' : '⌀'}</button>`).join(''),
  bio: u.bio,
  colorJs: JSON.stringify(u.color || '')
});
    body += view('profile-owner-note.html');
    body += view('profile-picture.html', {
  picture: u.avatar ? avatarImg(who, 72) : '<span class="mu">No picture yet</span>',
  removeButton: u.avatar ? '<button class="btn sec sm" id="avx" type="button">Remove</button>' : ''
});
    const rn = ud.get(who).renamedAt || 0, wait = id.admin ? 0 : Math.max(0, rn + 86400e3 - Date.now());
    body += view('profile-username.html', {
  changeHint: id.admin ? '' : 'You can change it once a day.',
  waitHint: wait ? 'You can change it again in ' + Math.ceil(wait / 3600e3) + ' h.' : ''
});
    const th = ud.get(who).theme || { mode: 'dark', accent: 'blue' };
    body += view('profile-theme.html', {
  modeButtons: [['dark', '<i class="ph ph-moon"></i> Dark'], ['black', '<i class="ph ph-circle"></i> Black'], ['light', '<i class="ph ph-sun"></i> Light']].map(([k, l]) => `<button class="btn sec sm" type="button" data-m="${k}" style="${th.mode === k ? 'box-shadow:0 0 0 2px var(--ac)' : ''}">${l}</button>`).join(''),
  accentButtons: Object.entries(ACCENTS).map(([k, v]) => `<button type="button" data-a="${k}" title="${k}" style="width:30px;height:30px;border-radius:50%;border:2px solid ${th.accent === k ? 'var(--tx)' : 'transparent'};background:${v[0]};cursor:pointer"></button>`).join(''),
  modeJs: JSON.stringify(th.mode),
  accentJs: JSON.stringify(th.accent)
});
    body += '</div>';
  } else body = `${head}<div class="card" style="margin:0 0 16px;break-inside:avoid"><p style="margin:0;white-space:pre-wrap">${u.bio ? esc(u.bio) : '<span class="mu">No bio yet.</span>'}</p></div>`;
  return page({ title: 'Profile', id, active: '', head: '<style>.pcols{columns:2 360px;column-gap:16px;margin-top:14px}.pcols .card{display:inline-block;width:100%;box-sizing:border-box}</style>', body });
}

function peoplePage(id, q) {
  const needle = q.toLowerCase(), now = Date.now();
  const all = data.listUsers().filter((a) => !needle || a.name.includes(needle) || (a.display || '').toLowerCase().includes(needle) || (ud.peek(a.name)?.bio || '').toLowerCase().includes(needle));
  const rows = all.map((a) => ({ a, on: now - (data.presence.get(a.name)?.seen || 0) < 90e3 })).sort((x, y) => y.on - x.on || (x.a.display || x.a.name).localeCompare(y.a.display || y.a.name));
  const card = ({ a, on }) => { const u = ud.peek(a.name) || {}, d = a.display || a.name, col = u.color || '#6d8dff';
    return `<a class="card" href="/profile/${encodeURIComponent(a.name)}" style="display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit;padding:12px 14px">${u.avatar ? avatarImg(a.name, 42) : `<div style="width:42px;height:42px;border-radius:50%;background:${esc(col)};display:grid;place-items:center;font-weight:700;color:#10131c;flex:none">${esc(d[0].toUpperCase())}</div>`}<div style="min-width:0"><b>${esc(d)}</b> ${a.role === 'admin' ? '<span class="mu" style="font-size:12px">admin</span>' : ''}<div class="mu" style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${on ? '<span style="color:var(--ok)">● online</span>' : 'offline'}${u.bio ? ' · ' + esc(u.bio) : ''}</div></div></a>`; };
  const body = view('people.html', {
  search: q,
  cards: rows.map(card).join('') || '<p class="mu">Nobody found.</p>',
  count: rows.length,
  countWord: rows.length === 1 ? 'person' : 'people'
});
  return page({ title: 'People', id, active: 'people', body });
}


export function notesPage(id) {
  const data0 = JSON.stringify(ud.notesOf(id.name)).replace(/</g, '\\u003c');
  const css = view('notes-style.html');
  const body = view('notes.html', {
  noteChars: id.noteChars,
  notesJson: data0,
  noteMax: id.noteMax,
  noteChars2: id.noteChars
});
  return page({ title: 'Notes', id, active: 'notes', head: css, body });
}

export async function meHandle(req, res, url, id) {
  const p = url.pathname;
  if (p.startsWith('/api/profile/')) { // quick profile popup in chat (works for guests too)
    let n; try { n = decodeURIComponent(p.slice(13)).toLowerCase(); } catch { return json(res, { error: 'Bad' }, 400); }
    const a = data.getUser(n); if (!a) return json(res, { error: 'No profile (guest or deleted account)' }, 404);
    const u = ud.get(n), seen = data.presence.get(n)?.seen || 0;
    return json(res, { name: n, display: a.display || n, avatar: u.avatar || '', color: u.color, bio: u.bio, admin: a.role === 'admin', online: Date.now() - seen < 90e3, seen, created: a.created });
  }
  if (p.startsWith('/avatar/')) {
    const f = p.slice(8); if (!AV_RE.test(f)) return send(res, 404, 'Not found', 'text/plain');
    try { return send(res, 200, fs.readFileSync(AV + f), AV_TYPE[f.split('.')[1]], { 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; sandbox" }); } catch { return send(res, 404, 'Not found', 'text/plain'); }
  }
  if (id.guest) return p.startsWith('/api/') ? json(res, { error: 'Create an account to use this' }, 403) : redirect(res, '/');
  if (p === '/notes') return send(res, 200, data.access(id, 'notes').ok ? notesPage(id) : page({ title: 'Notes', id, body: '<div class="card" style="max-width:520px;margin:40px auto;text-align:center"><h1><i class="ph ph-note-pencil"></i> Notes</h1><p class="mu">Notes are turned off for your account. Ask the site owner to turn them on.</p><a class="btn" href="/">Back home</a></div>' }));
  if (p === '/people') return send(res, 200, peoplePage(id, (url.searchParams.get('q') || '').trim().slice(0, 40)));
  if (p === '/profile') return send(res, 200, profilePage(id, id.name));
  if (p.startsWith('/profile/')) { let n; try { n = decodeURIComponent(p.slice(9)).toLowerCase(); } catch { return send(res, 400, 'Bad'); } if (!data.getUser(n)) return send(res, 404, 'No such account', 'text/plain'); return send(res, 200, profilePage(id, n)); }
  if (req.method !== 'POST') return send(res, 405, 'POST only', 'text/plain');
  if (p === '/api/me/avatar') {
    let b; try { b = await readBody(req, 400e3); } catch { return send(res, 413, 'That picture is too big', 'text/plain'); }
    const ext = sniffAv(b); if (!ext) return send(res, 415, 'Use a PNG, JPEG or WebP picture', 'text/plain');
    const name = crypto.randomBytes(8).toString('hex') + '.' + ext; fs.mkdirSync(AV, { recursive: true }); fs.writeFileSync(AV + name, b);
    const old = ud.setAvatar(id.name, name); if (old && AV_RE.test(old)) fs.unlink(AV + old, () => {});
    return json(res, { ok: true });
  }
  const j = await readJson(req, p === '/api/me/notesave' ? Math.max(id.noteChars, 200000) * 6 + 4000 : 4000); if (!j) return json(res, { error: 'Bad request' }, 400);
  if (p === '/api/me/password') {
    const now = Date.now(), t = (pwTries.get(id.name) || []).filter((x) => now - x < 600e3); if (t.length >= 5) return json(res, { error: 'Too many tries. Wait 10 minutes.' }, 429);
    if (!(await data.verify(id.name, String(j.old || '')))) { t.push(now); pwTries.set(id.name, t); return json(res, { error: 'Your current password is wrong' }, 400); }
    const e = await data.setPassword(id.name, String(j.new || '')); if (e) return json(res, { error: e }, 400);
    pwTries.delete(id.name); data.logAct(id.name, 'account', 'changed their password'); hooks.passwordChanged(id.name, req); return json(res, { ok: true });
  }
  if (p === '/api/me/theme') { ud.setTheme(id.name, String(j.mode || ''), String(j.accent || '')); return json(res, { ok: true }); }
  if (p === '/api/me/rename') {
    const rn = ud.get(id.name).renamedAt || 0; if (!id.admin && Date.now() - rn < 86400e3) return json(res, { error: 'You can change your username once a day' }, 429);
    const now = Date.now(), t = (pwTries.get(id.name) || []).filter((x) => now - x < 600e3); if (t.length >= 5) return json(res, { error: 'Too many tries. Wait 10 minutes.' }, 429);
    if (!(await data.verify(id.name, String(j.password || '')))) { t.push(now); pwTries.set(id.name, t); return json(res, { error: 'Your password is wrong' }, 400); }
    const from = id.name, r = await data.renameUser(from, String(j.to || '')); if (r.error) return json(res, { error: r.error }, 400);
    hooks.renamed(from, r.key, r.display); ud.get(r.key).renamedAt = Date.now(); data.logAct(r.key, 'account', `renamed themselves from ${from}`);
    return json(res, { ok: true });
  }
  if (p === '/api/me/avatar-remove') { const old = ud.setAvatar(id.name, ''); if (old && AV_RE.test(old)) fs.unlink(AV + old, () => {}); return json(res, { ok: true }); }
  if (p === '/api/me/profile') { ud.setProfile(id.name, { color: j.color === undefined ? undefined : String(j.color), bio: j.bio === undefined ? undefined : String(j.bio) }); return json(res, { ok: true }); }
  if (p === '/api/me/fav') { const e = ud.addFav(id.name, j.name, String(j.url || '')); return e ? json(res, { error: e }, 400) : json(res, { ok: true }); }
  if (p === '/api/me/adblock') { ud.setAdblock(id.name, !!j.on); return json(res, { ok: true }); }
  if (p === '/api/me/keephistory') { ud.setKeepHistory(id.name, !!j.on); return json(res, { ok: true }); }
  if (p === '/api/me/panic') {
    if (j.direct) { const u = ud.setPanic(id.name, String(j.key || ''), String(j.url || ''), false); if (u) return json(res, { error: u }, 400); const c = await canEmbed(String(j.url)); if (!c.ok) return json(res, { error: 'This site cannot be loaded directly: ' + c.why + '. Turn the option off to open it through the proxy.' }, 400); }
    const e = ud.setPanic(id.name, String(j.key || ''), String(j.url || ''), !!j.direct); return e ? json(res, { error: e }, 400) : json(res, { ok: true }); }
  if (p === '/api/me/unfav') { ud.removeFav(id.name, String(j.url || '')); return json(res, { ok: true }); }
  if (p === '/api/me/clearhistory') { ud.clearHistory(id.name); return json(res, { ok: true }); }
  if (p === '/api/me/watchpos') { ud.setWatchPos(id.name, String(j.v || ''), Number(j.t), Number(j.d)); return json(res, { ok: true }); }
  if (p === '/api/me/moviepos') { ud.setMoviePos(id.name, String(j.v || ''), Number(j.t), Number(j.d)); return json(res, { ok: true }); }
  if (p === '/api/me/clearmovies') { ud.clearMovies(id.name); return json(res, { ok: true }); }
  if (p === '/api/me/rmwatch') { ud.removeWatch(id.name, String(j.id || '')); return json(res, { ok: true }); }
  if (p === '/api/me/clearwatch') { ud.clearWatch(id.name); return json(res, { ok: true }); }
  if ((p === '/api/me/notesave' || p === '/api/me/notedel') && !data.access(id, 'notes').ok) return json(res, { error: 'Notes are turned off for your account' }, 403);
  if (p === '/api/me/notesave') { const r = ud.saveNote(id.name, String(j.id || ''), j.title, j.text, id.noteMax, id.noteChars); return r.error ? json(res, { error: r.error }, 400) : json(res, { ok: true, note: r.note }); }
  if (p === '/api/me/notedel') return json(res, { ok: ud.deleteNote(id.name, String(j.id || '')) });
  if (p === '/api/me/suggest') {
    const r = extras.addSuggestion(id.name, id.display || id.name, j.text); if (r.error) return json(res, { error: r.error }, 400);
    data.logAct(id.name, 'request', 'sent a suggestion'); hooks.suggested?.(r.suggestion); return json(res, { ok: true });
  }
  if (p === '/api/me/gamerequest') {
    const r = extras.addRequest(id.name, id.display || id.name, j.title, j.link); if (r.error) return json(res, { error: r.error }, 400);
    data.logAct(id.name, 'request', 'asked for the game: ' + r.request.title); hooks.gameRequested?.(r.request); return json(res, { ok: true });
  }
  if (p === '/api/me/movierequest') {
    if (!data.access(id, 'youtube').ok) return json(res, { error: 'YouTube is turned off for your account' }, 403);
    const r = extras.addMovieRequest(id.name, id.display || id.name, j.title, j.link); if (r.error) return json(res, { error: r.error }, 400);
    data.logAct(id.name, 'request', 'asked for the movie: ' + r.request.title); hooks.movieRequested?.(r.request); return json(res, { ok: true });
  }
  if (p === '/api/me/playlist') { if (!data.access(id, 'youtube').ok) return json(res, { error: 'YouTube is turned off for your account' }, 403); const r = playlistAction(id.name, j); return json(res, r, r.error ? 400 : 200); }
  if (p === '/api/me/favvideo') { const e = ud.setFavVideo(id.name, String(j.id || ''), String(j.title || ''), !!j.on); return e ? json(res, { error: e }, 400) : json(res, { ok: true }); }
  if (p === '/api/me/favgame') { ud.setFavGame(id.name, String(j.id || '').slice(0, 100), !!j.on); return json(res, { ok: true }); }
  return json(res, { error: 'Not found' }, 404);
}
