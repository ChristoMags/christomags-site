// Accounts, settings, YouTube daily usage and activity log.  Everything lives in plain .json files next to server.js.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { dataFile } from './paths.js';
const scrypt = promisify(crypto.scrypt);
const file = dataFile;

export const FEATURES = ['proxy', 'youtube', 'games', 'chat', 'dms', 'saves', 'notes'];
export const LABEL = { all: 'Everything', proxy: 'Browsing', youtube: 'YouTube', games: 'Games', chat: 'Chat', dms: 'DMs', saves: 'Game saves', notes: 'Notes' };
const RESERVED = new Set(['guest', 'everyone', 'here', 'system', 'mod', 'owner']);
const allTrue = () => Object.fromEntries(FEATURES.map((f) => [f, true]));

const README = 'This file holds every account. The server notices changes by itself (no restart needed). ' +
  'To change a password or add an account by hand, put  "setPassword": "newpassword"  on that account and save: the server scrambles it into a hash and removes the line. ' +
  'perms = what the account may use (saves = cloud game saves; off unless you switch it on). block = time-limited bans (0 = none, -1 = until you unblock, otherwise a time in ms since 1970). ' +
  'ytUnlimited = no daily YouTube limit. ytDailyLimit = this account\'s own limit (null = use the default in settings).';

const defaults = () => ({
  guestPerms: { proxy: true, youtube: true, games: true, chat: true, dms: false, saves: false, notes: false },
  newAccountPerms: { proxy: true, youtube: true, games: true, chat: true, dms: true, saves: false, notes: false },
  ytDailyLimit: 5, guestYtDailyLimit: 2, noteMax: 50, noteChars: 40000, allowGuests: true, allowSignup: true,
  announcement: '', // message shown at the top of every page (empty = none)
  guestBlocks: {}, // guest IP address -> blocked until (ms) or -1
  homeIps: [], homeAccount: '', // addresses that skip the login and are signed in as homeAccount automatically
  sites: [], // quick-link tiles on the home page, e.g. [{ "name": "Wikipedia", "url": "https://wikipedia.org" }]
});

const hashSync = (pw) => { const s = crypto.randomBytes(16); return { passwordSalt: s.toString('hex'), passwordHash: crypto.scryptSync(pw, s, 64).toString('hex') }; };
export const hashPw = async (pw) => { const s = crypto.randomBytes(16); return { passwordSalt: s.toString('hex'), passwordHash: (await scrypt(pw, s, 64)).toString('hex') }; };
const DUMMY = hashSync('dummy-password-for-timing');

