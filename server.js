import { view } from './lib/view.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Agent, ProxyAgent, request } from 'undici';
import { send, redirect, json, readBody, esc, clean } from './lib/util.js';
import * as telemetry from './lib/telemetry.js';
import * as data from './lib/data.js';
import { setBannerSource, setThemeSource, setPanicSource, announcement, ICON_LINKS, loginPage, homePage, ytShell, gamesList, blockedPage, GAME_WRAP_CSS, accentOf, page as uiPage, privacyPage, hideKeyJs } from './lib/ui.js';
import { chatHandle, gif as chatGif, sseCount, dropAll as chatDropAll, dropUser as chatDropUser, renameUser as chatRename, flush as chatFlush } from './lib/chat.js';
import { adminHandle, state as adminState } from './lib/admin.js';
import { meHandle, hooks as meHooks } from './lib/me.js';
import { PING_JS } from './lib/ping.js';
import * as ud from './lib/userdata.js';
import * as extras from './lib/extras.js';
import { playlistSection, playlistPage, watchExtras, favStar } from './lib/playlists.js';
import { createStatus, validWebhook } from './lib/discord.js';
import { saveHandle, fileHandle, FILE_GAMES, isFileGame, saveKey, fileSavesBar, fileSavesScript, syncScript, GAME_SAVES, IDB_GAMES, renameSaves } from './lib/saves.js';
import { idbSyncScript } from './lib/idbsync.js';
import { DB_GAMES, dbLoaderPage, dbGameScript, dbWrapperScript } from './lib/dbsync.js';
import { DIALOG_JS } from './lib/dialog.js';
import { dataFile } from './lib/paths.js';
import { noteError } from './lib/health.js';
import * as backup from './lib/backup.js';
import * as movies from './lib/movies.js';
import { browsePage, startCode, takeStart } from './lib/browse.js';
import { storyboardOf } from './lib/storyboard.js';
import { isPrivate, isVisitorHeader, siteAddresses, fromOwnPage, guardedLookup, blockedSubrequest } from './lib/guard.js';
import { blockedUrl } from './lib/adblock.js';
import { scramjetHandle, isScramjetPath, scramjetInstalled } from './lib/scramjet.js';
import { wispUpgrade } from './lib/wisp.js';

// ---------- config ----------
let cfg;
try { cfg = JSON.parse(fs.readFileSync(dataFile('config.json'), 'utf8')); }
catch { console.error('No config.json. Run:  npm run setup'); process.exit(1); }
if (!cfg.passwordHash) { console.error('No password set. Run:  npm run setup'); process.exit(1); }

