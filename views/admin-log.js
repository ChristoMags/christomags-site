(function(){var $=function(i){return document.getElementById(i)},before=0;
function E(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function when(t){return new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}
function go(reset){if(reset){before=0;$('lg').innerHTML=''}
 fetch('/admin/api/adminlog?q='+encodeURIComponent($('q').value)+(before?'&before='+before:'')).then(function(r){return r.json()}).then(function(j){
  j.items.forEach(function(e){var d=document.createElement('div');d.innerHTML='<span class="mu">'+when(e.t)+'</span> &nbsp;<b>'+E(e.by)+'</b> <span class="k">'+E(e.a)+'</span> '+E(e.d);$('lg').appendChild(d);before=e.t});
  if(reset&&!j.items.length)$('lg').innerHTML='<span class="mu">Nothing recorded yet.</span>';$('more').style.display=j.more?'inline-block':'none'})}
var db;$('q').oninput=function(){clearTimeout(db);db=setTimeout(function(){go(true)},350)};$('more').onclick=function(){go(false)};go(true)})()