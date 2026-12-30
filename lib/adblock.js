// Ad blocking from an EasyList file (vendor/easylist/easylist.txt, Adblock Plus filter syntax).
// Only the network rules that can be checked on this side are used:
//   ||example.com^           blocks a whole site (and its subdomains)         -> used by the Scramjet relay and the classic proxy
//   ||example.com/ads/*.js   blocks matching addresses on that site            -> classic proxy only (the relay never sees the path)
//   @@||example.com^         allows a site again
// Rules that depend on the page being viewed ($domain=), the kind of request ($script, $image...) or on cosmetic hiding (##) are skipped,
// as are rules that start with a bare pattern instead of a site. That is a small part of what a browser extension does, but most ad servers are plain site rules.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../vendor/easylist/easylist.txt', import.meta.url));
let L = null; // { generic: string[], byHost: Map(host -> string[]), hosts: Set, paths: Map(host -> RegExp[]), allow: Set, allowPaths: Map, count }

const OK_OPTIONS = new Set(['third-party', '3p', 'important', 'all', 'match-case', 'popup']);
const rx = (pat) => { // the part of a rule after the host: * is anything, ^ is a separator, a trailing | is the end
  const end = pat.endsWith('|'); if (end) pat = pat.slice(0, -1);
  const s = pat.replace(/[.+?${}()[\]\\/]/g, '\\$&').replace(/\*/g, '.*').replace(/\^/g, '(?:[^\\w%.\\-]|$)');
  try { return new RegExp('^' + s + (end ? '$' : ''), 'i'); } catch { return null; }
};

function parse(text) {
  const hosts = new Set(), allow = new Set(), paths = new Map(), allowPaths = new Map(), generic = [], byHost = new Map();
  let count = 0;
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line[0] === '!' || line[0] === '[' || line.includes('#@#') || line.includes('#?#') || line.includes('#$#') || line.includes('#%#')) continue;
    const c = line.indexOf('##');
    if (c >= 0) { // hide-this-element rule: [site,site]##selector
      const sel = line.slice(c + 2), doms = line.slice(0, c);
      if (!sel || /:(?:-abp-|xpath|matches-|has-text|contains|style|remove|upward|nth-ancestor|not\(:)|^\+js|\{/i.test(sel) || sel.length > 400) continue;
      if (!doms) { generic.push(sel); continue; }
      if (doms.includes('~')) continue;
      for (const d of doms.split(',')) { const k = d.toLowerCase(); if (!byHost.has(k)) byHost.set(k, []); byHost.get(k).push(sel); }
      continue;
    }
    const exception = line.startsWith('@@'); if (exception) line = line.slice(2);
    if (!line.startsWith('||')) continue;
    let pat = line.slice(2), opts = '';
    const d = pat.lastIndexOf('$');
    if (d >= 0 && !pat.slice(d).includes('/')) { opts = pat.slice(d + 1); pat = pat.slice(0, d); }
    if (opts && !opts.split(',').every((o) => OK_OPTIONS.has(o.replace(/^~/, '')) && !o.startsWith('~'))) continue;
    const m = /^([a-z0-9.-]+)(.*)$/i.exec(pat); if (!m) continue;
    const host = m[1].toLowerCase().replace(/\.$/, ''), rest = m[2];
    if (!host.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) continue;
    count++;
    if (rest === '' || rest === '^' || rest === '^|') { (exception ? allow : hosts).add(host); continue; }
    if (rest[0] !== '/' && rest[0] !== '^' && rest[0] !== ':' && rest[0] !== '*' && rest[0] !== '?') continue;
    const r = rx(rest.replace(/^\^/, '/').replace(/^:\d+/, '')); if (!r) continue;
    const into = exception ? allowPaths : paths;
    if (!into.has(host)) into.set(host, []); into.get(host).push(r);
  }
  return { hosts, paths, allow, allowPaths, count, generic, byHost };
}

export function load() {
  if (L) return L;
  try { L = parse(fs.readFileSync(FILE, 'utf8')); } catch { L = { hosts: new Set(), paths: new Map(), allow: new Set(), allowPaths: new Map(), count: 0, generic: [], byHost: new Map() }; }
  return L;
}
export const rules = () => load().count;
export const reload = () => { L = null; cssCache.clear(); return load().count; };

const parents = function* (host) { for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) yield h; };

// Is this site one of the blocked ad servers? (all the relay can know: it only sees the name)
export function blockedHost(host) {
  const l = load(); host = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  for (const h of parents(host)) { if (l.allow.has(h)) return false; }
  for (const h of parents(host)) if (l.hosts.has(h)) return true;
  return false;
}

// Is this address blocked? (the classic proxy sees the whole address)
export function blockedUrl(href) {
  let u; try { u = new URL(href); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false;
  const l = load(), host = u.hostname.toLowerCase(), pq = u.pathname + u.search;
  for (const h of parents(host)) {
    const ex = l.allowPaths.get(h); if (ex && ex.some((r) => r.test(pq))) return false;
  }
  if (blockedHost(host)) return true;
  for (const h of parents(host)) { const rs = l.paths.get(h); if (rs && rs.some((r) => r.test(pq))) return true; }
  return false;
}

// Style sheets that hide the ad boxes of a page. cosmetic('') holds the rules for every site, cosmetic('example.com') those for that
// site and its parent domains. Every selector gets its own rule, so one the browser does not understand cannot spoil the others.
// Each comes with a gzip copy and a tag, so the page can ask "has it changed?" and only transfer it once.
const cssCache = new Map();
export function cosmetic(host) {
  host = String(host || '').toLowerCase().replace(/^www\./, '');
  let c = cssCache.get(host); if (c) return c;
  const l = load(), sels = new Set();
  if (!host) for (const x of l.generic) sels.add(x);
  else for (const h of parents(host)) for (const x of l.byHost.get(h) || []) sels.add(x);
  const css = [...sels].map((x) => x + '{display:none!important}').join('\n');
  c = { css, gz: zlib.gzipSync(css, { level: 6 }), etag: '"' + crypto.createHash('md5').update(css).digest('hex').slice(0, 16) + '"' };
  if (cssCache.size > 300) cssCache.clear();
  cssCache.set(host, c); return c;
}
