(function () {
  var G = {{{gameJs}}}, API = '/api/save/' + G + '/Data.bin', CONTENT = {{{contentJs}}} || location.origin, frame = document.getElementById('g'), waiting = {};
  function reply(e, msg, buf) { try { e.source.postMessage(msg, CONTENT, buf ? [buf] : []); } catch (x) { } }
  // The game page lives on its own address and cannot reach your account, so it hands saves to this page, which can.
  window.addEventListener('message', async function (e) {
    if (e.source !== frame.contentWindow || e.origin !== CONTENT || !e.data || typeof e.data.dusk !== 'string') return;
    var d = e.data;
    if (d.dusk === 'ready') {
      var out = { dusk: 'blob', status: 'error' }, buf = null;
      try {
        var r = await fetch(API, { credentials: 'same-origin', cache: 'no-store' });
        if (r.status === 200) { buf = await r.arrayBuffer(); out = { dusk: 'blob', status: 'ok', savedAt: Number(r.headers.get('x-saved-at')) || 0, buf: buf }; }
        else if (r.status === 404) out = { dusk: 'blob', status: 'none' };
        else if (r.status === 401 || r.status === 403) out = { dusk: 'blob', status: 'off' };
      } catch (x) { }
      reply(e, out, buf);
    } else if (d.dusk === 'push') {
      var res = { dusk: 'pushed', id: d.id, status: 'error' };
      try {
        var r2 = await fetch(API, { method: 'PUT', credentials: 'same-origin', body: d.buf });
        if (r2.ok) { var j = {}; try { j = await r2.json(); } catch (x) { } res = { dusk: 'pushed', id: d.id, status: 'ok', savedAt: j.savedAt || 0 }; }
        else if (r2.status === 401 || r2.status === 403) res.status = 'off';
      } catch (x) { }
      reply(e, res);
    } else if (d.dusk === 'pushnow-result' && waiting[d.id]) { var w = waiting[d.id]; delete waiting[d.id]; w(d.result); }
  });
  frame.src = frame.getAttribute('data-src');
  // used by the Save button in the bar above the game
  window.__idbPush = function () {
    return new Promise(function (ok) {
      var id = Math.random().toString(36).slice(2); waiting[id] = ok;
      try { frame.contentWindow.postMessage({ dusk: 'pushnow', id: id }, CONTENT); } catch (x) { delete waiting[id]; ok('unavailable'); return; }
      setTimeout(function () { if (waiting[id]) { delete waiting[id]; ok('unavailable'); } }, 25000);
    });
  };
})();