const _ce = console.error; console.error = (...a) => { try { noteError(a.map((x) => (x instanceof Error ? x.stack || x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); } catch {} _ce(...a); };
const PORT = process.env.PORT || cfg.port || 8080;
const HOST = cfg.host || '127.0.0.1';
const UPSTREAM = process.env.UPSTREAM_PROXY || cfg.upstreamProxy || '';
const dispatcher = UPSTREAM
  ? new ProxyAgent(UPSTREAM)
  : new Agent({ connect: { timeout: 15000, ...(cfg.allowPrivateTargets ? {} : { lookup: guardedLookup }) } });
const SESSION_MS = (cfg.sessionHours || 12) * 3600e3;
let SPLIT;
try { SPLIT = siteAddresses(cfg); } catch (e) { console.error(e.message); process.exit(1); }
const PAGE_SHIM = fs.readFileSync(new URL('./public/shim.js', import.meta.url), 'utf8');
const SHIM = PING_JS + '\n' + PAGE_SHIM; // ping popups also work on proxied pages, but only when they share the site's address

// ---------- auth ----------
const sign = (s) => crypto.createHmac('sha256', cfg.sessionSecret).update(s).digest('hex');
// id -> {exp, user | null, guest, gname, ip}; only sessions we issued are valid (logout revokes).
// Saved to sessions.json so a restart doesn't sign everyone out. A saved id is useless without the signed cookie (it needs sessionSecret).
const SESS_FILE = dataFile('sessions.json');
let sessTimer = null;
const saveSessions = () => { clearTimeout(sessTimer); sessTimer = setTimeout(flushSessions, 2000); };
const flushSessions = () => { clearTimeout(sessTimer); try { fs.writeFileSync(SESS_FILE, JSON.stringify(Object.fromEntries(sessions), null, 2)); } catch {} };
class SessionMap extends Map { set(k, v) { super.set(k, v); saveSessions(); return this; } delete(k) { const r = super.delete(k); if (r) saveSessions(); return r; } }
const sessions = new SessionMap();
try { const now = Date.now(); for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(SESS_FILE, 'utf8')))) if (v && v.exp > now) Map.prototype.set.call(sessions, k, v); } catch {}
const makeToken = (info) => { const id = crypto.randomBytes(12).toString('hex'), exp = Date.now() + SESSION_MS; sessions.set(id, { exp, ...info }); const b = `${id}.${exp}`; return `${b}.${sign(b)}`; };
// The cookie that signs someone in. With two addresses it gets the __Host- prefix on https, so a script on the
// content address cannot plant or replace it.
const sessName = (req) => (SPLIT && req.headers.host === SPLIT.mainHost && isHttps(req) ? '__Host-sess' : 'sess');
const cookieOf = (req, name) => new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(req.headers.cookie || '');
const sessCookie = (req, info) => `${sessName(req)}=${makeToken(info)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${isHttps(req) ? '; Secure' : ''}`;
function getSession(req) {
  const m = cookieOf(req, sessName(req));
  if (!m) return null;
  const [id, exp, sig] = m[1].split('.');
  if (!sig || +exp < Date.now()) return null;
  const good = sign(`${id}.${exp}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const sess = sessions.get(id); return sess ? { id, sess } : null;
}
// the shared "invite" password from config.json (used for guests and for creating accounts)
const scryptAsync = promisify(crypto.scrypt); // not scryptSync: a wrong guess must not stop the whole site for the ~0.1 s it takes
async function checkPassword(pw) {
  const h = await scryptAsync(String(pw), Buffer.from(cfg.passwordSalt, 'hex'), 64);
  return crypto.timingSafeEqual(h, Buffer.from(cfg.passwordHash, 'hex'));
}
// real visitor address (behind the Cloudflare tunnel every request arrives from 127.0.0.1)
function realIp(req) {
  const r = req.socket.remoteAddress || '';
  if (r === '127.0.0.1' || r === '::1' || r === '::ffff:127.0.0.1') {
    const h = String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0]).trim();
    if (h && net.isIP(h)) return h;
  }
  return r;
}
const isHttps = (req) => req.headers['x-forwarded-proto'] === 'https' || /"scheme":"https"/.test(req.headers['cf-visitor'] || '');
const fails = new Map(); // ip -> {n, until}
// limits are counted per network, not per address: one person owns a whole /64 of IPv6 addresses and could otherwise switch to a fresh one every try
const netOf = (ip) => data.netKey(ip);
const locked = (ip) => (fails.get(netOf(ip))?.until || 0) > Date.now();
function noteFail(ip) {
  const k = netOf(ip), f = fails.get(k) || { n: 0, until: 0 }; f.n++; f.at = Date.now();
  if (f.n >= 5) { f.until = Date.now() + 15 * 60e3; f.n = 0; try { status.notice('🔒 Login lockout', `An address was locked out for 15 minutes after 5 wrong passwords or invite codes (${ip}). Unlock it from Admin > Health if it was a real person.`); } catch {} }
  fails.set(k, f);
}
const userFails = new Map(); // username -> {n, until}  (stops one account being guessed from many addresses)
const userLocked = (u) => (userFails.get(u)?.until || 0) > Date.now();
function noteUserFail(u) { const f = userFails.get(u) || { n: 0, until: 0 }; f.n++; f.at = Date.now(); if (f.n >= 10) { f.until = Date.now() + 15 * 60e3; f.n = 0; } userFails.set(u, f); }
const signups = new Map(); // ip -> [timestamps]
const homeTries = new Map(); // ip|browser -> timestamps of recent home-network auto sign-ins
const hits = new Map(); // ip -> {w, a, u}   request-rate limit; signed-in and signed-out traffic are counted separately
function rate(ip, authed) {
  const now = Date.now(), k = netOf(ip); let h = hits.get(k);
  if (!h || now - h.w > 60e3) { h = { w: now, a: 0, u: 0 }; hits.set(k, h); }
  return authed ? ++h.a <= 3000 : ++h.u <= 90;
}

// ---------- per-session cookie jar for target sites ----------
const jars = new Map(); // sid -> Map(host -> Map(name -> value))
function jarFor(sid, host) {
  if (!jars.has(sid)) jars.set(sid, new Map());
  const j = jars.get(sid); if (!j.has(host)) j.set(host, new Map()); return j.get(host);
}

// ---------- SSRF guard ----------
async function assertAllowed(u) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http/https URLs are allowed');
  if (cfg.allowPrivateTargets) return;
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost')) throw new Error('Local addresses are blocked');
  if (net.isIP(h)) { if (isPrivate(h)) throw new Error('Private addresses are blocked'); return; }
  if (UPSTREAM) return; // DNS happens at the upstream proxy
  const addrs = await dns.lookup(h, { all: true });
  if (addrs.some((a) => isPrivate(a.address))) throw new Error('Host resolves to a private address (blocked)');
}

// ---------- rewriting ----------
const P = '/p/';
const enc = (abs) => P + encodeURIComponent(abs);
function rw(val, base) {
  val = val.trim();
  if (!val || /^(#|data:|javascript:|mailto:|tel:|blob:|about:)/i.test(val)) return val;
  try { return enc(new URL(val, base).href); } catch { return val; }
}
// The patterns below are written so that no part of the input is scanned again for every "<" or "url(" it contains:
// a page made of thousands of unfinished tags used to freeze the whole site for minutes (each pattern was quadratic).
function rewriteCss(css, base) {
  return css
    .replace(/url\(\s{0,20}(?:"([^"]*)"|'([^']*)'|([^)'"(\s]*))\s{0,20}\)/gi, (m, a, b, c) => { const q = a !== undefined ? '"' : b !== undefined ? "'" : ''; return `url(${q}${rw(a ?? b ?? c, base)}${q})`; })
    .replace(/@import\s{1,20}(?:"([^"]*)"|'([^']*)')/gi, (m, a, b) => { const q = a !== undefined ? '"' : "'"; return `@import ${q}${rw(a ?? b, base)}${q}`; });
}
function rewriteStyleBlocks(html, base) { // <style>...</style>, found with plain searches that only ever move forward
  const open = /<style/gi, close = /<\/style>/gi; let out = '', pos = 0;
  for (;;) {
    open.lastIndex = pos; const o = open.exec(html); if (!o) break;
    const gt = html.indexOf('>', o.index); if (gt < 0) break;
    close.lastIndex = gt; const c = close.exec(html); if (!c) break;
    out += html.slice(pos, gt + 1) + rewriteCss(html.slice(gt + 1, c.index), base); pos = c.index;
  }
  return out + html.slice(pos);
}
const MAX_PAGE = 8e6; // the most HTML or CSS the proxy will rewrite (bytes)
async function pageText(body, max) {
  const parts = []; let n = 0;
  for await (const c of body) { n += c.length; if (n > max) { body.destroy(); throw new Error('That page is too large for the proxy'); } parts.push(c); }
  return new TextDecoder().decode(Buffer.concat(parts));
}
function rewriteHtml(html, base, shim) {
  // <meta http-equiv="refresh" content="0; url=..."> would otherwise send the browser straight to the real site
  html = html.replace(/<meta\b[^<>]{0,4000}>/gi, (tag) => /http-equiv\s*=\s*["']?refresh/i.test(tag)
    ? tag.replace(/(content\s*=\s*["'][^"']*?url\s*=\s*)([^"']+)/i, (m, a, u) => a + rw(u.trim().replace(/&amp;/g, '&'), base)) : tag);
  html = html.replace(/<meta[^<>]{0,4000}?http-equiv=["']?content-security-policy["']?[^<>]{0,4000}>/gi, '');
  html = html.replace(/\s(integrity|nonce)=("[^"]*"|'[^']*')/gi, '');
  html = html.replace(/(\s(?:href|src|action|poster|data-src|formaction)\s*=\s*)("([^"]*)"|'([^']*)')/gi,
    (m, pre, q, a, b) => { const v = a ?? b; const quote = q[0]; return `${pre}${quote}${rw(v.replace(/&amp;/g, '&'), base)}${quote}`; });
  html = html.replace(/(\ssrcset\s*=\s*)("([^"]*)"|'([^']*)')/gi, (m, pre, q, a, b) => {
    const out = (a ?? b).split(',').map((c) => { const [u, ...r] = c.trim().split(/\s+/); return [rw(u, base), ...r].join(' '); }).join(', ');
    return `${pre}${q[0]}${out}${q[0]}`;
  });
  html = rewriteStyleBlocks(html, base);
  html = html.replace(/(\sstyle\s*=\s*)("([^"]*)"|'([^']*)')/gi, (m, pre, q, a, b) => `${pre}${q[0]}${rewriteCss(a ?? b, base)}${q[0]}`);
  const inject = `<script>window.__PROXY_BASE=${JSON.stringify(base)};window.__PROXY_MAIN=${JSON.stringify(SPLIT ? SPLIT.main : '')};</script><script>${shim}</script>`;
  const head = /<head(?=[\s>])[^<>]{0,4000}>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + inject + html.slice(head.index + head[0].length) : inject + html;
}

// ---------- helpers ----------
const ICONS = { '/maxwell.gif': ['maxwell.gif', 'image/gif'], '/favicon.ico': ['favicon.ico', 'image/x-icon'], '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'], '/icon-192.png': ['icon-192.png', 'image/png'], '/icon-64.png': ['icon-64.png', 'image/png'] };
const iconCache = new Map(); // the pictures are read from disk once (maxwell.gif alone is 800 KB)
function iconFile(p) {
  if (!iconCache.has(p)) { try { iconCache.set(p, { body: fs.readFileSync(new URL('./public/' + ICONS[p][0], import.meta.url)), type: ICONS[p][1] }); } catch { return null; } }
  return iconCache.get(p);
}
const SKIP_REQ = new Set(['host', 'cookie', 'connection', 'content-length', 'accept-encoding', 'origin', 'referer', 'x-forwarded-for', 'transfer-encoding']);
const SKIP_RES = new Set(['content-security-policy', 'content-security-policy-report-only', 'x-frame-options', 'strict-transport-security', 'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie', 'location', 'cache-control', 'report-to', 'nel',
  'clear-site-data', 'service-worker-allowed']); // clear-site-data would wipe the sign-in cookie of the whole domain

// ---------- proxying ----------
// ---------- the content address (proxied pages and game files) ----------
// It has its own cookie, made only from a short-lived ticket that the main address hands out in a redirect.
// That cookie is signed differently from the sign-in cookie, so it is worth nothing on the main address.
const ticket = (sid) => { const exp = Date.now() + 30e3; return `${sid}.${exp}.${sign(`enter.${sid}.${exp}`)}`; };
const sameSig = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function signedSession(value, kind) {
  const [sid, exp, sig] = String(value || '').split('.');
  if (!sig || +exp < Date.now() || !sameSig(sig, sign(`${kind}.${sid}.${exp}`))) return null;
  const sess = sessions.get(sid); return sess && sess.exp > Date.now() ? { id: sid, sess } : null;
}
const handOff = (res, sid, to) => redirect(res, `${SPLIT.content}/__enter?t=${ticket(sid)}&to=${encodeURIComponent(to)}`);
function enter(req, res, url) {
  const s = signedSession(url.searchParams.get('t'), 'enter'), to = url.searchParams.get('to') || '';
  if (!s || !/^\/(?![\/\\])/.test(to)) return false;
  const exp = s.sess.exp;
  redirect(res, to, { 'set-cookie': `csess=${s.id}.${exp}.${sign(`content.${s.id}.${exp}`)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.ceil((exp - Date.now()) / 1000)}${isHttps(req) ? '; Secure' : ''}` });
  return true;
}
// Without a second address, a proxied page or a game could act as whoever is signed in. For an admin that means
// the whole site, so admins are kept off them ("allowSharedOrigin": true in config.json turns this check off).
function sharedOriginBlocked(res, id, shared) {
  if (!shared || !id.admin || cfg.allowSharedOrigin) return false;
  send(res, 403, uiPage({ title: 'Blocked for admins', id, body: `<div class="card" style="max-width:560px;margin:40px auto"><h1>Blocked for admin accounts</h1><p>Proxied pages and games would run at the same address as the admin panel, so their scripts could act as you.</p><p class="mu">${SPLIT ? `Open the site at <a href="${esc(SPLIT.main)}">${esc(SPLIT.main)}</a> instead.` : 'Set up the second address (see HOW-TO.txt), or use a non-admin account for browsing and games.'}</p><a class="btn" href="/">Back home</a></div>` }));
  return true;
}
// YouTube thumbnails are shown on the site's own pages, so they get their own picture-only route instead of the proxy.
const thumbUrl = (u) => '/thumb?u=' + encodeURIComponent(u);
async function thumbnail(res, url) {
  let u; try { u = new URL(url.searchParams.get('u') || ''); } catch { return send(res, 400, 'Bad address', 'text/plain'); }
  if (u.protocol !== 'https:' || u.port || !/(^|\.)(ytimg\.com|ggpht\.com|googleusercontent\.com)$/.test(u.hostname)) return send(res, 400, 'Bad address', 'text/plain');
  try {
    const r = await request(u.href, { dispatcher, headersTimeout: 15000, bodyTimeout: 15000 });
    const type = String(r.headers['content-type'] || '');
    if (r.statusCode !== 200 || !/^image\/(jpeg|png|webp|gif|avif)\b/i.test(type)) { r.body.resume(); return send(res, 502, 'Not available', 'text/plain'); }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" });
    r.body.on('error', () => res.destroy()); res.on('close', () => r.body.destroy()); r.body.pipe(res);
  } catch { if (!res.headersSent) send(res, 502, 'Not available', 'text/plain'); }
}

async function proxy(req, res, sid, target, id, ip) {
  let u;
  try { u = new URL(target); await assertAllowed(u); }
  catch (e) { return send(res, 400, `<h3>Blocked</h3><p>${esc(e.message)}</p><a href="/">Back</a>`); }
  if (adOn(id) && blockedUrl(u.href)) { res.writeHead(403, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end('Blocked as an ad or tracker'); }

  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!SKIP_REQ.has(k) && !isVisitorHeader(k)) headers[k] = v;
  headers['accept-encoding'] = 'identity';
  headers.referer = u.origin + '/';
  const jar = jarFor(sid, u.host);
  if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req, 25e6);

  let r;
  try { r = await request(u.href, { method: req.method, headers, body, dispatcher, headersTimeout: 20000, bodyTimeout: 60000 }); }
  catch (e) { return send(res, 502, `<h3>Could not reach site</h3><p>${esc(e.cause?.message || e.message)}</p><a href="/">Back</a>`); }

  for (const sc of [].concat(r.headers['set-cookie'] || [])) {
    const [kv] = sc.split(';'); const i = kv.indexOf('=');
    if (i > 0) { const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim(); /max-age=0|expires=\w{3}, \d\d \w{3} 1970/i.test(sc) ? jar.delete(k) : jar.set(k, v); }
  }
  const out = {};
  for (const [k, v] of Object.entries(r.headers)) if (!SKIP_RES.has(k)) out[k] = v;
  out['cache-control'] = 'no-store';

  if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
    out.location = rw(r.headers.location, u.href);
    r.body.resume(); res.writeHead(r.statusCode, out); return res.end();
  }
  const type = String(r.headers['content-type'] || '').toLowerCase();
  if (req.method === 'GET' && type.includes('text/html') && /^(document|iframe|frame)$/.test(req.headers['sec-fetch-dest'] || 'document')) { data.logAct(id.name, 'site', u.host + u.pathname, ip); if (!id.guest) ud.addHistory(id.name, u.href); }
  if (type.includes('text/html') || type.includes('text/css')) {
    let text; try { text = await pageText(r.body, MAX_PAGE); } catch (e) { return send(res, 502, `<h3>Could not open page</h3><p>${esc(e.message)}</p><a href="/">Back</a>`); }
    const result = type.includes('html') ? rewriteHtml(text, u.href, SPLIT && req.headers.host === SPLIT.contentHost ? PAGE_SHIM : SHIM) : rewriteCss(text, u.href);
    out['content-type'] = (type.includes('html') ? 'text/html' : 'text/css') + '; charset=utf-8';
    res.writeHead(r.statusCode, out); return res.end(result);
  }
  res.writeHead(r.statusCode, out);
  r.body.on('error', () => res.destroy());
  res.on('close', () => r.body.destroy());
  r.body.pipe(res);
}


// ---------- YouTube (via yt-dlp) ----------
const YTDLP = cfg.ytdlpPath || 'yt-dlp';
const ytCache = new Map(), ytPending = new Map(); // id -> {url,title,exp}; ytPending: lookups under way (a second request for the same video waits for the first)
let ytBusy = 0;
const ytRun = (args) => {
  if (ytBusy >= 3) return Promise.reject(new Error('The server is busy loading other videos. Try again in a minute.'));
  ytBusy++;
  if (UPSTREAM) args = ['--proxy', UPSTREAM, ...args];
  return new Promise((ok, no) => {
    execFile(YTDLP, args, { timeout: 180000, maxBuffer: 50e6, windowsHide: true }, (err, out, errout) => {
      if (err) return no(new Error(err.code === 'ENOENT' ? 'yt-dlp is not installed. Run: winget install yt-dlp' : (String(errout).split('\n').filter(Boolean).pop() || err.message)));
      ok(out);
    });
  }).finally(() => { ytBusy--; });
};
const ytId = (t) => { const m = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/.exec(t) || /^([\w-]{11})$/.exec(t); return m && m[1]; };
async function ytInfo(vid) {
  const c = ytCache.get(vid);
  if (c && c.exp >= Date.now()) return c;
  if (!ytPending.has(vid)) ytPending.set(vid, (async () => {
    const info = JSON.parse(await ytRun(['-J', '--no-playlist', '--no-warnings', '-f', 'best[ext=mp4][height<=720]/best[ext=mp4]/best', 'https://www.youtube.com/watch?v=' + vid]));
    const n = { url: info.url, title: info.title || vid, storyboard: storyboardOf(info, thumbUrl), exp: Date.now() + 30 * 60e3 };
    if (!n.url) throw new Error('No playable format found');
    ytCache.set(vid, n); return n;
  })().finally(() => ytPending.delete(vid)));
  return ytPending.get(vid);
}
const ytMeter = (id) => { const st = data.ytStatus(id); return st.limit === null ? 'Unlimited videos' : `${st.used} / ${st.limit} videos today`; };

async function ytHandle(req, res, url, id, ip) {
  const p = url.pathname;
  const page = (b, code = 200) => send(res, code, ytShell({ ...id, ytMeter: ytMeter(id) }, b));
  try {
    if (p === '/yt/movies' || p.startsWith('/yt/movies/')) return await movies.moviesHandle(req, res, url, id);
    if (p === '/yt') {
      const fv = id.guest ? [] : ud.get(id.name).favVideos;
      const wh = id.guest ? [] : ud.get(id.name).watch;
      const star = favStar(id.name, id.guest);
      const thumb = (v, title) => `<span class="fw"><img loading="lazy" src="${thumbUrl('https://i.ytimg.com/vi/' + v + '/mqdefault.jpg')}">${star(v, title)}</span>`;
      const fmtT = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
      const recent = '<div id="recent">' + (wh.length ? `<div style="display:flex;align-items:center;margin:0 0 12px"><h2 style="margin:0"><i class="ph ph-clock"></i> Recently watched</h2><button class="btn sec sm" id="cw" type="button" style="margin-left:auto">Clear history</button></div><div class="g">${wh.slice(0, 12).map((e) => { const part = e.pos >= 3 && e.dur && e.pos < e.dur - 15; return `<a href="/yt/watch?v=${e.id}">${thumb(e.id, e.title)}<div>${esc(e.title)}</div>${part ? `<small><i class="ph ph-play"></i> Resume at ${fmtT(e.pos)}</small><div style="height:3px;background:#2c3550;border-radius:2px;margin-top:4px"><div style="height:3px;width:${Math.min(100, Math.round(e.pos / e.dur * 100))}%;background:var(--ac);border-radius:2px"></div></div>` : ''}</a>`; }).join('')}</div><script>document.getElementById('cw').onclick=function(){siteConfirm('Clear your watch history?',{ok:'Clear'}).then(function(y){if(y)fetch('/api/me/clearwatch',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(function(){softRefresh(['#recent'])})})}</script><div style="height:22px"></div>` : '') + '</div>';
      const favList = fv.length ? `<h2 style="margin:0 0 12px"><i class="ph ph-star"></i> Your favorite videos</h2><div class="g">${fv.map((e) => `<a href="/yt/watch?v=${e.id}">${thumb(e.id, e.title)}<div>${esc(e.title)}</div></a>`).join('')}</div>` : (id.guest ? '' : '<p class="mu">Press ☆ on a video to keep it here.</p>');
      return page((id.guest ? '' : playlistSection(id.name, thumbUrl)) + recent + '<div id="favv">' + favList + '</div>');
    }
    if (p === '/yt/search') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
      const cm = /youtube\.com\/channel\/(UC[\w-]{22})/.exec(q);
      if (cm) return redirect(res, '/yt/channel?c=' + cm[1]);
      const vid = ytId(q);
      if (vid) return redirect(res, '/yt/watch?v=' + vid);
      if (!q) return redirect(res, '/yt');
      const chan = url.searchParams.get('type') === 'channel';
      data.logAct(id.name, chan ? 'youtube-channel-search' : 'youtube-search', q, ip);
      const qq = encodeURIComponent(q);
      const tabs = `<div style="display:flex;gap:8px;margin:0 0 16px"><a class="btn ${chan ? 'sec ' : ''}sm" href="/yt/search?q=${qq}">Videos</a><a class="btn ${chan ? '' : 'sec '}sm" href="/yt/search?q=${qq}&type=channel">Creators</a></div>`;
      if (chan) {
        const out = JSON.parse(await ytRun(['--flat-playlist', '-J', '--no-warnings', '--playlist-end', '12', 'https://www.youtube.com/results?search_query=' + qq + '&sp=EgIQAg%253D%253D']));
        const fmtN = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n);
        const rows = (out.entries || []).filter((e) => e && /^UC[\w-]{22}$/.test(e.channel_id || e.id)).map((e) => {
          const th = (e.thumbnails || []).map((t) => t.url).filter(Boolean).pop();
          const img = th ? `<img loading="lazy" src="${thumbUrl(th.startsWith('//') ? 'https:' + th : th)}" style="width:72px;height:72px;border-radius:50%;object-fit:cover;flex:none">` : '<span style="width:72px;height:72px;border-radius:50%;background:#2c3550;flex:none"></span>';
          return `<a href="/yt/channel?c=${e.channel_id || e.id}" style="display:flex;align-items:center;gap:16px;padding:10px 12px;border-radius:12px">${img}<div><div>${esc(e.channel || e.title || '')}</div>${e.channel_follower_count ? `<small>${fmtN(e.channel_follower_count)} subscribers</small>` : ''}</div></a>`;
        }).join('');
        return page(tabs + (rows || '<p class="mu">No creators found.</p>'));
      }
      const out = JSON.parse(await ytRun(['--flat-playlist', '-J', '--no-warnings', 'ytsearch16:' + q]));
      const star = favStar(id.name, id.guest);
      const items = (out.entries || []).filter((e) => e && /^[\w-]{11}$/.test(e.id)).map((e) =>
        `<a href="/yt/watch?v=${e.id}"><span class="fw"><img loading="lazy" src="${thumbUrl('https://i.ytimg.com/vi/' + e.id + '/mqdefault.jpg')}">${star(e.id, e.title)}</span><div>${esc(e.title)}</div><small>${esc(e.channel || e.uploader || '')}</small></a>`).join('');
      return page(tabs + (items ? `<div class="g">${items}</div>` : '<p class="mu">No results.</p>'));
    }
    if (p === '/yt/channel') {
      const cid = url.searchParams.get('c') || '';
      if (!/^UC[\w-]{22}$/.test(cid)) return page('<p>Bad channel id.</p>', 400);
      const out = JSON.parse(await ytRun(['--flat-playlist', '-J', '--no-warnings', '--playlist-end', '36', 'https://www.youtube.com/channel/' + cid + '/videos']));
      data.logAct(id.name, 'youtube-channel', out.channel || out.title || cid, ip);
      const star = favStar(id.name, id.guest);
      const items = (out.entries || []).filter((e) => e && /^[\w-]{11}$/.test(e.id)).map((e) =>
        `<a href="/yt/watch?v=${e.id}"><span class="fw"><img loading="lazy" src="${thumbUrl('https://i.ytimg.com/vi/' + e.id + '/mqdefault.jpg')}">${star(e.id, e.title)}</span><div>${esc(e.title)}</div></a>`).join('');
      return page(`<h2 style="margin:0 0 14px">${esc(out.channel || out.uploader || (out.title || '').replace(/ - Videos$/, '') || 'Channel')}</h2>` + (items ? `<div class="g">${items}</div>` : '<p class="mu">No videos found.</p>'));
    }
    if (p === '/yt/playlist') {
      if (id.guest) return redirect(res, '/yt');
      const html = playlistPage(id.name, url.searchParams.get('l') || '', thumbUrl);
      return html ? page(html) : redirect(res, '/yt');
    }
    const vid = url.searchParams.get('v') || '';
    if (!/^[\w-]{11}$/.test(vid)) return page('<p>Bad video id.</p>', 400);
    if (p === '/yt/watch') {
      const st = data.ytStatus(id);
      if (!id.ytUnlimited && !data.ytHas(id.key, vid) && st.left <= 0)
        return page(view('youtube-limit.html', {
  used: st.used,
  limit: st.limit
}), 403);
      const c = await ytInfo(vid);
      const fresh = !data.ytHas(id.key, vid); data.ytAdd(id.key, vid); data.logAct(id.name, 'youtube', c.title, ip);
      if (fresh && !id.guest) { ud.bumpStat(id.name, 'yt'); if (!id.ytUnlimited && data.ytStatus(id).left === 0) alertOnce('yt:' + id.name, '📺 YouTube limit reached', `${id.display || id.name} used all ${data.ytStatus(id).limit} videos for today.`); }
      const isFav = !id.guest && ud.get(id.name).favVideos.some((v) => v.id === vid);
      const star = id.guest ? '' : view('youtube-favorite.html', {
  label: isFav ? '<i class="ph ph-star"></i> Favorited' : '☆ Favorite',
  isFavorite: isFav,
  videoIdJs: JSON.stringify(vid),
  titleJs: JSON.stringify(c.title).replace(/</g, '\\u003c')
});
      const prev = id.guest ? null : ud.watchOf(id.name, vid);
      if (!id.guest) ud.addWatch(id.name, vid, c.title);
      const start = prev && prev.pos >= 3 && prev.dur && prev.pos < prev.dur - 15 ? prev.pos : 0;
      const resume = id.guest ? '' : '<script>' + view('youtube-resume.js', {
  videoIdJs: JSON.stringify(vid),
  saveUrl: "'/api/me/watchpos'",
  startAt: start
}) + '</script>';
      const px = id.guest ? { button: '', after: '' } : watchExtras(id.name, vid, c.title, url.searchParams.get('l') || '');
      return page(view('youtube-watch.html', {
  videoId: vid,
  storyboard: c.storyboard ? JSON.stringify(c.storyboard) : '',
  resumeScript: resume,
  title: c.title,
  favoriteButton: star,
  playlistButton: px.button,
  playlistArea: px.after
}));
    }
    if (p === '/yt/stream') {
      if (!data.ytHas(id.key, vid)) return send(res, 403, 'Open the video page first', 'text/plain');
      const c = await ytInfo(vid);
      const h = {}; if (req.headers.range) h.range = req.headers.range;
      const r = await request(c.url, { headers: h, dispatcher, headersTimeout: 20000, bodyTimeout: 0 });
      const out = { 'cache-control': 'no-store' };
      for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers[k]) out[k] = r.headers[k];
      res.writeHead(r.statusCode, out); r.body.on('error', () => {}); res.on('close', () => r.body.destroy()); return r.body.pipe(res);
    }
    send(res, 404, 'Not found');
  } catch (e) {
    ytCache.delete(url.searchParams.get('v'));
    if (!res.headersSent) page(`<p>Couldn't load: ${esc(e.message)}</p>`, 502); else res.end();
  }
}


// ---------- Games (every .html file in ./games is listed automatically) ----------
const PAGE_LABELS = { '/': 'Home', '/games': 'Games list', '/chat': 'Chat', '/people': 'People', '/notes': 'Notes', '/profile': 'Profile', '/yt': 'YouTube', '/admin': 'Admin panel' };
const GAMES_DIR = new URL('./games/', import.meta.url);
const GAME_TITLES = { 'ting-wd': 'There Is No Game: Wrong Dimension', 'papersplease': 'Papers, Please', 'tetris': 'Tetris', 'terraria': 'Terraria', 'animal-crossing': 'Animal Crossing', 'cup-head': 'Cuphead', 'pikuniku': 'Pikuniku', 'deltarune-fixed': 'Deltarune', 'bloons-td-6': 'Bloons TD 6', 'the-stanley-parable-ultra-deluxe': 'The Stanley Parable: Ultra Deluxe', 'minecraft-story-mode': 'Minecraft: Story Mode', 'geometry-dash-webport': 'Geometry Dash', 'minecraft-rust-edition': 'Minecraft: Rust Edition', 'drift-boss': 'Drift Boss', 'r74n': 'R74n (Sandboxels and more)', 'eaglercraft-26-3': 'Eaglercraft 26.3', 'eaglercraft-1-12-wasm': 'Eaglercraft 1.12.2 (WASM)' };
let gamesCache = { t: 0, v: [] }; // every file of a folder game asks "which games are there?": answer from memory for a few seconds
function listGames() {
  if (Date.now() - gamesCache.t < 3000) return gamesCache.v;
  const v = scanGames(); gamesCache = { t: Date.now(), v }; return v;
}
function scanGames() {
  let ents = []; try { ents = fs.readdirSync(GAMES_DIR, { withFileTypes: true }); } catch {}
  const out = [];
  for (const e of ents) {
    let id, folder = false;
    if (e.isFile() && /^[\w. -]+\.url$/i.test(e.name)) { // a "link game": a .url file holding a web address, opened through the proxy
      let u = ''; try { u = fs.readFileSync(new URL(e.name, GAMES_DIR), 'utf8').split(/\r?\n/).map((x) => x.trim()).find((x) => /^https?:\/\//i.test(x)) || ''; } catch {}
      if (!u) continue; id = e.name.replace(/\.url$/i, '');
      out.push({ id, folder: false, link: u, file: e.name, title: GAME_TITLES[id] || id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) }); continue;
    }
    if (e.isFile() && /^[\w. -]+\.html?$/i.test(e.name)) id = e.name.replace(/\.html?$/i, '');
    else if (e.isDirectory() && /^[\w. -]+$/.test(e.name) && fs.existsSync(new URL(e.name + '/index.html', GAMES_DIR))) { id = e.name; folder = true; }
    else continue;
    out.push({ id, folder, file: e.name, title: GAME_TITLES[id] || id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) });
  }
  return out;
}
const MIME = { html: 'text/html; charset=utf-8', js: 'application/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ttf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2', babylon: 'application/json', ico: 'image/x-icon', svg: 'image/svg+xml', wasm: 'application/wasm' };
const lastPing = new Map();
function gamesHandle(req, res, url, id, ip) {
  if (url.pathname === '/games/ping') { // play-time counter: the game page calls this every 30 s while it is open and visible
    if (req.method === 'POST' && !id.guest) {
      const g = String(url.searchParams.get('g') || '').slice(0, 100), k = id.name + '|' + g, now = Date.now(), prev = lastPing.get(k) || 0;
      if (listGames().some((x) => x.id === g)) { if (prev && now - prev < 90e3) ud.addPlaytime(id.name, g, Math.min(now - prev, 60e3)); lastPing.set(k, now); }
    }
    return json(res, { ok: true });
  }
  const m = /^\/games\/(play|raw)\/([^/]+)(\/.*)?$/.exec(url.pathname);  if (m && m[1] === 'play' && m[3]) return send(res, 404, 'Not found');
  if (m) {
    let gid; try { gid = decodeURIComponent(m[2]); } catch { return send(res, 400, 'Bad name'); }
    const g = listGames().find((x) => x.id === gid);
    if (!g) return send(res, 404, 'No such game');
    if (g.link && m[1] === 'raw') return redirect(res, enc(g.link));
    if (m[1] === 'play') {
      // wrapper page: slim bar with Home / Games / Fullscreen above the game in an iframe
      data.logAct(id.name, 'game', g.title, ip); if (!id.guest) ud.playedGame(id.name, g.id);
      return send(res, 200, view('game-player.html', {
  title: g.title,
  iconLinks: ICON_LINKS,
  gameCss: GAME_WRAP_CSS + ':root{--ac:' + accentOf(id) + '}',
  dialogScript: DIALOG_JS,
  title2: g.title,
  saveFilesButton: isFileGame(g.id) ? fileSavesBar : '',
  saveStatus: GAME_SAVES[g.id] ? '<span id="svm" style="color:#8b93a8;font-size:13px"></span><button id="sv" type="button" title="Upload your progress to your account now"><i class="ph ph-floppy-disk"></i> Save</button>' : '',
  frameAttr: IDB_GAMES.has(g.id) || DB_GAMES[g.id] ? 'data-src' : 'src',
  gameUrl: g.link ? esc(enc(g.link)) : '/games/raw/' + encodeURIComponent(g.id) + (g.folder ? '/' : ''),
  pingScript: PING_JS,
  hideKey: hideKeyJs(id),
  playtimeScript: id.guest ? '' : `<script>(function(){var u='/games/ping?g='+encodeURIComponent(${JSON.stringify(g.id)});function p(){if(!document.hidden)fetch(u,{method:'POST'}).catch(function(){})}p();setInterval(p,30000)})()</script>`,
  saveFilesScript: isFileGame(g.id) ? fileSavesScript(saveKey(g.id)) : '',
  syncScript: IDB_GAMES.has(g.id) ? idbSyncScript(g.id) : DB_GAMES[g.id] ? dbWrapperScript(g.id, SPLIT ? SPLIT.content : '') : '',
  saveButtonScript: GAME_SAVES[g.id] ? `<script>(function(){var b=document.getElementById('sv'),m=document.getElementById('svm'),M={saved:'Saved to your account ✓',nochange:'Already up to date ✓',empty:'Nothing to save yet — save in the game first',off:'Saving is not turned on for your account',busy:'Still saving…',error:'Could not save — try again',unavailable:'Game is still loading',toobig:'Your save is too big to upload (over 90 MB)'};
b.onclick=async function(){b.disabled=true;m.textContent='Saving…';var r;try{var w=document.getElementById('g').contentWindow,f=window.__idbPush||(w&&w.__syncPush);r=f?await f():'unavailable'}catch(e){r='error'}m.textContent=M[r]||'';b.disabled=false;clearTimeout(b.t);b.t=setTimeout(function(){m.textContent=''},6000)}})()</script>` : ''
}));
    }
    if (g.folder) {
      // folder game: serve files inside games/<id>/ only (no path traversal)
      if (!m[3]) { res.writeHead(302, { location: '/games/raw/' + encodeURIComponent(g.id) + '/' }); return res.end(); }
      let rel; try { rel = decodeURIComponent(m[3]); } catch { return send(res, 400, 'Bad path'); }
      if (rel.endsWith('/')) rel += 'index.html';
      const base = path.resolve(fileURLToPath(GAMES_DIR), g.file);
      const full = path.resolve(base, '.' + rel);
      if (full !== base && !full.startsWith(base + path.sep)) return send(res, 403, 'Forbidden');
      let st2; try { st2 = fs.statSync(full); if (!st2.isFile()) throw 0; } catch { return send(res, 404, 'Not found'); }
      if (/\.html?$/i.test(full)) return sendGameHtml(req, res, full, st2, 'text/html; charset=utf-8');
      res.writeHead(200, { 'content-type': MIME[path.extname(full).slice(1).toLowerCase()] || 'application/octet-stream', 'content-length': st2.size, 'cache-control': 'private, max-age=86400', 'referrer-policy': 'no-referrer' });
      return fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
    }
    if (m[3]) return send(res, 404, 'Not found');
    const file = new URL(g.file, GAMES_DIR);
    let st; try { st = fs.statSync(file); } catch { return send(res, 404, 'Game file missing'); }
    if (DB_GAMES[g.id]) { // browser-database saves: first a page that restores your saved copy, then the game with the sync script added
      let html; try { html = fs.readFileSync(file, 'utf8'); } catch { return send(res, 404, 'Game file missing'); }
      const hdr = { 'cache-control': 'private, no-cache', 'referrer-policy': 'no-referrer' };
      if (!url.searchParams.has('go')) return send(res, 200, dbLoaderPage(g.id, SPLIT ? SPLIT.main : ''), 'text/html; charset=utf-8', hdr);
      const inj = dbGameScript(g.id, SPLIT ? SPLIT.main : '') + gameHotkeyJs();
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m0) => m0 + inj) : inj + html;
      return send(res, 200, html, 'text/html; charset=utf-8', hdr);
    }
    if (GAME_SAVES[g.id] && !IDB_GAMES.has(g.id)) { // games with account saves: add the save-sync script to the page
      let html; try { html = fs.readFileSync(file, 'utf8'); } catch { return send(res, 404, 'Game file missing'); }
      const sync = syncScript(g.id) + gameHotkeyJs();
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m0) => m0 + sync) : sync + html;
      return send(res, 200, html, 'text/html; charset=utf-8', { 'cache-control': 'private, no-cache', 'referrer-policy': 'no-referrer' });
    }
    return sendGameHtml(req, res, file, st, 'text/html; charset=utf-8'); // always revalidated (so edited games show up), with a 304 when unchanged so big files aren't re-downloaded
  }
  if (url.pathname !== '/games') return send(res, 404, 'Not found');
  send(res, 200, gamesList(id, listGames(), id.guest ? null : ud.get(id.name), id.guest ? [] : extras.requestsOf(id.name)));
}

