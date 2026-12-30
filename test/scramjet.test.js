// The Scramjet page (/sj/) and its Wisp relay: who may use them, what they refuse, and that a connection really goes through.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { startSite } from './helpers.js';

let site, echo, echoPort;
before(async () => {
  site = await startSite({ allowPrivateTargets: true }); // the relay may reach this computer only so the test can use a local server
  echo = net.createServer((s) => { s.on('error', () => {}); s.on('data', (d) => s.write(Buffer.concat([Buffer.from('echo:'), d]))); }).listen(0, '127.0.0.1');
  await new Promise((r) => echo.once('listening', r)); echoPort = echo.address().port;
});
after(async () => { echo.close(); await site.remove(); });

// a tiny WebSocket client: opens /sj/wisp/ and hands back Wisp packets
function wisp({ cookie, origin, port = site.port, subprotocol } = {}) {
  return new Promise((ok) => {
    const key = crypto.randomBytes(16).toString('base64');
    const headers = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': key, 'sec-websocket-version': '13', host: `127.0.0.1:${port}` };
    if (cookie) headers.cookie = cookie; if (origin !== null) headers.origin = origin || `http://127.0.0.1:${port}`; if (subprotocol) headers['sec-websocket-protocol'] = subprotocol;
    const req = http.request({ host: '127.0.0.1', port, path: '/sj/wisp/', headers });
    const out = { status: 0, packets: [], waiters: [] };
    req.on('response', (res) => { out.status = res.statusCode; ok(out); });
    req.on('upgrade', (res, socket, head) => {
      out.status = res.statusCode; out.socket = socket; let buf = Buffer.from(head);
      const parse = () => { for (;;) { if (buf.length < 2) return; let len = buf[1] & 0x7f, o = 2; if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); o = 4; } if (buf.length < o + len) return; const op = buf[0] & 15, body = buf.subarray(o, o + len); buf = buf.subarray(o + len); if (op === 2) { out.packets.push(body); out.waiters.splice(0).forEach((w) => w()); } } };
      socket.on('data', (d) => { buf = Buffer.concat([buf, d]); parse(); }); parse();
      out.send = (payload) => { const m = crypto.randomBytes(4), b = Buffer.from(payload); for (let i = 0; i < b.length; i++) b[i] ^= m[i & 3]; const h = b.length < 126 ? Buffer.from([0x82, 0x80 | b.length]) : Buffer.from([0x82, 0xfe, b.length >> 8, b.length & 255]); socket.write(Buffer.concat([h, m, b])); };
      out.next = async (pred) => { for (let t = 0; t < 100; t++) { const i = out.packets.findIndex(pred); if (i >= 0) return out.packets.splice(i, 1)[0]; await new Promise((r) => { out.waiters.push(r); setTimeout(r, 100); }); } return null; };
      ok(out);
    });
    req.on('error', () => ok({ status: 0, packets: [] }));
    req.end();
  });
}
const connect = (id, port) => { const h = Buffer.alloc(8); h[0] = 1; h.writeUInt32LE(id, 1); h[5] = 1; h.writeUInt16LE(port, 6); return Buffer.concat([h, Buffer.from('127.0.0.1')]); };
const data = (id, s) => { const h = Buffer.alloc(5); h[0] = 2; h.writeUInt32LE(id, 1); return Buffer.concat([h, Buffer.from(s)]); };

test('the page, the service worker and the files are served to signed-in people only', async () => {
  const boss = await site.signIn('kid');
  assert.notEqual((await site.request('/sj/')).status, 200); // not signed in: sent to the sign-in page, never the page
  const p = await boss.get('/sj/');
  assert.equal(p.status, 200); assert.ok(p.text.includes('/sj/static/controller.api.js'));
  const sw = await boss.get('/sj/sw.js');
  assert.equal(sw.status, 200); assert.equal(sw.headers['service-worker-allowed'], '/sj/');
  for (const f of ['scramjet.js', 'scramjet.wasm', 'controller.api.js', 'controller.inject.js', 'controller.sw.js', 'libcurl.mjs']) assert.equal((await boss.get('/sj/static/' + f)).status, 200, f);
  assert.equal((await boss.get('/sj/static/..%2fserver.js')).status, 404);
  assert.equal((await boss.get('/sj/static/server.js')).status, 404);
});

