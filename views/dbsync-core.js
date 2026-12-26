// Shared by the restore page and the game page. Copies a game's browser database (IndexedDB) to and from one binary file:
// a 4-byte length, a JSON header describing every database/store/record, then the raw bytes of every binary value.
function dbCore(GAME, PAT) {
  var re = new RegExp(PAT);
  var TYPES = { Int8Array: Int8Array, Uint8Array: Uint8Array, Uint8ClampedArray: Uint8ClampedArray, Int16Array: Int16Array, Uint16Array: Uint16Array, Int32Array: Int32Array, Uint32Array: Uint32Array, Float32Array: Float32Array, Float64Array: Float64Array };
  function enc(v, bins, st) {
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
    if (v === undefined) return { $u: 1 };
    if (v instanceof ArrayBuffer) { var o = st.n; bins.push(v); st.n += v.byteLength; return { $b: [o, v.byteLength, 'A'] }; }
    if (ArrayBuffer.isView(v)) {
      var name = v.constructor.name; if (!TYPES[name]) throw new Error('unsupported ' + name);
      var u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), o2 = st.n; bins.push(u); st.n += u.byteLength; return { $b: [o2, u.byteLength, name] };
    }
    if (v instanceof Date) return { $d: v.getTime() };
    if (Array.isArray(v)) return v.map(function (x) { return enc(x, bins, st); });
    if (Object.getPrototypeOf(v) === Object.prototype) { var r = {}; for (var k in v) r[k] = enc(v[k], bins, st); return r; }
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
  var req = function (r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); };
  async function names() { var l = await indexedDB.databases(); return l.map(function (d) { return d.name; }).filter(function (n) { return re.test(n); }).sort(); }
  function eachRecord(db, store, fn) {
    return new Promise(function (ok, no) {
      var c = db.transaction(store, 'readonly').objectStore(store).openCursor();
      c.onsuccess = function () { var cur = c.result; if (!cur) return ok(); fn(cur.key, cur.value); cur.continue(); };
      c.onerror = function () { no(c.error); };
    });
  }
  // A cheap fingerprint of everything in the game's databases. "meaningful" = there is at least one real file in there
  // (never upload an empty database over a real save); "newest" = the latest file time, used when both sides changed.
  async function fingerprint() {
    var h = 2166136261, count = 0, meaningful = false, newest = 0;
    function mix(n) { h = Math.imul(h ^ (n & 255), 16777619) >>> 0; }
    function mixStr(s) { for (var i = 0; i < s.length; i++) mix(s.charCodeAt(i)); mix(0); }
    function walk(v) {
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (ArrayBuffer.isView(v)) {
        var u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), n = u.length; mixStr(String(n));
        var a = Math.min(n, 8192); for (var i = 0; i < a; i++) mix(u[i]);
        for (var j = Math.max(a, n - 4096); j < n; j++) mix(u[j]);
        return;
      }
      if (Array.isArray(v)) { v.forEach(walk); return; }
      if (v && typeof v === 'object') { for (var k in v) { mixStr(k); walk(v[k]); } return; }
      mixStr(String(v));
    }
    for (var nm of await names()) {
      mixStr(nm); var db = await req(indexedDB.open(nm));
      for (var st of Array.from(db.objectStoreNames)) await eachRecord(db, st, function (key, val) {
        count++; mixStr(JSON.stringify(key)); walk(val);
        if (val && val.contents && val.contents.length > 0) { meaningful = true; var t = val.timestamp instanceof Date ? val.timestamp.getTime() : Number(val.timestamp) || 0; if (t > newest) newest = t; }
      });
      db.close();
    }
    return { sig: count + ':' + h, count: count, meaningful: meaningful, newest: newest };
  }
  async function snapshot() {
    var bins = [], st = { n: 0 }, head = { v: 1, t: Date.now(), dbs: [] };
    for (var nm of await names()) {
      var db = await req(indexedDB.open(nm)), d = { name: nm, version: db.version, stores: [] };
      for (var s of Array.from(db.objectStoreNames)) {
        // describe the store first: a transaction cannot be used once it has finished, so this cannot wait until after the records are read
        var os = db.transaction(s, 'readonly').objectStore(s), recs = [];
        var meta = { name: s, keyPath: os.keyPath, auto: os.autoIncrement, idx: Array.from(os.indexNames).map(function (i) { var x = os.index(i); return { name: i, keyPath: x.keyPath, unique: x.unique, multi: x.multiEntry }; }), recs: recs };
        await eachRecord(db, s, function (key, val) { recs.push([enc(key, bins, st), enc(val, bins, st)]); });
        d.stores.push(meta);
      }
      db.close(); head.dbs.push(d);
    }
    var hb = new TextEncoder().encode(JSON.stringify(head)), len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, hb.length);
    return new Blob([len, hb].concat(bins));
  }
  async function restore(buf) {
    var hl = new DataView(buf).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), base = 4 + hl;
    for (var d of head.dbs) {
      await new Promise(function (ok, no) {
        var r = indexedDB.deleteDatabase(d.name), t = setTimeout(function () { no(new Error('blocked')); }, 4000);
        r.onsuccess = function () { clearTimeout(t); ok(); }; r.onerror = function () { clearTimeout(t); no(r.error); };
      });
      var db = await new Promise(function (ok, no) {
        var r = indexedDB.open(d.name, d.version);
        r.onupgradeneeded = function () {
          d.stores.forEach(function (s) {
            var os = r.result.createObjectStore(s.name, s.keyPath === null ? { autoIncrement: s.auto } : { keyPath: s.keyPath, autoIncrement: s.auto });
            (s.idx || []).forEach(function (i) { os.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multi }); });
          });
        };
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
  }
  var markKey = 'dbsync:' + GAME;
  function getMark() { try { return JSON.parse(localStorage.getItem(markKey)) || {}; } catch (e) { return {}; } }
  function setMark(o) { try { localStorage.setItem(markKey, JSON.stringify(o)); } catch (e) { } }
  return { fingerprint: fingerprint, snapshot: snapshot, restore: restore, getMark: getMark, setMark: setMark };
}
