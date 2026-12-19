(function(){{{{postScript}}}
function box(){return document.getElementById('pv')}
var go=function(j){if(j.ok)softRefresh(['#ph','#pv'])};
document.addEventListener('click',function(e){var b=e.target.closest('#pr,#pd,#pv [data-m],#pv [data-x]');if(!b)return;var L=box().dataset.l;
if(b.id==='pr')sitePrompt('New name',box().dataset.n).then(function(n){if(n)pl({act:'rename',l:L,name:n}).then(go)});
else if(b.id==='pd')siteConfirm('Delete this playlist?',{ok:'Delete',danger:1}).then(function(y){if(y)pl({act:'delete',l:L}).then(function(j){if(j.ok)location.href='/yt'})});
else if(b.dataset.m)pl({act:'move',l:L,v:b.parentNode.dataset.v,dir:b.dataset.m}).then(go);
else pl({act:'remove',l:L,v:b.parentNode.dataset.v}).then(go)})})()
