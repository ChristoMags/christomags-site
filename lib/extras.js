// Small stores kept in extras.json: game requests, the admin action log and one-time-style invite codes.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { dataFile } from './paths.js';

const FILE = dataFile('extras.json');
let db = { requests: [], adminLog: [], invites: [], suggestions: [], movieRequests: [] };
try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); for (const k of Object.keys(db)) if (Array.isArray(j[k])) db[k] = j[k]; } catch {}
let timer;
const saveSoon = () => { clearTimeout(timer); timer = setTimeout(() => fs.writeFile(FILE, JSON.stringify(db, null, 2), () => {}), 2000); };
export const flush = () => { clearTimeout(timer); try { fs.writeFileSync(FILE, JSON.stringify(db, null, 2)); } catch {} };
const id6 = () => crypto.randomBytes(6).toString('hex');
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

// ---- suggestions (ideas for the site) ----
export function addSuggestion(user, display, text) {
  text = clean(text, 500);
  if (text.length < 5) return { error: 'Write a little more so the owner knows what you mean' };
  const day = Date.now() - 864e5; if (db.suggestions.filter((s) => s.user === user && s.t > day).length >= 5) return { error: 'You can send 5 suggestions a day. Try again tomorrow.' };
  if (db.suggestions.some((s) => s.user === user && s.status === 'new' && s.text.toLowerCase() === text.toLowerCase())) return { error: 'You already sent that one' };
  const s = { id: id6(), t: Date.now(), user, display: display || user, text, status: 'new' };
  db.suggestions.push(s); if (db.suggestions.length > 300) db.suggestions.splice(0, db.suggestions.length - 300); saveSoon(); return { suggestion: s };
}
export const suggestionsOf = (user) => db.suggestions.filter((s) => s.user === user).slice(-10).reverse();
export const allSuggestions = () => db.suggestions.slice().reverse();
export function setSuggestionStatus(sid, status) { const s = db.suggestions.find((x) => x.id === sid); if (!s || !['new', 'done', 'dismissed'].includes(status)) return false; s.status = status; saveSoon(); return true; }
export function deleteSuggestion(sid) { const n = db.suggestions.length; db.suggestions = db.suggestions.filter((x) => x.id !== sid); if (db.suggestions.length !== n) { saveSoon(); return true; } return false; }

