// The proxy loading pages from another website (a small one run by the test itself).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSite } from './helpers.js';

let site, kid, target, base, last;
const bytes = Buffer.from([0, 1, 2, 255, 254, 128]);
const P = (u) => '/p/' + encodeURIComponent(u);
before(async () => {
  target = http.createServer((req, res) => {
    const c = []; req.on('data', (d) => c.push(d));
    req.on('end', () => {
      last = { url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(c).toString() };
      const reply = (type, body, extra = {}) => { res.writeHead(200, { 'content-type': type, ...extra }); res.end(body); };
      if (req.url === '/page') return reply('text/html', '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"></head><body><a href="/next">next</a><img src="pic.png" srcset="a.png 1x, b.png 2x"><form action="/send"></form></body></html>',
        { 'content-security-policy': "default-src 'self'", 'x-frame-options': 'DENY', 'clear-site-data': '"cookies"' });
      if (req.url === '/style.css') return reply('text/css', '@import "more.css"; body{background:url(/bg.png)}');
      if (req.url === '/move') { res.writeHead(302, { location: '/page' }); return res.end(); }
      if (req.url === '/cookie') return reply('text/plain', 'ok', { 'set-cookie': 'token=abc; Path=/' });
      if (req.url === '/file') return reply('application/octet-stream', bytes);
      reply('text/plain', 'echo');
    });
  });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + target.address().port;
  site = await startSite({ allowPrivateTargets: true }); // only so the test can use a website on this computer
  kid = await site.signIn('kid');
});
after(async () => { await site.remove(); target.close(); });

test('links, pictures and forms in a page are rewritten to stay inside the site', async () => {
  const r = await kid.get(P(base + '/page'));
  assert.equal(r.status, 200);
  for (const u of ['/next', '/pic.png', '/a.png', '/b.png', '/send']) assert.ok(r.text.includes(P(base + u)), u);
  assert.ok(r.text.includes('window.__PROXY_BASE='), 'the helper script is added');
  assert.ok(!/content-security-policy/i.test(r.text));
});

test('headers that would break the page or sign people out are removed', async () => {
  const r = await kid.get(P(base + '/page'));
  assert.ok(!r.headers['clear-site-data']);
  assert.notEqual(r.headers['x-frame-options'], 'DENY');
});

test('stylesheets are rewritten', async () => {
  const r = await kid.get(P(base + '/style.css'));
  assert.ok(r.text.includes(P(base + '/bg.png')) && r.text.includes(P(base + '/more.css')));
});

test('redirects stay inside the site', async () => {
  const r = await kid.get(P(base + '/move'));
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, P(base + '/page'));
});

test('the other site\'s cookies are kept on the server, and our cookie is never sent to it', async () => {
  const r = await kid.get(P(base + '/cookie'));
  assert.ok(!r.headers['set-cookie']);
  await kid.get(P(base + '/again'));
  assert.equal(last.headers.cookie, 'token=abc');
});

test('form posts and file downloads arrive unchanged', async () => {
  await kid.post(P(base + '/send'), 'a=1&b=2', { 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal(last.method, 'POST'); assert.equal(last.body, 'a=1&b=2');
  assert.deepEqual((await kid.get(P(base + '/file'))).raw, bytes);
});

test('search fields added by a form end up in the address', async () => {
  await kid.get(P(base + '/find') + '?q=cats');
  assert.equal(last.url, '/find?q=cats');
});

test('a file a page asks for by a relative address is fetched from that site', async () => {
  await kid.get('/api/data.json', { referer: `http://127.0.0.1:${site.port}${P(base + '/page')}` });
  assert.equal(last.url, '/api/data.json');
});

test('addresses on this computer are refused by default', async () => {
  const strict = await startSite();
  try {
    const who = await strict.signIn('kid');
    for (const u of [base + '/page', `http://[::ffff:127.0.0.1]:${target.address().port}/`, 'file:///etc/passwd']) assert.equal((await who.get(P(u))).status, 400, u);
  } finally { await strict.remove(); }
});
