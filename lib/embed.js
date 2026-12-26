// Can this site be shown inside a frame on our pages? Used by the hide key's "load directly, without the proxy" option:
// a site that sends X-Frame-Options or a frame-ancestors rule would show a blank "refused to connect" box instead.
import { Agent, request } from 'undici';
import { guardedLookup } from './guard.js';

const agent = new Agent({ connect: { timeout: 8000, lookup: guardedLookup } }); // never connects to an address on this network
export async function canEmbed(href) {
  let url = href;
  try {
    for (let hop = 0; hop < 5; hop++) {
      const r = await request(url, { method: 'GET', dispatcher: agent, headersTimeout: 8000, bodyTimeout: 8000, headers: { 'user-agent': 'Mozilla/5.0', accept: 'text/html' } });
      r.body.destroy();
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { url = new URL(r.headers.location, url).href; if (!/^https?:/.test(url)) return { ok: false, why: 'it redirects somewhere unusable' }; continue; }
      const xfo = String(r.headers['x-frame-options'] || '').toLowerCase(), csp = String(r.headers['content-security-policy'] || '');
      if (xfo && !xfo.startsWith('allow-from')) return { ok: false, why: 'it does not allow being shown inside another page' };
      const fa = /frame-ancestors([^;]*)/i.exec(csp);
      if (fa && !/(^|\s)(\*|https?:\/\/\*)(\s|$)/.test(fa[1])) return { ok: false, why: 'it does not allow being shown inside another page' };
      return { ok: true, url };
    }
    return { ok: false, why: 'it redirects too many times' };
  } catch (e) { return { ok: false, why: 'it could not be reached (' + (e.code || e.message || 'error') + ')' }; }
}