// A game page runs inside the wrapper page, so keys pressed in it never reach the wrapper: this small script passes up the one hide-key combination.
const GAME_BOOT = Date.now();
const gameHotkeyJs = () => '<script>' + view('game-hotkey.js', { mainJs: JSON.stringify(SPLIT ? SPLIT.main : '') }) + '</script>';
// The game a file belongs to: the folder name, or the file name without .html (games/<id>.html, games/<id>/...)
const gameIdOf = (file) => { const rel = path.relative(fileURLToPath(GAMES_DIR), typeof file === 'string' ? file : fileURLToPath(file)).split(path.sep)[0]; return rel.replace(/\.html?$/i, ''); };
// Sends an HTML game file with that script added right after <head>, without reading the whole (possibly huge) file into memory.
function sendGameHtml(req, res, file, st, type) {
  const lm = Math.max(st.mtimeMs, GAME_BOOT), ims = Date.parse(req.headers['if-modified-since'] || ''); // a copy cached before this script existed is never reused
  const hdr = { 'cache-control': 'private, no-cache', 'last-modified': new Date(lm).toUTCString(), 'referrer-policy': 'no-referrer' };
  if (ims && Math.floor(lm / 1000) <= Math.floor(ims / 1000)) { res.writeHead(304, hdr); return res.end(); }
  const href = String(file.href || file), inj = gameHotkeyJs() + (/eaglercraft/i.test(href) ? '<script>' + view('mouse-fix.js') + '</script><script>' + view('world-backup.js') + '</script>' : '') + (isFileGame(gameIdOf(file)) ? '<script>' + view('save-bridge.js') + '</script>' : ''), fd = fs.openSync(file, 'r'), buf = Buffer.alloc(Math.min(65536, st.size));
  let n = 0; try { n = fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
  const head = buf.toString('latin1', 0, n), mm = /<head[^>]*>/i.exec(head) || /<html[^>]*>/i.exec(head), at = mm ? mm.index + mm[0].length : 0;
  res.writeHead(200, { ...hdr, 'content-type': type, 'content-length': st.size + Buffer.byteLength(inj, 'latin1') });
  res.write(Buffer.from(head.slice(0, at) + inj + head.slice(at), 'latin1'));
  if (st.size > n) fs.createReadStream(file, { start: n }).on('error', () => res.destroy()).pipe(res); else res.end();
}

// ---------- login / sign-up / guest ----------
const siteOrigin = (req) => String(cfg.publicUrl || (isHttps(req) ? 'https' : 'http') + '://' + (req.headers.host || '')).replace(/\/+$/, '');
async function handleLogin(req, res, ip, joinCode = '') {
  const S = data.settings();
  const show = (code, msg, tab) => send(res, code, loginPage(msg, tab, S, tab === 'up' ? joinCode : '', siteOrigin(req)));
  if (req.method !== 'POST') return show(200, '', 'in');
  if (locked(ip)) return show(429, 'Too many attempts. Try again in 15 minutes.', 'in');
  const f = new URLSearchParams((await readBody(req, 5000)).toString());
  const mode = f.get('mode') || 'in';
  const done = (info) => {
    fails.delete(netOf(ip));
    return redirect(res, '/', { 'set-cookie': sessCookie(req, { ...info, ip, dev: ud.device(req.headers['user-agent']), at: Date.now() }) });
  };
  if (mode === 'guest') {
    if (!S.allowGuests) return show(403, 'Guest access is turned off.', 'in');
    if (data.guestBlockOf(ip)) return show(403, 'Guest access is blocked for your connection.', 'in');
    if (!(await checkPassword(f.get('invite') || ''))) { noteFail(ip); return show(401, 'Wrong invite password.', 'guest'); }
    const gname = 'guest-' + (1000 + Math.floor(Math.random() * 9000));
    data.logAct(gname, 'login', 'guest signed in', ip);
    return done({ user: null, guest: true, gname });
  }
  if (mode === 'up') {
    if (!S.allowSignup) return show(403, 'New accounts are turned off.', 'in');
    const now = Date.now(), list = (signups.get(netOf(ip)) || []).filter((t) => now - t < 3600e3);
    if (list.length >= 5) return show(429, 'Too many accounts from this network. Try later.', 'up');
    const inviteIn = f.get('invite') || '';
    let code = null;   // an invite code (works for a set number of people) can be used instead of the shared invite password
    if (!(await checkPassword(inviteIn))) { code = extras.consumeInvite(inviteIn); if (!code) { noteFail(ip); return show(401, 'Wrong invite password or code.', 'up'); } }
    const needsApproval = S.requireApproval === true && !code;   // a personal invite code counts as approval
    const r = await data.createUser(f.get('username'), f.get('password'), { pending: needsApproval, via: code ? 'invite code' + (code.label ? ' (' + code.label + ')' : '') : '' });
    if (r.error) { if (code) extras.refundInvite(code.id); return show(400, r.error, 'up'); }
    if (code) extras.noteInviteUser(code.id, r.user.name);
    list.push(now); signups.set(netOf(ip), list);
    if (needsApproval) {
      alertDiscord('🕒 Account waiting for approval', `${r.user.display || r.user.name} signed up and needs your approval (Admin → Waiting for approval).`);
      data.logAct(r.user.name, 'login', 'signed up, waiting for approval', ip);
      return show(200, '✅ Account created. The site owner has to approve it before you can sign in.', 'in');
    }
    alertDiscord('🆕 New account', `${r.user.display || r.user.name} signed up${code ? ' with an invite code' : ''}`); data.logAct(r.user.name, 'login', 'created account', ip); ud.recordLogin(r.user.name, ip, req.headers['user-agent'], 'new account');
    return done({ user: r.user.name });
  }
  const uname = String(f.get('username') || '').trim().toLowerCase().slice(0, 40);
  if (userLocked(uname)) return show(429, 'Too many tries for that account. Wait 15 minutes.', 'in');
  // forgive stray spaces around the password, but try it as typed first: a password may really start or end with one
  const pw = f.get('password') || '';
  const u = await data.verify(uname, pw) || (pw.trim() !== pw ? await data.verify(uname, pw.trim()) : null);
  if (!u) { noteFail(ip); noteUserFail(uname); return show(401, 'Wrong username or password.', 'in'); }
  userFails.delete(uname);
  if (u.pending) return show(403, 'Your account is still waiting for the owner to approve it.', 'in');
  { const prev = ud.loginsOf(u.name).logins; if (prev.length && !prev.some((x) => x.ip === ip)) alertDiscord('📍 New login location', `${u.display || u.name} signed in from an address not seen before (${ip}, ${ud.device(req.headers['user-agent'])}).`); }
  data.logAct(u.name, 'login', 'signed in', ip); ud.recordLogin(u.name, ip, req.headers['user-agent']);
  return done({ user: u.name });
}

// ---------- hooks for the admin panel ----------
const alertSent = new Map();
function alertDiscord(title, text) { if (data.settings().alerts === false) return; try { status.notice(title, text); } catch {} }
function alertOnce(key, title, text) { const day = new Date().toDateString(); if (alertSent.get(key) === day) return; alertSent.set(key, day); alertDiscord(title, text); }
meHooks.suggested = (s) => alertDiscord('💡 New suggestion', `${s.display} sent a suggestion (Admin → Suggestions).`);
meHooks.movieRequested = (r) => alertDiscord('🎬 Movie request', `${r.display} asked for "${r.title}"`);
meHooks.gameRequested = (r) => alertDiscord('🎮 Game request', `${r.display} asked for "${r.title}"`);
adminState.sessionsOf = (name) => [...sessions.entries()].filter(([, s]) => !s.guest && s.user === name).map(([sid, s]) => ({ sid, dev: s.dev || '', ip: s.ip || '', at: s.at || 0, seen: s.seen || 0 })).sort((a, b) => b.seen - a.seen);
adminState.deviceOf = (name) => adminState.sessionsOf(name)[0]?.dev || '';
adminState.killSession = (name, sid) => { const s = sessions.get(sid); if (!s || s.guest || s.user !== name) return false; sessions.delete(sid); jars.delete(sid); if (!adminState.sessionsOf(name).length) chatDropUser(name); return true; };
adminState.kick = (name) => { for (const [sid, s] of sessions) if (!s.guest && s.user === name) { sessions.delete(sid); jars.delete(sid); } chatDropUser(name); };
adminState.kickGuests = (gname) => { for (const [sid, x] of sessions) if (x.guest && (!gname || x.gname === gname)) { sessions.delete(sid); jars.delete(sid); if (gname) chatDropUser(gname); } if (!gname) chatDropAll((c) => !String(c.name).startsWith('guest-')); };
adminState.renameSessions = (a, b) => { for (const x of sessions.values()) if (!x.guest && x.user === a) x.user = b; saveSessions(); chatDropUser(a); };
adminState.renamed = (a, b, disp) => { chatRename(a, b, disp); if (a !== b) ud.rename(a, b); };
adminState.setInvite = (pw) => { // change the shared invite password (config.json)
  const salt = crypto.randomBytes(16); cfg.passwordSalt = salt.toString('hex'); cfg.passwordHash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  fs.writeFileSync(dataFile('config.json'), JSON.stringify(cfg, null, 2));
};
adminState.dropSse = (name) => chatDropUser(name);
adminState.dropNonAdmin = () => chatDropAll((c) => c.admin);
setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (now - h.w > 120e3) hits.delete(k);
  for (const m of [fails, userFails]) for (const [k, f] of m) if (f.until < now && now - (f.at || 0) > 15 * 60e3) m.delete(k); // forget old wrong guesses
  for (const [k, l] of signups) if (!l.some((t) => now - t < 3600e3)) signups.delete(k);
  for (const [k, s] of sessions) if (s.exp < now) { sessions.delete(k); jars.delete(k); }
}, 300e3).unref();

