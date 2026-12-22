(function(){var cur=(document.getElementById('ann')||{dataset:{}}).dataset.h||'0';
function show(j){var old=document.getElementById('ann');if(!j.t){if(old)old.remove();cur='0';return}if(String(j.h)===cur&&old)return;cur=String(j.h);if(old)old.remove();
try{if(localStorage.getItem('ann'+j.h))return}catch(e){}
var a=document.createElement('div');a.id='ann';a.dataset.h=j.h;a.style.cssText='background:rgba(var(--acg),.16);border-bottom:1px solid var(--ac);padding:9px 16px;display:flex;gap:12px;align-items:center;flex:none;animation:slideDown .3s ease';
var i=document.createElement('span');i.innerHTML='<i class="ph ph-megaphone"></i>';var t=document.createElement('span');t.style.flex='1';t.textContent=j.t;var b=document.createElement('button');b.type='button';b.className='btn sec sm';b.textContent='Dismiss';
b.onclick=function(){try{localStorage.setItem('ann'+j.h,'1')}catch(e){}a.remove()};a.append(i,t,b);var hd=document.querySelector('header.top');if(hd)hd.after(a);else document.body.prepend(a)}
function poll(){if(document.hidden)return;fetch('/api/ann',{cache:'no-store',credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(j){if(j)show(j)}).catch(function(){})}
setInterval(poll,4000);document.addEventListener('visibilitychange',poll);window.addEventListener('focus',poll)})()