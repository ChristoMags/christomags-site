// Signing in, what each kind of account may reach, the two addresses, and file paths.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite, INVITE } from './helpers.js';

let site, boss, kid;
before(async () => {
  site = await startSite();
  boss = await site.signIn('boss'); kid = await site.signIn('kid');
  fs.mkdirSync(site.file('games', 'folder'), { recursive: true });
  fs.writeFileSync(site.file('games', 'folder', 'index.html'), '<title>game</title>');
  fs.mkdirSync(site.file('movies'));
});
after(() => site.remove());

test('signed-out visitors are sent to the sign-in page', async () => {
  for (const u of ['/', '/chat', '/admin', '/p/x']) {
    const r = await site.request(u);
    assert.equal(r.status, 302, u); assert.equal(r.headers.location, '/login', u);
  }
});

test('guests need the invite password', async () => {
  const go = (invite) => site.request('/login', { method: 'POST', headers: { origin: `http://127.0.0.1:${site.port}` }, body: 'mode=guest&invite=' + invite });
  assert.equal((await go('wrong')).status, 401);
  assert.equal((await go(INVITE)).status, 302);
});

test('only admins reach the admin panel', async () => {
  assert.equal((await boss.get('/admin')).status, 200);
  assert.equal((await kid.get('/admin')).status, 404);
  assert.equal((await kid.get('/admin/api/state')).status, 404);
});

test('changes sent from another website are refused', async () => {
  const r = await boss.post('/admin/api/create', { username: 'intruder', password: 'intruder123' }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.ok(!site.readJson('accounts.json').accounts.intruder);
});

test('turning a feature off for an account blocks it', async () => {
  assert.equal((await boss.post('/admin/api/update', { username: 'pal', patch: { perms: { chat: false } } })).status, 200);
  const pal = await site.signIn('pal');
  assert.equal((await pal.get('/chat')).status, 403);
  assert.equal((await pal.get('/games')).status, 200);
});

test('signing out ends the session', async () => {
  const who = await site.signIn('kid');
  await who.get('/logout');
  assert.equal((await who.get('/chat')).headers.location, '/login');
});

test('movie and game addresses cannot reach other files', async () => {
  for (const u of ['/yt/movies/file?f=../data/accounts.json', '/yt/movies/file?f=..%5Cdata%5Caccounts.json', '/yt/movies/sub?f=../data/config.json&n=0', '/yt/movies/file?f=../accounts.json',
    '/games/raw/folder/..%2F..%2Fdata%2Faccounts.json', '/games/raw/folder/%2e%2e%5c%2e%2e%5cdata%5cconfig.json', '/games/raw/..%2Fdata%2Fconfig.json', '/games/raw/folder/..%2F..%2Faccounts.json']) {
    const r = await kid.get(u);
    assert.ok(r.status >= 400 || r.status === 302, u + ' gave ' + r.status);
    assert.ok(!/passwordHash|sessionSecret/.test(r.text), u);
  }
});

test('with two addresses, games are only served from the second one', async () => {
  const main = 'app.test', content = 'p.app.test';
  const split = await startSite({ publicUrl: 'http://' + main, contentUrl: 'http://' + content });
  try {
    fs.mkdirSync(split.file('games'));
    fs.writeFileSync(split.file('games', 'demo.html'), '<title>demo</title>');
    const admin = await split.signIn('boss', undefined, { host: main });
    const first = await admin.get('/games/raw/demo');
    assert.equal(first.status, 302);
    const ticket = new URL(first.headers.location);
    assert.equal(ticket.host, content);
    const entered = await split.request(ticket.pathname + ticket.search, { host: content });
    const cookie = entered.headers['set-cookie'][0].split(';')[0];
    assert.match((await split.request('/games/raw/demo', { host: content, headers: { cookie } })).text, /demo/);
    // that cookie is good for proxied pages and games only
    const sneaky = await split.request('/admin', { host: main, headers: { cookie: cookie.replace('csess=', 'sess=') } });
    assert.equal(sneaky.headers.location, '/login');
    assert.equal((await split.request('/admin', { host: content, headers: { cookie } })).status, 404);
    assert.equal((await split.request('/__enter?t=made.up.ticket&to=/games/raw/demo', { host: content })).headers['set-cookie'], undefined);
  } finally { await split.remove(); }
});
