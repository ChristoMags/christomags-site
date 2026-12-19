(function(){{{{postScript}}}
var b=document.getElementById('pb'),p=document.getElementById('pp2'),v=p.dataset.v,t=p.dataset.t;
b.onclick=function(){p.hidden=!p.hidden};
p.querySelectorAll('[data-l]').forEach(function(c){c.onchange=function(){pl({act:c.checked?'add':'remove',l:c.dataset.l,v:v,title:t}).then(function(j){if(j.error)c.checked=!c.checked})}});
document.getElementById('pnw').onclick=function(){sitePrompt('Name your playlist').then(function(n){if(n)pl({act:'create',name:n}).then(function(j){if(j.ok)pl({act:'add',l:j.id,v:v,title:t}).then(function(){location.reload()})})})};
var next={{{nextJs}}},vp=document.getElementById('vp');if(next)vp.addEventListener('ended',function(){setTimeout(function(){location.href=next},1200)})})()