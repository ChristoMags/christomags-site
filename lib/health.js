// Admin health page (/admin/health): uptime, memory, disk use, backups, recent errors, locked-out addresses.
import { view } from './view.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { send, json } from './util.js';
import { page } from './ui.js';
import * as backup from './backup.js';
import * as ud from './userdata.js';
import * as data from './data.js';
import * as extras from './extras.js';
import { cleanUploads } from './chat.js';
import { dataFile } from './paths.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const errors = []; // newest last
export function noteError(msg) { errors.push({ t: Date.now(), msg: String(msg).slice(0, 400) }); if (errors.length > 60) errors.shift(); }

let diskCache = { t: 0, v: null };
function disk() {
  if (Date.now() - diskCache.t < 300e3 && diskCache.v) return diskCache.v; // walking games/ and movies/ is slow: not on every refresh of the page
  const sz = (p) => backup.dirSize(path.join(ROOT, p));
  const v = { saves: sz('saves'), games: sz('games'), backups: sz('backups'), uploads: sz('uploads'), movies: sz('movies'), data: ['accounts.json', 'userdata.json', 'chat.json', 'dms.json', 'activity.json', 'usage.json'].reduce((n, f) => n + backup.dirSize(dataFile(f)), 0) };
  try { const s = fs.statfsSync(ROOT); v.free = Number(s.bavail) * Number(s.bsize); v.total = Number(s.blocks) * Number(s.bsize); } catch {}
  diskCache = { t: Date.now(), v }; return v;
}

export const healthPage = (id) => page({ title: 'Health', id, active: 'admin', head: `<style>${CSS}</style>`, body: HTML + `<script>${JS}</script>` });

export function snapshot(ctx) {
  const mem = process.memoryUsage(), info = ctx.info();
  return {
    now: Date.now(), startedAt: info.startedAt, node: process.version, rss: mem.rss, heap: mem.heapUsed,
    accounts: info.accounts, guests: info.guests, sse: info.sse, sessions: info.sessions, shutdown: info.shutdown, stale: info.stale,
    disk: disk(), backups: backup.list(), backupError: backup.lastBackupError(), errors: errors.slice(-30).reverse(), locks: info.locks,
  };
}

export async function healthApi(req, res, url, ctx, readJson, who) {
  const p = url.pathname;
  if (p === '/admin/api/health') { return json(res, snapshot(ctx)); }
  if (req.method !== 'POST') return send(res, 405, 'POST only', 'text/plain');
  const j = (await readJson(req)) || {};
  if (p === '/admin/api/backup') { const r = await backup.run('manual', ctx.flush); diskCache.t = 0; return json(res, r, r.error ? 500 : 200); }
  if (p === '/admin/api/unlock') { ctx.unlock(String(j.kind || ''), String(j.key || '')); return json(res, { ok: true }); }
  if (p === '/admin/api/cleanup') { const r = cleanup(j, ctx, who); diskCache.t = 0; return json(res, r, r.error ? 400 : 200); }
  return send(res, 404, 'Not found', 'text/plain');
}

const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function cleanup(j, ctx, who) {
  let msg;
  if (j.what === 'logins') msg = `Cleared ${count(ud.clearLogins(), 'sign-in record')}`;
  else if (j.what === 'sessions') msg = `Signed out ${count(ctx.cleanSessions(30), 'old device')}`;
  else if (j.what === 'activity') msg = `Cleared ${count(data.clearActivity(j.days === 0 ? 0 : 30), 'activity entry', 'activity entries')}`;
  else if (j.what === 'adminlog') msg = `Cleared ${count(extras.clearAdminLog(), 'admin log entry', 'admin log entries')}`;
  else if (j.what === 'finished') msg = `Removed ${count(extras.tidyFinished(), 'finished item')}`;
  else if (j.what === 'uploads') { const r = cleanUploads(); msg = `Deleted ${count(r.n, 'unused picture')} (${mb(r.bytes)})`; }
  else if (j.what === 'backups') { const r = backup.deleteOld(); if (r.error) return r; msg = `Deleted ${count(r.n, 'old backup')} (${mb(r.bytes)})`; }
  else return { error: 'Unknown cleanup' };
  ctx.flush(); extras.logAdmin(who, 'cleanup', msg); extras.flush();
  return { ok: true, msg };
}

const CSS = view('health.css');
const HTML = view('health.html');
const JS = view('health.js');
