// Chat: one public room + direct messages, @mention pings, unread counts.
import { view } from './view.js';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { send, json, readJson, readBody } from './util.js';
import { page } from './ui.js';
import * as data from './data.js';
import * as ud from './userdata.js';

const CHAT_FILE = new URL('../chat.json', import.meta.url);
const DM_FILE = new URL('../dms.json', import.meta.url);
let general = []; try { general = JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8')); } catch {}
let dms = { msgs: [], reads: {} }; try { dms = { msgs: [], reads: {}, ...JSON.parse(fs.readFileSync(DM_FILE, 'utf8')) }; } catch {}
const UP = fileURLToPath(new URL('../uploads/', import.meta.url));
const PINS_FILE = new URL('../pins.json', import.meta.url);
let pins = []; try { pins = JSON.parse(fs.readFileSync(PINS_FILE, 'utf8')); } catch {}
const savePins = () => saveSoon(PINS_FILE, () => pins);
export const gif = { key: () => '' };   // server.js sets this: the Klipy API key lives in config.json and never reaches the browser
const gifOk = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && u.length < 500 && /(^|\.)klipy\.(com|co)$/.test(x.hostname); } catch { return false; } };
const gifRate = new Map();
const IMG_RE = /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/;
const IMG_TYPE = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const MAX_IMG = 6e6, MAX_UPLOADS = 600e6;
function sniff(b) { // decide the type from the file's own bytes (never trust the upload's label)
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}
const upDirSize = () => { try { return fs.readdirSync(UP).reduce((n, f) => n + fs.statSync(path.join(UP, f)).size, 0); } catch { return 0; } };
const rmImg = (m) => { if (m && m.img && IMG_RE.test(m.img)) fs.unlink(path.join(UP, m.img), () => {}); };
// pictures that no message points to any more. Fresh files are kept: they may be uploaded but not sent yet.
export function cleanUploads() {
  const used = new Set([...general, ...dms.msgs, ...pins].map((m) => m.img).filter(Boolean)); let n = 0, bytes = 0, files = [];
  try { files = fs.readdirSync(UP); } catch {}
  for (const f of files) {
    if (!IMG_RE.test(f) || used.has(f)) continue;
    try { const st = fs.statSync(path.join(UP, f)); if (Date.now() - st.mtimeMs < 3600e3) continue; fs.unlinkSync(path.join(UP, f)); n++; bytes += st.size; } catch {}
  }
  return { n, bytes };
}
const upRate = new Map();
const timers = {}, unsaved = new Map(); // file -> how to read its latest contents, until that has reached the disk
const saveSoon = (f, get) => {
  unsaved.set(f, get); clearTimeout(timers[f]);
  timers[f] = setTimeout(() => fs.writeFile(f, JSON.stringify(get(), null, 2), (e) => { if (!e) unsaved.delete(f); }), 2000);
};
// write anything still waiting, right now: before the server stops and before a backup
export const flush = () => {
  for (const [f, get] of unsaved) { clearTimeout(timers[f]); try { fs.writeFileSync(f, JSON.stringify(get(), null, 2)); unsaved.delete(f); } catch (e) { console.error('Could not save chat: ' + e.message); } }
};
const saveGeneral = () => saveSoon(CHAT_FILE, () => general);
const saveDms = () => saveSoon(DM_FILE, () => dms);

const typed = new Map();
const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const clients = new Set(); // {res, name, admin}
const last = new Map();
const lc = (s) => String(s).toLowerCase();
// like clean(), but keeps line breaks (at most one blank line in a row)
const cleanMsg = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500);
const mentionsOf = (text) => [...new Set([...text.matchAll(/@([a-z0-9_]{3,16}|guest-\d{4})/gi)].map((m) => lc(m[1])))];
const emit = (ev, obj, to) => { const line = `event: ${ev}\ndata: ${JSON.stringify(obj)}\n\n`; for (const c of clients) if ((!to || to.includes(c.name))) try { c.res.write(line); } catch {} };
const pairKey = (a, b) => [a, b].sort().join('|');
export const sseCount = () => clients.size;
export const dropAll = (keep) => { for (const c of [...clients]) if (!keep(c)) { try { c.res.end(); } catch {} clients.delete(c); } };
export const dropUser = (name) => { for (const c of [...clients]) if (c.name === name) { try { c.res.end(); } catch {} clients.delete(c); } };

