// Account saves for the Eaglercraft games. They keep worlds in a browser database (IndexedDB) whose name ends in "_worlds".
// The game page and its wrapper share one origin, so the wrapper page can copy that database to/from the server around the game:
//   before the game starts -> download your saved worlds from your account and put them in the browser's database
//   while you play         -> every ~45 s (and when you leave the tab) upload the database if anything changed
// The whole database is stored as one file (Worlds.bin): JSON header + the raw bytes of every record.

function idbSyncMain(GAME) {
  var API = location.origin + '/api/save/' + GAME, FILE = 'Worlds.bin', can = true, started = false, busy = false;
  var frame = document.getElementById('g'), target = frame.getAttribute('data-src');
  var ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;left:0;right:0;top:41px;bottom:0;background:#0d1017;color:#e9ecf5;display:grid;place-items:center;z-index:5;font:16px system-ui,sans-serif;text-align:center;padding:20px';
  ov.textContent = 'Loading your saved worlds…'; document.body.appendChild(ov);
  function start() { if (started) return; started = true; frame.src = target; setTimeout(function () { ov.remove(); }, 400); }
  function note(t) { ov.textContent = t; }
  function xhr(method, url, body, type) {
    return new Promise(function (ok, no) {
      var x = new XMLHttpRequest(); x.open(method, url); x.withCredentials = true; if (type) x.responseType = type;
      x.onload = function () { ok(x); }; x.onerror = function () { no(new Error('network')); }; x.send(body || null);
    });
  }
  var isWorlds = function (n) { return /_worlds$/.test(n) || n === 'worlds'; };
  var TYPES = { Int8Array: Int8Array, Uint8Array: Uint8Array, Uint8ClampedArray: Uint8ClampedArray, Int16Array: Int16Array, Uint16Array: Uint16Array, Int32Array: Int32Array, Uint32Array: Uint32Array, Float32Array: Float32Array, Float64Array: Float64Array };

  // ---- value <-> JSON + binary parts ----
  function enc(v, bins, state) {
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v === undefined ? { $u: 1 } : v;
    if (v instanceof ArrayBuffer) { var o = state.n; bins.push(v); state.n += v.byteLength; return { $b: [o, v.byteLength, 'A'] }; }
    if (ArrayBuffer.isView(v)) { var name = v.constructor.name; if (!TYPES[name]) throw new Error('unsupported ' + name); var u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), o2 = state.n; bins.push(u); state.n += u.byteLength; return { $b: [o2, u.byteLength, name] }; }
    if (v instanceof Date) return { $d: v.getTime() };
    if (Array.isArray(v)) return v.map(function (x) { return enc(x, bins, state); });
    if (Object.getPrototypeOf(v) === Object.prototype) { var r = {}; for (var k in v) r[k] = enc(v[k], bins, state); return r; }
    throw new Error('unsupported value');
  }
  function dec(v, buf, base) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(function (x) { return dec(x, buf, base); });
    if (v.$u) return undefined;
    if (v.$d !== undefined) return new Date(v.$d);
    if (v.$b) { var s = buf.slice(base + v.$b[0], base + v.$b[0] + v.$b[1]); return v.$b[2] === 'A' ? s : new TYPES[v.$b[2]](s); }
    var r = {}; for (var k in v) r[k] = dec(v[k], buf, base); return r;
  }

  // ---- IndexedDB helpers ----
  var req = function (r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); };
  function openDb(name) { return req(indexedDB.open(name)); }
  async function names() { var l = await indexedDB.databases(); return l.map(function (d) { return d.name; }).filter(isWorlds).sort(); }
  function eachRecord(db, store, fn) {
    return new Promise(function (ok, no) {
      var c = db.transaction(store, 'readonly').objectStore(store).openCursor();
      c.onsuccess = function () { var cur = c.result; if (!cur) return ok(); fn(cur.key, cur.value); cur.continue(); };
      c.onerror = function () { no(c.error); };
    });
  }
  // cheap fingerprint of everything in the worlds databases (key + size + first/last bytes of each binary)
  async function fingerprint() {
    var h = 2166136261, count = 0, meaningful = false;
    function mix(n) { h = Math.imul(h ^ (n & 255), 16777619) >>> 0; }
    function mixStr(s) { for (var i = 0; i < s.length; i++) mix(s.charCodeAt(i)); mix(0); }
    function walk(v) {
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (ArrayBuffer.isView(v)) { var u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), n = u.length; mixStr(String(n)); var a = Math.min(n, 8192); for (var i = 0; i < a; i++) mix(u[i]); for (var j = Math.max(a, n - 4096); j < n; j++) mix(u[j]); return; }
      if (Array.isArray(v)) { v.forEach(walk); return; }
      if (v && typeof v === 'object') { for (var k in v) { mixStr(k); walk(v[k]); } return; }
      mixStr(String(v));
    }
    for (var nm of await names()) {
      mixStr(nm); var db = await openDb(nm);
      for (var st of Array.from(db.objectStoreNames)) await eachRecord(db, st, function (key, val) {
        count++; mixStr(JSON.stringify(key)); walk(val);
        var p = (val && typeof val.path === 'string') ? val.path : (typeof key === 'string' ? key : '');
        if (/(^|\/)saves\/[^/]+\/[^/.]/.test(p) || /(^|\/)saves\/[^/]+\/.+/.test(p) && !/\.eaglerfsdir$/.test(p)) meaningful = true;
      });
      db.close();
    }
    return { sig: count + ':' + h, count: count, meaningful: meaningful };
  }
  async function snapshot() {
    var bins = [], state = { n: 0 }, head = { v: 1, t: Date.now(), dbs: [], ls: {} };
    for (var nm of await names()) {
      var db = await openDb(nm), d = { name: nm, version: db.version, stores: [] };
      for (var st of Array.from(db.objectStoreNames)) {
        var os = db.transaction(st, 'readonly').objectStore(st), recs = [];
        await eachRecord(db, st, function (key, val) { recs.push([enc(key, bins, state), enc(val, bins, state)]); });
        d.stores.push({ name: st, keyPath: os.keyPath, auto: os.autoIncrement, idx: Array.from(os.indexNames).map(function (i) { var x = os.index(i); return { name: i, keyPath: x.keyPath, unique: x.unique, multi: x.multiEntry }; }), recs: recs });
      }
      db.close(); head.dbs.push(d);
    }
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^_eaglercraftX/.test(k)) head.ls[k] = localStorage.getItem(k); }
    var hb = new TextEncoder().encode(JSON.stringify(head)), len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, hb.length);
    return new Blob([len, hb].concat(bins));
  }
  async function restore(buf) {
    var hl = new DataView(buf).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), base = 4 + hl;
    for (var d of head.dbs) {
      await new Promise(function (ok, no) { var r = indexedDB.deleteDatabase(d.name), t = setTimeout(function () { no(new Error('blocked')); }, 4000); r.onsuccess = function () { clearTimeout(t); ok(); }; r.onerror = function () { clearTimeout(t); no(r.error); }; r.onblocked = function () { }; });
      var db = await new Promise(function (ok, no) {
        var r = indexedDB.open(d.name, d.version);
        r.onupgradeneeded = function () { d.stores.forEach(function (s) { var os = r.result.createObjectStore(s.name, s.keyPath === null ? { autoIncrement: s.auto } : { keyPath: s.keyPath, autoIncrement: s.auto }); (s.idx || []).forEach(function (i) { os.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multi }); }); }); };
        r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); };
      });
      for (var s of d.stores) {
        await new Promise(function (ok, no) {
          var tx = db.transaction(s.name, 'readwrite'), os = tx.objectStore(s.name);
          s.recs.forEach(function (r) { var val = dec(r[1], buf, base); if (s.keyPath === null) os.put(val, dec(r[0], buf, base)); else os.put(val); });
          tx.oncomplete = ok; tx.onerror = function () { no(tx.error); }; tx.onabort = function () { no(tx.error); };
        });
      }
      db.close();
    }
    for (var k in head.ls) localStorage.setItem(k, head.ls[k]);
  }
  var markKey = 'idbsync:' + GAME;
  function getMark() { try { return JSON.parse(localStorage.getItem(markKey)) || {}; } catch (e) { return {}; } }
  function setMark(o) { try { localStorage.setItem(markKey, JSON.stringify(o)); } catch (e) { } }

  async function pull(S) {
    note('Downloading your saved worlds…');
    var d = await xhr('GET', API + '/' + FILE, null, 'arraybuffer');
    if (d.status !== 200 || !d.response || d.response.byteLength < 8) throw new Error('download failed');
    note('Restoring your saved worlds…'); await restore(d.response);
    var f = await fingerprint(); setMark({ sig: f.sig, v: S });
  }
  async function push() {
    if (!can) return 'off'; if (busy) return 'busy'; busy = true; var res = 'nochange';
    try {
      var f = await fingerprint(), mk = getMark();
      if (!f.meaningful) res = 'empty';   // never upload an empty/default database over a real save
      else if (f.sig !== mk.sig) {
        var blob = await snapshot();
        var r = await xhr('PUT', API + '/' + FILE, blob);
        if (r.status === 200) { var v = 0; try { v = JSON.parse(r.responseText).savedAt; } catch (e) { } setMark({ sig: f.sig, v: v }); res = 'saved'; }
        else { console.warn('world sync: upload failed (' + r.status + ')'); res = 'error'; if (r.status === 401 || r.status === 403) { can = false; res = 'off'; } }
      }
    } catch (e) { console.warn('world sync (push) failed', e); res = 'error'; }
    busy = false; return res;
  }
  window.__idbPush = push;

  (async function () {
    try {
      if (!window.indexedDB || !indexedDB.databases) { start(); return; }
      var r = await xhr('GET', API, null, 'json');
      if (r.status !== 200) { can = false; start(); return; }   // no saves for this account (guest or not switched on)
      var S = r.response && r.response.files && r.response.files[FILE] && r.response.files[FILE].savedAt;
      var mk = getMark(), L = await fingerprint();
      if (S) {
        var doPull;
        if (!L.meaningful) doPull = true;
        else if (mk.v === S) doPull = false;
        else if (mk.sig === L.sig) doPull = true;
        else doPull = await window.siteConfirm('Your account has a saved Minecraft world that differs from the one on this device.\n\nUse the account save? It replaces the worlds on this device.\n\nOr keep this device\'s worlds: they will replace the account save (the previous account save is kept as a backup).', { ok: 'Use account save', cancel: 'Keep this device' });
        if (doPull) await pull(S); else setMark({ sig: '', v: S }); // keep this device: the next check uploads it
      }
    } catch (e) { can = false; console.warn('world sync: could not load your cloud worlds, uploads are paused this visit', e); }
    start();
    setInterval(push, 45000);
    document.addEventListener('visibilitychange', function () { if (document.hidden) push(); });
    window.addEventListener('pagehide', push);
  })();
}

export const idbSyncScript = (game) => `<script>(${idbSyncMain.toString()})(${JSON.stringify(game)});</script>`;
