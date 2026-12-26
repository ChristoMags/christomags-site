(function () {
  var B = window.__PROXY_BASE;
  function px(u) {
    try {
      if (typeof u !== 'string') u = String(u);
      if (/^(data:|blob:|javascript:|about:|#)/i.test(u) || u.indexOf('/p/') === 0) return u;
      return '/p/' + encodeURIComponent(new URL(u, B).href);
    } catch (e) { return u; }
  }
  var f = window.fetch;
  window.fetch = function (i, o) {
    if (typeof i === 'string' || i instanceof URL) return f.call(this, px(i), o);
    if (i && i.url) return f.call(this, new Request(px(i.url), i), o);
    return f.call(this, i, o);
  };
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { arguments[1] = px(u); return open.apply(this, arguments); };
  var wo = window.open; window.open = function (u) { if (window.top !== window.self && u) { location.href = px(u); return null; } arguments[0] = u ? px(u) : u; return wo.apply(this, arguments); }; // inside the Browse frame a new window would show up in the browser's history
  ['src', 'href'].forEach(function (p) {
    [HTMLScriptElement, HTMLImageElement, HTMLLinkElement, HTMLAnchorElement, HTMLIFrameElement, HTMLSourceElement, HTMLMediaElement].forEach(function (C) {
      var d = Object.getOwnPropertyDescriptor(C.prototype, p); if (!d || !d.set) return;
      Object.defineProperty(C.prototype, p, { get: d.get, set: function (v) { d.set.call(this, px(v)); }, configurable: true });
    });
  });
  var sa = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (n, v) { if (/^(src|href|action)$/i.test(n)) v = px(v); return sa.call(this, n, v); };
})();

// ---- floating search bar (top right) ----
(function () {
  if (window.top !== window.self) return;
  function mount() {
    if (document.getElementById('__purl')) return;
    var host = document.createElement('div');
    host.id = '__purl';
    host.style.cssText = 'all:initial;position:fixed;top:10px;right:10px;z-index:2147483647';
    var root = host.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<style>*{box-sizing:border-box;font:14px system-ui,sans-serif}' +
      '.bar{display:flex;align-items:center;gap:4px;background:#181b22;border:1px solid #333845;border-radius:999px;padding:4px 4px 4px 6px;box-shadow:0 4px 20px #0008;opacity:.85;transition:opacity .15s}' +
      '.bar:hover,.bar:focus-within{opacity:1}form{display:flex;align-items:center}' +
      'input{width:220px;background:none;border:0;outline:0;color:#fff;padding:6px 4px}input::placeholder{color:#8a90a0}' +
      'button,a.ic{background:#4f7cff;color:#fff;border:0;border-radius:999px;padding:6px 14px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}' +
      'a.ic,button.ic{background:#262b38;padding:6px 10px;color:#dfe3ee}a.ic:hover,button.ic:hover{background:#343b4d}' +
      '.tab{display:none;width:34px;height:34px;border-radius:50%;background:#181b22;border:1px solid #333845;color:#8fa6ff;justify-content:center;align-items:center;padding:0;box-shadow:0 4px 20px #0008;opacity:.6}.tab:hover{opacity:1}' +
      ':host(.h) .bar{display:none}:host(.h) .tab{display:flex}</style>' +
      '<div class="bar"><a class="ic" href="/" title="Back to the home page">🏠</a>' +
      '<form action="/go"><input name="url" placeholder="Search DuckDuckGo or enter a URL" autocomplete="off"><button>Go</button></form>' +
      '<button class="ic" type="button" id="hide" title="Hide this bar">✕</button></div>' +
      '<button class="tab" type="button" id="show" title="Show the bar">◆</button>';
    var i = root.querySelector('input');
    i.value = window.__PROXY_BASE || '';
    i.addEventListener('focus', function () { i.select(); });
    function setHidden(h) { host.classList.toggle('h', h); try { localStorage.setItem('__purl_hidden', h ? '1' : ''); } catch (e) { } }
    ['click', 'submit'].forEach(function (ev) { root.addEventListener(ev, function () { window.__barNav = 1; setTimeout(function () { window.__barNav = 0; }, 800); }, true); });
    root.getElementById('hide').onclick = function () { setHidden(true); };
    root.getElementById('show').onclick = function () { setHidden(false); };
    try { if (localStorage.getItem('__purl_hidden') === '1') host.classList.add('h'); } catch (e) { }
    document.documentElement.appendChild(host);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();

// ---- catch links/forms the page creates with JavaScript (they never went through the HTML rewriter) ----
(function () {
  var B = window.__PROXY_BASE, wo = window.open;
  function px(u) {
    try {
      if (!u || /^(data:|blob:|javascript:|about:|mailto:|tel:|#)/i.test(u) || u.indexOf('/p/') === 0) return u;
      return '/p/' + encodeURIComponent(new URL(u, B).href);
    } catch (e) { return u; }
  }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button > 1) return;
    var a = null, path = e.composedPath ? e.composedPath() : [];
    for (var j = 0; j < path.length; j++) if (path[j] && path[j].id === '__purl') return;   // our own toolbar
    for (var i = 0; i < path.length; i++) { var n = path[i]; if (n && n.tagName && /^(A|AREA)$/.test(n.tagName) && n.hasAttribute('href')) { a = n; break; } }
    if (!a) a = e.target && e.target.closest && e.target.closest('a[href],area[href]');
    if (!a || a.hasAttribute('download')) return;
    var h = a.getAttribute('href'), t = px(h);
    if (!h || t === h) return;
    e.preventDefault();
    if (window.top === window.self && (a.target === '_blank' || a.target === '_new' || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) wo.call(window, t, '_blank');
    else location.href = t;
  }, true);
  document.addEventListener('submit', function (e) {
    var f = e.target; if (!f || !f.getAttribute) return;
    var act = f.getAttribute('action'); if (act === null || act === '') act = B;
    var t = px(act); if (t !== act || act === B) f.setAttribute('action', t);
  }, true);
})();

// ---- last line of defence: any navigation the page starts from JavaScript (location.href = ..., location.assign(...), redirects) ----
(function () {
  var B = window.__PROXY_BASE;
  function px(u) { try { return '/p/' + encodeURIComponent(new URL(u, B).href); } catch (e) { return u; } }
  if (window.navigation && navigation.addEventListener) {
    navigation.addEventListener('navigate', function (e) {
      try {
        if (!e.cancelable || e.hashChange || e.formData || window.__barNav) return;
        if (e.navigationType === 'traverse' || e.navigationType === 'reload') return;
        var u = new URL(e.destination.url);
        if (!/^https?:$/.test(u.protocol) || e.destination.sameDocument) return;
        var t;
        if (u.origin === location.origin) { if (u.pathname.indexOf('/p/') === 0) return; t = px(u.pathname + u.search + u.hash); }  // origin-relative link: it means "on the site you are viewing"
        else t = px(u.href);
        e.preventDefault();
        setTimeout(function () { location.href = t; }, 0);
      } catch (x) { }
    });
  }
  var fs = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    try { var act = this.getAttribute('action'); if (act === null || act === '') act = B; if (act.indexOf('/p/') !== 0 && !/^(javascript:|#)/i.test(act)) this.setAttribute('action', px(act)); } catch (x) { }
    return fs.call(this);
  };
})();

// ---- inside the Browse page's frame: say where we are, and obey its buttons and its hide key ----
(function () {
  if (window.top === window.self) return;
  var MAIN = window.__PROXY_MAIN || location.origin, hot = '';
  function tell() { try { window.parent.postMessage({ dusk: 'nav', url: window.__PROXY_BASE || '', title: document.title || '' }, MAIN); } catch (e) { } }
  tell();
  function watch() { tell(); var t = document.querySelector('title'); if (t && window.MutationObserver) new MutationObserver(tell).observe(t, { childList: true, characterData: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || e.origin !== MAIN || !e.data || e.data.dusk !== 'cmd') return;
    var op = e.data.op;
    if (op === 'back') history.back(); else if (op === 'forward') history.forward(); else if (op === 'reload') location.reload();
    else if (op === 'hush') [].forEach.call(document.querySelectorAll('video,audio'), function (m) { try { m.pause(); } catch (x) { } });
    else if (op === 'hotkey') hot = typeof e.data.key === 'string' ? e.data.key : '';
  });
  // only the one key combination the Browse page asked for is passed on: nothing else typed here leaves the page
  document.addEventListener('keydown', function (e) {
    if (!hot || e.repeat || /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code)) return;
    var k = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.metaKey ? 'Meta+' : '') + e.code;
    if (k !== hot) return;
    var n = e.target && e.target.tagName; if (/^(INPUT|TEXTAREA|SELECT)$/.test(n) && !(e.ctrlKey || e.altKey || e.metaKey)) return;
    e.preventDefault(); try { window.parent.postMessage({ dusk: 'panic' }, MAIN); } catch (x) { }
  }, true);
})();