export function renameUser(a, b, disp) {
  const sw = (x) => (x === a ? b : x);
  const fix = (m) => { if (m.mentions) m.mentions = m.mentions.map(sw); if (m.reply && lc(m.reply.name) === a) m.reply.name = disp; if (m.reacts) for (const k of Object.keys(m.reacts)) m.reacts[k] = m.reacts[k].map(sw); };
  for (const m of general) { if (m.user === a) { m.user = b; m.name = disp; } fix(m); }
  for (const m of dms.msgs) { if (m.from === a) m.name = disp; m.from = sw(m.from); m.to = sw(m.to); fix(m); }
  const reads = {};
  for (const [who, r] of Object.entries(dms.reads)) { const nr = {}; for (const [k, v] of Object.entries(r)) nr[k === 'dm:' + a ? 'dm:' + b : k] = v; reads[sw(who)] = nr; }
  dms.reads = reads; saveGeneral(); saveDms(); if (a !== b) dropUser(a);
}
export function unread(name) {
  const r = dms.reads[name] || {};
  const by = {}; let total = 0;
  for (const m of dms.msgs) if (m.to === name && m.t > (r['dm:' + m.from] || 0)) by[m.from] = (by[m.from] || 0) + 1;
  for (const n of Object.values(by)) total += n;
  const g = general.filter((m) => m.t > (r.general || 0) && m.user !== name && (m.mentions || []).includes(name)).length;
  return { general: g, dms: by, total: total + g };
}

const CHAT_PAGE_CSS = view('chat.css');

const CLIENT_JS = view('chat.js');

function chatPage(id) {
  const canDm = id.admin || (id.perms.dms && !id.guest);
  const js = CLIENT_JS.replace('__ME__', JSON.stringify(id.name)).replace('__DM__', canDm ? 'true' : 'false').replace('__ADMIN__', id.admin ? 'true' : 'false');
  const body = view('chat.html', {
  script: js
});
  return page({ title: 'Chat', id, active: 'chat', head: `<style>${CHAT_PAGE_CSS}</style>`, body, full: true });
}

