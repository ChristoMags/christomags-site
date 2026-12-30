// Scramjet end to end in a real Chrome or Edge: the /sj/ page starts its service worker and engine, and a website on this
// computer is loaded through the relay (script runs, fetch works, cookie is kept). Skipped when no browser is installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net'; import http from 'node:http';
import { spawn } from 'node:child_process';
import { startSite, sleep } from './helpers.js';
const BROWSER = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));

test('the Scramjet page loads a website through the relay', { skip: !BROWSER && 'no Chrome or Edge installed', timeout: 120000 }, async () => {
  const site = await startSite({ allowPrivateTargets: true, publicUrl: (p) => `http://app.localhost:${p}`, contentUrl: (p) => `http://p.app.localhost:${p}` });
  let proc, dir, sock, target;
  try {
    // a little website to browse to: its script changes the title and fetches another file from its own address
    target = http.createServer((req, res) => {
      if (req.url.startsWith('/data.json')) { res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'seen=1; Path=/' }); return res.end('{"hello":"from json"}'); }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><html><head><title>Plain title</title></head><body><div class=\"adsbygoogle-box\" id=adb>AD</div><h1 id=h>static text</h1><script>document.title="Script ran";fetch("/data.json").then(r=>r.json()).then(j=>{document.getElementById("h").textContent="fetched: "+j.hello+" | cookie: "+document.cookie})</script></body></html>');
    }).listen(0, '127.0.0.1'); await new Promise((r) => target.once('listening', r));
    const tport = target.address().port;
    const kid = await site.signIn('kid');
    const port = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-profile-'));
    proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1100,800', 'about:blank'], { stdio: 'ignore' });
    let wsUrl = ''; for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(200); } }
    sock = new WebSocket(wsUrl); await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
    let n = 0; const waits = new Map(), logs = [], contexts = [];
    sock.onmessage = (m) => { const d = JSON.parse(m.data);
      if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); }
      else if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.type + ': ' + d.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 260));
      else if (d.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 400));
      else if (d.method === 'Runtime.executionContextCreated') contexts.push({ sessionId: d.sessionId, ...d.params.context });
      else if (d.method === 'Runtime.executionContextsCleared') { for (let i = contexts.length - 1; i >= 0; i--) if (contexts[i].sessionId === d.sessionId) contexts.splice(i, 1); } };
    const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++n; waits.set(id, ok); sock.send(JSON.stringify({ id, method, params, sessionId })); }).then((r) => { if (r.error) throw new Error(method + ': ' + r.error.message); return r.result; });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    for (const m of ['Runtime.enable', 'Page.enable']) await send(m, {}, sessionId);
    const i = kid.cookie.indexOf('=');
    await send('Network.setCookie', { name: kid.cookie.slice(0, i), value: kid.cookie.slice(i + 1), url: `http://app.localhost:${site.port}/` }, sessionId);
    await send('Page.navigate', { url: `http://app.localhost:${site.port}/go?url=${encodeURIComponent('http://127.0.0.1:' + tport + '/')}` }, sessionId);
    // run something inside one of the pages: the Browse page itself (main address) or a tab's Scramjet frame page (content address)
    const inPage = async (where, expression) => {
      const cs = contexts.filter((x) => x.sessionId === sessionId && x.auxData?.isDefault);
      for (const c of cs) {
        try {
          const w = await send('Runtime.evaluate', { expression: 'location.origin+location.pathname', contextId: c.id, returnByValue: true }, sessionId);
          const v = w.result.value || '';
          if (where === 'browse' ? v !== `http://app.localhost:${site.port}/browse` : v !== `http://p.app.localhost:${site.port}/sj/frame`) continue;
          const r = await send('Runtime.evaluate', { expression, contextId: c.id, returnByValue: true }, sessionId);
          return r.exceptionDetails ? 'EXC ' + JSON.stringify(r.exceptionDetails.exception?.description).slice(0, 300) : r.result.value;
        } catch {}
      }
      return 'no page ' + where;
    };
    const probe = '(function(){var f=document.getElementById("fr");try{return JSON.stringify({sw:!!navigator.serviceWorker.controller,title:f.contentDocument.title,body:f.contentDocument.body.innerText})}catch(e){return "ERR "+e.message}})()';
    let last = '';
    for (let t = 0; t < 30; t++) { await sleep(2000); last = await inPage('frame', probe); if (/fetched:/.test(last)) break; }
    const bar = await inPage('browse', 'JSON.stringify({loc:location.href,bar:document.getElementById("bu").value,tab:document.querySelector(".bt.on span")&&document.querySelector(".bt.on span").textContent})');
    assert.ok(!/127\.0\.0\.1/.test(JSON.parse(bar).loc), 'the address bar holds no visited address: ' + bar);
    assert.ok(/fetched: from json/.test(last), 'the page ran its script and fetched through the relay: ' + last);
    assert.ok(/cookie: seen=1/.test(last), 'the cookie the site set was kept: ' + last);
    assert.ok(/Script ran/.test(last));
    // the Browse page's own address bar and tab show where the tab is (told by the frame page)
    let bar2 = ''; for (let t = 0; t < 10 && !/Script ran/.test(bar2); t++) { bar2 = await inPage('browse', 'document.querySelector(".bt.on span").textContent'); if (!/Script ran/.test(bar2)) await sleep(700); }
    assert.match(bar2, /Script ran/, 'the tab title follows the page');
    let hidden = ''; for (let t = 0; t < 15 && hidden !== 'none'; t++) { hidden = await inPage('frame', '(function(){var e=document.getElementById("fr").contentDocument.getElementById("adb");return e?getComputedStyle(e).display:"missing"})()'); if (hidden !== 'none') await sleep(1000); }
    assert.equal(hidden, 'none', 'the ad box is hidden by the EasyList style sheet');
    // the hide key: pressed on the Browse page it covers it, pressed inside the page of the tab it uncovers it again
    const key = 'document.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyQ",altKey:true,bubbles:true,cancelable:true}))';
    await inPage('browse', key); await sleep(300);
    assert.equal(await inPage('browse', 'document.getElementById("bn").hidden'), false, 'covered after the hide key');
    assert.match(await inPage('browse', 'document.querySelector("#bn iframe").src'), /\/sj\/frame$/, 'the hide-key site loads through Scramjet too');
    await inPage('browse', key); await sleep(300);
    assert.equal(await inPage('browse', 'document.getElementById("bn").hidden'), true, 'and back after pressing it again');
    await inPage('frame', 'document.getElementById("fr").contentDocument.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyQ",altKey:true,bubbles:true,cancelable:true}))'); await sleep(500);
    assert.equal(await inPage('browse', 'document.getElementById("bn").hidden'), false, 'the key also works while the page inside the tab has the focus');
  } finally {
    try { sock && sock.close(); } catch {} try { proc && proc.kill(); } catch {} try { target && target.close(); } catch {}
    await sleep(1500); try { dir && fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    await site.remove();
  }
});
