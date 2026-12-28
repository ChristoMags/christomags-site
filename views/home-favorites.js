(function(){function p(u,b){return fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()})}
function done(j){var m=document.getElementById('fm');m.textContent=(j&&j.error)||'';if(j&&j.error)return false;softRefresh(['#favs','#hist']);return true}
document.addEventListener('change',function(e){if(e.target.id==='hk')p('/api/me/keephistory',{on:e.target.checked}).then(function(){softRefresh(['#hist'])})});
document.addEventListener('click',function(e){var b=e.target.closest('#fa,#hc,[data-rm],[data-star]');if(!b)return;
if(b.id==='fa')p('/api/me/fav',{name:document.getElementById('fn').value,url:document.getElementById('fu').value}).then(function(j){if(done(j))document.getElementById('fn').value=document.getElementById('fu').value=''});
else if(b.id==='hc')p('/api/me/clearhistory',{}).then(done);
else if(b.dataset.rm)p('/api/me/unfav',{url:b.dataset.rm}).then(done);
else p('/api/me/fav',{url:b.dataset.star}).then(done)})})()

;(function(){var k=document.getElementById('pk');if(!k)return;var disp=function(c){return c.replace(/Key([A-Z])$/,'$1').replace(/Digit(\d)$/,'$1')},pend=k.dataset.key;k.value=disp(pend);
k.onkeydown=function(e){e.preventDefault();e.stopPropagation();if(/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code))return;pend=(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code;k.value=disp(pend)};
document.getElementById('ps').onclick=function(){var m=document.getElementById('pm');fetch('/api/me/panic',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:pend,url:document.getElementById('pw').value,direct:document.getElementById('pd').checked})}).then(function(r){return r.json()}).then(function(j){m.className=j.error?'bad':'ok';m.textContent=j.error||'Saved. Reload other open pages to use it.'})}})()
