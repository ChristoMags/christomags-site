// The Browse page in a real browser (Chrome or Edge; skipped if neither is installed): the page opens inside a tab, the browser's own
// history only ever holds /browse, and the hide key covers the page with another site and brings back the exact same page.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { startSite, sleep } from './helpers.js';

const BROWSER = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const skip = BROWSER ? false : 'no Chrome or Edge found (set CHROME_PATH)';
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

let site, target, tport, proc, profile, sock, sid, n = 0;
const waits = new Map();
const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++n; waits.set(id, ok); sock.send(JSON.stringify({ id, method, params, sessionId })); })
  .then((r) => { if (r.error) throw new Error(method + ': ' + r.error.message); return r.result; });
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid)).result.value;
async function until(expression, want, ms = 20000) {
  let last; for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { last = await ev(expression); if (last === want) return last; }
  throw new Error(`waiting for ${expression} to be ${JSON.stringify(want)}, last: ${JSON.stringify(last)}`);
}

before(async () => {
  if (skip) return;
  target = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(q.url === '/b' ? '<title>Page B</title><p>second</p>' : '<title>Page A</title><a id="l" href="/b">go to b</a>'); });
  await new Promise((ok) => target.listen(0, '127.0.0.1', ok)); tport = target.address().port;
  site = await startSite({ allowPrivateTargets: true, scramjet: false, publicUrl: (p) => `http://app.localhost:${p}`, contentUrl: (p) => `http://p.app.localhost:${p}` });
  const kid = await site.signIn('kid');
  await kid.post('/api/me/panic', { key: 'Alt+KeyQ', url: `http://127.0.0.1:${tport}/b` });
  const port = await freePort(); profile = fs.mkdtempSync(path.join(os.tmpdir(), 'browse-profile-'));
  proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--disable-gpu', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
  let ws = ''; for (let i = 0; i < 100 && !ws; i++) { try { ws = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(200); } }
  assert.ok(ws, 'the browser did not start');
  sock = new WebSocket(ws); await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  sid = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Page.enable', {}, sid); await send('Runtime.enable', {}, sid);
  const i = kid.cookie.indexOf('=');
  await send('Network.setCookie', { name: kid.cookie.slice(0, i), value: kid.cookie.slice(i + 1), url: `http://app.localhost:${site.port}/` }, sid);
  await send('Page.navigate', { url: `http://app.localhost:${site.port}/go?url=${encodeURIComponent(`http://127.0.0.1:${tport}/`)}` }, sid);
});
after(async () => {
  try { sock?.close(); } catch {}
  if (proc && proc.exitCode === null) { const gone = new Promise((ok) => proc.once('exit', ok)); proc.kill(); await Promise.race([gone, sleep(5000)]); }
  if (profile) try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 }); } catch {}
  target?.close(); await site?.remove();
});

const tabTitle = `(document.querySelector('.bt.on span')||{}).textContent`;
const pressAltQ = async () => {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 1, code: 'KeyQ', key: 'q', windowsVirtualKeyCode: 81 }, sid);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 1, code: 'KeyQ', key: 'q', windowsVirtualKeyCode: 81 }, sid);
};

test('a search opens in a tab, and the browser history holds only the Browse page', { skip }, async () => {
  await until(tabTitle, 'Page A');
  assert.equal(await ev('document.getElementById("bu").value'), `http://127.0.0.1:${tport}/`);
  const h = await send('Page.getNavigationHistory', {}, sid);
  for (const e of h.entries) assert.ok(!e.url.includes(String(tport)) && !e.url.includes('/p/'), 'the history shows ' + e.url);
  assert.ok(h.entries.some((e) => e.url.endsWith('/browse')));
});

test('a link inside the page stays in the tab, and a new tab keeps the first one as it was', { skip }, async () => {
  const frame = await ev('document.querySelector("#bx iframe:not([hidden])").src');
  assert.ok(frame.includes('/p/'));
  await ev('document.querySelector(".bnew").click()');
  await until('document.querySelectorAll(".bt").length', 2);
  assert.equal(await ev('document.getElementById("be").hidden'), false, 'the new tab is empty');
  await ev('document.querySelector(".bt").click()');
  await until(tabTitle, 'Page A');
  assert.equal(await ev('document.querySelector("#bx iframe:not([hidden])").src'), frame);
});

test('the hide key covers the page with another site and the same key brings the same page back', { skip }, async () => {
  const before = await ev('document.querySelector("#bx iframe:not([hidden])").src');
  await ev('document.getElementById("bu").blur(); document.body.focus()');
  await pressAltQ();
  await until('document.getElementById("bn").hidden', false);
  await until('document.title', 'Page B');
  await pressAltQ();
  await until('document.getElementById("bn").hidden', true);
  assert.equal(await ev('document.querySelector("#bx iframe:not([hidden])").src'), before, 'the same page, not reloaded');
  assert.equal(await ev(tabTitle), 'Page A');
});

test('the key also works while the page inside the tab has the focus', { skip }, async () => {
  await ev('document.querySelector("#bx iframe:not([hidden])").focus()');
  await sleep(300);
  await pressAltQ();
  await until('document.getElementById("bn").hidden', false);
  await ev('document.getElementById("bn").querySelector("iframe").focus()');
  await sleep(300);
  await pressAltQ();
  await until('document.getElementById("bn").hidden', true);
});

test('the hide key works on every other page of the site too, and keeps the page as it was', { skip }, async () => {
  await send('Page.navigate', { url: `http://app.localhost:${site.port}/` }, sid);
  await until('!!document.getElementById("hk") || !!document.querySelector("main")', true);
  await ev('window.__marker = 42; document.body.focus()');
  await pressAltQ();
  await until('(document.getElementById("__hk")||{style:{}}).style.display', 'block');
  await until('document.title', 'Page B');
  await pressAltQ();
  await until('document.getElementById("__hk").style.display', 'none');
  assert.equal(await ev('window.__marker'), 42, 'the page underneath was never reloaded');
  assert.notEqual(await ev('document.title'), 'Page B');
});