// ---------- server ----------
process.on('uncaughtException', (e) => console.error('uncaught:', e.stack || e.message));
process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e && (e.stack || e.message) || e));
setBannerSource(() => data.settings().announcement);
setThemeSource((name) => ud.themeOf(name));
setPanicSource((id) => ({ ...(id.guest ? ud.DEFAULT_PANIC : ud.get(id.name).panic), content: SPLIT ? SPLIT.content : '', sj: sjOn() }));
const status = createStatus({
  getUrl: () => cfg.discordWebhook, getPublicUrl: () => cfg.publicUrl, isShutdown: () => adminState.shutdown,
  counts: () => { const now = Date.now(); let accounts = 0, guests = 0; for (const p of data.presence.values()) if (now - (p.seen || 0) < 90e3) p.guest ? guests++ : accounts++; return { accounts, guests }; },
});
function dayStats() {
  const since = Date.now() - 86400e3, l = data.recentActivity(3000).filter((a) => a.t > since && !String(a.u).startsWith('guest-'));
  const st = { active: new Set(l.map((a) => a.u)).size, logins: 0, created: 0, pages: 0, yt: 0, chat: 0, games: {} };
  for (const a of l) { if (a.k === 'login') { st.logins++; if (a.d === 'created account') st.created++; } else if (a.k === 'site') st.pages++; else if (a.k === 'youtube') st.yt++; else if (a.k === 'chat' || a.k === 'dm') st.chat++; else if (a.k === 'game') st.games[a.d] = (st.games[a.d] || 0) + 1; }
  return st;
}
adminState.sendSummary = async () => { const ok = await status.summary(dayStats()); if (ok) ud.setMeta('lastSummary', new Date().toDateString()); return ok; };
// once a day, around the hour in config.json "summaryHour" (default 21 = 9pm server time; set to -1 to turn the daily message off)
setInterval(() => { const h = cfg.summaryHour ?? 21; if (h < 0 || new Date().getHours() < h || ud.getMeta('lastSummary') === new Date().toDateString() || !validWebhook(cfg.discordWebhook)) return; adminState.sendSummary(); }, 60e3).unref();
adminState.statusChanged = (shut) => status.changed(shut);
adminState.setWebhook = (url) => { if (url) cfg.discordWebhook = url; else delete cfg.discordWebhook; fs.writeFileSync(dataFile('config.json'), JSON.stringify(cfg, null, 2)); };
adminState.setKlipy = (k) => { if (k) cfg.klipyKey = k; else delete cfg.klipyKey; fs.writeFileSync(dataFile('config.json'), JSON.stringify(cfg, null, 2)); };
adminState.klipySet = () => !!cfg.klipyKey;
chatGif.key = () => cfg.klipyKey || '';
adminState.testWebhook = () => status.test();
adminState.webhookSet = () => validWebhook(cfg.discordWebhook);
let stopping = false;
const bye = async (code = 0) => { if (stopping) return; stopping = true; movies.stop(); try { chatFlush(); data.flushAll(); ud.flush(); extras.flush(); flushSessions(); telemetry.stop(); } catch {} try { await status.stop(); } catch {} process.exit(code); };
process.on('SIGINT', () => bye()); process.on('SIGTERM', () => bye());
// "Reload site" in the admin panel: exit with code 75, which scripts/run-server.bat treats as "start again"
const startedAt = Date.now();
adminState.flush = () => { chatFlush(); data.flushAll(); ud.flush(); extras.flush(); };
adminState.info = () => { const now = Date.now(); let accounts = 0, guests = 0; for (const p of data.presence.values()) if (now - (p.seen || 0) < 90e3) p.guest ? guests++ : accounts++;
  const act = (m) => [...m].filter(([, f]) => f.until > now).map(([key, f]) => ({ key, until: f.until }));
  return { startedAt, accounts, guests, sse: sseCount(), sessions: sessions.size, shutdown: adminState.shutdown, stale: adminState.stale(), locks: { ips: act(fails), users: act(userFails) } }; };
