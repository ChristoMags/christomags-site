(function(){var N=__NAME__,$=function(i){return document.getElementById(i)};
function E(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function dur(ms){var m=Math.round(ms/60000);if(m<1)return ms>0?'<1 min':'0';if(m<60)return m+' min';return Math.floor(m/60)+' h '+(m%60)+' min'}
function ago(t){if(!t)return'never';var s=(Date.now()-t)/1000;return s<60?'just now':s<3600?Math.floor(s/60)+' min ago':s<86400?Math.floor(s/3600)+' h ago':Math.floor(s/86400)+' d ago'}
function when(t){return new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}
function B(n){return n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?Math.round(n/1e3)+' KB':n+' B'}
function kv(a,b){return '<div class="kv"><span class="mu">'+a+'</span><b>'+b+'</b></div>'}
function load(){fetch('/admin/api/user?name='+encodeURIComponent(N)).then(function(r){return r.json()}).then(function(j){if(j.error){$('top').textContent=j.error;return}
 $('stat').innerHTML='<span class="dot'+(j.online?' on':'')+'"></span>'+(j.online?'Online now':'Last seen '+ago(j.seen))+(j.doing?' · '+E(j.doing):'')+(j.ip?' · '+E(j.ip):'');
 var mx=Math.max.apply(null,j.days.map(function(d){return d.ms}).concat([1]));
 $('bars').innerHTML=j.days.slice(-14).map(function(d){return '<i class="'+(d.ms?'':'z')+'" style="height:'+Math.max(2,Math.round(d.ms/mx*100))+'%" title="'+d.day+': '+dur(d.ms)+'"></i>'}).join('');
 var t=j.totals;
 $('time').innerHTML=kv('Today',dur(t.today.ms))+kv('Last 7 days',dur(t.ms7))+kv('Last 30 days',dur(t.ms30));
 $('counts').innerHTML=kv('Chat messages (30 days)',t.chat30)+kv('DMs sent (30 days) <span class="mu">— count only</span>',t.dm30)+kv('YouTube videos (30 days)',t.yt30)+kv('YouTube today',j.ytUsed)+kv('Save storage used',B(j.storage));
 $('play').innerHTML=j.play.length?j.play.map(function(g){return kv(E(g.game.replace(/[-_]+/g,' ')),dur(g.ms))}).join(''):'<span class="mu">No game time yet.</span>';
 $('sess').innerHTML=j.sessions.length?'<table><thead><tr><th>Device</th><th>Address</th><th>Signed in</th><th>Last active</th><th></th></tr></thead><tbody>'+j.sessions.map(function(s){return '<tr><td>'+E(s.dev||'Unknown device')+'</td><td>'+E(s.ip||'')+'</td><td>'+(s.at?when(s.at):'—')+'</td><td>'+ago(s.seen)+'</td><td><button class="btn sec sm" data-so="'+E(s.sid)+'">Sign out</button></td></tr>'}).join('')+'</tbody></table>':'<span class="mu">Not signed in anywhere.</span>';
 document.querySelectorAll('[data-so]').forEach(function(b){b.onclick=function(){fetch('/admin/api/sessionout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:N,sid:b.dataset.so})}).then(load)}});
 var seen={},first=true,L=j.logins.slice().reverse().map(function(l){var nw=!seen[l.ip]&&!first;seen[l.ip]=1;first=false;return{l:l,nw:nw}}).reverse();
 $('logins').innerHTML=(j.ips24h>=3?'<div class="fl" style="margin:0 0 6px">⚠ '+j.ips24h+' different addresses in 24 hours (account may be shared)</div>':'')+(L.length?'<table><thead><tr><th>When</th><th>Address</th><th>Device</th><th>How</th></tr></thead><tbody>'+L.map(function(x){return '<tr><td>'+when(x.l.t)+'</td><td>'+E(x.l.ip)+(x.nw?'<span class="fl">new address</span>':'')+'</td><td>'+E(x.l.dev)+'</td><td class="mu">'+E(x.l.how||'')+'</td></tr>'}).join('')+'</tbody></table>':'<span class="mu">No logins recorded.</span>')})}
var before=0,KINDS=false;
function tl(reset){if(reset){before=0;$('tl').innerHTML=''}
 var q='user='+encodeURIComponent(N)+'&kind='+encodeURIComponent($('fk').value)+'&q='+encodeURIComponent($('fq').value)+(before?'&before='+before:'');
 $('exp').href='/admin/api/export?'+q.replace(/&before=\d+/,'');
 fetch('/admin/api/timeline?'+q).then(function(r){return r.json()}).then(function(j){
  if(!KINDS){KINDS=true;$('fk').innerHTML='<option value="">All types</option>'+j.kinds.map(function(k){return '<option>'+E(k)+'</option>'}).join('')}
  j.items.forEach(function(a){var d=document.createElement('div');d.innerHTML='<span class="mu">'+when(a.t)+'</span> &nbsp;<span class="k">'+E(a.k)+'</span> '+E(a.d);$('tl').appendChild(d);before=a.t});
  if(reset&&!j.items.length)$('tl').innerHTML='<span class="mu">Nothing recorded.</span>';$('more').style.display=j.more?'inline-block':'none'})}
$('fk').onchange=function(){tl(true)};var db;$('fq').oninput=function(){clearTimeout(db);db=setTimeout(function(){tl(true)},350)};$('more').onclick=function(){tl(false)};
load();tl(true);setInterval(load,15000)})()