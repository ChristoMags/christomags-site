// Backups: copies the data files and the saves/, avatars/ and uploads/ folders into backups/<auto|manual>-<date>_<time>/.
// Automatic: once a day (checked every 30 min). Keeps the newest 7 automatic and 5 manual backups.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataFile } from './paths.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const DIR = path.join(ROOT, 'backups');
const FILES = ['accounts.json', 'userdata.json', 'chat.json', 'dms.json', 'activity.json', 'usage.json', 'extras.json', 'pins.json', 'config.json'];
const FOLDERS = ['saves', 'avatars', 'uploads']; // uploads = pictures sent in chat
const KEEP = { auto: 7, manual: 5 };
let running = false, lastError = '';
export const lastBackupError = () => lastError;

export function dirSize(p) { // total bytes of a file/folder (0 if missing)
  try {
    const st = fs.statSync(p); if (!st.isDirectory()) return st.size;
    let n = 0; for (const f of fs.readdirSync(p)) n += dirSize(path.join(p, f)); return n;
  } catch { return 0; }
}
const sizes = new Map(); // a finished backup never changes, so its size is worked out once (keyed by name and time)
export function list() {
  try {
    return fs.readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && /^(auto|manual)-/.test(d.name))
      .map((d) => { const full = path.join(DIR, d.name); let t = 0; try { t = fs.statSync(full).mtimeMs; } catch {} const key = d.name + '|' + t; let bytes = sizes.get(key); if (bytes === undefined) { bytes = dirSize(full); if (!running) sizes.set(key, bytes); } return { name: d.name, kind: d.name.split('-')[0], t, bytes }; })
      .sort((a, b) => b.t - a.t);
  } catch { return []; }
}
const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; };

export async function run(kind, flush) {
  if (running) return { error: 'A backup is already running' };
  running = true; lastError = '';
  const name = `${kind}-${stamp()}`, dest = path.join(DIR, name);
  try {
    try { flush?.(); } catch {}
    fs.mkdirSync(dest, { recursive: true });
    for (const f of FILES) { const src = dataFile(f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dest, f)); }
    for (const d of FOLDERS) { const src = path.join(ROOT, d); if (fs.existsSync(src)) await fs.promises.cp(src, path.join(dest, d), { recursive: true }); }
    for (const k of Object.keys(KEEP)) for (const b of list().filter((x) => x.kind === k).slice(KEEP[k])) fs.rmSync(path.join(DIR, b.name), { recursive: true, force: true });
    return { ok: true, name, bytes: dirSize(dest) };
  } catch (e) {
    lastError = e.message; try { fs.rmSync(dest, { recursive: true, force: true }); } catch {}
    return { error: 'Backup failed: ' + e.message };
  } finally { running = false; }
}
export function schedule(flush, onResult) {
  const tick = async () => {
    const last = list().find((b) => b.kind === 'auto');
    if (!last || Date.now() - last.t > 23.5 * 3600e3) { const r = await run('auto', flush); onResult?.(r); }
  };
  setTimeout(tick, 60e3); setInterval(tick, 30 * 60e3);
}
export function deleteOld() { // keeps only the newest backup
  if (running) return { error: 'A backup is running. Try again in a minute.' };
  let n = 0, bytes = 0;
  for (const b of list().slice(1)) { fs.rmSync(path.join(DIR, b.name), { recursive: true, force: true }); n++; bytes += b.bytes; }
  return { n, bytes };
}
export const restoreHelp = (name) => `To restore: stop the site, copy the files from backups\\${name} over the ones in the site's data folder (and the saves, avatars and uploads folders into the site folder), then start it again.`;