// ---------- accounts.json ----------
let db = null, mtime = 0, bootMsg = null, checkedAt = 0;
function normalize(d) {
  let dirty = false;
  const def = defaults();
  d.settings = { ...def, ...(d.settings || {}) };
  d.settings.guestPerms = { ...def.guestPerms, ...d.settings.guestPerms };
  d.settings.newAccountPerms = { ...def.newAccountPerms, ...d.settings.newAccountPerms };
  if (!Array.isArray(d.settings.sites)) d.settings.sites = def.sites;
  if (typeof d.settings.announcement !== 'string') d.settings.announcement = '';
  if (!d.settings.guestBlocks || typeof d.settings.guestBlocks !== 'object') d.settings.guestBlocks = {};
  if (!Array.isArray(d.settings.homeIps)) d.settings.homeIps = [];
  if (typeof d.settings.homeAccount !== 'string') d.settings.homeAccount = '';
  const out = {};
  for (const [k, a0] of Object.entries(d.accounts || {})) {
    const name = k.toLowerCase();
    if (!/^[a-z0-9_]{3,16}$/.test(name)) { console.warn(`accounts.json: skipping "${k}" (names are 3-16 letters/numbers/_)`); continue; }
    const a = { ...a0 };
    if (typeof a.setPassword === 'string' && a.setPassword) { Object.assign(a, hashSync(a.setPassword)); dirty = true; }
    if ('setPassword' in a) { delete a.setPassword; dirty = true; }
    if (!a.passwordHash) { console.warn(`accounts.json: "${name}" has no password (add "setPassword")`); continue; }
    a.display = typeof a.display === 'string' && a.display.toLowerCase() === name ? a.display : k; // keeps capital letters
    a.role = a.role === 'admin' ? 'admin' : 'user';
    a.perms = { ...(a.role === 'admin' ? allTrue() : d.settings.newAccountPerms), ...(a.perms || {}) };
    a.block = { all: 0, ...Object.fromEntries(FEATURES.map((f) => [f, 0])), ...(a.block || {}) };
    a.ytUnlimited = !!a.ytUnlimited;
    a.ytDailyLimit = Number.isFinite(a.ytDailyLimit) ? a.ytDailyLimit : null;
    a.noteMax = Number.isFinite(a.noteMax) ? a.noteMax : null; a.noteChars = Number.isFinite(a.noteChars) ? a.noteChars : null; // null = the site default
    a.created ||= Date.now(); a.note = String(a.note || '');
    out[name] = a;
  }
  d.accounts = out;
  return dirty;
}
function write() {
  const body = JSON.stringify({ _readme: README, settings: db.settings, accounts: db.accounts }, null, 2);
  const tmp = file('accounts.json.tmp'); fs.writeFileSync(tmp, body); fs.renameSync(tmp, file('accounts.json'));
  mtime = fs.statSync(file('accounts.json')).mtimeMs;
}
function load() {
  const now = Date.now(); if (db && now - checkedAt < 1000) return db; // every request asks for accounts several times: look at the file once a second, not every time
  checkedAt = now;
  let st = null; try { st = fs.statSync(file('accounts.json')); } catch {}
  if (db && st && st.mtimeMs === mtime) return db;
  if (st) {
    try {
      const d = JSON.parse(fs.readFileSync(file('accounts.json'), 'utf8'));
      const dirty = normalize(d); db = d; mtime = st.mtimeMs; if (dirty) write();
    } catch (e) { console.error('accounts.json could not be read (' + e.message + '). Keeping the last good copy.'); if (!db) { db = { settings: defaults(), accounts: {} }; normalize(db); } mtime = st.mtimeMs; }
  } else { db = { settings: defaults(), accounts: {} }; normalize(db); }
  // make sure there is always an admin
  if (!Object.values(db.accounts).some((a) => a.role === 'admin')) {
    const pw = crypto.randomBytes(6).toString('base64url');
    db.accounts.admin = { role: 'admin', ...hashSync(pw), perms: allTrue(), block: {}, ytUnlimited: true, ytDailyLimit: null, created: Date.now(), note: 'owner' };
    normalize(db); write(); bootMsg = { user: 'admin', pw };
  }
  return db;
}
export const bootMessage = () => { load(); const m = bootMsg; bootMsg = null; return m; };
export const settings = () => load().settings;
const NOTE_RANGE = { noteMax: [1, 500], noteChars: [100, 200000] };
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(v)));
export function saveSettings(patch) {
  const s = load().settings;
  if (typeof patch.announcement === 'string') s.announcement = patch.announcement.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
  for (const k of ['allowGuests', 'allowSignup', 'alerts', 'requireApproval']) if (typeof patch[k] === 'boolean') s[k] = patch[k];
  for (const k of ['ytDailyLimit', 'guestYtDailyLimit']) if (Number.isFinite(patch[k])) s[k] = Math.max(0, Math.min(500, Math.floor(patch[k])));
  for (const [k, [lo, hi]] of Object.entries(NOTE_RANGE)) if (Number.isFinite(patch[k])) s[k] = clampInt(patch[k], lo, hi);
  for (const k of ['guestPerms', 'newAccountPerms']) if (patch[k]) for (const f of FEATURES) if (typeof patch[k][f] === 'boolean') s[k][f] = patch[k][f];
  write();
}
// A home network is matched by its "network part": the whole address for IPv4, the first half (/64) for IPv6,
// because every device in a house gets its own IPv6 address but they all share that first half.
export function netKey(ip) {
  ip = String(ip || '').trim().toLowerCase(); if (ip.startsWith('v6:')) return ip; const m4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (m4) return m4[1];
  if (!ip.includes(':')) return ip;
  let [h, t = ''] = ip.split('::'); const a = h ? h.split(':') : [], b = t ? t.split(':') : [];
  const full = ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return 'v6:' + full.slice(0, 4).map((x) => x.padStart(4, '0')).join(':');
}
export function setHome(ips, account) { const s = load().settings; s.homeIps = [...new Set(ips.filter(Boolean).map(netKey))].slice(0, 10); s.homeAccount = String(account || '').toLowerCase(); write(); }
// the account to sign in automatically for this address (or null)
export function homeAccountFor(ip) { const s = load().settings; if (!s.homeAccount || !s.homeIps.map(netKey).includes(netKey(ip))) return null; const a = load().accounts[s.homeAccount]; return a && a.role !== 'admin' ? s.homeAccount : null; } // never auto-signs into an admin
export function guestBlockOf(ip) { const b = load().settings.guestBlocks; const v = b[ip]; if (v === -1 || v > Date.now()) return v; if (v !== undefined) { delete b[ip]; write(); } return 0; }
export function blockGuestIp(ip, until) { if (!ip) return; load().settings.guestBlocks[ip] = until; write(); }
export function unblockGuestIp(ip) { const b = load().settings.guestBlocks; delete b[ip]; write(); }
export async function renameUser(oldName, newRaw) {
  oldName = String(oldName).toLowerCase(); const disp = String(newRaw || '').trim(), newName = disp.toLowerCase();
  const d = load(); if (!d.accounts[oldName]) return { error: 'No such account' };
  const e = validName(newName); if (e) return { error: e };
  if (oldName === newName) { // only the capital letters change
    if (d.accounts[oldName].display === disp) return { error: 'That is already the name' };
    d.accounts[oldName].display = disp; write(); return { ok: true, key: newName, display: disp };
  }
  if (d.accounts[newName]) return { error: 'That username is taken' };
  d.accounts[newName] = { ...d.accounts[oldName], display: disp }; delete d.accounts[oldName];
  if (d.settings.homeAccount === oldName) d.settings.homeAccount = newName;
  write();
  roll(); if (usage.users[oldName]) { usage.users[newName] = usage.users[oldName]; delete usage.users[oldName]; saveSoon('usage.json', () => usage); }
  for (const a of activity) if (a.u === oldName) a.u = newName; saveSoon('activity.json', () => activity, 5000);
  if (presence.has(oldName)) { presence.set(newName, presence.get(oldName)); presence.delete(oldName); }
  return { ok: true, key: newName, display: disp };
}
export const getUser = (name) => { const a = load().accounts[String(name).toLowerCase()]; return a ? { name: String(name).toLowerCase(), ...a } : null; };
export const listUsers = () => Object.entries(load().accounts).filter(([, a]) => !a.pending).map(([name, a]) => ({ name, ...a }));
// accounts waiting for the owner's approval (only exist while "Require approval" is on)
export const listPending = () => Object.entries(load().accounts).filter(([, a]) => a.pending).map(([name, a]) => ({ name, display: a.display || name, created: a.created, via: a.via || '' }));
export function approveUser(name) { return mut(name, (a) => { delete a.pending; }); }
const mut = (name, fn) => { const a = load().accounts[String(name).toLowerCase()]; if (!a) return false; fn(a); write(); return true; };

