(function(){var C={{{cfgJs}}},CONTENT=C.content||location.origin,PANIC=C.panic,FAVS=C.favs||[];
var SB='allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-presentation',AL='fullscreen; autoplay; clipboard-write; gamepad';
var $=function(i){return document.getElementById(i)},U=$('bu'),E=$('be'),X=$('bx'),T=$('bt'),PN=$('bn'),M=$('bm'),POP=$('bp'),STAR=$('bs');
var tabs=[],cur=null,N=0,pf=null,pTitle='',on=false,saved={title:'',icon:null};
function target(raw){raw=raw.trim();if(!raw)return'';if(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw))return raw;if(/^[\w.-]+\.\w{2,}(\/|$|:)/.test(raw))return'https://'+raw;return'https://duckduckgo.com/?q='+encodeURIComponent(raw)}
function host(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return u}}
function mkFrame(src){var f=document.createElement('iframe');f.setAttribute('sandbox',SB);f.setAttribute('allow',AL);if(src)f.src='/p/'+encodeURIComponent(src);return f}
function mkPanic(){pf=mkFrame(PANIC.direct||C.sj?'':PANIC.url);if(PANIC.direct)pf.src=PANIC.url;else if(C.sj)pf.src='/sj/frame';PN.appendChild(pf);if(PANIC.direct){var z=document.createElement('div');z.title='Back';z.style.cssText='position:absolute;left:0;bottom:0;width:28px;height:28px;cursor:pointer;z-index:2';z.onclick=toggle;PN.appendChild(z);pf.z=z}}
function dropPanic(){if(pf){pf.remove();if(pf.z)pf.z.remove();pf=null;pTitle=''}}
function post(f,m){try{f.contentWindow.postMessage(m,CONTENT)}catch(e){}}
// ---- tabs: each one is its own frame, so switching keeps every page as it was ----
function addTab(url){var t={id:++N,f:mkFrame(''),url:'',title:''};t.f.hidden=true;X.appendChild(t.f);tabs.push(t);pick(t);if(url)load(t,url);return t}
function load(t,raw){var u=target(raw);if(!u)return;t.url=u;t.title=host(u);
  if(C.sj){if(t.ready)post(t.f,{dusk:'cmd',op:'go',url:u});else{t.pending=u;if(!t.booted){t.booted=true;t.f.src='/sj/frame'}}} // Scramjet: the frame page starts once, then is told where to go
  else t.f.src='/p/'+encodeURIComponent(u);pick(t)}
