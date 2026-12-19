(function(){if(window.siteConfirm)return;
var css=null;function style(){if(css||!document.head)return;css=document.createElement('style');css.textContent='@keyframes __dfi{from{opacity:0}to{opacity:1}}@keyframes __dpi{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}.__dbk{position:fixed;inset:0;background:rgba(5,7,12,.62);backdrop-filter:blur(3px);display:grid;place-items:center;z-index:2147483646;padding:16px;animation:__dfi .15s ease}.__dbx{background:#1b2030;color:#e9ecf5;border:1px solid #272d3f;border-radius:16px;box-shadow:0 20px 60px #000a;padding:20px;width:min(420px,100%);font:15px/1.45 system-ui,sans-serif;animation:__dpi .18s ease}.__dbx p{margin:0 0 16px;white-space:pre-wrap;overflow-wrap:anywhere}.__dbx input{width:100%;margin:0 0 16px;background:#10131c;border:1px solid #272d3f;color:#e9ecf5;border-radius:10px;padding:10px 12px;font:inherit;outline:0}.__dbx input:focus{border-color:#6d8dff}.__dbr{display:flex;gap:8px;justify-content:flex-end}.__dbr button{border:0;border-radius:10px;padding:9px 16px;font:600 14px system-ui,sans-serif;cursor:pointer;background:#6d8dff;color:#fff}.__dbr button.s{background:#272d3f;color:#e9ecf5}.__dbr button.d{background:#ff6b81;color:#1a0d11}.__dbr button:hover{filter:brightness(1.12)}@media(prefers-reduced-motion:reduce){.__dbk,.__dbx{animation:none}}';document.head.appendChild(css)}
var q=[],busy=false;
function next(){if(busy||!q.length)return;busy=true;var o=q.shift();style();
var bk=document.createElement('div');bk.className='__dbk';var bx=document.createElement('div');bx.className='__dbx';bx.setAttribute('role','dialog');bx.setAttribute('aria-modal','true');
var p=document.createElement('p');p.textContent=o.msg;bx.appendChild(p);var inp=null;
if(o.prompt){inp=document.createElement('input');inp.value=o.def||'';bx.appendChild(inp)}
var row=document.createElement('div');row.className='__dbr';var prev=document.activeElement;
function done(v){document.removeEventListener('keydown',key,true);bk.remove();if(prev&&prev.focus)try{prev.focus()}catch(e){}busy=false;o.res(v);next()}
var cb=null;if(!o.noCancel){cb=document.createElement('button');cb.type='button';cb.className='s';cb.textContent=o.cancel||'Cancel';cb.onclick=function(){done(o.prompt?null:false)};row.appendChild(cb)}
var ob=document.createElement('button');ob.type='button';ob.className=o.danger?'d':'';ob.textContent=o.ok||'OK';ob.onclick=function(){done(o.prompt?inp.value:true)};row.appendChild(ob);
bx.appendChild(row);bk.appendChild(bx);
bk.addEventListener('mousedown',function(e){if(e.target===bk)done(o.noCancel?true:(o.prompt?null:false))});
function key(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(o.noCancel?true:(o.prompt?null:false))}else if(e.key==='Enter'&&(!e.target||e.target.tagName!=='BUTTON')){e.preventDefault();e.stopPropagation();ob.click()}else if(e.key==='Tab'){var f=[].slice.call(bx.querySelectorAll('input,button'));var i=f.indexOf(document.activeElement);e.preventDefault();f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus()}}
document.addEventListener('keydown',key,true);(document.body||document.documentElement).appendChild(bk);(inp||ob).focus();if(inp)inp.select()}
function ask(o){return new Promise(function(res){o.res=res;q.push(o);if(document.body)next();else document.addEventListener('DOMContentLoaded',next)})}
window.siteConfirm=function(m,o){o=o||{};return ask({msg:String(m),ok:o.ok,cancel:o.cancel,danger:o.danger})};
window.sitePrompt=function(m,d){return ask({msg:String(m),def:d,prompt:true})};
window.siteAlert=function(m){return ask({msg:String(m),noCancel:true})};
window.alert=function(m){window.siteAlert(m)};
})();