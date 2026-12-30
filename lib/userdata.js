// Per-account extras kept in userdata.json: profile (colour, bio), favourite sites, browsing history, favourite / recent games, login history.
// Guests never get an entry. History only stores address + path (no query string) and only the account itself can see it.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { dataFile } from './paths.js';
const FILE = dataFile('userdata.json');
let db = { users: {} };
try { db = { users: {}, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
let timer = null;
const saveSoon = () => { clearTimeout(timer); timer = setTimeout(() => fs.writeFile(FILE, JSON.stringify(db, null, 2), () => {}), 3000); };
export const flush = () => { clearTimeout(timer); try { fs.writeFileSync(FILE, JSON.stringify(db, null, 2)); } catch {} };

export const COLORS = ['#6d8dff', '#ff6b81', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#3bc9db', '#b197fc', '#f783ac', '#a9b4cc'];
export const DEFAULT_PANIC = { key: 'Alt+KeyQ', url: 'https://www.google.com' };
const blank = () => ({ adblock: true, keepHistory: false, panic: { ...DEFAULT_PANIC }, avatar: '', color: '', bio: '', favSites: [], history: [], favGames: [], favVideos: [], favGifs: [], watch: [], notes: [], playlists: [], stats: {}, theme: { mode: 'dark', accent: 'blue' }, playtime: {}, recentGames: [], logins: [] });
const KEYS = Object.keys(blank());
export const get = (name) => { const u = (db.users[name] ||= blank()); for (const k of KEYS) if (u[k] === undefined) u[k] = blank()[k]; return u; };
export const peek = (name) => db.users[name] || null;
export const colorOf = (name) => db.users[name]?.color || '';
export const avatarsMap = () => { const o = {}; for (const [n, u] of Object.entries(db.users)) if (u.avatar) o[n] = u.avatar; return o; };
export const avatarOf = (name) => db.users[name]?.avatar || '';
export function setAvatar(name, file) { const u = get(name), old = u.avatar; u.avatar = file; saveSoon(); return old; }
export const colorsMap = () => { const o = {}; for (const [n, u] of Object.entries(db.users)) if (u.color) o[n] = u.color; return o; };

export function setProfile(name, { color, bio }) {
  const u = get(name);
  if (color !== undefined) u.color = COLORS.includes(color) ? color : '';
  if (bio !== undefined) u.bio = String(bio).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 140);
  saveSoon();
}
const okUrl = (s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
export function addFav(name, title, url) {
  const u = okUrl(url); if (!u) return 'That does not look like a web address';
  const l = get(name).favSites; if (l.length >= 24) return 'You can keep up to 24 favorites';
  if (!l.some((f) => f.url === u.href)) l.push({ name: String(title || u.hostname).trim().slice(0, 30) || u.hostname, url: u.href.slice(0, 500) });
  saveSoon(); return null;
}
export function removeFav(name, url) { const u = get(name); u.favSites = u.favSites.filter((f) => f.url !== url); saveSoon(); }
export function addHistory(name, href) {
  if (!get(name).keepHistory) return; // "Recent pages" is off unless the account turned it on
  const u = okUrl(href); if (!u) return; const url = (u.origin + u.pathname).slice(0, 300);
  const h = get(name).history; const i = h.findIndex((x) => x.url === url); if (i >= 0) h.splice(i, 1);
  h.unshift({ t: Date.now(), url }); if (h.length > 40) h.length = 40; saveSoon();
}
export function setAdblock(name, on) { get(name).adblock = !!on; saveSoon(); }
export function setKeepHistory(name, on) { const u = get(name); u.keepHistory = !!on; if (!on) u.history = []; saveSoon(); }
// the key that hides the Browse page behind another site: "Ctrl+Alt+Shift+Meta+<KeyboardEvent.code>", every part optional but the last
export function setPanic(name, key, url, direct = false) {
  if (!/^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?[A-Za-z0-9]{1,24}$/.test(key)) return 'Press the keys you want to use';
  const u = okUrl(url); if (!u) return 'That does not look like a web address';
  get(name).panic = { key, url: u.href.slice(0, 500), direct: !!direct }; saveSoon(); return null;
}
export function clearHistory(name) { get(name).history = []; saveSoon(); }
export function setFavGame(name, id, on) { const u = get(name); u.favGames = u.favGames.filter((g) => g !== id); if (on && u.favGames.length < 50) u.favGames.push(id); saveSoon(); }
export const touch = () => saveSoon(); // for modules that edit a user record themselves
export function clearLogins() { let n = 0; for (const u of Object.values(db.users)) { n += u.logins?.length || 0; u.logins = []; } saveSoon(); return n; }
// ---- private notes to self ----
export const notesOf = (name) => (peek(name)?.notes || []).slice().sort((a, b) => b.t - a.t);
export function saveNote(name, nid, title, text, max, chars) {
  const u = get(name); title = String(title ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80); text = String(text ?? '').replace(/\u0000/g, '').replace(/\r\n/g, '\n');
  let n = nid ? u.notes.find((x) => x.id === nid) : null;
  if (nid && !n) return { error: 'That note no longer exists' };
  // never cut text off: refuse instead. A note already over a lowered limit can still be edited as long as it does not grow.
  if (text.length > chars && text.length > (n?.text.length || 0)) return { error: `Too long. A note can hold ${chars} characters, so this was not saved.` };
  if (!n) { if (u.notes.length >= max) return { error: `You can keep ${max} notes. Delete an old one first.` }; n = { id: crypto.randomBytes(6).toString('hex'), title: '', text: '', t: 0 }; u.notes.push(n); }
  n.title = title; n.text = text; n.t = Date.now(); saveSoon(); return { note: n };
}
export function deleteNote(name, nid) { const u = get(name), c = u.notes.length; u.notes = u.notes.filter((x) => x.id !== nid); if (u.notes.length !== c) { saveSoon(); return true; } return false; }
// ---- movies recently watched, with the spot you stopped at (f = path inside movies/) ----
export const moviesOf = (name) => peek(name)?.movies || [];
export const movieOf = (name, f) => moviesOf(name).find((m) => m.f === f) || null;
export function addMovie(name, f) {
  const u = get(name), old = (u.movies || []).find((m) => m.f === f);
  u.movies = [{ f, t: Date.now(), pos: old?.pos || 0, dur: old?.dur || 0 }, ...(u.movies || []).filter((m) => m.f !== f)].slice(0, 100); saveSoon();
}
export function setMoviePos(name, f, pos, dur) { const m = movieOf(name, f); if (!m || !Number.isFinite(pos) || !Number.isFinite(dur)) return; m.pos = Math.max(0, Math.min(Math.floor(pos), 86400)); m.dur = Math.max(0, Math.min(Math.floor(dur), 86400)); saveSoon(); }
export function clearMovies(name) { get(name).movies = []; saveSoon(); }
// ---- YouTube watch history with the spot you stopped at ----
export function addWatch(name, id, title) {
  if (!/^[\w-]{11}$/.test(id)) return; const u = get(name), old = u.watch.find((w) => w.id === id);
  u.watch = u.watch.filter((w) => w.id !== id);
  u.watch.unshift({ id, title: String(title || 'Video').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120), t: Date.now(), pos: old?.pos || 0, dur: old?.dur || 0 });
  if (u.watch.length > 100) u.watch.length = 100; saveSoon();
}
export function setWatchPos(name, id, pos, dur) { const w = get(name).watch.find((x) => x.id === id); if (!w || !Number.isFinite(pos) || !Number.isFinite(dur)) return; w.pos = Math.max(0, Math.min(Math.floor(pos), 86400)); w.dur = Math.max(0, Math.min(Math.floor(dur), 86400)); saveSoon(); }
export const watchOf = (name, id) => peek(name)?.watch?.find((w) => w.id === id) || null;
export function removeWatch(name, id) { const u = get(name); u.watch = u.watch.filter((w) => w.id !== id); saveSoon(); }
export function clearWatch(name) { get(name).watch = []; saveSoon(); }
export const favGifs = (name) => get(name).favGifs || [];
export function setFavGif(name, url, prev, on) {
  const u = get(name); u.favGifs = (u.favGifs || []).filter((g) => g.url !== url);
  if (on) { if (u.favGifs.length >= 60) return 'You can keep up to 60 favorite GIFs'; u.favGifs.unshift({ url, prev: prev || url }); }
  saveSoon(); return null;
}
export function setFavVideo(name, vid, title, on) {
  if (!/^[\w-]{11}$/.test(vid)) return 'Bad video';
  const u = get(name); u.favVideos = u.favVideos.filter((v) => v.id !== vid);
  if (on) { if (u.favVideos.length >= 60) return 'You can keep up to 60 favorite videos'; u.favVideos.unshift({ id: vid, title: String(title || 'Video').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) || 'Video' }); }
  saveSoon(); return null;
}
export const themeOf = (name) => db.users[name]?.theme || null;
export function setTheme(name, mode, accent) { const u = get(name); u.theme = { mode: ['dark', 'light', 'black'].includes(mode) ? mode : 'dark', accent: ['blue', 'purple', 'pink', 'green', 'orange', 'teal', 'red'].includes(accent) ? accent : 'blue' }; saveSoon(); }
// ---- daily activity counters (time with the site open, chat messages sent, DMs sent, YouTube videos) ----
const dayKey = () => new Date().toLocaleDateString('en-CA');
export function bumpStat(name, key, n = 1) {
  const st = get(name).stats; const o = (st[dayKey()] ||= { ms: 0, chat: 0, dm: 0, yt: 0 }); o[key] = (o[key] || 0) + n;
  const ks = Object.keys(st); if (ks.length > 60) for (const k of ks.sort().slice(0, ks.length - 60)) delete st[k];
  saveSoon();
}
export const statsOf = (name) => peek(name)?.stats || {};
export const playtimeOf = (name) => peek(name)?.playtime || {};
export function addPlaytime(name, game, ms) { const u = get(name); u.playtime[game] = (u.playtime[game] || 0) + ms; saveSoon(); }
export function playedGame(name, id) { const u = get(name); u.recentGames = [id, ...u.recentGames.filter((g) => g !== id)].slice(0, 8); saveSoon(); }

// ---- login history ----
export function device(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const o = /CrOS/.test(ua) ? 'ChromeOS' : /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
}
export function recordLogin(name, ip, ua, how = 'password') { const l = get(name).logins; l.unshift({ t: Date.now(), ip: String(ip || ''), dev: device(ua), how }); if (l.length > 25) l.length = 25; saveSoon(); }
export function loginsOf(name) { const l = peek(name)?.logins || []; const day = Date.now() - 86400e3; return { logins: l, ips24h: [...new Set(l.filter((x) => x.t > day).map((x) => x.ip))].length }; }

export const getMeta = (k) => (db.meta || {})[k]; export function setMeta(k, v) { (db.meta ||= {})[k] = v; saveSoon(); }
export function rename(a, b) { if (db.users[a]) { db.users[b] = db.users[a]; delete db.users[a]; saveSoon(); } }
export function remove(name) { try { const f = db.users[name]?.avatar; if (f) fs.unlink(new URL('../avatars/' + f, import.meta.url), () => {}); } catch {}
  if (db.users[name]) { delete db.users[name]; saveSoon(); } }
