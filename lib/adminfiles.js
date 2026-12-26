// Admin "Data viewer": shows the site's .json files as a pretty collapsible tree, optionally filtered to one account.
// Secrets are never shown (password hashes, salts, session ids, the session secret, the Discord webhook), and two things users
// were promised are private stay hidden: the text of DMs and each person's browsing history. Everything is read-only.
import { view as readView } from './view.js';
import fs from 'node:fs';
import { send, json } from './util.js';
import { page } from './ui.js';
import * as data from './data.js';
import { dataFile } from './paths.js';

const FILES = {
  'accounts.json': ['user', 'Accounts and site settings'],
  'userdata.json': ['puzzle-piece', 'Profiles, favorites, login history'],
  'activity.json': ['scroll', 'Activity log'],
  'chat.json': ['chat-circle', '#general messages'],
  'dms.json': ['envelope', 'DMs (message text hidden)'],
  'usage.json': ['play-circle', 'YouTube usage today'],
  'sessions.json': ['key', 'Signed-in sessions'],
  'extras.json': ['notepad', 'Game requests, admin log, invite codes (codes hidden)'],
  'config.json': ['gear', 'Server config (secrets hidden)'],
};
const SECRET = /hash|salt|secret|webhook|password|token|klipy|upstream|^code$/i; // upstreamProxy can carry a user name and password
const HIDDEN = '••• hidden';
const CAP = 300;

function redact(v, key = '') {
  if (SECRET.test(key) && v !== null && typeof v !== 'boolean' && typeof v !== 'number') return HIDDEN;
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = redact(x, k); return o; }
  return v;
}
const read = (name) => { try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch { return null; } };
const only = (obj, user) => (obj && user && Object.prototype.hasOwnProperty.call(obj, user) ? { [user]: obj[user] } : user ? {} : obj);

export function listFiles() {
  return Object.entries(FILES).map(([name, [icon, desc]]) => {
    let size = 0, mtime = 0; try { const st = fs.statSync(dataFile(name)); size = st.size; mtime = st.mtimeMs; } catch { return { name, icon, desc, missing: true }; }
    return { name, icon, desc, size, mtime };
  });
}

export function view(name, user) {
  if (!FILES[name]) return { error: 'Unknown file' };
  let d = read(name); if (d === null) return { error: 'File not found or empty yet' };
  const notes = [];
  if (name === 'accounts.json') { delete d._readme; if (user) { d = { account: user, ...(d.accounts?.[user] ? { [user]: d.accounts[user] } : {}) }; delete d.account; } }
  else if (name === 'userdata.json') {
    d = only(d.users || {}, user);
    for (const u of Object.values(d)) if (u && Array.isArray(u.history)) { u.history = `🔒 ${u.history.length} page(s), hidden (browsing history is private to each person)`; } for (const u of Object.values(d)) if (u && Array.isArray(u.watch)) u.watch = `🔒 ${u.watch.length} video(s), hidden (watch history is private to each person)`; for (const u of Object.values(d)) if (u && Array.isArray(u.notes)) u.notes = `🔒 ${u.notes.length} note(s), hidden (notes are private to each person)`;
    notes.push('Each person’s browsing history and notes are private and not shown.');
  }
  else if (name === 'activity.json') { if (user) d = d.filter((a) => a.u === user); }
  else if (name === 'chat.json') { if (user) d = d.filter((m) => m.user === user); }
  else if (name === 'dms.json') {
    let msgs = d.msgs || []; if (user) msgs = msgs.filter((m) => m.from === user || m.to === user);
    d = { msgs: msgs.map((m) => ({ ...m, text: '🔒 private — hidden', reply: m.reply ? { ...m.reply, text: '🔒 hidden' } : undefined })), reads: user ? only(d.reads || {}, user) : d.reads };
    notes.push('DM text is private and not shown. You can still see who messaged whom, and when.');
  }
  else if (name === 'usage.json') { d = { day: d.day, users: only(d.users || {}, user) }; }
  else if (name === 'sessions.json') {
    const out = []; for (const s of Object.values(d)) if (!user || s.user === user) out.push({ user: s.user || s.gname, guest: !!s.guest, ip: s.ip, expires: s.exp });
    d = out; notes.push('Session ids are hidden.');
  }
  else if (name === 'config.json') notes.push('Secrets are hidden.');
  let total = null;
  if (Array.isArray(d) && d.length > CAP) { total = d.length; d = d.slice(-CAP); }
  return { name, user: user || null, total, notes, data: redact(d) };
}

export function apiFiles(res) { return json(res, { files: listFiles(), users: data.listUsers().map((u) => ({ name: u.name, display: u.display || u.name })) }); }
export function apiFile(res, url) {
  const r = view(String(url.searchParams.get('name') || ''), String(url.searchParams.get('user') || '').toLowerCase());
  return json(res, r, r.error ? 404 : 200);
}

const CSS = readView('data-viewer.css');

const JS = readView('data-viewer.js', {
  maxRows: CAP
});

export function dataPage(id) {
  const body = readView('data-viewer.html', {
  script: JS
});
  return page({ title: 'Data viewer', id, active: 'admin', head: `<style>${CSS}</style>`, body });
}
