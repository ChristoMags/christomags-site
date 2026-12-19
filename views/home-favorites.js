(function(){function p(u,b){return fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()})}
function done(j){var m=document.getElementById('fm');m.textContent=(j&&j.error)||'';if(j&&j.error)return false;softRefresh(['#favs','#hist']);return true}
document.addEventListener('click',function(e){var b=e.target.closest('#fa,#hc,[data-rm],[data-star]');if(!b)return;
if(b.id==='fa')p('/api/me/fav',{name:document.getElementById('fn').value,url:document.getElementById('fu').value}).then(function(j){if(done(j))document.getElementById('fn').value=document.getElementById('fu').value=''});
else if(b.id==='hc')p('/api/me/clearhistory',{}).then(done);
else if(b.dataset.rm)p('/api/me/unfav',{url:b.dataset.rm}).then(done);
else p('/api/me/fav',{url:b.dataset.star}).then(done)})})()