test('the relay refuses anyone who is not signed in or comes from another site', async () => {
  const boss = await site.signIn('kid');
  assert.notEqual((await wisp({})).status, 101, 'no cookie');
  assert.notEqual((await wisp({ cookie: boss.cookie, origin: 'http://evil.example' })).status, 101, 'wrong Origin');
  assert.notEqual((await wisp({ cookie: boss.cookie, origin: null })).status, 101, 'no Origin');
  assert.notEqual((await wisp({ cookie: boss.cookie, subprotocol: 'wisp-v2' })).status, 101, 'v2 is turned down so the client falls back to v1');
});

test('an admin is kept off it on a single shared address (like proxied pages)', async () => {
  const admin = await site.signIn('boss');
  assert.equal((await admin.get('/sj/')).status, 403);
  assert.notEqual((await wisp({ cookie: admin.cookie })).status, 101);
});

test('a signed-in person can open a stream and exchange data through the relay', async () => {
  const boss = await site.signIn('kid');
  const w = await wisp({ cookie: boss.cookie });
  assert.equal(w.status, 101);
  const hello = await w.next((p) => p[0] === 3 && p.readUInt32LE(1) === 0);
  assert.ok(hello, 'the server starts with a CONTINUE for stream 0');
  w.send(connect(1, echoPort));
  assert.ok(await w.next((p) => p[0] === 3 && p.readUInt32LE(1) === 1), 'stream 1 opened');
  w.send(data(1, 'hi there'));
  const back = await w.next((p) => p[0] === 2 && p.readUInt32LE(1) === 1);
  assert.equal(back.subarray(5).toString(), 'echo:hi there');
  w.socket.destroy();
});

test('a site with allowPrivateTargets off blocks local and private addresses and odd ports', async () => {
  const s2 = await startSite();
  try {
    const boss = await s2.signIn('kid');
    const w = await wisp({ cookie: boss.cookie, port: s2.port });
    assert.equal(w.status, 101);
    await w.next((p) => p[0] === 3);
    w.send(connect(1, echoPort)); // a port that is not a web port
    const c1 = await w.next((p) => p[0] === 4 && p.readUInt32LE(1) === 1); assert.ok(c1 && c1[5] === 0x48, 'odd port blocked');
    const h = Buffer.alloc(8); h[0] = 1; h.writeUInt32LE(2, 1); h[5] = 1; h.writeUInt16LE(80, 6);
    w.send(Buffer.concat([h, Buffer.from('127.0.0.1')]));
    const c2 = await w.next((p) => p[0] === 4 && p.readUInt32LE(1) === 2); assert.ok(c2 && c2[5] === 0x48, '127.0.0.1 blocked');
    const h3 = Buffer.alloc(8); h3[0] = 1; h3.writeUInt32LE(3, 1); h3[5] = 1; h3.writeUInt16LE(80, 6);
    w.send(Buffer.concat([h3, Buffer.from('localhost')]));
    const c3 = await w.next((p) => p[0] === 4 && p.readUInt32LE(1) === 3); assert.ok(c3 && c3[5] === 0x48, 'localhost blocked');
    const h4 = Buffer.alloc(8); h4[0] = 1; h4.writeUInt32LE(4, 1); h4[5] = 1; h4.writeUInt16LE(443, 6);
    w.send(Buffer.concat([h4, Buffer.from('192.168.1.1')]));
    const c4 = await w.next((p) => p[0] === 4 && p.readUInt32LE(1) === 4); assert.ok(c4 && c4[5] === 0x48, 'private LAN address blocked');
    w.socket.destroy();
  } finally { await s2.remove(); }
});

test('the ad style sheets are compressed, only sent once, and each account can switch ad blocking off', async () => {
  const k = await site.signIn('kid');
  const gen = await k.get('/sj/cosmetic', { 'accept-encoding': 'gzip' });
  assert.equal(gen.status, 200); assert.equal(gen.headers['content-encoding'], 'gzip');
  const tag = gen.headers.etag; assert.ok(tag);
  assert.equal((await k.get('/sj/cosmetic', { 'if-none-match': tag })).status, 304, 'unchanged: nothing sent again');
  const host = await k.get('/sj/cosmetic?h=example.com'); assert.equal(host.status, 200);
  assert.equal((await k.post('/api/me/adblock', { on: false })).status, 200);
  const off = await k.get('/sj/cosmetic'); assert.equal(off.status, 200); assert.equal(off.text, '', 'switched off: no rules');
  assert.notEqual(off.headers.etag, tag, 'and the browser is told it changed');
  assert.equal((await k.post('/api/me/adblock', { on: true })).status, 200);
  assert.ok((await k.get('/sj/cosmetic')).headers.etag === tag, 'back on: the rules are back');
});
