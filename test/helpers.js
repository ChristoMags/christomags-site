// Starts a throwaway copy of the site in a temp folder, with test accounts. Real data is never touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../', import.meta.url));
export const PASSWORDS = { boss: 'boss-test-pw', kid: 'kid-test-pw', pal: 'pal-test-pw' };
export const INVITE = 'invite-test';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export async function startSite(config = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-test-'));
  for (const f of ['server.js', 'package.json', 'lib', 'views', 'public', 'node_modules', 'vendor']) if (fs.existsSync(path.join(SRC, f))) fs.cpSync(path.join(SRC, f), path.join(dir, f), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data'));
  const port = await freePort(), salt = crypto.randomBytes(16), sessionSecret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(path.join(dir, 'data', 'config.json'), JSON.stringify({ passwordSalt: salt.toString('hex'), passwordHash: crypto.scryptSync(INVITE, salt, 64).toString('hex'), sessionSecret, port, ...Object.fromEntries(Object.entries(config).map(([k, v]) => [k, typeof v === 'function' ? v(port) : v])) }));
  fs.writeFileSync(path.join(dir, 'data', 'accounts.json'), JSON.stringify({ accounts: Object.fromEntries(Object.entries(PASSWORDS).map(([n, pw]) => [n, { setPassword: pw, role: n === 'boss' ? 'admin' : 'user' }])) }));
  let child = null, log = '';
  const env = { ...process.env }; delete env.PORT; delete env.UPSTREAM_PROXY;

  const site = {
    dir, port,
    file: (...p) => path.join(dir, ...p),
    readJson: (name) => JSON.parse(fs.readFileSync(path.join(dir, 'data', name), 'utf8')),
    dataFile: (name) => path.join(dir, 'data', name),
    async start() {
      log = '';
      child = spawn(process.execPath, ['server.js'], { cwd: dir, env });
      child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
      for (let i = 0; i < 100 && !log.includes('Proxy running'); i++) await sleep(100);
      if (!log.includes('Proxy running')) throw new Error('test site did not start:\n' + log);
    },
    // one request, without following redirects. "host" picks which of the two addresses it is for.
    request(url, { method = 'GET', headers = {}, body, host } = {}) {
      return new Promise((ok, no) => {
        const h = { host: host || `127.0.0.1:${port}`, ...headers };
        if (body !== undefined) h['content-length'] = Buffer.byteLength(body);
        const q = http.request({ host: '127.0.0.1', port, path: url, method, headers: h, agent: false }, (res) => {
          const c = []; res.on('data', (d) => c.push(d));
          res.on('end', () => { const raw = Buffer.concat(c); ok({ status: res.statusCode, headers: res.headers, raw, text: raw.toString() }); });
        });
        q.on('error', no); q.end(body);
      });
    },
    // a signed-in visitor: remembers the cookie and sends Origin like a browser does
    async signIn(name, password = PASSWORDS[name], { host } = {}) {
      const origin = 'http://' + (host || `127.0.0.1:${port}`);
      const r = await site.request('/login', { method: 'POST', host, headers: { origin }, body: new URLSearchParams({ mode: 'in', username: name, password }).toString() });
      const cookie = r.headers['set-cookie']?.[0].split(';')[0];
      if (!cookie) throw new Error(`could not sign in as ${name} (status ${r.status})`);
      const call = (url, o = {}) => site.request(url, { host, ...o, headers: { cookie, ...o.headers } });
      return {
        cookie,
        get: (url, headers) => call(url, { headers }),
        post: (url, data, headers) => call(url, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body: typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data) }),
      };
    },
    // the same clean stop the desktop app uses (saves data, then exits)
    async stop() {
      if (!child || child.exitCode !== null) return;
      const done = new Promise((r) => child.once('exit', r));
      const key = crypto.createHash('sha256').update(sessionSecret + ':ctl').digest('hex');
      await site.request('/__ctl/stop?k=' + key, { method: 'POST' });
      await done;
    },
    async remove() {
      if (child && child.exitCode === null) { const done = new Promise((r) => child.once('exit', r)); child.kill(); await done; }
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
  await site.start();
  return site;
}
