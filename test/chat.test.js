// Chat: sending, permissions on messages, and what survives a restart.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, sleep } from './helpers.js';

let site, kid, pal;
before(async () => { site = await startSite(); kid = await site.signIn('kid'); pal = await site.signIn('pal'); });
after(() => site.remove());

const history = async (who, room = 'general') => JSON.parse((await who.get('/chat/history?room=' + room)).text).msgs;
const restart = async () => { await site.stop(); await site.start(); };

test('a message and a DM are saved and still there after a restart', async () => {
  assert.equal((await kid.post('/chat/send', { text: 'hello all' })).status, 200);
  await sleep(800); // one message per 0.7 s
  assert.equal((await kid.post('/chat/dm', { to: 'pal', text: 'just for you' })).status, 200);
  await sleep(2600); // chat is written 2 s after a change
  await restart();
  assert.ok((await history(pal)).some((m) => m.text === 'hello all'));
  assert.ok((await history(pal, 'dm:kid')).some((m) => m.text === 'just for you'));
});

test('a DM is only visible to the two people in it', async () => {
  const boss = await site.signIn('boss');
  assert.ok(!(await history(boss, 'dm:kid')).some((m) => m.text === 'just for you'));
});

test('you cannot edit or delete someone else\'s message', async () => {
  const msg = (await history(pal)).find((m) => m.text === 'hello all');
  assert.equal((await pal.post('/chat/edit', { id: msg.id, text: 'changed' })).status, 404);
  assert.equal((await pal.post('/chat/delete', { id: msg.id })).status, 404);
  assert.ok((await history(kid)).some((m) => m.text === 'hello all'));
});

test('a message sent just before a restart is kept', async () => {
  await sleep(800);
  assert.equal((await kid.post('/chat/send', { text: 'last words' })).status, 200);
  await restart();
  assert.ok((await history(pal)).some((m) => m.text === 'last words'));
});