// ---- game requests ----
export const requestsOf = (user) => db.requests.filter((r) => r.user === user).slice(-20).reverse();
export const allRequests = () => db.requests.slice().reverse();
export function addRequest(user, display, title, link) {
  title = clean(title, 80); link = clean(link, 300);
  if (title.length < 2) return { error: 'Write the name of the game' };
  if (link && !/^https?:\/\//i.test(link)) return { error: 'The link must start with http:// or https://' };
  const day = Date.now() - 864e5; if (db.requests.filter((r) => r.user === user && r.t > day).length >= 3) return { error: 'You can send 3 requests a day. Try again tomorrow.' };
  if (db.requests.some((r) => r.user === user && r.status === 'new' && r.title.toLowerCase() === title.toLowerCase())) return { error: 'You already asked for that one' };
  const r = { id: id6(), t: Date.now(), user, display: display || user, title, link, status: 'new' };
  db.requests.push(r); if (db.requests.length > 300) db.requests.splice(0, db.requests.length - 300); saveSoon(); return { request: r };
}
export function setRequestStatus(rid, status) { const r = db.requests.find((x) => x.id === rid); if (!r || !['new', 'added', 'declined'].includes(status)) return false; r.status = status; saveSoon(); return true; }
export function deleteRequest(rid) { const n = db.requests.length; db.requests = db.requests.filter((x) => x.id !== rid); if (db.requests.length !== n) { saveSoon(); return true; } return false; }

// ---- movie requests ----
export const movieRequestsOf = (user) => db.movieRequests.filter((r) => r.user === user).slice(-20).reverse();
export const allMovieRequests = () => db.movieRequests.slice().reverse();
export function addMovieRequest(user, display, title, link) {
  title = clean(title, 80); link = clean(link, 300);
  if (title.length < 2) return { error: 'Write the name of the movie' };
  if (link && !/^https?:\/\//i.test(link)) return { error: 'The link must start with http:// or https://' };
  const day = Date.now() - 864e5; if (db.movieRequests.filter((r) => r.user === user && r.t > day).length >= 3) return { error: 'You can send 3 requests a day. Try again tomorrow.' };
  if (db.movieRequests.some((r) => r.user === user && r.status === 'new' && r.title.toLowerCase() === title.toLowerCase())) return { error: 'You already asked for that one' };
  const r = { id: id6(), t: Date.now(), user, display: display || user, title, link, status: 'new' };
  db.movieRequests.push(r); if (db.movieRequests.length > 300) db.movieRequests.splice(0, db.movieRequests.length - 300); saveSoon(); return { request: r };
}
export function setMovieRequestStatus(rid, status) { const r = db.movieRequests.find((x) => x.id === rid); if (!r || !['new', 'added', 'declined'].includes(status)) return false; r.status = status; saveSoon(); return true; }
export function deleteMovieRequest(rid) { const n = db.movieRequests.length; db.movieRequests = db.movieRequests.filter((x) => x.id !== rid); if (db.movieRequests.length !== n) { saveSoon(); return true; } return false; }

// ---- admin action log ----
export function logAdmin(actor, action, detail) {
  db.adminLog.push({ t: Date.now(), by: actor, a: clean(action, 40), d: clean(detail, 300) });
  if (db.adminLog.length > 3000) db.adminLog.splice(0, db.adminLog.length - 3000); saveSoon();
}
export function clearAdminLog() { const n = db.adminLog.length; db.adminLog = []; saveSoon(); return n; }
export function tidyFinished() { // handled suggestions and requests, and codes that can no longer be used
  const count = () => db.suggestions.length + db.requests.length + db.movieRequests.length + db.invites.length, before = count();
  db.suggestions = db.suggestions.filter((s) => s.status === 'new'); db.requests = db.requests.filter((r) => r.status === 'new'); db.movieRequests = db.movieRequests.filter((r) => r.status === 'new');
  db.invites = db.invites.filter((i) => state(i) === 'active'); saveSoon(); return before - count();
}
export function queryAdminLog({ q, before, limit = 100 } = {}) {
  const ql = String(q || '').toLowerCase(), out = [];
  for (let i = db.adminLog.length - 1; i >= 0 && out.length <= limit; i--) {
    const e = db.adminLog[i]; if (before && e.t >= before) continue;
    if (ql && !(`${e.by} ${e.a} ${e.d}`.toLowerCase().includes(ql))) continue; out.push(e);
  }
  const more = out.length > limit; if (more) out.pop(); return { items: out, more };
}

// ---- invite codes: each works for a set number of people, and can expire ----
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const pretty = (i) => (i.custom ? i.code : i.code.slice(0, 4) + '-' + i.code.slice(4)); // random codes read XXXX-XXXX; chosen ones are shown as they are
export function createInvite({ label, uses, days, by, code }) {
  uses = Math.max(1, Math.min(500, Math.floor(Number(uses)) || 1)); days = Math.max(0, Math.min(365, Math.floor(Number(days)) || 0));
  let c = '', custom = false;
  if (String(code || '').trim()) { // a code the owner chose, such as someone's name
    c = norm(code); custom = true;
    if (c.length < 4 || c.length > 20) return { error: 'A custom code needs 4 to 20 letters or numbers' };
    if (db.invites.some((i) => i.code === c)) return { error: 'That code already exists. Pick another one or delete the old code.' };
  } else do { c = Array.from(crypto.randomBytes(8), (b) => ALPHA[b % ALPHA.length]).join(''); } while (db.invites.some((i) => i.code === c));
  const inv = { id: id6(), code: c, custom, label: clean(label, 40), max: uses, used: 0, exp: days ? Date.now() + days * 864e5 : 0, created: Date.now(), by, usedBy: [] };
  db.invites.push(inv); saveSoon(); return view(inv);
}
const state = (i) => (i.used >= i.max ? 'used up' : i.exp && i.exp < Date.now() ? 'expired' : 'active');
const view = (i) => ({ id: i.id, code: pretty(i), label: i.label, max: i.max, used: i.used, exp: i.exp, created: i.created, usedBy: i.usedBy, state: state(i) });
export const listInvites = () => db.invites.slice().reverse().map(view);
export function deleteInvite(iid) { const n = db.invites.length; db.invites = db.invites.filter((i) => i.id !== iid); if (db.invites.length !== n) { saveSoon(); return true; } return false; }
// Takes one use of a code (returns the invite's label, or null if it is not a working code). Call refundInvite if the sign-up then fails.
export function consumeInvite(code) {
  const c = norm(code); if (c.length < 4 || c.length > 20) return null;
  const i = db.invites.find((x) => x.code === c); if (!i || state(i) !== 'active') return null;
  i.used++; saveSoon(); return { id: i.id, label: i.label };
}
export function refundInvite(iid) { const i = db.invites.find((x) => x.id === iid); if (i && i.used > 0) { i.used--; saveSoon(); } }
export function noteInviteUser(iid, username) { const i = db.invites.find((x) => x.id === iid); if (i) { i.usedBy.push(username); saveSoon(); } }
export const inviteStats = () => ({ active: db.invites.filter((i) => state(i) === 'active').length });