export const validName = (n) => { n = String(n || '').toLowerCase(); if (!/^[a-z0-9_]{3,16}$/.test(n)) return 'Username: 3-16 letters, numbers or _'; if (RESERVED.has(n) || /^guest/.test(n)) return 'That name is reserved'; return null; };
export const validPw = (p) => (String(p || '').length < 6 ? 'Password must be at least 6 characters' : String(p).length > 100 ? 'Password too long' : null);

export async function verify(name, pw) {
  const a = load().accounts[String(name || '').toLowerCase()];
  const h = a || DUMMY;
  const got = await scrypt(String(pw || ''), Buffer.from(h.passwordSalt, 'hex'), 64);
  const ok = crypto.timingSafeEqual(got, Buffer.from(h.passwordHash, 'hex')) && !!a;
  return ok ? getUser(name) : null;
}
export async function createUser(name, pw, opts = {}) {
  const disp = String(name || '').trim(); name = disp.toLowerCase();
  const e = validName(name) || validPw(pw); if (e) return { error: e };
  const d = load(); if (d.accounts[name]) return { error: 'That username is taken' };
  const role = opts.role === 'admin' ? 'admin' : 'user';
  d.accounts[name] = { ...(opts.pending ? { pending: true } : {}), ...(opts.via ? { via: String(opts.via).slice(0, 40) } : {}), display: disp, role, ...(await hashPw(pw)), perms: role === 'admin' ? allTrue() : { ...d.settings.newAccountPerms }, block: {}, ytUnlimited: role === 'admin', ytDailyLimit: null, created: Date.now(), note: '' };
  normalize(d); write(); return { user: getUser(name) };
}
export async function setPassword(name, pw) { const e = validPw(pw); if (e) return e; const h = await hashPw(pw); mut(name, (a) => Object.assign(a, h)); return null; }
export function deleteUser(name) { const d = load(); name = String(name).toLowerCase(); if (!d.accounts[name]) return false; delete d.accounts[name]; write(); return true; }
export function updateUser(name, p) {
  return mut(name, (a) => {
    if (p.perms) for (const f of FEATURES) if (typeof p.perms[f] === 'boolean') a.perms[f] = p.perms[f];
    if (typeof p.ytUnlimited === 'boolean') a.ytUnlimited = p.ytUnlimited;
    if ('ytDailyLimit' in p) a.ytDailyLimit = Number.isFinite(p.ytDailyLimit) ? Math.max(0, Math.min(500, Math.floor(p.ytDailyLimit))) : null;
    if (p.block) for (const [k, v] of Object.entries(p.block)) if (['all', ...FEATURES].includes(k) && Number.isFinite(v)) a.block[k] = v;
    for (const [k, [lo, hi]] of Object.entries(NOTE_RANGE)) if (k in p) a[k] = Number.isFinite(p[k]) ? clampInt(p[k], lo, hi) : null;
    if (typeof p.note === 'string') a.note = p.note.slice(0, 200);
    if (p.role === 'admin' || p.role === 'user') a.role = p.role;
  });
}
export const adminCount = () => Object.values(load().accounts).filter((a) => a.role === 'admin').length;

