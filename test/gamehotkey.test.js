// The hide key (Alt+Q by default) has to work while a game has the keyboard: the wrapper page listens, and each game page passes the key up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite } from './helpers.js';

let site, kid;
const BIG_TAIL = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]); // binary bytes after the first 64 KB must come through unchanged
before(async () => {
  site = await startSite();
  kid = await site.signIn('kid');
  fs.mkdirSync(site.file('games', 'folder'), { recursive: true });
  fs.writeFileSync(site.file('games', 'plain.html'), '<!doctype html><html><head><title>plain</title></head><body>hi</body></html>');
  fs.writeFileSync(site.file('games', 'folder', 'index.html'), '<html><head><title>f</title></head></html>');
  fs.writeFileSync(site.file('games', 'folder', 'data.bin'), BIG_TAIL);
  fs.mkdirSync(site.file('games', 'Papers Please'), { recursive: true }); fs.writeFileSync(site.file('games', 'Papers Please', 'index.html'), '<!doctype html><html><head><title>pp</title></head><body>pp</body></html>');
  fs.writeFileSync(site.file('games', 'eaglercraft-x.html'), '<!doctype html><html><head><title>e</title></head><body>e</body></html>');
  fs.writeFileSync(site.file('games', 'big.html'), Buffer.concat([Buffer.from('<!doctype html><head><title>big</title></head><body>'), Buffer.alloc(200000, 0x61), BIG_TAIL]));
});
after(() => site.remove());

test('the game wrapper page carries the hide-key script', async () => {
  const r = await kid.get('/games/play/plain');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('id="__hk"') || r.text.includes("'__hk'"), 'wrapper has the hide-key script');
  assert.ok(r.text.includes('id="g"'), 'and the game frame it listens to');
});

test('single-file and folder games get the relay script right after <head>', async () => {
  for (const url of ['/games/raw/plain', '/games/raw/folder/']) {
    const r = await kid.get(url);
    assert.equal(r.status, 200, url);
    assert.match(r.text, /<head[^>]*><script>\(function\(\)\{if\(window\.parent===window/, url + ' has the script first inside <head>');
    assert.equal(Number(r.headers['content-length']), r.raw.length, url + ' content-length matches');
  }
});

test('a big game file comes through byte for byte after the script', async () => {
  const r = await kid.get('/games/raw/big');
  assert.equal(Number(r.headers['content-length']), r.raw.length);
  assert.deepEqual(r.raw.subarray(r.raw.length - BIG_TAIL.length), BIG_TAIL);
  assert.ok(r.raw.includes(Buffer.alloc(200000, 0x61)), 'the 200000 bytes in the middle are all there');
});

test('other files in a game folder are left alone, and an unchanged page answers 304', async () => {
  assert.deepEqual((await kid.get('/games/raw/folder/data.bin')).raw, BIG_TAIL);
  const first = await kid.get('/games/raw/plain');
  const again = await kid.get('/games/raw/plain', { 'if-modified-since': first.headers['last-modified'] });
  assert.equal(again.status, 304);
});

test('Eaglercraft pages get the mouse-jump filter, other games do not', async () => {
  const e = await kid.get('/games/raw/eaglercraft-x'), p = await kid.get('/games/raw/plain');
  assert.equal(e.status, 200);
  assert.ok(e.text.includes('movementX'), 'Eaglercraft has the filter');
  assert.ok(!p.text.includes('movementX'), 'other games do not');
  assert.ok(e.text.includes('DUSKWLD2') && !p.text.includes('DUSKWLD2'), 'only Eaglercraft gets the world export/import tab');
});

test('Games that keep save files get the export/import bridge (even with spaces in the name), others do not', async () => {
  const kid = await site.signIn('kid');
  const a = await kid.get('/games/raw/Papers%20Please/'), b = await kid.get('/games/raw/plain'), c = await kid.get('/games/raw/eaglercraft-x');
  assert.ok(a.text.includes('__duskBridge'), 'a spaced folder name still gets it');
  assert.ok(!b.text.includes('__duskBridge'), 'a game without save files does not');
  assert.ok(!c.text.includes('__duskBridge'), 'eaglercraft-x is not in the save-file list');
  const w = await kid.get('/games/play/Papers%20Please');
  assert.ok(w.text.includes('id="sf"'), 'its page has the Save files button');
});

