// Preview pictures on the YouTube seek bar: the frame data, the watch page, and hovering in a real browser (that part is skipped without Chrome or Edge).
// No internet needed: a stand-in for yt-dlp answers inside the test site, the "video" is a silent sound file, and the browser is handed drawn sheets.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { startSite, sleep } from './helpers.js';
import { storyboardOf } from '../lib/storyboard.js';

const BROWSER = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const skip = BROWSER ? false : 'no Chrome or Edge found (set CHROME_PATH)';

const board = (n, width, height, side, sheets, extra = {}) => ({ format_id: 'sb' + n, width, height, rows: side, columns: side, fps: 0.2,
  fragments: Array.from({ length: sheets }, (_, i) => ({ url: `https://i.ytimg.com/sb/x/L${n}/M${i}.jpg?sigh=a$b&n=${i}`, duration: 5 * side * side })), ...extra });
// 200 seconds, a frame every 5 seconds = 40 frames: one full 5x5 sheet and one with 3 rows
const INFO = { duration: 200, title: 'With "previews" <b>', formats: [{ format_id: '18', width: 640, height: 360 }, board(2, 80, 45, 10, 1), board(1, 160, 90, 5, 2), board(0, 320, 180, 3, 5)] };

test('the frame data describes one storyboard: grid, step, frame count and sheet addresses', () => {
  const s = storyboardOf(INFO, (u) => '/t?' + u);
  assert.ok([80, 160, 320].includes(s.w)); // which size is a free choice (pickBoard)
  assert.equal(s.every, 5); assert.equal(s.count, 40); // not the 50 that would fit
  assert.ok(s.sheets.length && s.sheets.every((u) => u.startsWith('/t?https://i.ytimg.com/')));
  assert.ok(s.count <= s.cols * s.rows * s.sheets.length);
});
test('videos without a usable storyboard give nothing, and odd data does not throw', () => {
  for (const x of [undefined, null, {}, { formats: null }, { formats: [null, { format_id: '18' }] },
    { formats: [board(0, 160, 90, 5, 0)] }, { formats: [board(0, 160, 90, 5, 1, { fps: null })] }, { formats: [board(0, 160, 90, 5, 1, { rows: 0 })] },
    { formats: [board(0, 160, 90, 5, 1, { fragments: [{ url: 'https://evil.example/ytimg.com/a.jpg' }] })] }]) assert.equal(storyboardOf(x), null);
});
test('a missing length and a single small size still work', () => {
  const s = storyboardOf({ formats: [board(0, 48, 27, 10, 1)] });
  assert.equal(s.w, 48); assert.equal(s.count, 100);
});