adminState.cleanSessions = (days) => { // sign out devices that have not been used for this many days
  const cut = Date.now() - days * 86400e3; let n = 0;
  for (const [sid, s] of sessions) if ((s.seen || s.at || s.exp - SESSION_MS) < cut) { sessions.delete(sid); jars.delete(sid); n++; }
  saveSessions(); return n;
};
adminState.unlock = (kind, key) => { (kind === 'ip' ? fails : userFails).delete(key); };
backup.schedule(adminState.flush, (r) => { if (r && r.error) { console.error(r.error); try { status.notice('⚠️ Backup failed', r.error); } catch {} } });
meHooks.passwordChanged = (name, req) => { const keep = getSession(req)?.id; for (const [sid, s] of sessions) if (!s.guest && s.user === name && sid !== keep) { sessions.delete(sid); jars.delete(sid); } chatDropUser(name); };
meHooks.renamed = (a, b, disp) => { if (a !== b) adminState.renameSessions(a, b); adminState.renamed(a, b, disp); renameSaves(a, b); };
adminState.reload = () => { console.log('Reload requested from the admin panel'); bye(75); };
adminState.stale = () => { try { for (const d of ['.', 'lib', 'public', 'views']) for (const f of fs.readdirSync(new URL('./' + d + '/', import.meta.url))) if ((d === 'views' || f.endsWith('.js')) && fs.statSync(new URL('./' + d + '/' + f, import.meta.url)).mtimeMs > startedAt + 1000) return true; } catch {} return false; };

