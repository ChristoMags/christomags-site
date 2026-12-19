(function(){{{{postScript}}}
var b=document.getElementById('pb'),p=document.getElementById('pp2'),v=p.dataset.v,t=p.dataset.t,nw=document.getElementById('pnw');
b.onclick=function(){p.hidden=!p.hidden};
function bind(c){c.onchange=function(){pl({act:c.checked?'add':'remove',l:c.dataset.l,v:v,title:t}).then(function(j){if(j.error)c.checked=!c.checked})}}
p.querySelectorAll('[data-l]').forEach(bind);
// a new playlist is added to the list in place, so the video keeps playing
nw.onclick=function(){sitePrompt('Name your playlist').then(function(n){if(n)pl({act:'create',name:n}).then(function(j){if(j.ok)pl({act:'add',l:j.id,v:v,title:t}).then(function(a){var l=document.createElement('label'),c=document.createElement('input'),e=p.querySelector('p');l.className='ck';l.style.cssText='display:flex;gap:8px;padding:4px 0';c.type='checkbox';c.dataset.l=j.id;c.checked=!a.error;bind(c);l.append(c,' '+n.trim().slice(0,60));if(e)e.remove();p.insertBefore(l,nw)})})})};
var next={{{nextJs}}},vp=document.getElementById('vp'),ap=document.getElementById('ap');
if(ap){ap.checked=localStorage.getItem('autoplay')!=='0';ap.onchange=function(){localStorage.setItem('autoplay',ap.checked?'1':'0')}}
if(next)vp.addEventListener('ended',function(){setTimeout(function(){if(!ap||ap.checked)location.href=next},1200)})})()
