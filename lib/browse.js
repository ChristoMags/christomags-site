// The browsing page (/browse): a bar with back / forward / reload / address, and the website in a sandboxed frame below it.
// The browser's own history only ever sees /browse, never the sites visited: pages inside a frame are not recorded in it, and the
// one-time code in /browse?s=... stops working the moment the page has loaded, so an old history entry opens an empty page.
import crypto from 'node:crypto';
import { view } from './view.js';
import { page } from './ui.js';
import * as ud from './userdata.js';

const starts = new Map(); // code -> { url, sid, exp }
export function startCode(url, sid) {
  const now = Date.now(); for (const [k, v] of starts) if (v.exp < now) starts.delete(k);
  const code = crypto.randomBytes(12).toString('base64url');
  starts.set(code, { url, sid, exp: now + 60e3 }); return code;
}
export const takeStart = (code, sid) => { const s = starts.get(code); if (s) starts.delete(code); return s && s.sid === sid && s.exp > Date.now() ? s.url : ''; };

const CSS = view('browse.css');
export function browsePage(id, code, sid, contentOrigin, sj = false) {
  const start = code ? takeStart(code, sid) : '', mine = id.guest ? null : ud.get(id.name);
  const cfg = { start, sj, adblock: mine ? mine.adblock !== false : true, content: contentOrigin || '', save: !!mine, favs: mine ? mine.favSites.map((f) => ({ name: f.name, url: f.url })) : [], panic: mine ? mine.panic : ud.DEFAULT_PANIC };
  const js = view('browse.js', { cfgJs: JSON.stringify(cfg).replace(/</g, '\\u003c') });
  return page({ title: 'Browse', id, active: '', head: `<style>${CSS}</style>`, full: true, body: view('browse.html', { script: js }) });
}
