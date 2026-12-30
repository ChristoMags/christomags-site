(function(){var C={{{cfgJs}}},on=false,ov=null,fr=null,pTitle='',saved='',icon=null;
var SB='allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-presentation',ORIGIN=C.content||location.origin;
function off(){return !!document.getElementById('bw')} // the Browse page has its own hide key; this script sits above the page, so it can only look once the page exists
function combo(e){if(/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code))return'';return(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code}
function host(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return u}}
function link(){return document.querySelector('link[rel~="icon"]')}
function build(){ov=document.createElement('div');ov.id='__hk';ov.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#fff;display:none';
fr=document.createElement('iframe');fr.setAttribute('sandbox',SB);fr.setAttribute('allow','fullscreen; autoplay; clipboard-write');fr.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff';fr.src=C.direct?C.url:C.sj?'/sj/frame':'/p/'+encodeURIComponent(C.url);ov.appendChild(fr);
if(C.direct){var z=document.createElement('div');z.title='Back';z.style.cssText='position:absolute;left:0;bottom:0;width:28px;height:28px;cursor:pointer;z-index:2';z.onclick=toggle;ov.appendChild(z)} // a site we cannot hear keys from: this corner brings the page back
document.body.appendChild(ov)}
function toggle(){on=!on;if(on){try{if(document.fullscreenElement)document.exitFullscreen()}catch(x){}if(!ov)build();[].forEach.call(document.querySelectorAll('video,audio'),function(m){try{m.pause()}catch(e){}});
saved=document.title;var l=link();icon=l?l.getAttribute('href'):null;document.title=pTitle||host(C.url);if(!l){l=document.createElement('link');l.rel='icon';document.head.appendChild(l)}l.href='data:,';ov.style.display='block'}
else{ov.style.display='none';document.title=saved;var l2=link();if(l2){if(icon===null)l2.remove();else l2.href=icon}try{if(G&&G.contentWindow)G.contentWindow.focus();else window.focus()}catch(e){}}}
document.addEventListener('keydown',function(e){if(e.repeat||!C.key||off()||combo(e)!==C.key)return;var f=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target&&e.target.isContentEditable;if(f&&!(e.ctrlKey||e.altKey||e.metaKey))return;e.preventDefault();toggle()},true);
var G=document.getElementById('g'); // the game frame on a game page: keys typed inside it are passed up by its own script
function sendHot(){try{if(G&&G.contentWindow)G.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:C.key},ORIGIN)}catch(x){}}
if(G)G.addEventListener('load',sendHot);
window.addEventListener('message',function(e){var d=e.data;if(off())return;if(G&&e.source===G.contentWindow&&e.origin===ORIGIN&&d&&typeof d==='object'){if(d.dusk==='ready')sendHot();else if(d.dusk==='panic')toggle();return}
if(!fr||e.source!==fr.contentWindow||e.origin!==ORIGIN||!d||typeof d!=='object')return;
if(d.dusk==='ready'){try{fr.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:C.key},ORIGIN);fr.contentWindow.postMessage({dusk:'cmd',op:'go',url:C.url},ORIGIN)}catch(x){}}
else if(d.dusk==='panic')toggle();else if(d.dusk==='nav'){pTitle=String(d.title||'').slice(0,100);if(on&&pTitle)document.title=pTitle;if(on)try{fr.focus();fr.contentWindow.focus()}catch(x){}try{fr.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:C.key},ORIGIN)}catch(x){}}});
})()
