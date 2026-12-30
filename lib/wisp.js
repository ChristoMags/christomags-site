// A small Wisp (v1) server for the Scramjet browsing page. Scramjet runs in the visitor's browser and cannot open connections to other
// websites itself, so it asks this server to open TCP connections for it (the browser then does the TLS and HTTP on top).
// Only signed-in people with the Browse permission get here (server.js checks that before calling wispUpgrade), and every
// connection is held to the same rules as the normal proxy: no private or local addresses, and only a few web ports.
import net from 'node:net';
import crypto from 'node:crypto';
import { isPrivate, guardedLookup } from './guard.js';
import { blockedHost } from './adblock.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const T = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 };
const R = { INVALID: 0x41, UNREACHABLE: 0x42, TIMEOUT: 0x43, REFUSED: 0x44, BLOCKED: 0x48, THROTTLED: 0x49, VOLUNTARY: 0x02, UNEXPECTED: 0x03 };
const PORTS = new Set([80, 443, 8000, 8080, 8443, 8888]);
const BUFFER = 128, MAX_STREAMS = 150, MAX_PER_USER = 4, MAX_MESSAGE = 8 * 1024 * 1024, IDLE_MS = 120e3, HIGH_WATER = 4 * 1024 * 1024;
const perUser = new Map();

// ---- the little WebSocket (RFC 6455) that Wisp rides on: binary messages only ----
class Socket {
  constructor(sock) {
    this.sock = sock; this.buf = Buffer.alloc(0); this.frags = []; this.fragLen = 0; this.dead = false;
    this.onmessage = () => {}; this.onclose = () => {};
    sock.on('data', (d) => this.feed(d));
    sock.on('close', () => this.end());
    sock.on('error', () => this.end());
  }
  end() { if (this.dead) return; this.dead = true; this.onclose(); try { this.sock.destroy(); } catch {} }
  feed(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const fin = !!(b[0] & 0x80), op = b[0] & 0x0f, masked = !!(b[1] & 0x80); let len = b[1] & 0x7f, o = 2;
      if (!masked) return this.close(1002); // a browser always masks
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); o = 4; }
      else if (len === 127) { if (b.length < 10) return; const hi = b.readUInt32BE(2); if (hi) return this.close(1009); len = b.readUInt32BE(6); o = 10; }
      if (len > MAX_MESSAGE) return this.close(1009);
      if (b.length < o + 4 + len) return;
      const key = b.subarray(o, o + 4), body = Buffer.from(b.subarray(o + 4, o + 4 + len));
      for (let i = 0; i < body.length; i++) body[i] ^= key[i & 3];
      this.buf = b.subarray(o + 4 + len);
      if (op >= 8) { // control frames
        if (op === 8) return this.close(1000);
        if (op === 9) this.frame(10, body);
        continue;
      }
      if (op === 0 || op === 1 || op === 2) {
        if (op !== 0) { this.frags = []; this.fragLen = 0; }
        this.frags.push(body); this.fragLen += body.length;
        if (this.fragLen > MAX_MESSAGE) return this.close(1009);
        if (fin) { const msg = this.frags.length === 1 ? this.frags[0] : Buffer.concat(this.frags); this.frags = []; this.fragLen = 0; this.onmessage(msg); if (this.dead) return; }
      }
    }
  }
  frame(op, body) {
    if (this.dead || this.sock.destroyed) return;
    const n = body.length; let h;
    if (n < 126) h = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); }
    this.sock.write(h); this.sock.write(body);
  }
  send(body) { this.frame(2, body); }
  get backlog() { return this.sock.writableLength; }
  close(code = 1000) { if (this.dead) return; const b = Buffer.alloc(2); b.writeUInt16BE(code); try { this.frame(8, b); } catch {} this.end(); }
}

const pkt = (type, id, payload) => { const h = Buffer.alloc(5); h[0] = type; h.writeUInt32LE(id, 1); return payload ? Buffer.concat([h, payload]) : h; };
const cont = (id, n) => { const p = Buffer.alloc(4); p.writeUInt32LE(n); return pkt(T.CONTINUE, id, p); };
const closeP = (id, why) => pkt(T.CLOSE, id, Buffer.from([why]));

