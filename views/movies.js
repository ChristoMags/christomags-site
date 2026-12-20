(function(){
var root=document.getElementById('mvr'),dir=root.dataset.dir,E=encodeURIComponent,uploading=false;
function $(i){return document.getElementById(i)}
function answer(r){return r.json().catch(function(){return{error:'The server said '+r.status}}).then(function(j){if(!r.ok&&!j.error)j.error='The server said '+r.status;return j})}
function refresh(){return softRefresh(['#mvl'])}

// movie requests
$('mrGo').onclick=function(){var m=$('mrM');fetch('/api/me/movierequest',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:$('mrT').value,link:$('mrL').value})}).then(answer).then(function(j){if(j.error){m.className='bad';m.textContent=j.error}else{$('mrT').value=$('mrL').value='';m.className='ok';m.textContent='Sent ✓';softRefresh(['#mrl'])}})};

document.addEventListener('click',function(e){if(e.target.id!=='mc')return;siteConfirm('Clear your movie history?',{ok:'Clear'}).then(function(y){if(y)fetch('/api/me/clearmovies',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(function(){softRefresh(['#mvh'])})})});

// check back while something is converting
setInterval(function(){if(!uploading&&!document.hidden&&document.querySelector('#mvl [data-busy]'))refresh()},8000);

if(!$('upF'))return; // the rest is for admins
var PIECE=20e6,thumbFor='';
function sendFile(file,name,note){
 var off=0;
 function next(){
  note(Math.floor(off/file.size*100));
  return fetch('/yt/movies/upload?d='+E(dir)+'&n='+E(name)+'&off='+off+'&size='+file.size,{method:'PUT',body:file.slice(off,off+PIECE)}).then(answer).then(function(j){if(j.error)throw new Error(j.error);if(j.done)return;off=j.have;return next()})}
 return next()
}
function sendAll(files){
 var list=[].filter.call(files,function(f){return /\.(mp4|mkv|png|jpe?g|srt|vtt)$/i.test(f.name)}),m=$('upM'),bad=[],i=0;
 if(uploading)return;
 if(!list.length){m.textContent='No videos or pictures in there.';return}
 uploading=true;
 (function step(){
  if(i>=list.length){uploading=false;m.textContent=(list.length-bad.length)+' of '+list.length+' uploaded.'+(bad.length?'\n'+bad.join('\n'):'');refresh();return}
  var f=list[i++],name=f.webkitRelativePath||f.name;
  sendFile(f,name,function(p){m.textContent='Uploading '+i+' of '+list.length+': '+name+' ('+p+'%). Keep this page open.'}).catch(function(e){bad.push(name+': '+e.message)}).then(step)
 })()
}
window.addEventListener('beforeunload',function(e){if(uploading){e.preventDefault();e.returnValue=''}});
$('upF').onclick=function(){$('inF').click()};
$('upD').onclick=function(){$('inD').click()};
$('inF').onchange=$('inD').onchange=function(){sendAll(this.files);this.value=''};
$('inT').onchange=function(){var f=this.files[0];this.value='';if(!f)return;
 fetch('/yt/movies/setthumb?f='+E(thumbFor),{method:'PUT',body:f}).then(answer).then(function(j){if(j.error)alert(j.error);else refresh()})};
root.addEventListener('click',function(e){
 var t=e.target.closest('[data-thumb]');if(t){thumbFor=t.dataset.thumb;$('inT').click();return}
 var d=e.target.closest('[data-del]');if(!d)return;
 siteConfirm('Delete "'+d.dataset.del+'" from the computer? This cannot be undone.',{ok:'Delete',danger:true}).then(function(y){if(!y)return;
  fetch('/yt/movies/delete',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({f:d.dataset.del})}).then(answer).then(function(j){if(j.error)alert(j.error);refresh()})})
});
})();
