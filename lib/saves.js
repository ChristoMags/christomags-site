// Per-account game saves. Files live in  saves/<username>/<game>/<file>  next to server.js.
// Only the games/files listed in GAME_SAVES can be stored; guests can't save.
import { view } from './view.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { json, readBody } from './util.js';
import { DB_GAMES, DB_FILE } from './dbsync.js';

const ROOT = fileURLToPath(new URL('../saves/', import.meta.url));
// Automatic browser-storage sync is switched OFF: these games now save by uploading the file the game itself exports
// (see FILE_GAMES / fileHandle below). The old sync code stays in case it is wanted again: put the entries back to turn it on.
//   was: { 'stardew-valley': ['Saves.tar', 'DevicePreferences.tar'], 'eaglercraft-26-3': ['Worlds.bin'], 'eaglercraft-1-12-wasm': ['Worlds.bin'] }
// Games kept on the account by lib/dbsync.js (their progress is in a browser database): one file each, Data.bin
export const GAME_SAVES = Object.fromEntries(Object.keys(DB_GAMES).map((g) => [g, [DB_FILE]]));
// Ting and Papers, Please have their own Export/Load save buttons (a JSON file). Animal Crossing has Export/Import for its Slot A and Slot B in its own panel; Deltarune has a 'download saves as zip' button and a file upload panel.
export const FILE_GAMES = new Set(['stardew-valley', 'eaglercraft-26-3', 'eaglercraft-1-12-wasm', 'animal-crossing', 'deltarune-fixed', 'ting-wd', 'there-is-no-game', 'papersplease', 'papers-please']);
// A game's folder or file name can hold capitals and spaces ("Papers Please"); its save key is the same name in lower case with dashes.
export const saveKey = (id) => String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const isFileGame = (id) => FILE_GAMES.has(saveKey(id));
// games whose saves are synced by the wrapper page (browser database) instead of a script injected into the game
export const IDB_GAMES = new Set();
const MAX_FILE = 40e6, MAX_USER = 500e6, MAX_BY_FILE = { 'Worlds.bin': 250e6, [DB_FILE]: 90e6 }; // 90 MB: the tunnel refuses uploads much over 100 MB
const dirOf = (user, game) => path.join(ROOT, user, game);

export function renameSaves(a, b) { try { if (fs.existsSync(path.join(ROOT, a))) fs.renameSync(path.join(ROOT, a), path.join(ROOT, b)); } catch {} }
export function deleteSaves(user) { try { fs.rmSync(path.join(ROOT, user), { recursive: true, force: true }); } catch {} }
const userBytes = (user, exceptPath) => {
  let n = 0; const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch {} for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p !== exceptPath) n += fs.statSync(p).size; } };
  walk(path.join(ROOT, user)); return n;
};

export const userSaveBytes = (user) => userBytes(user, '');

export async function saveHandle(req, res, url, id) {
  if (id.guest) return json(res, { error: 'Guests cannot save. Create an account to keep your progress.' }, 403);
  const m = /^\/api\/save\/([a-z0-9-]+)(?:\/([A-Za-z0-9._-]+))?$/.exec(url.pathname);
  if (!m || !Object.hasOwn(GAME_SAVES, m[1])) return json(res, { error: 'Unknown game' }, 404);
  const game = m[1], allowed = GAME_SAVES[game], dir = dirOf(id.name, game);
  if (!m[2]) { // list
    const files = {};
    for (const f of allowed) { try { const st = fs.statSync(path.join(dir, f)); files[f] = { size: st.size, savedAt: Math.round(st.mtimeMs) }; } catch {} }
    return json(res, { files });
  }
  const file = m[2]; if (!allowed.includes(file)) return json(res, { error: 'Not a save file for this game' }, 400);
  const full = path.join(dir, file);
  if (req.method === 'GET') {
    let st; try { st = fs.statSync(full); } catch { return json(res, { error: 'No save yet' }, 404); }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-store', 'x-saved-at': String(Math.round(st.mtimeMs)) });
    return fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
  }
  if (req.method === 'PUT') {
    let body; try { body = await readBody(req, MAX_BY_FILE[file] || MAX_FILE); } catch { return json(res, { error: 'Save is too large' }, 413); }
    if (!body.length) return json(res, { error: 'Empty save' }, 400);
    if (userBytes(id.name, full) + body.length > MAX_USER) return json(res, { error: 'Your save storage is full' }, 413);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = full + '.tmp'; fs.writeFileSync(tmp, body);
    if (fs.existsSync(full)) fs.renameSync(full, full + '.prev'); // keep the previous version as a safety net
    fs.renameSync(tmp, full);
    const at = Date.now(); // the server's clock is the version number (devices' clocks can disagree)
    return json(res, { ok: true, savedAt: Math.round(at) });
  }
  return json(res, { error: 'Method not allowed' }, 405);
}

