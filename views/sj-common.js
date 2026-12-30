// Shared by the two pages that run Scramjet (the full /sj/ page and the single-tab /sj/frame page). Included by the view loader (an @-include of this file).
// duskSjBoot(frameEl) starts the service worker, the transport and the controller and gives back the Scramjet frame for that iframe.
// duskRealUrl(frameEl) is the address of the site being shown (the iframe itself sits on a /sj/~/ address).
// duskHideAds(frameEl) puts the EasyList style sheet for the shown site into the page (the page's own scripts never see it).
async function duskSjBoot(fr) {
  if (!('serviceWorker' in navigator)) throw new Error('This browser has no service workers (needed for this page).');
  var reg = await navigator.serviceWorker.register('/sj/sw.js', { scope: '/sj/' });
  await navigator.serviceWorker.ready;
  var sw = reg.active || reg.waiting || reg.installing;
  var mod = await import('/sj/static/libcurl.mjs');
  var wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/sj/wisp/';
  var transport = new mod.default({ wisp: wsUrl, websocket: wsUrl });
  if (transport.init) await transport.init();
  var C = $scramjetController;
  var controller = new C.Controller({ serviceworker: sw, transport: transport, config: { prefix: '/sj/~/', scramjetPath: '/sj/static/scramjet.js', injectPath: '/sj/static/controller.inject.js', wasmPath: '/sj/static/scramjet.wasm' } });
  await controller.wait();
  return controller.createFrame(fr);
}
function duskRealUrl(fr) {
  try { var l = fr.contentWindow.location, m = /\/sj\/~\/[^\/]+\/[^\/]+\/(.+)$/.exec(l.pathname + l.search); return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; }
}
function duskHideAds(fr) {
  var d, h = ''; try { d = fr.contentDocument; if (!d || !d.head) return; h = new URL(duskRealUrl(fr)).hostname; } catch (e) { return; }
  if (!h) return;
  Promise.all(['/sj/cosmetic', '/sj/cosmetic?h=' + encodeURIComponent(h)].map(function (u) { return fetch(u).then(function (r) { return r.text(); }); })).then(function (p) {
    try { var css = p[0] + '\n' + p[1]; if (fr.contentDocument !== d || !d.head || !css.trim()) return; var st = d.createElement('style'); st.setAttribute('data-dusk-ads', ''); st.textContent = css; d.head.appendChild(st); } catch (e) { }
  });
}