let site, media, kid, proc, dir, sock;
const VID = 'aaaaaaaaaaa', PLAIN = 'bbbbbbbbbbb';
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
function wav(seconds, rate = 8000) {
  const b = Buffer.alloc(44 + seconds * rate, 128);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  return b;
}
before(async () => {
  const sound = wav(200);
  media = http.createServer((q, r) => {
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? Number(m[1]) : 0, z = m && m[2] ? Number(m[2]) : sound.length - 1;
    r.writeHead(m ? 206 : 200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': z - a + 1, ...(m ? { 'content-range': `bytes ${a}-${z}/${sound.length}` } : {}) });
    r.end(sound.subarray(a, z + 1));
  });
  await new Promise((ok) => media.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${media.address().port}/v.wav`;
  // loaded into the test site before server.js: answers for yt-dlp, leaves every other program alone
  const standIn = `import cp from 'node:child_process';import { syncBuiltinESMExports } from 'node:module';
const real = cp.execFile, info = ${JSON.stringify({ ...INFO, url })};
cp.execFile = function (file, args, opts, cb) { if (file !== 'fake-yt-dlp') return real.apply(this, arguments);
  const plain = args.at(-1).endsWith('${PLAIN}'); setImmediate(cb, null, JSON.stringify(plain ? { ...info, formats: [] } : info), ''); };
syncBuiltinESMExports();`;
  const old = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = '--import=data:text/javascript,' + encodeURIComponent(standIn).replace(/'/g, '%27');
  try { site = await startSite({ allowPrivateTargets: true, ytdlpPath: 'fake-yt-dlp' }); }
  finally { if (old === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = old; }
  kid = await site.signIn('kid');
});
after(async () => {
  try { sock?.close(); } catch {}
  if (proc && proc.exitCode === null) { const gone = new Promise((ok) => proc.once('exit', ok)); proc.kill(); await Promise.race([gone, sleep(5000)]); }
  if (dir) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 }); } catch {}
  await site?.remove(); media?.closeAllConnections(); media?.close();
});

const attr = (html) => /data-storyboard="([^"]*)"/.exec(html)[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
test('the watch page carries the frame data, with pictures loaded through this site', async () => {
  const r = await kid.get('/yt/watch?v=' + VID);
  assert.equal(r.status, 200, r.text.slice(0, 300));
  const s = JSON.parse(attr(r.text));
  assert.equal(s.count, 40);
  for (const u of s.sheets) assert.match(new URL(u, 'http://x').searchParams.get('u'), /^https:\/\/i\.ytimg\.com\/sb\/x\/L\d\/M\d\.jpg\?sigh=a\$b&n=\d$/); // the signature arrives whole
});
test('a video without a storyboard still opens', async () => {
  const r = await kid.get('/yt/watch?v=' + PLAIN);
  assert.equal(r.status, 200); assert.equal(attr(r.text), '');
});

test('hovering the seek bar shows the right frame and time, and a click lands on that time', { skip }, async () => {
  const port = await freePort(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-profile-'));
  proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--disable-gpu', '--disable-extensions', '--mute-audio', '--window-size=1000,900', 'about:blank'], { stdio: 'ignore' });
  let wsUrl = '';
  for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(200); } }
  assert.ok(wsUrl, 'the browser did not start');
  sock = new WebSocket(wsUrl); await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; });
  let n = 0, broken = false; const waits = new Map(), asked = [], errors = [];
  const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++n; waits.set(id, ok); sock.send(JSON.stringify({ id, method, params, sessionId })); })
    .then((r) => { if (r.error) throw new Error(method + ': ' + r.error.message); return r.result; });
  // a drawn sheet: every frame has its own number on it; the last sheet is cut short like YouTube's
  const sheet = (u) => {
    const [, l, m] = /\/L(\d)\/M(\d+)\.jpg/.exec(u), f = INFO.formats.find((x) => x.format_id === 'sb' + l), per = f.rows * f.columns, first = m * per, left = Math.min(per, 40 - first);
    const cells = Array.from({ length: left }, (_, i) => `<g transform="translate(${(i % f.columns) * f.width} ${Math.floor(i / f.columns) * f.height})"><rect width="${f.width}" height="${f.height}" fill="hsl(${(first + i) * 9} 60% 40%)"/><text x="50%" y="50%" font-size="${f.height / 2}" fill="#fff" transform="translate(${f.width / 3} ${f.height / 1.5})"><tspan x="0" y="0">${first + i}</tspan></text></g>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${f.columns * f.width}" height="${Math.ceil(left / f.columns) * f.height}">${cells}</svg>`;
  };
  sock.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); }
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === 'Fetch.requestPaused') {
      const u = new URL(d.params.request.url).searchParams.get('u') || ''; asked.push(u);
      send('Fetch.fulfillRequest', broken || !u.includes('/sb/') ? { requestId: d.params.requestId, responseCode: 502 }
        : { requestId: d.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }], body: Buffer.from(sheet(u)).toString('base64') }, d.sessionId).catch(() => {});
    }
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Network.enable'); await S('Runtime.enable'); await S('Page.enable'); await S('Fetch.enable', { patterns: [{ urlPattern: '*/thumb?*' }] });
  const i = kid.cookie.indexOf('='), base = `http://127.0.0.1:${site.port}`;
  await S('Network.setCookie', { name: kid.cookie.slice(0, i), value: kid.cookie.slice(i + 1), url: base + '/' });
  const ev = async (expression) => (await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expr, what) => { for (let k = 0; k < 75; k++) { if (await ev(expr)) return; await sleep(100); } assert.fail(what); };
  const open = async (v) => { await S('Page.navigate', { url: `${base}/yt/watch?v=${v}` }); await until(`location.search==="?v=${v}"&&!!window.vp&&vp.duration>0`, 'the video did not load'); await ev('vp.pause()'); };
  const mouse = (type, x, y, extra = {}) => S('Input.dispatchMouseEvent', { type, x, y, ...extra });
  const at0 = () => ev('(function(){var r=document.querySelector(".pl-seek").getBoundingClientRect();return {x:r.left,y:r.top+r.height/2,w:r.width}})()');
  // the page slides in when it opens, so wait until the bar has stopped moving before pointing at it
  const rect = async () => { let last = '', still = 0; for (let k = 0; k < 60; k++) { const q = await at0(), now = JSON.stringify(q); still = now === last ? still + 1 : 0; if (still >= 5) return q; last = now; await sleep(100); } assert.fail('the seek bar never stopped moving'); };
  const tip = () => ev(`(function(){var t=document.querySelector(".pl-tip");if(!t)return null;var p=t.querySelector(".pl-tip-pic"),c=getComputedStyle(p),r=t.getBoundingClientRect(),b=document.querySelector(".pl").getBoundingClientRect();
    return {hidden:t.hidden,time:t.textContent,on:p.classList.contains("on"),img:c.backgroundImage,pos:c.backgroundPosition,size:c.backgroundSize,w:p.offsetWidth,h:p.offsetHeight,inside:r.left>=b.left&&r.right<=b.right&&r.top>=b.top}})()`);
  const secs = (t) => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);

  await open(VID);
  const sb = JSON.parse(await ev('vp.dataset.storyboard')), per = sb.cols * sb.rows, scale = sb.size / Math.max(sb.w, sb.h);
  assert.equal((await tip()).hidden, true, 'nothing shows before hovering');
  assert.equal(asked.filter((u) => u.includes('/sb/')).length, 0, 'no sheets are loaded before hovering');
  const r = await rect();
  for (const at of [0.012, 0.3, 0.5, 0.77, 0.99]) {
    await mouse('mouseMoved', r.x + r.w * at, r.y);
    await until('document.querySelector(".pl-tip-pic").classList.contains("on")', 'the picture did not load at ' + at);
    const t = await tip(), frame = Math.min(39, Math.floor(secs(t.time) / 5)), k = frame % per, [px, py] = t.pos.split(' ').map(parseFloat);
    assert.equal(t.hidden, false); assert.ok(t.inside, 'stays inside the player at ' + at);
    assert.ok(Math.abs(secs(t.time) - 200 * at) <= 3, `time ${t.time} at ${at}`);
    assert.ok(decodeURIComponent(t.img).includes(`/M${Math.floor(frame / per)}.jpg`), 'the right sheet at ' + at);
    assert.ok(Math.abs(px + (k % sb.cols) * sb.w * scale) < 0.1 && Math.abs(py + Math.floor(k / sb.cols) * sb.h * scale) < 0.1, `frame ${frame}: ${t.pos}`);
    const rowsHere = Math.ceil(Math.min(per, 40 - Math.floor(frame / per) * per) / sb.cols);
    assert.ok(Math.abs(parseFloat(t.size.split(' ')[1]) - rowsHere * sb.h * scale) < 0.1, 'a short last sheet is not stretched: ' + t.size);
    if (at === 0.3 && process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from((await S('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  // near the ends the slider's round handle matters most: the time shown must still be the time a click goes to
  for (const at of [0.05, 0.5, 0.95]) {
    const x = r.x + r.w * at;
    await mouse('mouseMoved', x, r.y); const shown = secs((await tip()).time);
    await mouse('mousePressed', x, r.y, { button: 'left', clickCount: 1 }); await mouse('mouseReleased', x, r.y, { button: 'left', clickCount: 1 });
    await sleep(100);
    const went = await ev('vp.currentTime');
    assert.ok(went >= shown - 0.3 && went < shown + 1.3, `showed ${shown}, went to ${went}`);
  }
  await mouse('mouseMoved', r.x + r.w / 2, r.y - 250);
  assert.equal((await tip()).hidden, true, 'leaving the bar hides it');
  const sheetsAsked = asked.filter((u) => u.includes('/sb/')); assert.equal(new Set(sheetsAsked).size, sheetsAsked.length, 'each sheet is loaded once');

  await open(PLAIN);
  assert.equal(await tip(), null, 'no preview box for a video without frames');

  broken = true; await S('Network.setCacheDisabled', { cacheDisabled: true }); await open(VID);
  const r2 = await rect(); await mouse('mouseMoved', r2.x + r2.w / 2, r2.y); await sleep(400);
  const t = await tip(); assert.equal(t.hidden, false); assert.equal(t.on, false); assert.match(t.time, /^1:(39|40|41)$/, 'the time still shows when pictures fail');
  assert.deepEqual(errors, [], 'no script errors');
});