// Script injected at the top of a game's <head>: pulls the account's saves into the browser's storage before the game
// starts, then uploads changes. It uses XMLHttpRequest because the game replaces window.fetch.
export const syncScript = (game) => '<script>' + view('save-sync.js', {
  gameJs: JSON.stringify(game),
  keysJs: JSON.stringify(GAME_SAVES[game])
}) + '</script>';

// ---- Save files: the file a game exports, kept as-is on the account (saves/<user>/<game>/files/<name>) ----
const MAX_FILES = 15, MAX_SAVEFILE = 250e6;
const cleanName = (n) => { let x; try { x = decodeURIComponent(n); } catch { return ''; } x = x.replace(/[^\w. ()+-]/g, '_').replace(/^\.+/, '').slice(0, 80); return x; };
export async function fileHandle(req, res, url, id) {
  if (id.guest) return json(res, { error: 'Guests cannot save. Create an account to keep your progress.' }, 403);
  const m = /^\/api\/savefile\/([a-z0-9-]+)(?:\/([^/]+))?$/.exec(url.pathname);
  if (!m || !FILE_GAMES.has(m[1])) return json(res, { error: 'Unknown game' }, 404);
  const dir = path.join(dirOf(id.name, m[1]), 'files');
  const list = () => { let out = []; try { out = fs.readdirSync(dir).filter((f) => !f.endsWith('.tmp')).map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, size: st.size, at: Math.round(st.mtimeMs) }; }); } catch {} return out.sort((a, b) => b.at - a.at); };
  if (!m[2]) return json(res, { files: list() });
  const name = cleanName(m[2]); if (!name) return json(res, { error: 'Bad file name' }, 400);
  const full = path.join(dir, name);
  if (req.method === 'GET') {
    let st; try { st = fs.statSync(full); } catch { return json(res, { error: 'No such file' }, 404); }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': st.size, 'content-disposition': 'attachment; filename="' + name.replace(/"/g, '_') + '"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    return fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
  }
  if (req.method === 'DELETE') { try { fs.unlinkSync(full); } catch { return json(res, { error: 'No such file' }, 404); } return json(res, { ok: true }); }
  if (req.method === 'PUT') {
    const had = fs.existsSync(full);
    if (!had && list().length >= MAX_FILES) return json(res, { error: 'You can keep ' + MAX_FILES + ' files per game. Delete one first.' }, 400);
    let body; try { body = await readBody(req, MAX_SAVEFILE); } catch { return json(res, { error: 'That file is too big' }, 413); }
    if (!body.length) return json(res, { error: 'That file is empty' }, 400);
    if (userBytes(id.name, full) + body.length > MAX_USER) return json(res, { error: 'Your save storage is full' }, 413);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = full + '.tmp'; fs.writeFileSync(tmp, body); fs.renameSync(tmp, full);
    return json(res, { ok: true, name, replaced: had });
  }
  return json(res, { error: 'Method not allowed' }, 405);
}

// The "Save files" button + panel in the game wrapper page.
export const fileSavesBar = '<button id="sf" type="button" title="Upload or download your save files"><i class="ph ph-floppy-disk"></i> Save files</button>';
export const fileSavesScript = (game) => '<script>' + view('save-files.js', {
  gameJs: JSON.stringify(game)
}) + '</script>';
