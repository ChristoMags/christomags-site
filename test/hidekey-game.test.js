// The hide key (Alt+Q by default) while a game has the keyboard, tested in a real browser (skipped if Chrome or Edge is not installed).
// A stand-in game records the last key it saw in its title. Clicking into the game gives the game frame the keyboard, as in real play.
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
const GAME = '<!doctype html><html><head><meta charset="utf-8"><title>ready</title></head><body style="margin:0"><canvas id="c" width="800" height="600" tabindex="-1"></canvas>' +
  '<script>addEventListener("keydown",function(e){document.title="key:"+e.key});</script></body></html>';

let site, proc, dir, sock, cover;
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
before(async () => {
  if (skip) return;
  cover = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><html><head><title>cover</title></head><body>cover site</body></html>'); });
  await new Promise((ok) => cover.listen(0, '127.0.0.1', ok)); // the page the hide key shows: a website on this computer, so the test needs no internet
  site = await startSite({ allowPrivateTargets: true, publicUrl: (p) => `http://app.localhost:${p}`, contentUrl: (p) => `http://p.app.localhost:${p}` });
  fs.mkdirSync(site.file('games'), { recursive: true });
  fs.writeFileSync(site.file('games', 'standin.html'), GAME);
});
after(async () => {
  try { sock?.close(); } catch {}
  if (proc && proc.exitCode === null) { const gone = new Promise((ok) => proc.once('exit', ok)); proc.kill(); await Promise.race([gone, sleep(5000)]); }
  if (dir) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 }); } catch {}
  await site?.remove(); cover?.close();
});

test('the hide key works while the game has the keyboard, and other keys still reach the game', { skip }, async () => {
  const kid = await site.signIn('kid');
  const set = await kid.post('/api/me/panic', { key: 'Alt+KeyQ', url: `http://127.0.0.1:${cover.address().port}/`, direct: false });
  assert.equal(set.status, 200, set.text);
  const url = `http://app.localhost:${site.port}/games/play/standin`;
  const port = await freePort(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hidekey-profile-'));
  proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--disable-gpu', '--disable-extensions', '--window-size=1000,800', 'about:blank'], { stdio: 'ignore' });
  let wsUrl = '';
  for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(200); } }
  assert.ok(wsUrl, 'the browser did not start');
  sock = new WebSocket(wsUrl); await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  let n = 0; const waits = new Map(), contexts = [];
  sock.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); }
    else if (d.method === 'Runtime.executionContextCreated') contexts.push({ sessionId: d.sessionId, ...d.params.context });
    else if (d.method === 'Runtime.executionContextsCleared') { for (let i = contexts.length - 1; i >= 0; i--) if (contexts[i].sessionId === d.sessionId) contexts.splice(i, 1); }
  };
  const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++n; waits.set(id, ok); sock.send(JSON.stringify({ id, method, params, sessionId })); })
    .then((r) => { if (r.error) throw new Error(method + ': ' + r.error.message); return r.result; });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Network.enable', {}, sessionId); await send('Runtime.enable', {}, sessionId); await send('Page.enable', {}, sessionId);
  const i = kid.cookie.indexOf('=');
  await send('Network.setCookie', { name: kid.cookie.slice(0, i), value: kid.cookie.slice(i + 1), url: new URL(url).origin + '/' }, sessionId);
  await send('Page.navigate', { url }, sessionId);
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
  const game = async (expression) => { const c = contexts.filter((x) => x.sessionId === sessionId && x.origin.includes('://p.app.localhost')).pop(); return c ? (await send('Runtime.evaluate', { expression, contextId: c.id, returnByValue: true }, sessionId)).result.value : undefined; };
  for (let k = 0; k < 100 && (await game('document.title')) !== 'ready'; k++) await sleep(200);
  assert.equal(await game('document.title'), 'ready', 'the game loaded in its frame');
  await sleep(500); // the wrapper hands the game the key once the game says it is ready

  const rect = await ev('(function(){var r=document.getElementById("g").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect[0], y: rect[1], button: 'left', clickCount: 1 }, sessionId);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect[0], y: rect[1], button: 'left', clickCount: 1 }, sessionId);
  assert.equal(await ev('document.activeElement && document.activeElement.id'), 'g', 'the click put the keyboard in the game frame');
  const press = async (key, code, vk, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers }, sessionId);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers }, sessionId);
  };
  const covered = () => ev('(function(){var o=document.getElementById("__hk");return !!o&&o.style.display==="block"})()');

  await press('x', 'KeyX', 88);
  assert.equal(await game('document.title'), 'key:x', 'an ordinary key reaches the game');
  assert.equal(await covered(), false);
  await press('q', 'KeyQ', 81, 1); // Alt+Q
  for (let k = 0; k < 20 && !(await covered()); k++) await sleep(100);
  assert.equal(await covered(), true, 'Alt+Q in the game covers the page');
  assert.notEqual(await game('document.title'), 'key:q', 'the game does not also get the hide key');
  await press('q', 'KeyQ', 81, 1);
  for (let k = 0; k < 20 && (await covered()); k++) await sleep(100);
  assert.equal(await covered(), false, 'Alt+Q again brings the game back');
});
