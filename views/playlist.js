(function(){{{{postScript}}}
var box=document.getElementById('pv'),L=box.dataset.l,go=function(j){if(j.ok)location.reload()};
document.getElementById('pr').onclick=function(){sitePrompt('New name',box.dataset.n).then(function(n){if(n)pl({act:'rename',l:L,name:n}).then(go)})};
document.getElementById('pd').onclick=function(){siteConfirm('Delete this playlist?',{ok:'Delete',danger:1}).then(function(y){if(y)pl({act:'delete',l:L}).then(function(j){if(j.ok)location.href='/yt'})})};
box.querySelectorAll('[data-m]').forEach(function(b){b.onclick=function(){pl({act:'move',l:L,v:b.parentNode.dataset.v,dir:b.dataset.m}).then(go)}});
box.querySelectorAll('[data-x]').forEach(function(b){b.onclick=function(){pl({act:'remove',l:L,v:b.parentNode.dataset.v}).then(go)}})})()