// Invite codes: random ones, and ones the owner chooses (such as a person's name).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSite } from './helpers.js';

let site, boss;
const origin = () => 'http://127.0.0.1:' + site.port;
const make = (o) => boss.post('/admin/api/invitecode', o);
const signUp = (username, invite, password = 'a-good-password') =>
  site.request('/login', { method: 'POST', headers: { origin: origin() }, body: new URLSearchParams({ mode: 'up', username, password, invite }).toString() });

before(async () => { site = await startSite(); boss = await site.signIn('boss'); });
after(() => site.remove());

test('the owner can choose the code, and people can type it in any case', async () => {
  const r = await make({ code: 'Sarah', label: 'Sarah M', uses: 1 });
  assert.equal(r.status, 200, r.text);
  assert.equal(JSON.parse(r.text).invite.code, 'SARAH');
  const s = await signUp('sarahm', 'sarah');
  assert.ok(s.headers['set-cookie'], 'sign-up with the chosen code should sign the new account in (status ' + s.status + ')');
  assert.equal((await site.signIn('sarahm', 'a-good-password')).cookie.length > 0, true);
});

test('a code stops working once it is used up', async () => {
  const s = await signUp('sarahcopy', 'SARAH');
  assert.equal(s.status, 401);
  assert.ok(!s.headers['set-cookie']);
});

test('chosen codes must be 4 to 20 letters or numbers, and unique', async () => {
  assert.equal((await make({ code: 'ab' })).status, 400);
  assert.equal((await make({ code: 'x'.repeat(21) })).status, 400);
  assert.equal((await make({ code: '!!!!' })).status, 400); // nothing left once symbols are removed
  assert.equal((await make({ code: 'MAYA2', uses: 2 })).status, 200);
  assert.equal((await make({ code: 'maya-2' })).status, 400, 'same code with different spelling');
});

test('random codes still work and still read XXXX-XXXX', async () => {
  const inv = JSON.parse((await make({ label: 'random', uses: 1 })).text).invite;
  assert.match(inv.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.ok((await signUp('randomkid', inv.code)).headers['set-cookie']);
});

test('the invite link carries a long chosen code through to the form', async () => {
  const r = await site.request('/join?c=SARAH-MARTINEZ-12', { headers: { origin: origin() } });
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('SARAH-MARTINEZ-12'));
});