function pick(t){cur=t;tabs.forEach(function(x){x.f.hidden=x!==t||!x.url});E.hidden=!!t.url;U.value=t.url;draw();if(!t.url&&!on)U.focus()}
function closeTab(t){var i=tabs.indexOf(t);tabs.splice(i,1);t.f.remove();if(!tabs.length)return addTab('');if(cur===t)pick(tabs[Math.min(i,tabs.length-1)]);else draw()}
function draw(){T.textContent='';tabs.forEach(function(t){var d=document.createElement('div');d.className='bt'+(t===cur?' on':'');var s=document.createElement('span');s.textContent=t.title||'New tab';var x=document.createElement('b');x.textContent='\u00d7';x.title='Close tab';
d.onclick=function(e){if(e.target===x)closeTab(t);else pick(t)};d.onauxclick=function(e){if(e.button===1)closeTab(t)};d.appendChild(s);d.appendChild(x);T.appendChild(d)});
var n=document.createElement('button');n.className='btn sec sm bnew';n.type='button';n.title='New tab';n.innerHTML='<i class="ph ph-plus"></i>';n.onclick=function(){addTab('')};T.appendChild(n);star()}
// ---- favorites bar and the star ----
var norm=function(u){try{return new URL(u).href}catch(e){return u}};
function isFav(u){u=norm(u);return FAVS.some(function(f){return f.url===u})}
function star(){if(!C.save)return;STAR.hidden=false;var f=cur&&cur.url&&isFav(cur.url);STAR.innerHTML='<i class="ph ph-star'+(f?'-fill':'')+'"></i>';STAR.title=f?'Remove from favorites':'Add to favorites';STAR.disabled=!(cur&&cur.url);
M.textContent='';M.hidden=!FAVS.length;FAVS.forEach(function(f){var b=document.createElement('button');b.type='button';b.className='btn sec sm';b.textContent=f.name;b.title=f.url;b.onclick=function(){load(cur||addTab(''),f.url)};M.appendChild(b)})}
function api(u,b){return fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()})}
STAR.onclick=function(){if(!cur||!cur.url)return;var u=norm(cur.url);if(isFav(u))api('/api/me/unfav',{url:u}).then(function(){FAVS=FAVS.filter(function(f){return f.url!==u});star()});
else api('/api/me/fav',{name:cur.title||host(u),url:u}).then(function(j){if(j&&!j.error){FAVS.push({name:(cur.title||host(u)).slice(0,30),url:u});star()}else alert(j&&j.error||'Could not add that')})};
// ---- the hide key ----
var disp=function(k){return k.replace(/Key([A-Z])$/,'$1').replace(/Digit(\d)$/,'$1')};
function combo(e){if(/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code))return'';return(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code}
function setIcon(h){var l=document.querySelector('link[rel~="icon"]');if(!l&&h!==null){l=document.createElement('link');l.rel='icon';document.head.appendChild(l)}if(l){if(h===null){l.remove()}else l.href=h}}
function hush(){tabs.forEach(function(t){post(t.f,{dusk:'cmd',op:'hush'})})}
function toggle(){on=!on;if(on){hush();POP.hidden=true;if(!pf)mkPanic();PN.hidden=false;saved.title=document.title;var l=document.querySelector('link[rel~="icon"]');saved.icon=l?l.getAttribute('href'):null;document.title=pTitle||host(PANIC.url);setIcon('data:,');try{pf.focus()}catch(e){}}
else{PN.hidden=true;document.title=saved.title;if(saved.icon===null)setIcon(null);else setIcon(saved.icon);if(cur&&cur.url){try{cur.f.focus()}catch(e){}}}}
document.addEventListener('keydown',function(e){if(e.target===$('pk')||e.repeat||!PANIC.key||combo(e)!==PANIC.key)return;var f=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);if(f&&!(e.ctrlKey||e.altKey||e.metaKey))return;e.preventDefault();toggle()},true);
// ---- the settings box ----
var pend='';
if(C.save){$('bg').hidden=false;$('bg').onclick=function(){POP.hidden=!POP.hidden;if(!POP.hidden){pend=PANIC.key;$('pk').value=disp(pend);$('pw').value=PANIC.url;$('pd').checked=!!PANIC.direct;$('pm').textContent=''}};$('pc').onclick=function(){POP.hidden=true};
$('pk').onkeydown=function(e){e.preventDefault();e.stopPropagation();var k=combo(e);if(k){pend=k;this.value=disp(k)}};
$('ps').onclick=function(){api('/api/me/panic',{key:pend,url:$('pw').value,direct:$('pd').checked}).then(function(j){if(j&&j.error){$('pm').textContent=j.error;return}var u;try{u=new URL($('pw').value).href}catch(e){u=PANIC.url}PANIC={key:pend,url:u,direct:$('pd').checked};dropPanic();POP.hidden=true;tabs.forEach(tellKey)})}}
function tellKey(t){post(t.f,{dusk:'cmd',op:'hotkey',key:PANIC.key})}
// ---- what the frames tell us (they are on another address, so this is the only way to see them) ----
window.addEventListener('message',function(e){var d=e.data;if(e.origin!==CONTENT||!d||typeof d!=='object')return;
if(d.dusk==='panic'&&(e.source===(pf&&pf.contentWindow)||tabs.some(function(t){return t.f.contentWindow===e.source})))return toggle();
if(d.dusk==='ready'&&pf&&e.source===pf.contentWindow){post(pf,{dusk:'cmd',op:'hotkey',key:PANIC.key});post(pf,{dusk:'cmd',op:'go',url:PANIC.url});return}
if(d.dusk==='ready'){var rt=tabs.filter(function(x){return x.f.contentWindow===e.source})[0];if(rt){rt.ready=true;tellKey(rt);if(rt.pending){var pu=rt.pending;rt.pending='';post(rt.f,{dusk:'cmd',op:'go',url:pu})}}return}
if(d.dusk!=='nav'||typeof d.url!=='string')return;
if(pf&&e.source===pf.contentWindow){pTitle=String(d.title||'').slice(0,100);if(on&&pTitle)document.title=pTitle;post(pf,{dusk:'cmd',op:'hotkey',key:PANIC.key});return}
var t=tabs.filter(function(x){return x.f.contentWindow===e.source})[0];if(!t)return;
t.url=d.url;t.title=String(d.title||'').slice(0,100)||host(d.url);if(t===cur)U.value=d.url;draw();post(t.f,{dusk:'cmd',op:'hotkey',key:PANIC.key})});
$('bgo').onsubmit=function(e){e.preventDefault();if(!U.value.trim())return;load(cur||addTab(''),U.value)};
function cmd(op){if(cur&&cur.url)post(cur.f,{dusk:'cmd',op:op})}
if(C.sj){$('bj').href='/browse?classic=1';$('bj').textContent='Classic';$('bj').title='Switch to the older proxy (this tab bar then uses it)'}else{$('bj').href='/browse';$('bj').textContent='Scramjet';$('bj').title='Switch to the Scramjet engine (works better with heavy sites)'}
$('bb').onclick=function(){cmd('back')};$('bf').onclick=function(){cmd('forward')};$('br').onclick=function(){cmd('reload')};
function bar(h){document.body.classList.toggle('bhide',h);$('bs2').hidden=!h;POP.hidden=true;try{localStorage.setItem('browseBarHidden',h?'1':'')}catch(e){}}
$('bh').onclick=function(){bar(true)};$('bs2').onclick=function(){bar(false)};
try{if(localStorage.getItem('browseBarHidden'))bar(true)}catch(e){}
try{history.replaceState(null,'','/browse')}catch(e){}
addTab(C.start||'');
if(PANIC.url)setTimeout(function(){if(!pf)mkPanic()},1500);
})()