// ---------- who is allowed to do what ----------
export function identityOf(sess) {
  const S = settings();
  if (sess.guest) return { name: sess.gname, display: sess.gname, key: 'guest:' + sess.ip, guest: true, admin: false, perms: S.guestPerms, block: guestBlockOf(sess.ip) ? { all: guestBlockOf(sess.ip) } : {}, ytUnlimited: false, ytLimit: S.guestYtDailyLimit };
  const a = getUser(sess.user); if (!a || a.pending) return null;
  const admin = a.role === 'admin';
  return { name: a.name, display: a.display || a.name, key: a.name, guest: false, admin, perms: admin ? allTrue() : a.perms, block: admin ? {} : a.block, ytUnlimited: admin || a.ytUnlimited, ytLimit: a.ytDailyLimit ?? S.ytDailyLimit, noteMax: a.noteMax ?? S.noteMax, noteChars: a.noteChars ?? S.noteChars };
}
export function access(id, feature) {
  if (id.admin) return { ok: true };
  const now = Date.now();
  for (const k of ['all', feature]) { const v = id.block[k]; if (v === -1 || v > now) return { ok: false, why: 'blocked', until: v, scope: k }; }
  if (feature !== 'all' && !id.perms[feature]) return { ok: false, why: 'perm' };
  return { ok: true };
}

