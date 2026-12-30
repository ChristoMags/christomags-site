// The Scramjet browsing page (/sj/): a second engine next to the normal proxy (/p/). Scramjet rewrites pages inside the visitor's
// browser (through a service worker), which copes better with heavy sites. The files it needs are in vendor/scramjet/ (see its README);
// the connections to other websites go through lib/wisp.js. Everything here is served on the content address when there is one.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { cosmetic } from './adblock.js';
const EMPTY = { css: '', gz: Buffer.alloc(0), etag: '"none"' };
import { fileURLToPath } from 'node:url';
import { view } from './view.js';
import { send } from './util.js';

const DIR = fileURLToPath(new URL('../vendor/scramjet/', import.meta.url));
const STATIC = {
  'scramjet.js': 'text/javascript; charset=utf-8', 'scramjet.wasm': 'application/wasm',
  'controller.api.js': 'text/javascript; charset=utf-8', 'controller.inject.js': 'text/javascript; charset=utf-8', 'controller.sw.js': 'text/javascript; charset=utf-8',
  'libcurl.mjs': 'text/javascript; charset=utf-8',
};
const files = new Map(); // name -> { etag, raw, gz }: the few vendored files, read and compressed once
function zipped(name, etag) {
  let f = files.get(name);
  if (!f || f.etag !== etag) { const raw = fs.readFileSync(DIR + name); f = { etag, raw, gz: zlib.gzipSync(raw, { level: 6 }) }; files.set(name, f); }
  return f;
}
export const scramjetInstalled = () => fs.existsSync(DIR + 'scramjet.js');
export const isScramjetPath = (p) => p === '/sj' || p.startsWith('/sj/');

// The service worker: the controller does the work, this only asks it whether a request belongs to a Scramjet frame.
const SW = `importScripts('/sj/static/controller.sw.js');
addEventListener('fetch', function (e) { if ($scramjetController.shouldRoute(e)) e.respondWith($scramjetController.route(e)); });
`;

export function scramjetHandle(req, res, url, { start = '', main = '', unavailable = '', panic = null, adblock = false } = {}) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
  const p = url.pathname;
  if (p === '/sj') { res.writeHead(302, { location: '/sj/' + url.search }); return res.end(); }
  if (unavailable) return send(res, 503, unavailable, 'text/plain');
  if (!scramjetInstalled()) return send(res, 404, 'Scramjet is not installed on this site (vendor/scramjet is missing).', 'text/plain');
  if (p === '/sj/') {
    const cfg = { start, main, panic, adblock };
    const js = view('sj.js', { cfgJs: JSON.stringify(cfg).replace(/</g, '\\u003c') });
    return send(res, 200, view('sj.html', { script: js }), 'text/html; charset=utf-8', { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  }
  if (p === '/sj/frame') { // one Browse-page tab: no controls of its own, the Browse page drives it
    const js = view('sjframe.js', { cfgJs: JSON.stringify({ main, adblock }).replace(/</g, '\\u003c') });
    return send(res, 200, view('sjframe.html', { script: js }), 'text/html; charset=utf-8', { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  }
  if (p === '/sj/cosmetic') { // ad boxes to hide: no ?h= is the rules for every site, ?h=name the extra rules for that site
    const h = String(url.searchParams.get('h') || '').slice(0, 253);
    const c = adblock && (h === '' || /^[a-z0-9.-]+$/i.test(h)) ? cosmetic(h) : EMPTY;
    const headers = { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'private, no-cache', etag: c.etag, vary: 'accept-encoding', 'x-content-type-options': 'nosniff' };
    if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, headers); return res.end(); }
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && c.css.length > 1000;
    if (gz) headers['content-encoding'] = 'gzip';
    const body = gz ? c.gz : c.css; headers['content-length'] = Buffer.byteLength(body);
    res.writeHead(200, headers); return res.end(req.method === 'HEAD' ? undefined : body);
  }
  if (p === '/sj/sw.js') return send(res, 200, SW, 'text/javascript; charset=utf-8', { 'cache-control': 'no-store', 'service-worker-allowed': '/sj/' });
  const m = /^\/sj\/static\/([\w.-]+)$/.exec(p);
  if (m && Object.hasOwn(STATIC, m[1])) {
    let st; try { st = fs.statSync(DIR + m[1]); } catch { return send(res, 404, 'Not found', 'text/plain'); }
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const headers = { 'content-type': STATIC[m[1]], 'cache-control': 'private, max-age=3600', etag, vary: 'accept-encoding', 'x-content-type-options': 'nosniff' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    let body; try { body = zipped(m[1], etag); } catch { return send(res, 404, 'Not found', 'text/plain'); }
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { headers['content-encoding'] = 'gzip'; headers['content-length'] = body.gz.length; res.writeHead(200, headers); return res.end(req.method === 'HEAD' ? undefined : body.gz); }
    headers['content-length'] = body.raw.length; res.writeHead(200, headers); return res.end(req.method === 'HEAD' ? undefined : body.raw);
  }
  if (p.startsWith('/sj/~/')) return send(res, 503, 'The page is not controlled by its service worker yet. Open /sj/ and try again.', 'text/plain');
  return send(res, 404, 'Not found', 'text/plain');
}
