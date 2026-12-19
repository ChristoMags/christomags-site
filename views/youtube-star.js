// the ☆ on video thumbnails
document.addEventListener('click',function(e){var b=e.target.closest('[data-yfav]');if(!b)return;e.preventDefault();e.stopPropagation();
var v=b.dataset.yfav,on=!b.classList.contains('on');
fetch('/api/me/favvideo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:v,title:b.dataset.t,on:on})}).then(function(r){return r.json()}).then(function(j){if(j.error){siteAlert(j.error);return}
document.querySelectorAll('[data-yfav="'+v+'"]').forEach(function(x){x.classList.toggle('on',on);x.textContent=on?'★':'☆'});
if(document.getElementById('favv'))softRefresh(['#favv'])})});