function serve(ws, { allowPrivate, adblock, onEnd }) {
  const streams = new Map();
  const drop = (id, why, tell = true) => {
    const s = streams.get(id); if (!s) return; streams.delete(id);
    try { s.tcp.destroy(); } catch {}
    if (tell && why != null) ws.send(closeP(id, why));
  };
  ws.onclose = () => { for (const id of [...streams.keys()]) drop(id, null, false); onEnd(); };
  ws.send(cont(0, BUFFER)); // Wisp v1: the server speaks first, telling the client how many packets it may send per stream
  ws.onmessage = (m) => {
    if (m.length < 5) return;
    const type = m[0], id = m.readUInt32LE(1), body = m.subarray(5);
    if (type === T.CONNECT) {
      if (body.length < 4 || id === 0 || streams.has(id)) return ws.send(closeP(id, R.INVALID));
      if (body[0] !== 1) return ws.send(closeP(id, R.INVALID)); // TCP only
      if (streams.size >= MAX_STREAMS) return ws.send(closeP(id, R.THROTTLED));
      const port = body.readUInt16LE(1), host = body.subarray(3).toString('utf8').replace(/^\[|\]$/g, '');
      if (!PORTS.has(port) && !allowPrivate) return ws.send(closeP(id, R.BLOCKED));
      if (!host || host.length > 253 || /[\s/@]/.test(host)) return ws.send(closeP(id, R.INVALID));
      if ((typeof adblock === 'function' ? adblock() : adblock) && blockedHost(host)) return ws.send(closeP(id, R.BLOCKED)); // an ad or tracker server (EasyList)
      if (!allowPrivate) {
        if (host === 'localhost' || host.endsWith('.localhost')) return ws.send(closeP(id, R.BLOCKED));
        if (net.isIP(host) && isPrivate(host)) return ws.send(closeP(id, R.BLOCKED));
      }
      const tcp = net.connect({ host, port, timeout: 15000, ...(allowPrivate ? {} : { lookup: guardedLookup }) });
      const s = { tcp, credit: BUFFER, open: false }; streams.set(id, s);
      tcp.setNoDelay(true);
      tcp.on('connect', () => { s.open = true; tcp.setTimeout(IDLE_MS); ws.send(cont(id, BUFFER)); });
      tcp.on('timeout', () => drop(id, s.open ? R.VOLUNTARY : R.TIMEOUT));
      tcp.on('data', (d) => {
        for (let i = 0; i < d.length; i += 65536) ws.send(pkt(T.DATA, id, d.subarray(i, i + 65536)));
        if (ws.backlog > HIGH_WATER) { tcp.pause(); ws.sock.once('drain', () => tcp.resume()); }
      });
      tcp.on('error', (e) => drop(id, e.code === 'EBLOCKED' ? R.BLOCKED : e.code === 'ECONNREFUSED' ? R.REFUSED : e.code === 'ETIMEDOUT' ? R.TIMEOUT : R.UNREACHABLE));
      tcp.on('close', () => drop(id, R.VOLUNTARY));
    } else if (type === T.DATA) {
      const s = streams.get(id); if (!s) return;
      s.tcp.write(body); s.credit--;
      if (s.credit <= BUFFER / 2) { // hand the client more room, unless the website is too slow to take what is already queued
        const give = () => { if (streams.get(id) === s) { s.credit = BUFFER; ws.send(cont(id, BUFFER)); } };
        if (s.tcp.writableLength > 1024 * 1024) s.tcp.once('drain', give); else give();
      }
    } else if (type === T.CLOSE) drop(id, null, false);
  };
}

// Takes over an HTTP upgrade request (already checked: signed in, allowed, same-site Origin). user is the account name, for the per-person limit.
export function wispUpgrade(req, socket, head, { user, allowPrivate = false, adblock = false }) {
  const refuse = (code, why) => { try { socket.end(`HTTP/1.1 ${code} ${why}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {} };
  const key = req.headers['sec-websocket-key'], offered = String(req.headers['sec-websocket-protocol'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (String(req.headers.upgrade).toLowerCase() !== 'websocket' || !key || req.headers['sec-websocket-version'] !== '13') return refuse(400, 'Bad Request');
  if (offered.length && !offered.includes('wisp-v1')) return refuse(400, 'Bad Request'); // a Wisp v2 client then retries as v1
  const n = perUser.get(user) || 0;
  if (n >= MAX_PER_USER) return refuse(429, 'Too Many Requests');
  perUser.set(user, n + 1);
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n${offered.length ? 'Sec-WebSocket-Protocol: wisp-v1\r\n' : ''}\r\n`);
  socket.setTimeout(0); socket.setNoDelay(true);
  const ws = new Socket(socket);
  serve(ws, { allowPrivate, adblock, onEnd: () => { const c = (perUser.get(user) || 1) - 1; if (c > 0) perUser.set(user, c); else perUser.delete(user); } });
  if (head && head.length) ws.feed(head);
  const ping = setInterval(() => ws.frame(9, Buffer.alloc(0)), 30000); ping.unref(); socket.on('close', () => clearInterval(ping));
}
