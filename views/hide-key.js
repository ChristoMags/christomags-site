(function(){if(document.getElementById('bw'))return;var C={{{cfgJs}}},on=false,ov=null,fr=null,pTitle='',saved='',icon=null;
var SB='allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-presentation',ORIGIN=C.content||location.origin;
function combo(e){if(/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code))return'';return(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code}
function host(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return u}}
function link(){return document.querySelector('link[rel~="icon"]')}
function build(){ov=document.createElement('div');ov.id='__hk';ov.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#fff;display:none';
fr=document.createElement('iframe');fr.setAttribute('sandbox',SB);fr.setAttribute('allow','fullscreen; autoplay; clipboard-write');fr.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff';fr.src=C.direct?C.url:'/p/'+encodeURIComponent(C.url);ov.appendChild(fr);
if(C.direct){var z=document.createElement('div');z.title='Back';z.style.cssText='position:absolute;left:0;bottom:0;width:28px;height:28px;cursor:pointer;z-index:2';z.onclick=toggle;ov.appendChild(z)} // a site we cannot hear keys from: this corner brings the page back
document.body.appendChild(ov)}
function toggle(){on=!on;if(on){if(!ov)build();[].forEach.call(document.querySelectorAll('video,audio'),function(m){try{m.pause()}catch(e){}});
saved=document.title;var l=link();icon=l?l.getAttribute('href'):null;document.title=pTitle||host(C.url);if(!l){l=document.createElement('link');l.rel='icon';document.head.appendChild(l)}l.href='data:,';ov.style.display='block';try{fr.focus()}catch(e){}}
else{ov.style.display='none';document.title=saved;var l2=link();if(l2){if(icon===null)l2.remove();else l2.href=icon}try{window.focus()}catch(e){}}}
document.addEventListener('keydown',function(e){if(e.repeat||!C.key||combo(e)!==C.key)return;var f=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target&&e.target.isContentEditable;if(f&&!(e.ctrlKey||e.altKey||e.metaKey))return;e.preventDefault();toggle()},true);
window.addEventListener('message',function(e){var d=e.data;if(!fr||e.source!==fr.contentWindow||e.origin!==ORIGIN||!d||typeof d!=='object')return;
if(d.dusk==='panic')toggle();else if(d.dusk==='nav'){pTitle=String(d.title||'').slice(0,100);if(on&&pTitle)document.title=pTitle;try{fr.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:C.key},ORIGIN)}catch(x){}}});
})()
