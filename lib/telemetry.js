// Traffic numbers for the desktop control app (and anyone reading the files).
// Writes status.json (live, every 5 s) and traffic-history.json (hourly totals kept for a year).
// No addresses or names are stored: unique visitors are only counted.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as data from './data.js';
import { errors } from './health.js';

const STATUS = fileURLToPath(new URL('../status.json', import.meta.url));
const HISTORY = fileURLToPath(new URL('../traffic-history.json', import.meta.url));
const KEEP_HOURS = 24 * 400, MIN_KEEP = 180;
const startedAt = Date.now();

const hourKey = (t = Date.now()) => { const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}`; };
const LABELS = new Set(['yt', 'games', 'chat', 'admin', 'login', 'notes', 'people', 'profile', 'help', 'privacy', 'me', 'api', 'go', 'p', 'movies']);
const labelOf = (pathname) => { const seg = pathname.split('/')[1] || ''; if (seg === '') return 'home'; if (/\.(png|ico|gif|jpg|svg|css|js|woff2?)$/.test(seg)) return 'static'; return LABELS.has(seg) ? seg : 'other'; };

let history = {}; try { history = JSON.parse(fs.readFileSync(HISTORY, 'utf8')).hours || {}; } catch {}
let cur = { key: hourKey(), ips: new Set() }; // unique visitors this hour (in memory only)
let mins = []; // last MIN_KEEP minutes: {t, req, rl, e5}
let minute = { t: Math.floor(Date.now() / 60e3), req: 0, rl: 0, e5: 0, auth: 0 };
let recent = []; // [timestamp, rateLimited(0/1)] for the last 60 s
let dirty = false;

function bucket(key) { return history[key] || (history[key] = { req: 0, auth: 0, anon: 0, rl: 0, s4: 0, s5: 0, uniq: 0, peak: 0, paths: {} }); }
function roll() {
  const m = Math.floor(Date.now() / 60e3);
  while (minute.t < m) { mins.push(minute); if (mins.length > MIN_KEEP) mins.shift(); const b = bucket(hourKey(minute.t * 60e3)); b.peak = Math.max(b.peak, minute.req); minute = { t: minute.t + 1, req: 0, rl: 0, e5: 0, auth: 0 }; if (mins.length && minute.t < m - 5) minute.t = m; }
  const k = hourKey(); if (k !== cur.key) { bucket(cur.key).uniq = cur.ips.size; cur = { key: k, ips: new Set() }; }
}

export function hit(req, res, ip, authed) {
  roll();
  let path = '/'; try { path = new URL(req.url, 'http://x').pathname; } catch {}
  const label = labelOf(path), b = bucket(cur.key);
  b.req++; minute.req++; authed ? (b.auth++, minute.auth++) : b.anon++;
  if (label !== 'static') b.paths[label] = (b.paths[label] || 0) + 1;
  cur.ips.add(ip); b.uniq = cur.ips.size;
  recent.push(Date.now()); dirty = true;
  res.on('finish', () => {
    const c = res.statusCode, bb = bucket(cur.key);
    if (c === 429) { bb.rl++; minute.rl++; } else if (c >= 500) { bb.s5++; minute.e5++; } else if (c >= 400) bb.s4++;
    dirty = true;
  });
}

function topLabels(n) { const sum = {}; for (let i = 0; i < 24; i++) { const b = history[hourKey(Date.now() - i * 3600e3)]; if (b) for (const [k, v] of Object.entries(b.paths)) sum[k] = (sum[k] || 0) + v; } return Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, n); }

function writeStatus() {
  roll();
  const now = Date.now(); recent = recent.filter((t) => now - t < 60e3);
  const online = []; let guests = 0;
  for (const [name, p] of data.presence) if (now - (p.seen || 0) < 90e3) { if (p.guest) guests++; else online.push(name); }
  const mem = process.memoryUsage();
  const s = {
    t: now, startedAt, pid: process.pid, node: process.version, rss: mem.rss, heap: mem.heapUsed,
    rpm: recent.length, online, guests, errors: errors.slice(-20).reverse(),
    minute: { req: minute.req, rl: minute.rl }, minutes: mins.slice(-MIN_KEEP).concat([minute]).map((m) => [m.t, m.req, m.rl, m.e5]),
    topToday: topLabels(8), hour: history[cur.key] || null,
  };
  try { const tmp = STATUS + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, STATUS); } catch {}
}

export function flush() {
  roll();
  const cut = hourKey(Date.now() - KEEP_HOURS * 3600e3); for (const k of Object.keys(history)) if (k < cut) delete history[k];
  try { const tmp = HISTORY + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ v: 1, hours: history })); fs.renameSync(tmp, HISTORY); dirty = false; } catch {}
}

export function start() {
  writeStatus();
  setInterval(writeStatus, 5e3).unref();
  setInterval(() => { if (dirty) flush(); }, 60e3).unref();
}
export function stop() { flush(); try { fs.writeFileSync(STATUS, JSON.stringify({ t: Date.now(), stopped: true })); } catch {} }
