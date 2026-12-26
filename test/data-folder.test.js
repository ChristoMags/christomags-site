// The data files live in data/. A site from an older version, with them loose next to server.js, is tidied on its first start.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite } from './helpers.js';

let site;
after(() => site?.remove());

test('data files are written into data/, not the site folder', async () => {
  site = await startSite();
  const boss = await site.signIn('boss');
  assert.equal((await boss.get('/')).status, 200);
  await site.stop(); // a clean stop saves everything
  for (const f of ['config.json', 'accounts.json', 'sessions.json', 'userdata.json']) {
    assert.ok(fs.existsSync(site.dataFile(f)), 'data/' + f);
    assert.ok(!fs.existsSync(site.file(f)), f + ' should not be loose in the site folder');
  }
});

test('an older site with loose data files is moved across on start, keeping its contents', async () => {
  const before = fs.readFileSync(site.dataFile('accounts.json'), 'utf8');
  for (const f of ['config.json', 'accounts.json', 'sessions.json']) fs.renameSync(site.dataFile(f), site.file(f)); // back to the old layout
  await site.start();
  for (const f of ['config.json', 'accounts.json', 'sessions.json']) {
    assert.ok(fs.existsSync(site.dataFile(f)), 'data/' + f);
    assert.ok(!fs.existsSync(site.file(f)), f + ' should have been moved');
  }
  assert.equal(JSON.parse(fs.readFileSync(site.dataFile('accounts.json'), 'utf8')).accounts.boss.role, JSON.parse(before).accounts.boss.role);
  assert.equal((await site.signIn('kid')).cookie.length > 0, true); // the moved accounts still work
});

test('a file that exists in both places is never overwritten', async () => {
  await site.stop();
  fs.writeFileSync(site.file('extras.json'), '{"requests":[{"id":"old"}]}');
  fs.writeFileSync(site.dataFile('extras.json'), '{"requests":[{"id":"new"}]}');
  await site.start();
  assert.ok(fs.readFileSync(site.dataFile('extras.json'), 'utf8').includes('"new"'));
  assert.ok(fs.existsSync(site.file('extras.json')), 'the old copy is left alone');
});