// ---------- small json files (debounced writes) ----------
const timers = {};
const loadJson = (n, dflt) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return dflt; } };
const saveSoon = (n, get, ms = 3000) => { clearTimeout(timers[n]); timers[n] = setTimeout(() => fs.writeFile(file(n), JSON.stringify(get(), null, 2), () => {}), ms); };
export const flushAll = () => { for (const n of Object.keys(timers)) clearTimeout(timers[n]); fs.writeFileSync(file('usage.json'), JSON.stringify(usage, null, 2)); fs.writeFileSync(file('activity.json'), JSON.stringify(activity, null, 2)); };

// YouTube: how many different videos each account watched today
const today = () => new Date().toLocaleDateString('en-CA');
let usage = loadJson('usage.json', { day: '', users: {} });
const roll = () => { if (usage.day !== today()) usage = { day: today(), users: {} }; };
export const ytUsed = (key) => { roll(); return (usage.users[key] || []).length; };
export const ytHas = (key, id) => { roll(); return (usage.users[key] || []).includes(id); };
export function ytAdd(key, id) { roll(); const l = (usage.users[key] ||= []); if (!l.includes(id)) l.push(id); saveSoon('usage.json', () => usage); }
export function ytReset(key) { roll(); delete usage.users[key]; saveSoon('usage.json', () => usage); }
export function ytStatus(id) { const used = ytUsed(id.key); return { used, limit: id.ytUnlimited ? null : id.ytLimit, left: id.ytUnlimited ? Infinity : Math.max(0, id.ytLimit - used) }; }

// Activity log + who is online
let activity = loadJson('activity.json', []);
export const presence = new Map(); // name -> {seen, t, k, d, ip, guest}
export function touch(id, ip) { const p = presence.get(id.name) || {}; presence.set(id.name, { ...p, seen: Date.now(), ip, guest: id.guest }); }
export function logAct(name, kind, detail, ip) {
  const t = Date.now(), d = String(detail || '').slice(0, 160);
  const p = presence.get(name) || {};
  if (p.k === kind && p.d === d && t - p.t < 60e3) return; // don't repeat the same thing every request
  activity.push({ t, u: name, k: kind, d }); if (activity.length > 10000) activity.splice(0, activity.length - 10000);
  presence.set(name, { ...p, seen: t, t, k: kind, d, ip: ip || p.ip });
  saveSoon('activity.json', () => activity, 5000);
}
export const activityKinds = () => [...new Set(activity.map((a) => a.k))].sort();
export function queryActivity({ user, kind, q, before, limit = 100 } = {}) {
  const ql = String(q || '').toLowerCase(), out = [];
  for (let i = activity.length - 1; i >= 0 && out.length <= limit; i--) {
    const a = activity[i];
    if (before && a.t >= before) continue; if (user && a.u !== user) continue; if (kind && a.k !== kind) continue;
    if (ql && !(a.d.toLowerCase().includes(ql) || a.u.toLowerCase().includes(ql))) continue;
    out.push(a);
  }
  const more = out.length > limit; if (more) out.pop(); return { items: out, more };
}
export function clearActivity(days) { // days = 0 clears everything, otherwise only entries older than that
  const cut = days ? Date.now() - days * 86400e3 : Infinity, n = activity.length;
  activity = activity.filter((a) => a.t >= cut); saveSoon('activity.json', () => activity, 100); return n - activity.length;
}
export const recentActivity = (n = 100, user) => { const l = user ? activity.filter((a) => a.u === user) : activity; return l.slice(-n).reverse(); };
