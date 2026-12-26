// Safety checks for anything that touches other people's web pages: which addresses the proxy may reach,
// which request headers it must not pass on, and which of this site's two addresses a request belongs to.
// Kept free of server state so test/guard.test.js can check it directly.
import net from 'node:net';
import dns from 'node:dns';

// ---- addresses on this PC, the home network or otherwise not on the public internet ----
const local = new net.BlockList(); // also matches the IPv4 rules against ::ffff:a.b.c.d written any way
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) local.addSubnet(a, n, 'ipv4');
// ::/96 covers :: and ::1. The 64:ff9b and 2002 ranges carry an IPv4 address inside, which could be a private one.
for (const [a, n] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) local.addSubnet(a, n, 'ipv6');
export const isPrivate = (ip) => {
  const family = net.isIP(ip);
  return !family || local.check(ip, family === 4 ? 'ipv4' : 'ipv6'); // not an address at all: refuse
};

// ---- headers that describe the visitor (added by Cloudflare or another proxy): never sent to other sites ----
export const isVisitorHeader = (name) => /^(cf-|x-forwarded-|cdn-loop$|x-real-ip$|true-client-ip$|x-client-ip$|forwarded$|via$)/i.test(name);

// ---- the two addresses ----
// config.json "publicUrl" is the site itself; "contentUrl" is a second address of the same server that only
// serves proxied pages and game files, so their scripts cannot act as the person signed in to the site.
export function siteAddresses(cfg) {
  if (!cfg.contentUrl) return null;
  let main, content;
  try { main = new URL(cfg.publicUrl); content = new URL(cfg.contentUrl); }
  catch { throw new Error('config.json: "contentUrl" needs a valid "publicUrl" and "contentUrl", such as https://example.com and https://p.example.com'); }
  if (main.host === content.host) throw new Error('config.json: "contentUrl" must be a different address from "publicUrl"');
  return { main: main.origin, mainHost: main.host, content: content.origin, contentHost: content.host };
}

// Did this request come from a page of this site? Browsers send Sec-Fetch-Site on https and localhost, and Origin on every POST/PUT/DELETE.
export function fromOwnPage(headers) {
  const site = headers['sec-fetch-site'];
  if (site) return site === 'same-origin' || site === 'none';
  try { return new URL(headers.origin).host === headers.host; } catch { return false; }
}

// The proxy's connections look the address up through this, so the check is made on the very address that gets connected to.
// (Checking first and letting the connection look the name up again would let a name answer with a public address once
// and a private one the next time.)
export function guardedLookup(hostname, options, callback) {
  if (typeof options === 'function') { callback = options; options = {}; } else if (typeof options === 'number') options = { family: options };
  options = options || {};
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return callback(err);
    if (addrs.some((a) => isPrivate(a.address))) return callback(Object.assign(new Error('Host resolves to a private address (blocked)'), { code: 'EBLOCKED' }));
    return options.all ? callback(null, addrs) : callback(null, addrs[0].address, addrs[0].family);
  });
}

// A page on another address of this site (the content address) or on another site may send the visitor here with a link,
// but may not load things from here in the background: even a GET counts a YouTube video or adds to the history.
export function blockedSubrequest(headers) {
  const site = headers['sec-fetch-site'];
  if (!site || site === 'same-origin' || site === 'none') return false;
  return headers['sec-fetch-dest'] !== 'document' || headers['sec-fetch-mode'] !== 'navigate';
}