export async function chatHandle(req, res, url, id, dmAllowed) {
  const p = url.pathname;
  const dmOk = id.admin || (dmAllowed && id.perms.dms && !id.guest);
  if (p === '/chat') return send(res, 200, chatPage(id));
  if (p === '/chat/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n');
    const c = { res, name: id.name, admin: id.admin };
    let n = 0; for (const o of clients) if (o.name === id.name) n++;
    if (n >= 8) { res.end(); return; }
    clients.add(c);
    const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(hb); clients.delete(c); });
    return;
  }
  if (p === '/chat/me') return json(res, { me: id.name });
  if (p === '/chat/unread') return json(res, unread(id.name));
  if (p === '/chat/users') {
    if (!dmOk) return json(res, { users: [], colors: ud.colorsMap(), avatars: ud.avatarsMap() });
    const now = Date.now();
    const users = data.listUsers().filter((u) => u.name !== id.name).map((u) => ({ name: u.name, display: u.display || u.name, admin: u.role === 'admin', online: now - (data.presence.get(u.name)?.seen || 0) < 90e3 }));
    users.sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
    const talked = new Set(); for (const m of dms.msgs) { if (m.from === id.name) talked.add(m.to); else if (m.to === id.name) talked.add(m.from); }
    return json(res, { users, talked: [...talked], colors: ud.colorsMap(), avatars: ud.avatarsMap() });
  }
  if (p === '/chat/history') {
    const room = url.searchParams.get('room') || 'general';
    // normally the last 100; "at" (a message id from search or a reply) starts further back so that message is included
    const at = url.searchParams.get('at');
    const tail = (l) => { const i = at ? l.findIndex((m) => m.id === at) : -1; return i < 0 ? l.slice(-100) : l.slice(Math.max(0, Math.min(i - 30, l.length - 100))); };
    if (room === 'general') return json(res, { msgs: tail(general) });
    if (!room.startsWith('dm:') || !dmOk) return json(res, { msgs: [] });
    const peer = lc(room.slice(3));
    return json(res, { msgs: tail(dms.msgs.filter((m) => (m.from === id.name && m.to === peer) || (m.from === peer && m.to === id.name))) });
  }
  if (p.startsWith('/chat/img/')) {
    const name = p.slice(10); if (!IMG_RE.test(name)) return send(res, 404, 'Not found', 'text/plain');
    try { const b = fs.readFileSync(path.join(UP, name)); return send(res, 200, b, IMG_TYPE[name.split('.')[1]], { 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; sandbox", 'content-disposition': 'inline' }); } catch { return send(res, 404, 'Not found', 'text/plain'); }
  }
  if (p === '/chat/pins') return json(res, { pins });
  if (p === '/chat/search') {
    const room = url.searchParams.get('room') || 'general', q = lc(String(url.searchParams.get('q') || '').slice(0, 40)); if (q.length < 2) return json(res, { msgs: [] });
    let pool = [];
    if (room === 'general') pool = general; else if (room.startsWith('dm:') && dmOk) { const peer = lc(room.slice(3)); pool = dms.msgs.filter((m) => (m.from === id.name && m.to === peer) || (m.from === peer && m.to === id.name)); }
    return json(res, { msgs: pool.filter((m) => lc(m.text || '').includes(q) || lc(m.name || '').includes(q)).slice(-30).reverse().map((m) => ({ id: m.id, t: m.t, name: m.name, text: String(m.text || '').slice(0, 160), img: !!(m.img || m.gif) })) });
  }
  if (p === '/chat/gif/favs') return json(res, { favs: id.guest ? [] : ud.favGifs(id.name) });
  if (p === '/chat/gifimg') {
    const u = url.searchParams.get('u') || ''; if (!gifOk(u)) return send(res, 400, 'Bad address', 'text/plain');
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); const ct = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\//.test(ct) || /svg/.test(ct)) return send(res, 502, 'Not available', 'text/plain');
      const b = Buffer.from(await r.arrayBuffer()); if (b.length > 15e6) return send(res, 413, 'Too big', 'text/plain');
      return send(res, 200, b, ct, { 'cache-control': 'private, max-age=604800', 'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff' });
    } catch { return send(res, 502, 'Not available', 'text/plain'); }
  }
  if (p === '/chat/gif/search') {
    const key = gif.key(); if (!key) return send(res, 503, 'GIFs are not set up yet. The admin needs to add a Klipy key.', 'text/plain');
    const now = Date.now(), rl = (gifRate.get(id.key) || []).filter((t) => now - t < 60000); if (rl.length >= 40) return send(res, 429, 'Slow down a little', 'text/plain'); rl.push(now); gifRate.set(id.key, rl);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 60), page = Math.max(1, Math.min(50, parseInt(url.searchParams.get('page')) || 1));
    const qs = new URLSearchParams({ page: String(page), per_page: '24', customer_id: crypto.createHash('sha256').update(id.key).digest('hex').slice(0, 24) }); if (q) qs.set('q', q);
    try {
      const r = await fetch('https://api.klipy.com/api/v1/' + encodeURIComponent(key) + '/gifs/' + (q ? 'search' : 'trending') + '?' + qs, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return send(res, 502, r.status === 401 || r.status === 403 ? 'The Klipy key was refused. The admin should check it.' : 'Klipy did not answer. Try again.', 'text/plain');
      const jr = await r.json(); const arr = Array.isArray(jr?.data?.data) ? jr.data.data : Array.isArray(jr?.data) ? jr.data : [];
      const pick = (f, kinds) => { for (const sz of ['md', 'sm', 'hd', 'xs']) for (const k of kinds) { const u = f?.[sz]?.[k]?.url; if (typeof u === 'string' && gifOk(u)) return u; } return ''; };
      const items = arr.map((x) => ({ url: pick(x.file, ['gif', 'webp']), prev: pick({ sm: x.file?.sm, xs: x.file?.xs, md: x.file?.md }, ['gif', 'webp']) })).filter((x) => x.url).map((x) => ({ url: x.url, prev: x.prev || x.url }));
      return json(res, { items, next: !!(jr?.data?.has_next) });
    } catch { return send(res, 502, 'Klipy did not answer. Try again.', 'text/plain'); }
  }
  if (req.method !== 'POST') return send(res, 404, 'Not found', 'text/plain');
  if (p === '/chat/upload') {
    if (id.guest) return send(res, 403, 'Create an account to send images', 'text/plain');
    const now = Date.now(), t = (upRate.get(id.key) || []).filter((x) => now - x < 60e3); if (t.length >= 10) return send(res, 429, 'Too many uploads, wait a minute', 'text/plain'); t.push(now); upRate.set(id.key, t);
    let b; try { b = await readBody(req, MAX_IMG); } catch { return send(res, 413, 'That image is too big (max 6 MB)', 'text/plain'); }
    const ext = sniff(b); if (!ext) return send(res, 415, 'Only PNG, JPEG, GIF or WebP images are allowed', 'text/plain');
    if (upDirSize() + b.length > MAX_UPLOADS) return send(res, 507, 'The image storage is full', 'text/plain');
    const name = crypto.randomBytes(8).toString('hex') + '.' + ext; fs.mkdirSync(UP, { recursive: true }); fs.writeFileSync(path.join(UP, name), b);
    return json(res, { img: name });
  }
  const j = await readJson(req, 6000); if (!j) return send(res, 400, 'Bad request', 'text/plain');
  if (p === '/chat/read') {
    const r = String(j.room || ''); if (r !== 'general' && !/^dm:[a-z0-9_]{3,16}$/.test(r)) return send(res, 400, 'Bad', 'text/plain');
    (dms.reads[id.name] ||= {})[r] = Date.now(); saveDms(); return json(res, { ok: true });
  }
  if (p === '/chat/typing') {
    const now = Date.now(); if (now - (typed.get(id.key) || 0) < 2000) return json(res, { ok: true }); typed.set(id.key, now);
    const r = String(j.room || '');
    if (r === 'general') emit('typing', { name: id.name, room: 'general' });
    else if (dmOk && /^dm:[a-z0-9_]{3,16}$/.test(r) && data.getUser(r.slice(3))) emit('typing', { name: id.name, room: 'dm:' + id.name }, [r.slice(3)]);
    return json(res, { ok: true });
  }
  if (p === '/chat/gif/fav') {
    if (id.guest) return send(res, 403, 'Guests cannot keep favorites', 'text/plain');
    const u = String(j.url || ''), pv = String(j.prev || ''); if (!gifOk(u) || (pv && !gifOk(pv))) return send(res, 400, 'Bad GIF', 'text/plain');
    const err = ud.setFavGif(id.name, u, pv, !!j.on); return err ? send(res, 400, err, 'text/plain') : json(res, { ok: true });
  }
  if (p === '/chat/react') {
    const em = String(j.emoji || ''); if (!EMOJI.includes(em)) return send(res, 400, 'Bad emoji', 'text/plain');
    const room = String(j.room || 'general'); let m, to;
    if (room === 'general') m = general.find((x) => x.id === j.id);
    else if (dmOk && room.startsWith('dm:')) { const peer = lc(room.slice(3)); m = dms.msgs.find((x) => x.id === j.id && ((x.from === id.name && x.to === peer) || (x.from === peer && x.to === id.name))); to = [id.name, peer]; }
    if (!m) return send(res, 404, 'No such message', 'text/plain');
    const now = Date.now(); if (now - (last.get('r:' + id.key) || 0) < 250) return json(res, { ok: true }); last.set('r:' + id.key, now);
    const r = (m.reacts ||= {}), l = (r[em] ||= []), i = l.indexOf(id.name);
    if (i >= 0) l.splice(i, 1); else if (l.length < 50 && Object.keys(r).length < 12) l.push(id.name);
    if (!l.length) delete r[em]; if (!Object.keys(r).length) delete m.reacts;
    room === 'general' ? saveGeneral() : saveDms();
    emit('react', { id: m.id, reacts: m.reacts || {} }, to);
    return json(res, { ok: true });
  }
  if (p === '/chat/edit') {
    const room = String(j.room || 'general'); let m, to;
    if (room === 'general') m = general.find((x) => x.id === j.id && x.user === id.name);
    else if (dmOk && room.startsWith('dm:')) { const peer = lc(room.slice(3)); m = dms.msgs.find((x) => x.id === j.id && x.from === id.name && x.to === peer); to = [id.name, peer]; }
    if (!m) return send(res, 404, 'No such message', 'text/plain');
    const text = cleanMsg(j.text); if (!text && !m.img && !m.gif) return send(res, 400, 'Empty message', 'text/plain');
    m.text = text; m.edited = true; if (room === 'general') m.mentions = mentionsOf(text); room === 'general' ? saveGeneral() : saveDms();
    emit('edit', { id: m.id, text, edited: true }, to); return json(res, { ok: true });
  }
  if (p === '/chat/pin' && id.admin) {
    if (j.on) { const m = general.find((x) => x.id === j.id); if (!m) return send(res, 404, 'No such message', 'text/plain'); if (!pins.some((x) => x.id === m.id)) { if (pins.length >= 5) return send(res, 400, 'You can pin up to 5 messages', 'text/plain'); pins.push({ id: m.id, name: m.name, text: String(m.text || '').slice(0, 300), img: m.img || '', t: m.t }); } }
    else pins = pins.filter((x) => x.id !== j.id);
    savePins(); emit('pins', pins); return json(res, { ok: true });
  }
  if (p === '/chat/delete') { // your own messages anywhere; the admin can also delete anything in #general
    const room = String(j.room || 'general'); let list, i = -1, to;
    if (room === 'general') { list = general; i = list.findIndex((m) => m.id === j.id && (id.admin || m.user === id.name)); }
    else if (dmOk && room.startsWith('dm:')) { const peer = lc(room.slice(3)); list = dms.msgs; i = list.findIndex((m) => m.id === j.id && m.from === id.name && m.to === peer); to = [id.name, peer]; }
    if (i < 0) return send(res, 404, 'No such message', 'text/plain');
    const [gone] = list.splice(i, 1);
    for (const m of list) if (m.reply && m.reply.id === gone.id) m.reply.text = '(message deleted)';
    if (![...general, ...dms.msgs].some((m) => m.img === gone.img)) rmImg(gone);
    room === 'general' ? saveGeneral() : saveDms();
    emit('del', { id: gone.id }, to);
    if (room === 'general' && pins.some((x) => x.id === gone.id)) { pins = pins.filter((x) => x.id !== gone.id); savePins(); emit('pins', pins); }
    data.logAct(id.name, room === 'general' ? 'chat' : 'dm', 'deleted a message');
    return json(res, { ok: true });
  }
  if (p === '/chat/send' || p === '/chat/dm') {
    const now = Date.now();
    if (now - (last.get(id.key) || 0) < 700) return send(res, 429, 'Slow down a little', 'text/plain');
    const text = cleanMsg(j.text); const img = typeof j.img === 'string' && IMG_RE.test(j.img) && fs.existsSync(path.join(UP, j.img)) ? j.img : ''; const gf = typeof j.gif === 'string' && gifOk(j.gif) ? j.gif : '';
    if (!text && !img && !gf) return send(res, 400, 'Empty message', 'text/plain');
    last.set(id.key, now);
    if (p === '/chat/send') {
      const m = { id: crypto.randomBytes(6).toString('hex'), t: now, user: id.name, name: id.display || id.name, text, mentions: mentionsOf(text) }; if (img) m.img = img; if (gf) m.gif = gf;
      const rt = j.replyTo && general.find((x) => x.id === j.replyTo); if (rt) m.reply = { id: rt.id, name: rt.name, text: String(rt.text).slice(0, 80) };
      general.push(m); if (general.length > 300) rmImg(general.shift()); saveGeneral(); emit('msg', m);
      data.logAct(id.name, 'chat', 'sent a message in #general'); if (!id.guest) ud.bumpStat(id.name, 'chat');
      return json(res, { ok: true });
    }
    if (!dmOk) return send(res, 403, 'DMs are not enabled for your account', 'text/plain');
    const to = lc(j.to || ''); const peer = data.getUser(to);
    if (!peer || to === id.name) return send(res, 400, 'No such user', 'text/plain');
    const m = { id: crypto.randomBytes(6).toString('hex'), t: now, from: id.name, name: id.display || id.name, to, text, mentions: [to] }; if (img) m.img = img; if (gf) m.gif = gf;
    const rt = j.replyTo && dms.msgs.find((x) => x.id === j.replyTo && ((x.from === id.name && x.to === to) || (x.from === to && x.to === id.name))); if (rt) m.reply = { id: rt.id, name: rt.name || rt.from, text: String(rt.text).slice(0, 80) };
    dms.msgs.push(m); if (dms.msgs.length > 3000) dms.msgs.splice(0, dms.msgs.length - 3000).forEach(rmImg); saveDms(); emit('dm', m, [id.name, to]);
    data.logAct(id.name, 'dm', 'sent a DM'); ud.bumpStat(id.name, 'dm');   // who talked to whom is logged, not what was said
    return json(res, { ok: true });
  }
  send(res, 404, 'Not found', 'text/plain');
}
