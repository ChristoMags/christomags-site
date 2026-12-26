// Backups made from Admin > Health.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite, sleep } from './helpers.js';

const picture = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(32)]);
let site, boss, made;
const has = (f) => fs.existsSync(site.file('backups', made, f));
const backUp = async () => { const r = await boss.post('/admin/api/backup', {}); assert.equal(r.status, 200, r.text); return JSON.parse(r.text).name; };

before(async () => {
  site = await startSite();
  boss = await site.signIn('boss');
  const kid = await site.signIn('kid');
  // one of everything a person can create
  const up = JSON.parse((await kid.post('/chat/upload', picture, { 'content-type': 'image/png' })).text);
  await kid.post('/chat/send', { text: 'with a picture', img: up.img });
  const msg = JSON.parse((await kid.get('/chat/history?room=general')).text).msgs[0];
  assert.equal((await boss.post('/chat/pin', { id: msg.id, on: true })).status, 200);
  await kid.post('/api/me/avatar', picture, { 'content-type': 'image/png' });
  assert.equal((await boss.post('/admin/api/update', { username: 'kid', patch: { perms: { notes: true } } })).status, 200); // off for new accounts
  const note = await kid.post('/api/me/notesave', { title: 'note', text: 'remember this' });
  assert.equal(note.status, 200, note.text);
  fs.mkdirSync(site.file('saves', 'kid', 'stardew-valley', 'files'), { recursive: true });
  fs.writeFileSync(site.file('saves', 'kid', 'stardew-valley', 'files', 'farm.zip'), 'save data');
  await sleep(3500); // let every data file reach the disk
  made = await backUp();
});
after(() => site.remove());

test('the data files, game saves and avatars are in the backup', () => {
  for (const f of ['accounts.json', 'userdata.json', 'chat.json', 'activity.json', 'config.json', 'saves/kid/stardew-valley/files/farm.zip']) assert.ok(has(f), f);
  assert.equal(fs.readdirSync(site.file('backups', made, 'avatars')).length, 1);
  assert.equal(fs.readFileSync(site.file('backups', made, 'userdata.json'), 'utf8').includes('remember this'), true);
});

test('pinned messages are in the backup', () => {
  assert.ok(fs.existsSync(site.dataFile('pins.json')), 'the site should have written pins.json');
  assert.ok(has('pins.json'));
});

test('chat pictures are in the backup', () => {
  assert.equal(fs.readdirSync(site.file('uploads')).length, 1);
  assert.ok(has('uploads'));
});

test('only the newest 5 manual backups are kept', async () => {
  for (let i = 1; i <= 6; i++) {
    const d = site.file('backups', 'manual-old-' + i); fs.mkdirSync(d);
    const t = new Date(Date.now() - (10 - i) * 86400e3); fs.utimesSync(d, t, t);
  }
  await sleep(1100); // backup names are to the second
  const newest = await backUp();
  const left = fs.readdirSync(site.file('backups')).filter((n) => n.startsWith('manual-'));
  assert.equal(left.length, 5);
  assert.ok(left.includes(newest) && !left.includes('manual-old-1'));
});

test('a normal account cannot make backups', async () => {
  const kid = await site.signIn('kid');
  assert.equal((await kid.post('/admin/api/backup', {})).status, 404);
});

test('a backup taken right after a message already has it', async () => {
  const kid = await site.signIn('kid');
  await sleep(1100); // chat rate limit, and a new backup name
  assert.equal((await kid.post('/chat/send', { text: 'just now' })).status, 200);
  made = await backUp();
  assert.ok(fs.readFileSync(site.file('backups', made, 'chat.json'), 'utf8').includes('just now'));
});