movies.start(cfg);

// The Scramjet page (/sj/): what it is told about this site, and the WebSocket it uses to reach other websites (see lib/wisp.js).
const sjOn = () => cfg.scramjet !== false && scramjetInstalled() && !UPSTREAM; // Scramjet is the engine for Browse, the hide key and the other proxy uses
const adOn = (id) => cfg.adblock !== false && (!id || id.guest || ud.get(id.name).adblock !== false); // ad blocking: on for the site unless config.json turns it off, and per account
const sjOptions = (url, id, sid) => ({ adblock: adOn(id), panic: id && !id.guest ? ud.get(id.name).panic : ud.DEFAULT_PANIC, start: url.searchParams.get('s') ? takeStart(url.searchParams.get('s'), sid) : '', main: SPLIT ? SPLIT.main + '/' : '/', unavailable: UPSTREAM ? 'The Scramjet page does not work while the site uses an upstream proxy.' : '' });
function onUpgrade(req, socket, head) {
  const bad = (code, msg) => { try { socket.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {} };
  try {
    const url = new URL(req.url, 'http://x'), host = req.headers.host;
    if (!/^\/sj\/wisp\/?$/.test(url.pathname) || UPSTREAM) return bad(404, 'Not Found');
    const onContent = !!SPLIT && host === SPLIT.contentHost;
    if (SPLIT && host === SPLIT.mainHost) return bad(404, 'Not Found'); // with two addresses it lives on the content one only
    let origin = ''; try { origin = new URL(req.headers.origin || '').host; } catch {}
    if (!origin || origin !== host) return bad(403, 'Forbidden'); // only the site's own page may open it
    const ss = onContent ? signedSession(cookieOf(req, 'csess')?.[1], 'content') : getSession(req);
    const id = ss && data.identityOf(ss.sess);
    if (!id) return bad(401, 'Unauthorized');
    if (adminState.shutdown && !id.admin) return bad(403, 'Forbidden');
    if (!data.access(id, 'proxy').ok) return bad(403, 'Forbidden');
    if (!SPLIT && id.admin && !cfg.allowSharedOrigin) return bad(403, 'Forbidden');
    wispUpgrade(req, socket, head, { user: id.name || 'guest', allowPrivate: !!cfg.allowPrivateTargets, adblock: () => adOn(id) });
  } catch (e) { console.error(e); bad(500, 'Server Error'); }
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const ip = realIp(req);
    // which address is this? With no "contentUrl" there is only one, and it serves everything.
    const onContent = !!SPLIT && req.headers.host === SPLIT.contentHost;
    const split = !!SPLIT && req.headers.host === SPLIT.mainHost; // any other name (localhost) counts as one shared address
    if (onContent && url.pathname === '/__enter' && enter(req, res, url)) return;
    const ss = onContent ? signedSession(cookieOf(req, 'csess')?.[1], 'content') : getSession(req);
    if (!onContent) { res.setHeader('x-frame-options', 'SAMEORIGIN'); res.setHeader('content-security-policy', "frame-ancestors 'self'"); } // no other page may frame the site and steal clicks
    let id = null;
    if (ss) { id = data.identityOf(ss.sess); if (!id) sessions.delete(ss.id); else ss.sess.seen = Date.now(); }
    telemetry.hit(req, res, ip, !!id);
    if (!rate(ip, !!id)) return send(res, 429, 'Too many requests. Slow down.', 'text/plain');
    if (url.pathname === '/__ctl/stop' && req.method === 'POST') { // used by the desktop control app: local only (never through the tunnel) and needs a key derived from config.json
      const local = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '') && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];
      const key = crypto.createHash('sha256').update(String(cfg.sessionSecret) + ':ctl').digest('hex');
      if (!local || url.searchParams.get('k') !== key) return send(res, 404, 'Not found', 'text/plain');
      send(res, 200, 'stopping', 'text/plain'); setTimeout(() => bye(76), 100); return;
    }
    if (ICONS[url.pathname]) { const ic = iconFile(url.pathname); return ic ? send(res, 200, ic.body, ic.type, { 'cache-control': 'public, max-age=86400' }) : send(res, 404, 'Not found', 'text/plain'); }
    if (url.pathname === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /\n', 'text/plain');
    if (adminState.shutdown && !(id && id.admin)) return redirect(res, 'https://www.google.com/');

    if (onContent) { // nothing but proxied pages and game files here: no sign-in form, no account pages
      if (url.pathname === '/' || url.pathname === '/__enter') return redirect(res, SPLIT.main + '/');
      if (!id) return send(res, 403, `<h3>Sign in first</h3><p><a href="${esc(SPLIT.main + req.url)}">Continue on the main site</a></p>`);
    } else if (req.method !== 'GET' && req.method !== 'HEAD' && !url.pathname.startsWith(P) && !fromOwnPage(req.headers)) {
      return send(res, 403, 'This request did not come from a page of this site.', 'text/plain'); // e.g. a proxied page posting to the admin panel
    } else if (blockedSubrequest(req.headers)) {
      return send(res, 403, 'This address cannot be loaded from another page.', 'text/plain'); // e.g. a proxied page using <img src> to count YouTube videos
    }

    if (!onContent && url.pathname === '/privacy') return send(res, 200, privacyPage());
    if (!onContent && url.pathname === '/join') { // invite link: opens the sign-up form with the code filled in
      if (id) return redirect(res, '/');
      const c = String(url.searchParams.get('c') || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24);
      return send(res, 200, loginPage('', 'up', data.settings(), c, siteOrigin(req)));
    }
    if (!onContent && url.pathname === '/login') { if (id && req.method !== 'POST') return redirect(res, '/'); return await handleLogin(req, res, ip); }
    if (!id && !onContent && req.method === 'GET' && !/(?:^|;\s*)(nohome|hl)=1/.test(req.headers.cookie || '')) { // trusted home network: sign in automatically
      // loop guard: if a browser keeps the cookie from this redirect, it never comes back here; if it drops it (cookies blocked, in-app browsers), stop after 2 tries and show the sign-in page instead of redirecting forever
      const hk = ip + '|' + (req.headers['user-agent'] || ''), ht = (homeTries.get(hk) || []).filter((t) => Date.now() - t < 30e3);
      const home = ht.length >= 2 ? null : data.homeAccountFor(ip);
      if (home) { ht.push(Date.now()); homeTries.set(hk, ht); if (homeTries.size > 500) homeTries.clear(); }
      if (home) ud.recordLogin(home, ip, req.headers['user-agent'], 'home network');
      if (home) return redirect(res, /^\/(?![\/\\])/.test(req.url) ? req.url : '/', { 'set-cookie': [sessCookie(req, { user: home, ip, dev: ud.device(req.headers['user-agent']), at: Date.now() }), 'hl=1; HttpOnly; SameSite=Strict; Path=/; Max-Age=5'] });
    }
    if (!id) return redirect(res, '/login');
    { const pr = data.presence.get(id.name), dt = Date.now() - (pr?.seen || 0); if (!id.guest && dt > 0 && dt < 90e3) ud.bumpStat(id.name, 'ms', Math.min(dt, 60e3)); }
    data.touch(id, ip);
    if (!onContent && req.method === 'GET' && req.headers['sec-fetch-dest'] !== 'empty' && PAGE_LABELS[url.pathname]) data.logAct(id.name, 'page', PAGE_LABELS[url.pathname], ip);

    if (!onContent && url.pathname === '/logout') {
      if (req.headers['sec-fetch-site'] && !fromOwnPage(req.headers)) return redirect(res, '/'); // another page may not sign you out
      jars.delete(ss.id); sessions.delete(ss.id); return redirect(res, '/login', { 'set-cookie': [`${sessName(req)}=; Max-Age=0; Path=/${isHttps(req) ? '; Secure' : ''}`, 'nohome=1; HttpOnly; SameSite=Strict; Path=/'] });
    }
    const whole = data.access(id, 'all');
    if (!whole.ok) return send(res, 403, blockedPage(id, whole, 'all'));
    const need = (f) => { const r = data.access(id, f); if (r.ok) return true; send(res, 403, blockedPage(id, r, data.LABEL[f])); return false; };
    const sid = ss.id, path0 = url.pathname;

    if (onContent) { // only the routes below: /go, /games/raw/ and the proxy
      if (path0 === '/go') return redirect(res, SPLIT.main + req.url); // searches start from the main address (the Browse page)
      else if (path0.startsWith('/games/raw/')) { if (!need('games')) return; return gamesHandle(req, res, url, id, ip); }
      else if (isScramjetPath(path0)) { if (!need('proxy')) return; return scramjetHandle(req, res, url, sjOptions(url, id, sid)); }
      else return proxyRoutes();
    } else if (split && (path0.startsWith(P) || path0.startsWith('/games/raw/') || isScramjetPath(path0))) {
      return handOff(res, sid, req.url);
    }

    if (path0 === '/thumb') { if (!need('youtube')) return; return await thumbnail(res, url); }
    if (path0 === '/') return send(res, 200, homePage(id, data.settings(), data.ytStatus(id), id.guest ? null : Object.assign({}, ud.get(id.name), { sugs: extras.suggestionsOf(id.name) })));
    if (path0 === '/api/ann') return json(res, announcement());
    if (path0 === '/help') { // Help is just a direct message to the site owner
      const owner = data.listUsers().filter((u) => u.role === 'admin').sort((a, b) => (a.created || 0) - (b.created || 0))[0];
      const canDm = id.admin || (id.perms.dms && !id.guest);
      if (!owner || id.guest || !canDm) return send(res, 200, uiPage({ title: 'Help', id, body: view('help-unavailable.html', {
  message: id.guest ? 'Create an account to message the site owner.' : 'Messaging is turned off for your account. Ask the site owner to turn it on.'
}) }));
      return redirect(res, owner.name === id.name ? '/chat' : '/chat#dm:' + owner.name);
    }
    if (path0 === '/api/jump') {
      const games = data.access(id, 'games').ok ? listGames().map((g) => ({ id: g.id, title: g.title })) : [];
      const people = id.guest ? [] : data.listUsers().map((u) => ({ name: u.name, display: u.display || u.name }));
      return send(res, 200, JSON.stringify({ games, people, canYt: data.access(id, 'youtube').ok, canChat: data.access(id, 'chat').ok, canProxy: data.access(id, 'proxy').ok }), 'application/json');
    }
    if (path0.startsWith('/avatar/') || path0 === '/people' || path0 === '/notes' || path0 === '/profile' || path0.startsWith('/profile/') || path0.startsWith('/api/me/') || path0.startsWith('/api/profile/')) return await meHandle(req, res, url, id);
    if (path0 === '/admin' || path0.startsWith('/admin/')) return await adminHandle(req, res, url, id, ip);
    if (path0 === '/go') {
      if (!need('proxy')) return;
      let t = (url.searchParams.get('url') || '').trim().slice(0, 2000);
      if (!t) return redirect(res, '/');
      const isUrl = /^[a-z]+:\/\//i.test(t) || /^[\w.-]+\.\w{2,}(\/|$|:)/.test(t);
      if (!isUrl) data.logAct(id.name, 'search', t, ip);
      if (!/^[a-z]+:\/\//i.test(t)) t = isUrl ? 'https://' + t : 'https://duckduckgo.com/?q=' + encodeURIComponent(t);
      return redirect(res, '/browse?s=' + startCode(t, sid)); // the address never appears in the browser's history: the page opens inside /browse
    }
    if (isScramjetPath(path0)) { if (!need('proxy') || sharedOriginBlocked(res, id, !SPLIT)) return; return scramjetHandle(req, res, url, sjOptions(url, id, sid)); }
    if (path0 === '/browse') {
      if (!need('proxy') || sharedOriginBlocked(res, id, !SPLIT)) return;
      return send(res, 200, browsePage(id, url.searchParams.get('s') || '', sid, SPLIT ? SPLIT.content : '', sjOn() && !url.searchParams.has('classic')));
    }
    if (path0.startsWith('/api/savefile/')) {
      if (!data.access(id, 'games').ok || !data.access(id, 'saves').ok) return json(res, { error: 'Game saving is not enabled for your account.' }, 403);
      return await fileHandle(req, res, url, id);
    }
    if (path0.startsWith('/api/save/')) { // cloud saves only work for accounts the admin switched "Game saves" on for
      if (!data.access(id, 'games').ok || !data.access(id, 'saves').ok) return json(res, { error: 'Game saving is not enabled for your account.' }, 403);
      return await saveHandle(req, res, url, id);
    }
    if (path0 === '/chat' || path0.startsWith('/chat/')) { if (!need('chat')) return; return await chatHandle(req, res, url, id, data.access(id, 'dms').ok); }
    if (path0 === '/games' || path0.startsWith('/games/')) { if (!need('games')) return; if (path0.startsWith('/games/raw/') && sharedOriginBlocked(res, id, true)) return; return gamesHandle(req, res, url, id, ip); }
    if (path0 === '/yt' || path0.startsWith('/yt/')) { if (!need('youtube')) return; return await ytHandle(req, res, url, id, ip); }

    if (split) return send(res, 404, 'Not found'); // nothing is proxied on the main address
    return proxyRoutes();

    async function proxyRoutes() {
      // A proxied page opened on its own (typed in, or clicked in the browser's history) would put the site's address in that history: only the Browse page's frame may show one.
      if (req.headers['sec-fetch-dest'] === 'document') return send(res, 403, `<h3>Open pages from the Browse page</h3><p><a href="${esc(SPLIT ? SPLIT.main : '')}/browse">Go to Browse</a></p>`);
      // pages loaded through the proxy sometimes ask for files relative to themselves; resolve those against the page's own address
      const refBase = (() => { const m = /\/p\/([^?#]+)/.exec(req.headers.referer || ''); try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; } })();
      let target;
      if (path0.startsWith(P)) {
        const raw = req.url.slice(P.length);
        try { target = decodeURIComponent(raw.split('?')[0]); } catch { return send(res, 400, 'Bad URL'); }
        // query appended by forms (GET) lands after '?': merge into target
        const extra = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : '';
        if (extra) target += (target.includes('?') ? '&' : '?') + extra;
        if (!/^[a-z][a-z0-9+.-]*:/i.test(target) && refBase) { try { target = new URL(target, refBase).href; } catch { return send(res, 400, 'Bad URL'); } }
      } else if (refBase) { try { target = new URL(req.url, refBase).href; } catch {} }
      if (target === undefined) return send(res, 404, 'Not found');
      if (!need('proxy') || sharedOriginBlocked(res, id, !onContent)) return;
      return proxy(req, res, sid, target, id, ip);
    }
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, 'Server error'); else res.end(); }
}).on('upgrade', onUpgrade).listen(PORT, HOST, () => {
  console.log(`Proxy running at http://${HOST}:${PORT}  (${UPSTREAM ? 'upstream: ' + UPSTREAM.replace(/\/\/.*@/, '//***@') : 'direct'})`);
  status.start();
  telemetry.start();
  const b = data.bootMessage();
  if (b) {
    const line = '='.repeat(58);
    console.log(`\n${line}\n  FIRST RUN: your ADMIN account was created.\n    username:  ${b.user}\n    password:  ${b.pw}\n  Sign in at /login, then open the Admin tab.\n  (Change the password there: Admin > admin > Manage.)\n${line}\n`);
  }
});
