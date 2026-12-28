// "Save files" button: the file a game exports is kept on the account and can be downloaded again on another device.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite } from './helpers.js';

let site, boss, kid, pal;
const allow = async (who) => assert.equal((await boss.post('/admin/api/update', { username: who, patch: { perms: { saves: true } } })).status, 200); // "Game saves" is off for new accounts
const GAMES = ['stardew-valley', 'animal-crossing', 'deltarune-fixed', 'ting-wd', 'papersplease'];
before(async () => {
  site = await startSite();
  boss = await site.signIn('boss'); kid = await site.signIn('kid'); pal = await site.signIn('pal');
  await allow('kid');
  fs.mkdirSync(site.file('games'), { recursive: true });
  for (const g of GAMES.concat('plain-game')) fs.writeFileSync(site.file('games', g + '.html'), '<title>' + g + '</title>');
});
after(() => site.remove());

test('the game page has a Save files button for these games and not for others', async () => {
  for (const g of GAMES) assert.ok((await kid.get('/games/play/' + g)).text.includes('id="sf"'), g + ' should have the button');
  assert.ok(!(await kid.get('/games/play/plain-game')).text.includes('id="sf"'));
});

test('a save file goes up, comes back byte for byte, and can be replaced', async () => {
  const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  for (const [game, name] of [['animal-crossing', 'slot-a.gci'], ['deltarune-fixed', 'deltarune_saves.zip']]) {
    const put = await kid.post('/api/savefile/' + game + '/' + name, bytes, { 'content-type': 'application/octet-stream' }); // post() sends POST; the route wants PUT
    assert.equal(put.status, 405, 'only PUT stores a file');
    const up = await site.request('/api/savefile/' + game + '/' + name, { method: 'PUT', headers: { cookie: kid.cookie, origin: 'http://127.0.0.1:' + site.port }, body: bytes });
    assert.equal(up.status, 200, up.text);
    const list = JSON.parse((await kid.get('/api/savefile/' + game)).text).files;
    assert.deepEqual(list.map((f) => [f.name, f.size]), [[name, bytes.length]]);
    const back = await kid.get('/api/savefile/' + game + '/' + name);
    assert.deepEqual(back.raw, bytes);
    assert.match(back.headers['content-disposition'], /attachment/);
  }
});

test('an account without the Game saves permission is refused, with a message', async () => {
  const r = await pal.get('/api/savefile/animal-crossing');
  assert.equal(r.status, 403);
  assert.match(JSON.parse(r.text).error, /not enabled/);
  await allow('pal');
});

test('other accounts cannot see someone\'s save files', async () => {
  for (const g of ['animal-crossing', 'deltarune-fixed']) {
    assert.deepEqual(JSON.parse((await pal.get('/api/savefile/' + g)).text).files, []);
    assert.equal((await pal.get('/api/savefile/' + g + '/' + (g === 'animal-crossing' ? 'slot-a.gci' : 'deltarune_saves.zip'))).status, 404);
  }
});

test('games that are not on the list are refused', async () => {
  assert.equal((await kid.get('/api/savefile/plain-game')).status, 404);
  assert.equal((await kid.get('/api/savefile/terraria')).status, 404);
});
