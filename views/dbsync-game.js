(function () {
{{@dbsync-core.js}}
  var GAME = {{{gameJs}}}, MAIN = {{{mainJs}}} || location.origin, core = dbCore(GAME, {{{patJs}}}), can = true, busy = false, pending = {};
  if (window.parent === window) return;
  function ask(msg, buf) {
    return new Promise(function (ok) {
      var id = Math.random().toString(36).slice(2); pending[id] = ok; msg.id = id; if (buf) msg.buf = buf;
      parent.postMessage(msg, MAIN, buf ? [buf] : []);
      setTimeout(function () { if (pending[id]) { delete pending[id]; ok({ status: 'timeout' }); } }, 90000);
    });
  }
  window.addEventListener('message', function (e) {
    if (e.source !== parent || e.origin !== MAIN || !e.data) return;
    var d = e.data;
    if (d.dusk === 'pushed' && pending[d.id]) { var p = pending[d.id]; delete pending[d.id]; p(d); }
    else if (d.dusk === 'pushnow') push().then(function (r) { parent.postMessage({ dusk: 'pushnow-result', id: d.id, result: r }, MAIN); });
  });
  // Upload the game's saved progress if it changed since the last upload.
  async function push() {
    if (!can) return 'off'; if (busy) return 'busy'; busy = true; var res = 'nochange';
    try {
      var f = await core.fingerprint(), mk = core.getMark();
      if (!f.meaningful) res = 'empty'; // never upload an empty database over a real save
      else if (f.sig !== mk.k) {
        var blob = await core.snapshot();
        if (blob.size > 90e6) res = 'toobig';
        else {
          var r = await ask({ dusk: 'push' }, await blob.arrayBuffer());
          if (r.status === 'ok') { core.setMark({ k: f.sig, v: r.savedAt }); res = 'saved'; }
          else if (r.status === 'off') { can = false; res = 'off'; }
          else res = 'error';
        }
      }
    } catch (e) { console.warn('save sync failed', e); res = 'error'; }
    busy = false; return res;
  }
  setInterval(push, 30000);
  document.addEventListener('visibilitychange', function () { if (document.hidden) push(); });
})();
