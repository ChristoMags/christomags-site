// Account saves for games that keep their progress in a browser database (Terraria, Bloons TD 6), tested in a real browser.
// A stand-in "terraria" game stores a file the way Emscripten's IDBFS does. Device 1 plays and saves; device 2 (a fresh browser
// profile) opens the game and must get that progress back before the game starts. Skipped if Chrome or Edge is not installed.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { startSite, sleep } from './helpers.js';

const BROWSER = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const skip = BROWSER ? false : 'no Chrome or Edge found (set CHROME_PATH)';

// a game that behaves like an IDBFS port: on start it reads its world file, or creates it the first time
const GAME = `<!doctype html><html><head><meta charset="utf-8"><title>booting</title></head><body><script>
var r = indexedDB.open('/libsdl', 21);
r.onupgradeneeded = function () { r.result.createObjectStore('FILE_DATA').createIndex('timestamp', 'timestamp', { unique: false }); };
r.onsuccess = function () {
  var db = r.result, tx = db.transaction('FILE_DATA', 'readwrite'), s = tx.objectStore('FILE_DATA'), g = s.get('/libsdl/Terraria/world1.wld');
  g.onsuccess = function () {
    if (g.result) document.title = 'loaded:' + new TextDecoder().decode(g.result.contents);
    else { s.put({ timestamp: new Date(), mode: 33206, contents: new TextEncoder().encode('my-castle-v1') }, '/libsdl/Terraria/world1.wld'); document.title = 'fresh'; }
  };
  tx.oncomplete = function () { db.close(); };
};
</script></body></html>`;

let site, boss;
const browsers = [];
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// a browser we can steer through the DevTools protocol (a new, empty profile each time = a different device)
async function openBrowser() {
  const port = await freePort(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbsync-profile-'));
  const proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--disable-gpu', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
  let wsUrl = '';
  for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(200); } }
  assert.ok(wsUrl, 'the browser did not start');
  const sock = new WebSocket(wsUrl); await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  let n = 0; const waits = new Map();
  const logs = []; // console messages and errors from every page, for the failure messages
  const contexts = []; // every JavaScript context the pages create: the game frame is one of them
  sock.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); }
    else if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.type + ': ' + d.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
    else if (d.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
    else if (d.method === 'Runtime.executionContextCreated') contexts.push({ sessionId: d.sessionId, ...d.params.context });
    else if (d.method === 'Runtime.executionContextDestroyed') { const i = contexts.findIndex((c) => c.sessionId === d.sessionId && c.id === d.params.executionContextId); if (i >= 0) contexts.splice(i, 1); }
    else if (d.method === 'Runtime.executionContextsCleared') { for (let i = contexts.length - 1; i >= 0; i--) if (contexts[i].sessionId === d.sessionId) contexts.splice(i, 1); }
  };
  const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++n; waits.set(id, ok); sock.send(JSON.stringify({ id, method, params, sessionId })); })
    .then((r) => { if (r.error) throw new Error(method + ': ' + r.error.message); return r.result; });
  const b = {
    send, logs,
    async page(url, cookie) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Network.enable', {}, sessionId);
      await send('Runtime.enable', {}, sessionId);
      const i = cookie.indexOf('=');
      await send('Network.setCookie', { name: cookie.slice(0, i), value: cookie.slice(i + 1), url: new URL(url).origin + '/' }, sessionId);
      await send('Page.navigate', { url }, sessionId);
      return {
        sessionId,
        eval: async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value,
        // run something inside the game frame (the newest context whose address starts with the game address)
        frameEval: async (expression) => {
          const c = contexts.filter((x) => x.sessionId === sessionId && x.origin.includes('://p.app.localhost')).pop();
          if (!c) return undefined;
          try { return (await send('Runtime.evaluate', { expression, contextId: c.id, returnByValue: true }, sessionId)).result.value; } catch { return undefined; }
        },
      };
    },
    // wait for the game in the page to set its title to something that matches
    async gameTitle(page, wanted, ms = 40000) {
      let last;
      for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { last = await page.frameEval('document.title'); if (typeof last === 'string' && wanted.test(last)) return last; }
      return 'timed out; last title: ' + last + '; the frame says: ' + (await page.frameEval('location.href + " | " + document.documentElement.outerHTML.slice(0, 400)'));
    },
    async close() { // stop the browser we started, wait for it to let go of its profile folder, then delete that
      try { sock.close(); } catch {}
      if (proc.exitCode === null) { const gone = new Promise((ok) => proc.once('exit', ok)); proc.kill(); await Promise.race([gone, sleep(5000)]); }
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 }); } catch {} // a leftover temp folder is harmless
    },
  };
  browsers.push(b); return b;
}

before(async () => {
  if (skip) return;
  site = await startSite({ publicUrl: (p) => `http://app.localhost:${p}`, contentUrl: (p) => `http://p.app.localhost:${p}` });
  boss = await site.signIn('boss');
  fs.mkdirSync(site.file('games'), { recursive: true });
  fs.writeFileSync(site.file('games', 'terraria.html'), GAME);
  assert.equal((await boss.post('/admin/api/update', { username: 'kid', patch: { perms: { saves: true } } })).status, 200); // "Game saves" is off for new accounts
});
after(async () => { await Promise.all(browsers.map((b) => b.close())); await site?.remove(); });

test('progress made on one device is waiting on another before the game starts', { skip }, async () => {
  const kid = await site.signIn('kid'), url = `http://app.localhost:${site.port}/games/play/terraria`;

  const one = await openBrowser(), p1 = await one.page(url, kid.cookie);
  assert.equal(await one.gameTitle(p1, /^(fresh|loaded:.*)$/), 'fresh', 'first time: a new world is made');
  assert.equal(await p1.eval('window.__idbPush()'), 'saved', 'browser console: ' + one.logs.join(' // '));
  assert.equal(await p1.eval('window.__idbPush()'), 'nochange', 'nothing new to upload the second time');
  assert.ok(fs.statSync(site.file('saves', 'kid', 'terraria', 'Data.bin')).size > 100, 'the save is on the account');

  const two = await openBrowser(), p2 = await two.page(url, kid.cookie);
  assert.equal(await two.gameTitle(p2, /^(fresh|loaded:.*)$/), 'loaded:my-castle-v1', 'on a new device the saved world comes back before the game reads it');
});

test('an account without the Game saves permission still plays, and nothing is stored', { skip }, async () => {
  const pal = await site.signIn('pal'), url = `http://app.localhost:${site.port}/games/play/terraria`;
  const b = await openBrowser(), p = await b.page(url, pal.cookie);
  assert.equal(await b.gameTitle(p, /^(fresh|loaded:.*)$/), 'fresh', 'the game starts normally');
  assert.equal(await p.eval('window.__idbPush()'), 'off');
  assert.ok(!fs.existsSync(site.file('saves', 'pal')), 'nothing was stored for this account');
});
