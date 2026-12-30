// The hide key's cover: one key puts another site over the page, the same key takes it away. Shared by every page that has the key
// (the Browse page, the Scramjet page and, through hide-key.js, all the others). Included into each page's script by the view loader (an @-include of this file).
// o.get()      -> { key, url, direct, sj }: the account's current settings
// o.box        -> an existing element to fill (shown/hidden with its hidden attribute); without one a full-page cover is made
// o.origin     -> the address the cover's frame lives on (messages are only taken from it); default: this page's
// o.enabled(e) -> false when this page does not want the key right now;  o.before() / o.after() -> run when covering / uncovering
function duskCover(o) {
  var SB = 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-presentation';
  var on = false, loaded = false, fr = null, z = null, box = o.box || null, own = !o.box, pTitle = '', saved = { t: '', i: null };
  var origin = function () { return o.origin || location.origin; };
  var host = function (u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
  var link = function () { return document.querySelector('link[rel~="icon"]'); };
  function setIcon(h) { var l = link(); if (!l && h !== null) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); } if (l) { if (h === null) l.remove(); else l.href = h; } }
  function post(m) { try { fr.contentWindow.postMessage(m, origin()); } catch (e) { } }
  function show(v) { if (own) box.style.display = v ? 'block' : 'none'; else box.hidden = !v; }
  function build() {
    var s = o.get();
    if (own) { box = document.createElement('div'); box.id = '__hk'; box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff;display:none'; document.body.appendChild(box); }
    fr = document.createElement('iframe'); fr.setAttribute('sandbox', SB); fr.setAttribute('allow', 'fullscreen; autoplay; clipboard-write');
    fr.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff';
    fr.src = s.direct ? s.url : s.sj ? '/sj/frame' : '/p/' + encodeURIComponent(s.url); box.appendChild(fr);
    fr.addEventListener('load', function () { loaded = true; post({ dusk: 'cmd', op: 'hotkey', key: o.get().key }); if (on) try { fr.focus(); } catch (e) { } }); // the page in it learns the key right away, not only once its site has loaded
    if (s.direct) { z = document.createElement('div'); z.title = 'Back'; z.style.cssText = 'position:absolute;left:0;bottom:0;width:28px;height:28px;cursor:pointer;z-index:2'; z.onclick = toggle; box.appendChild(z); } // a site we cannot hear keys from: this corner brings the page back
  }
  function toggle() {
    on = !on;
    if (on) {
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch (x) { }
      if (o.before) o.before();
      if (!fr) build(); show(true);
      saved.t = document.title; var l = link(); saved.i = l ? l.getAttribute('href') : null;
      document.title = pTitle || host(o.get().url); setIcon('data:,');
      post({ dusk: 'cmd', op: 'hotkey', key: o.get().key });
      // until the frame has loaded it cannot hear the key, so this page keeps the keyboard and the key still works
      try { if (loaded) fr.focus(); else if (document.activeElement) document.activeElement.blur(); } catch (e) { }
    } else {
      show(false); document.title = saved.t; if (saved.i === null) setIcon(null); else setIcon(saved.i);
      if (o.after) o.after();
    }
  }
  function combo(e) { if (/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code)) return ''; return (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.metaKey ? 'Meta+' : '') + e.code; }
  function onKey(e) {
    var k = o.get().key; if (e.repeat || !k || combo(e) !== k || (o.enabled && !o.enabled(e))) return;
    var t = e.target, field = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (field && !(e.ctrlKey || e.altKey || e.metaKey)) return;
    e.preventDefault(); toggle();
  }
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('message', function (e) {
    var d = e.data; if (!fr || e.source !== fr.contentWindow || e.origin !== origin() || !d || typeof d !== 'object') return;
    var s = o.get();
    if (d.dusk === 'ready') { post({ dusk: 'cmd', op: 'hotkey', key: s.key }); if (s.sj) post({ dusk: 'cmd', op: 'go', url: s.url }); }
    else if (d.dusk === 'panic') toggle();
    else if (d.dusk === 'nav') { pTitle = String(d.title || '').slice(0, 100); if (on && pTitle) document.title = pTitle; if (on) try { fr.focus(); fr.contentWindow.focus(); } catch (x) { } post({ dusk: 'cmd', op: 'hotkey', key: s.key }); }
  });
  return {
    toggle: toggle, onKey: onKey, combo: combo,
    warm: function () { if (!fr) build(); },                       // load the cover's site in the background so it is ready
    drop: function () { if (fr) { fr.remove(); if (z) z.remove(); fr = z = null; loaded = false; pTitle = ''; } }, // settings changed: start over next time
    owns: function (src) { return !!fr && src === fr.contentWindow; }
  };
}
