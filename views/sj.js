(async function(){
var cfg={{{cfgJs}}},$=function(i){return document.getElementById(i)},st=$('st');
function say(t,bad){st.textContent=t;st.className=bad?'err':''}
function norm(v){v=v.trim();if(!v)return '';if(/^[a-z][a-z0-9+.-]*:\/\//i.test(v))return v;if(!/\s/.test(v)&&/^[^\/?#]+\.[a-z]{2,}([\/?#]|$)/i.test(v))return 'https://'+v;return 'https://duckduckgo.com/?q='+encodeURIComponent(v)}
$('home').href=cfg.main||'/';$('classic').href=(cfg.main||'/')+'browse?classic=1';
// ---- the hide key: covers the page with another site, and back (set it on the classic Browse page, Hide-key settings) ----
var PANIC=cfg.panic||{key:'',url:'',direct:false},pn=$('pn'),pf=null,on=false,pTitle='',saved={title:'',icon:null};
function host(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return u}}
function combo(e){if(/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code))return'';return(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code}
function setIcon(h){var l=document.querySelector('link[rel~="icon"]');if(!l&&h!==null){l=document.createElement('link');l.rel='icon';document.head.appendChild(l)}if(l){if(h===null)l.remove();else l.href=h}}
function mkPanic(){pf=document.createElement('iframe');pf.setAttribute('allow','fullscreen; autoplay; clipboard-write');pf.src=PANIC.direct?PANIC.url:'/sj/frame';pn.appendChild(pf);
  if(PANIC.direct){var z=document.createElement('i');z.title='Back';z.onclick=toggle;pn.appendChild(z)}}
function toggle(){on=!on;
  if(on){if(!pf)mkPanic();pn.hidden=false;saved.title=document.title;var l=document.querySelector('link[rel~="icon"]');saved.icon=l?l.getAttribute('href'):null;document.title=pTitle||host(PANIC.url);setIcon('data:,');try{pf.focus()}catch(e){}}
  else{pn.hidden=true;document.title=saved.title;if(saved.icon===null)setIcon(null);else setIcon(saved.icon);try{$('fr').contentWindow.focus()}catch(e){}}}
function onKey(e){if(e.repeat||!PANIC.key||combo(e)!==PANIC.key)return;var f=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);if(f&&!(e.ctrlKey||e.altKey||e.metaKey))return;e.preventDefault();toggle()}
document.addEventListener('keydown',onKey,true);
window.addEventListener('message',function(e){var d=e.data;if(!pf||e.source!==pf.contentWindow||!d||typeof d!=='object')return;
  if(d.dusk==='ready'){try{pf.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:PANIC.key},location.origin);pf.contentWindow.postMessage({dusk:'cmd',op:'go',url:PANIC.url},location.origin)}catch(x){}return}
  if(d.dusk==='panic')return toggle();
  if(d.dusk==='nav'){pTitle=String(d.title||'').slice(0,100);if(on&&pTitle)document.title=pTitle;try{pf.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:PANIC.key},location.origin)}catch(x){}}});
try{
  if(!('serviceWorker' in navigator))throw new Error('This browser has no service workers (needed for this page).');
  var reg=await navigator.serviceWorker.register('/sj/sw.js',{scope:'/sj/'});
  await navigator.serviceWorker.ready;
  var sw=reg.active||reg.waiting||reg.installing;
  var mod=await import('/sj/static/libcurl.mjs');
  var wsUrl=(location.protocol==='https:'?'wss://':'ws://')+location.host+'/sj/wisp/';
  var transport=new mod.default({wisp:wsUrl,websocket:wsUrl});
  if(transport.init)await transport.init();
  var C=$scramjetController;
  var controller=new C.Controller({serviceworker:sw,transport:transport,config:{prefix:'/sj/~/',scramjetPath:'/sj/static/scramjet.js',injectPath:'/sj/static/controller.inject.js',wasmPath:'/sj/static/scramjet.wasm'}});
  await controller.wait();
  var frame=controller.createFrame($('fr'));
  var go=function(v){var u=norm(v);if(!u)return;$('u').value=u;say('Loading '+u+'...');frame.go(u)};
  $('f').onsubmit=function(e){e.preventDefault();go($('u').value)};
  $('bk').onclick=function(){frame.back()};$('fw').onclick=function(){frame.forward()};$('rl').onclick=function(){frame.reload()};
  // hides ad boxes: the style sheet for the page's site goes into the page from here (the page's own scripts never see it)
  var adHost='',adStyle=null;
  function realUrl(){try{var m=/\/sj\/~\/[^\/]+\/[^\/]+\/(.+)$/.exec($('fr').contentWindow.location.pathname+$('fr').contentWindow.location.search);return m?decodeURIComponent(m[1]):''}catch(e){return ''}}
  function hideAds(){if(!cfg.adblock)return;var d;try{d=$('fr').contentDocument;if(!d||!d.head)return}catch(e){return}
    var h='';try{h=new URL(realUrl()).hostname}catch(e){}if(!h)return;
    fetch('/sj/cosmetic?h='+encodeURIComponent(h)).then(function(r){return r.text()}).then(function(css){try{var d2=$('fr').contentDocument;if(!d2||!d2.head||!css)return;var st=d2.createElement('style');st.setAttribute('data-dusk-ads','');st.textContent=css;d2.head.appendChild(st)}catch(e){}})}
  $('fr').addEventListener('load',function(){say('Ready');hideAds();try{$('fr').contentWindow.addEventListener('keydown',onKey,true)}catch(e){}});
  say('Ready');
  try{if(location.search)history.replaceState(null,'','/sj/')}catch(e){} // what you opened is not left in the address bar or the browser history
  if(cfg.start)go(cfg.start);else $('u').focus();
}catch(e){say('Could not start: '+(e&&e.message||e),true);console.error(e)}
})();
