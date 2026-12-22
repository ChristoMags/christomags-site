// Movies: your own video files in  movies/  next to server.js (folders allowed). Admins upload, signed-in accounts watch.
// A thumbnail is a .png/.jpg/.jpeg with the same name as the video. .mkv files get a playable copy in movies/.converted/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process';
import { send, redirect, json, readJson, esc } from './util.js';
import { view } from './view.js';
import { ytShell } from './ui.js';
import * as data from './data.js';
import * as extras from './extras.js';
import * as ud from './userdata.js';

const ROOT = path.resolve(fileURLToPath(new URL('../movies/', import.meta.url)));
const DONE = path.join(ROOT, '.converted'), PARTS = path.join(ROOT, '.parts');
const VIDEO = /\.(mp4|mkv)$/i, IMAGE = /\.(png|jpe?g)$/i, SUBS = /\.(srt|vtt)$/i;
const TEXT_SUBS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']); // picture-based subtitles can't be shown
const MAX_CHUNK = 30e6, MAX_IMAGE = 10e6, KEEP_FREE = 1e9;
let FFMPEG = 'ffmpeg', FFPROBE = 'ffprobe';

// ---- paths: every request goes through resolve(), so nothing outside movies/ can be reached ----
const okName = (n) => n.length > 0 && n.length <= 200 && !/[\\/:*?"<>|\u0000-\u001f]/.test(n) && !n.startsWith('.') && !/[. ]$/.test(n) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n);
const resolve = (rel) => {
  const parts = rel ? String(rel).split('/') : [];
  return parts.length <= 8 && parts.every(okName) ? path.join(ROOT, ...parts) : null;
};
const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
const entries = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')); } catch { return []; } };
const base = (n) => n.replace(/\.[^.]+$/, '');
const thumbOf = (full) => ['.png', '.jpg', '.jpeg', '.PNG', '.JPG', '.JPEG'].map((x) => base(full) + x).find((f) => stat(f)?.isFile());

// ---- converting .mkv to .mp4, one at a time ----
// the copy's name includes the original's size, so a replaced (or half-copied) file is converted again
const copyOf = (rel, size) => path.join(DONE, ...rel.split('/')) + '.' + size + '.mp4';
const queue = [], failed = new Set();
let current = null, stopped = false;
// the list of subtitle tracks found inside a video; written once it has been looked at
const manifestOf = (rel, size) => path.join(DONE, ...rel.split('/')) + '.' + size + '.subs.json';
const subsDone = new Set(); // failed to read: do not try again until restart
function want(rel, size) {
  const playable = !/\.mkv$/i.test(rel) || !!stat(copyOf(rel, size));
  const broken = failed.has(rel + '|' + size);
  const needSubs = !stat(manifestOf(rel, size)) && !subsDone.has(rel + '|' + size);
  if (((!playable && !broken) || needSubs) && current?.rel !== rel && !queue.includes(rel)) { queue.push(rel); setImmediate(pump); }
  return playable ? 'ready' : broken ? 'failed' : 'converting';
}
const run = (job, args) => new Promise((ok, no) => {
  let err = '';
  job.proc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  job.proc.stderr.on('data', (d) => { err = (err + d).slice(-500); });
  job.proc.on('error', no);
  job.proc.on('close', (code) => (code === 0 ? ok() : no(new Error(err || 'ffmpeg exited with ' + code))));
});
async function extractSubs(job, src, rel, size, streams) {
  const manifest = manifestOf(rel, size), list = [];
  if (stat(manifest)) return;
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  for (const s of streams.filter((x) => x.codec_type === 'subtitle' && TEXT_SUBS.has(x.codec_name)).slice(0, 12)) {
    if (stopped || job.cancelled) return;
    const file = path.basename(rel) + '.' + size + '.' + s.index + '.vtt';
    try { await run(job, ['-i', src, '-map', '0:' + s.index, '-f', 'webvtt', path.join(path.dirname(manifest), file)]); }
    catch (e) { console.error('Could not read subtitles of ' + rel + ': ' + e.message); continue; }
    list.push({ file, label: String(s.tags?.title || s.tags?.language || 'Subtitles ' + (list.length + 1)).slice(0, 40) });
  }
  if (!stopped && !job.cancelled) fs.writeFileSync(manifest, JSON.stringify(list));
}
const probe = (file) => new Promise((ok, no) => execFile(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', file], { timeout: 60000, maxBuffer: 5e6, windowsHide: true }, (e, out) => { if (e) return no(e); try { ok(JSON.parse(out).streams || []); } catch (x) { no(x); } }));
async function pump() {
  if (current || stopped || !queue.length) return;
  const rel = queue.shift(), src = resolve(rel), st = src && stat(src);
  if (!st) return pump();
  const out = copyOf(rel, st.size), tmp = out + '.tmp', key = rel + '|' + st.size;
  const job = current = { rel, proc: null };
  const convert = /\.mkv$/i.test(rel) && !stat(out) && !failed.has(key);
  try {
    const streams = await probe(src);
    if (stopped || job.cancelled) return;
    if (convert) {
      const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), a = streams.find((s) => s.codec_type === 'audio');
      if (!v) throw new Error('no video track');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      await run(job, ['-i', src, '-map', '0:' + v.index, '-map', '0:a:0?', '-sn', '-dn',
        ...(v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2']),
        ...(a?.codec_name === 'aac' && a.channels <= 2 ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-ac', '2']),
        '-movflags', '+faststart', '-f', 'mp4', tmp]);
      fs.renameSync(tmp, out);
    }
    await extractSubs(job, src, rel, st.size, streams);
  } catch (e) {
    if (!job.cancelled && !stopped) { if (convert && !stat(out)) failed.add(key); subsDone.add(key); console.error('Could not convert ' + rel + ': ' + e.message); }
    try { fs.rmSync(tmp, { force: true }); } catch {}
  } finally { if (current === job) current = null; setImmediate(pump); }
}
function scan(dir = '') {
  for (const e of entries(resolve(dir))) {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) { if (okName(e.name)) scan(rel); } else if (VIDEO.test(e.name) && resolve(rel)) want(rel, stat(resolve(rel))?.size);
  }
}
export function start(cfg = {}) {
  FFMPEG = cfg.ffmpegPath || 'ffmpeg'; FFPROBE = cfg.ffprobePath || 'ffprobe';
  scan();
}
export function stop() { stopped = true; try { current?.proc?.kill(); } catch {} }

// ---- captions: subtitles found inside the video, plus .srt / .vtt files named like it (Name.srt, Name.en.srt) ----
function captionsOf(rel) {
  const full = resolve(rel), st = full && stat(full);
  if (!st) return [];
  const out = [], name = base(path.basename(full)).toLowerCase(), dir = path.dirname(full);
  for (const e of entries(dir)) {
    if (!e.isFile() || !SUBS.test(e.name)) continue;
    const stem = base(e.name).toLowerCase();
    if (stem === name) out.push({ label: 'Subtitles', file: path.join(dir, e.name) });
    else if (stem.startsWith(name + '.') && stem.length - name.length <= 16) out.push({ label: base(e.name).slice(name.length + 1), file: path.join(dir, e.name) });
  }
  try {
    const manifest = manifestOf(rel, st.size);
    for (const s of JSON.parse(fs.readFileSync(manifest, 'utf8'))) out.push({ label: s.label, file: path.join(path.dirname(manifest), path.basename(s.file)) });
  } catch {}
  const seen = new Map(); // the menu needs different names
  for (const c of out) { const n = (seen.get(c.label) || 0) + 1; seen.set(c.label, n); if (n > 1) c.label += ' ' + n; }
  return out;
}
// browsers only take WebVTT; .srt is nearly the same, with commas in the times
function vttText(file) {
  const raw = fs.readFileSync(file);
  let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { s = new TextDecoder('windows-1252').decode(raw); }
  s = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return /\.vtt$/i.test(file) ? s : 'WEBVTT\n\n' + s.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2');
}

// ---- sending a file, with "Range" so the player can seek ----
const TYPE = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
function sendFile(req, res, full, extra = {}) {
  const st = stat(full);
  if (!st?.isFile()) return send(res, 404, 'Not found', 'text/plain');
  const head = { 'content-type': TYPE[path.extname(full).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff', ...extra };
  let from = 0, to = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])); } else from = Math.max(0, st.size - Number(m[2]));
    if (from > to || from >= st.size) { res.writeHead(416, { 'content-range': 'bytes */' + st.size }); return res.end(); }
    code = 206; head['content-range'] = `bytes ${from}-${to}/${st.size}`;
  }
  head['content-length'] = st.size ? to - from + 1 : 0;
  res.writeHead(code, head);
  if (!st.size || req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(full, { start: from, end: to }).on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

// ---- uploading: the browser sends a file in pieces (tunnels limit the size of one request) ----
function writeChunk(req, part, flags) {
  return new Promise((ok, no) => {
    const out = fs.createWriteStream(part, { flags }); let n = 0, bad = null;
    const fail = (e) => { bad ||= e; out.destroy(); };
    req.on('data', (d) => { n += d.length; if (n > MAX_CHUNK) { fail(new Error('Piece too large')); req.destroy(); } });
    req.on('aborted', () => fail(new Error('Upload interrupted')));
    out.on('error', (e) => { bad ||= e; });
    out.on('close', () => (bad ? no(bad) : ok()));
    req.pipe(out);
  });
}
const busyUploads = new Set();
async function upload(req, res, url, id) {
  const dir = url.searchParams.get('d') || '', name = url.searchParams.get('n') || '';
  const rel = dir ? dir + '/' + name : name, full = resolve(rel);
  const off = Number(url.searchParams.get('off')), size = Number(url.searchParams.get('size'));
  const refuse = (error, code = 400) => { req.resume(); return json(res, { error }, code); };
  if (!name || !full) return refuse('Windows cannot store that file name: ' + name);
  const image = IMAGE.test(name), subs = SUBS.test(name);
  if (!image && !subs && !VIDEO.test(name)) return refuse('Only .mp4, .mkv, .png, .jpg, .srt and .vtt files');
  if (!Number.isSafeInteger(off) || !Number.isSafeInteger(size) || off < 0 || size <= 0 || off >= size) return refuse('Bad or empty file');
  if ((image || subs) && size > MAX_IMAGE) return refuse('Pictures and subtitle files can be up to 10 MB');
  if (stat(full)) return refuse('There is already a file called ' + name, 409);
  fs.mkdirSync(PARTS, { recursive: true });
  const part = path.join(PARTS, crypto.createHash('sha1').update(rel + '|' + size).digest('hex') + '.part');
  if (off > 0 && (stat(part)?.size || 0) !== off) return refuse('The upload got out of step. Try that file again.', 409);
  try { const d = fs.statfsSync(ROOT); if (d.bavail * d.bsize < size - off + KEEP_FREE) return refuse('Not enough free disk space', 507); } catch {}
  if (busyUploads.has(part)) return refuse('That file is already uploading', 409);
  busyUploads.add(part);
  try {
    await writeChunk(req, part, off ? 'a' : 'w');
    const have = stat(part).size;
    if (have < size) return json(res, { ok: true, have });
    if (have > size) { fs.rmSync(part, { force: true }); return json(res, { error: 'The file changed while uploading' }, 400); }
    if (image && !isPicture(part)) { fs.rmSync(part, { force: true }); return json(res, { error: name + ' is not a picture' }, 400); }
    if (stat(full)) return json(res, { error: 'There is already a file called ' + name }, 409);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.renameSync(part, full);
    data.logAct(id.name, 'movie', 'uploaded ' + rel);
    if (!image && !subs) want(rel, size);
    return json(res, { ok: true, done: true });
  } catch (e) { return json(res, { error: e.message }, 500); }
  finally { busyUploads.delete(part); }
}
const isPicture = (file) => {
  const b = Buffer.alloc(8), fd = fs.openSync(file, 'r'); try { fs.readSync(fd, b, 0, 8, 0); } finally { fs.closeSync(fd); }
  return b.subarray(0, 4).toString('hex') === '89504e47' || b.subarray(0, 3).toString('hex') === 'ffd8ff';
};
// replace the thumbnail of one video
async function setThumb(req, res, url) {
  const rel = url.searchParams.get('f') || '', video = resolve(rel);
  const refuse = (error) => { req.resume(); return json(res, { error }, 400); };
  if (!video || !VIDEO.test(rel) || !stat(video)) return refuse('No such video');
  fs.mkdirSync(PARTS, { recursive: true });
  const part = path.join(PARTS, crypto.randomBytes(8).toString('hex') + '.thumb');
  try {
    await writeChunk(req, part, 'w');
    if (stat(part).size > MAX_IMAGE) return json(res, { error: 'Pictures can be up to 10 MB' }, 400);
    if (!isPicture(part)) return json(res, { error: 'Choose a .png or .jpg picture' }, 400);
    const png = fs.readFileSync(part).subarray(0, 1)[0] === 0x89;
    for (let old; (old = thumbOf(video));) fs.rmSync(old);
    fs.renameSync(part, base(video) + (png ? '.png' : '.jpg'));
    return json(res, { ok: true });
  } catch (e) { return json(res, { error: e.message }, 500); }
  finally { fs.rmSync(part, { force: true }); }
}

function remove(rel) {
  const full = resolve(rel), st = rel && full && stat(full);
  if (!st) return 'Not found';
  const inside = (r) => r === rel || r.startsWith(rel + '/');
  for (let i = queue.length - 1; i >= 0; i--) if (inside(queue[i])) queue.splice(i, 1);
  if (current && inside(current.rel)) { current.cancelled = true; try { current.proc?.kill(); } catch {} }
  const rm = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  try {
    if (st.isDirectory()) { rm(full); rm(path.join(DONE, ...rel.split('/'))); return ''; }
    if (!VIDEO.test(rel)) return 'Not a video';
    const thumb = thumbOf(full), name = path.basename(full), captions = captionsOf(rel).map((c) => c.file).filter((c) => path.dirname(c) === path.dirname(full));
    rm(full);
    const dir = path.join(DONE, ...rel.split('/').slice(0, -1));
    for (const e of entries(dir)) if (e.name.startsWith(name + '.') && /^\d+\.(mp4(\.tmp)?|\d+\.vtt|subs\.json)$/.test(e.name.slice(name.length + 1))) rm(path.join(dir, e.name));
    // a picture shared with another video of the same name stays
    if (!entries(path.dirname(full)).some((e) => VIDEO.test(e.name) && base(e.name) === base(name))) for (const extra of [thumb, ...captions]) if (extra) rm(extra);
    return '';
  } catch (e) { return 'Could not delete (is it being watched?): ' + e.code; }
}

// ---- pages ----
const q = encodeURIComponent;
const crumbs = (dir) => {
  const parts = dir ? dir.split('/') : [];
  return ['<a href="/yt/movies"><i class="ph ph-film-slate"></i> Movies</a>', ...parts.map((p, i) => `<a href="/yt/movies?d=${q(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`)].join(' <span class="mu">/</span> ');
};
const sorted = (a) => a.sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: 'base' }));
function listing(id, dir) {
  const all = entries(resolve(dir)).filter((e) => okName(e.name));
  const rel = (n) => (dir ? dir + '/' + n : n);
  const del = (r) => (id.admin ? `<button type="button" class="btn sec sm" data-del="${esc(r)}">Delete</button>` : '');
  const folders = sorted(all.filter((e) => e.isDirectory() && resolve(rel(e.name)))).map((e) =>
    `<div class="mf"><a class="btn sec" href="/yt/movies?d=${q(rel(e.name))}"><i class="ph ph-folder"></i> ${esc(e.name)}</a>${del(rel(e.name))}</div>`).join('');
  const videos = sorted(all.filter((e) => e.isFile() && VIDEO.test(e.name) && resolve(rel(e.name)))).map((e) => {
    const r = rel(e.name), full = resolve(r), state = want(r, stat(full)?.size);
    const pic = picture(r, full);
    const note = state === 'ready' ? '' : `<small${state === 'converting' ? ' data-busy' : ''}>${state === 'converting' ? '<i class="ph ph-hourglass"></i> Converting…' : '<i class="ph ph-warning"></i> Could not convert (download still works)'}</small>`;
    return `<div class="mv"><a href="/yt/movies/watch?f=${q(r)}">${pic}<div>${esc(base(e.name))}</div></a>${note}${id.admin ? `<div class="ma"><button type="button" class="btn sec sm" data-thumb="${esc(r)}">Thumbnail</button>${del(r)}</div>` : ''}</div>`;
  }).join('');
  return (folders ? `<div class="mfs">${folders}</div>` : '') + (videos ? `<div class="g">${videos}</div>` : '') + (folders || videos ? '' : '<p class="mu">Nothing here yet.</p>');
}
const clock = (n) => { const h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, s = String(n % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s; };
const resumeAt = (e) => (e && e.pos >= 3 && e.dur && e.pos < e.dur - 15 ? e.pos : 0);
const picture = (rel, full) => { const thumb = thumbOf(full); return thumb ? `<img loading="lazy" alt="" src="/yt/movies/thumb?f=${q(rel)}&v=${Math.round(stat(thumb).mtimeMs)}">` : '<span class="nothumb"><i class="ph ph-film-slate"></i></span>'; };
function recentRow(user) {
  const items = ud.moviesOf(user).map((e) => ({ ...e, full: resolve(e.f) })).filter((e) => e.full && stat(e.full)?.isFile()).slice(0, 12);
  if (!items.length) return '';
  return `<div style="display:flex;align-items:center;margin:0 0 12px"><h2 style="margin:0"><i class="ph ph-clock"></i> Recently watched</h2><button class="btn sec sm" id="mc" type="button" style="margin-left:auto">Clear history</button></div><div class="g">${items.map((e) => {
    const at = resumeAt(e);
    return `<div class="mv"><a href="/yt/movies/watch?f=${q(e.f)}">${picture(e.f, e.full)}<div>${esc(base(path.basename(e.full)))}</div></a>${at ? `<small><i class="ph ph-play"></i> Resume at ${clock(at)}</small><div style="height:3px;background:var(--line);border-radius:2px;margin-top:4px"><div style="height:3px;width:${Math.min(100, Math.round(at / e.dur * 100))}%;background:var(--ac);border-radius:2px"></div></div>` : ''}</div>`;
  }).join('')}</div><div style="height:22px"></div>`;
}
function requestList(user) {
  const l = extras.movieRequestsOf(user);
  return l.map((r) => `<div style="padding:3px 0;font-size:13.5px"><span class="${r.status === 'added' ? 'ok' : r.status === 'declined' ? 'bad' : 'mu'}">${r.status === 'new' ? 'sent' : esc(r.status)}</span> · ${esc(r.title)}</div>`).join('');
}

export async function moviesHandle(req, res, url, id) {
  if (id.guest) return redirect(res, '/yt');
  const p = url.pathname, f = url.searchParams.get('f') || '';
  const page = (b, code = 200) => send(res, code, ytShell({ ...id, ytMeter: '' }, b));
  const missing = () => page('<p>That is not here any more. <a href="/yt/movies">Back to Movies</a></p>', 404);
  if (p === '/yt/movies') {
    const dir = url.searchParams.get('d') || '', full = resolve(dir);
    if (!full || (dir && !stat(full)?.isDirectory())) return missing();
    fs.mkdirSync(ROOT, { recursive: true });
    return page(view('movies.html', {
      crumbs: crumbs(dir),
      dir,
      adminBar: id.admin ? view('movies-admin.html') : '',
      recent: dir ? '' : recentRow(id.name),
      list: listing(id, dir),
      myRequests: requestList(id.name)
    }));
  }
  if (p === '/yt/movies/watch') {
    const full = resolve(f), st = full && VIDEO.test(f) && stat(full);
    if (!st) return missing();
    const name = path.basename(full), dir = f.split('/').slice(0, -1).join('/'), state = want(f, st.size);
    data.logAct(id.name, 'movie', f);
    const start = resumeAt(ud.movieOf(id.name, f));
    ud.addMovie(id.name, f);
    const tracks = captionsOf(f).map((c, i) => `<track kind="subtitles" label="${esc(c.label)}" src="/yt/movies/sub?f=${q(f)}&n=${i}">`).join('');
    const player = state === 'ready'
      ? `<video id="vp" autoplay playsinline src="/yt/movies/file?f=${q(f)}">${tracks}</video><script>${view('player.js')}</script><div id="rs" class="mu" hidden style="font-size:13px;margin-top:6px">Resumed where you left off. <a href="#" style="color:var(--ac);text-decoration:underline">Start over</a></div><script>${view('youtube-resume.js', { videoIdJs: JSON.stringify(f).replace(/</g, '\\u003c'), saveUrl: "'/api/me/moviepos'", startAt: start })}</script>`
      : `<div class="card">${state === 'converting' ? '<i class="ph ph-hourglass"></i> This one is still converting. Reload in a bit.' : '<i class="ph ph-warning"></i> This file could not be converted. You can still download it.'}</div>`;
    return page(`<p style="margin:0 0 10px">${crumbs(dir)}</p>${player}<h2 style="margin:12px 0 8px">${esc(base(name))}</h2><a class="btn sec sm" href="/yt/movies/file?f=${q(f)}&orig=1"><i class="ph ph-download-simple"></i> Download</a>`);
  }
  if (p === '/yt/movies/sub') {
    const c = captionsOf(f)[Number(url.searchParams.get('n'))];
    if (!c) return send(res, 404, 'Not found', 'text/plain');
    try { return send(res, 200, vttText(c.file), 'text/vtt; charset=utf-8'); } catch { return send(res, 404, 'Not found', 'text/plain'); }
  }
  if (p === '/yt/movies/file') {
    const full = resolve(f), st = full && VIDEO.test(f) && stat(full);
    if (!st) return send(res, 404, 'Not found', 'text/plain');
    if (url.searchParams.get('orig')) return sendFile(req, res, full, { 'content-disposition': "attachment; filename*=UTF-8''" + q(path.basename(full)).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16)) });
    return sendFile(req, res, /\.mkv$/i.test(f) ? copyOf(f, st.size) : full);
  }
  if (p === '/yt/movies/thumb') {
    const full = resolve(f), thumb = full && VIDEO.test(f) && thumbOf(full);
    return thumb ? sendFile(req, res, thumb) : send(res, 404, 'Not found', 'text/plain');
  }
  // everything below changes files: admins only
  if (!id.admin) { req.resume(); return json(res, { error: 'Only admins can do that' }, 403); }
  if (p === '/yt/movies/upload' && req.method === 'PUT') return upload(req, res, url, id);
  if (p === '/yt/movies/setthumb' && req.method === 'PUT') return setThumb(req, res, url);
  if (p === '/yt/movies/delete' && req.method === 'POST') {
    const j = await readJson(req), rel = String(j?.f || ''), error = remove(rel);
    if (error) return json(res, { error }, 400);
    extras.logAdmin(id.name, 'moviedel', rel);
    return json(res, { ok: true });
  }
  return send(res, 404, 'Not found', 'text/plain');
}
