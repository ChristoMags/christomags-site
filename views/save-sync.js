(function(){
var GAME={{{gameJs}}},FILES={{{keysJs}}},API=location.origin+'/api/save/'+GAME,can=true;
if(!(navigator.storage&&navigator.storage.getDirectory))return;
var nativeGet=navigator.storage.getDirectory.bind(navigator.storage);
try{if(navigator.storage.persist)navigator.storage.persist().catch(function(){})}catch(e){}
function xhr(method,url,body,type){return new Promise(function(ok,no){var x=new XMLHttpRequest();x.open(method,url);x.withCredentials=true;if(type)x.responseType=type;x.onload=function(){ok(x)};x.onerror=function(){no(new Error('network'))};x.send(method==='PUT'?body:null)})}
function getMark(f){try{return JSON.parse(localStorage.getItem('sync:'+GAME+':'+f))||{}}catch(e){return {}}}
function setMark(f,file,ver){try{localStorage.setItem('sync:'+GAME+':'+f,JSON.stringify({k:file.size+':'+file.lastModified,v:ver}))}catch(e){}}
var sig=function(file){return file.size+':'+file.lastModified};
async function localFile(root,f){try{return await (await root.getFileHandle(f)).getFile()}catch(e){return null}}
var ready=(async function(){
  try{
    var root=await nativeGet();
    var r=await xhr('GET',API,null,'json');
    if(r.status!==200){can=false;return}
    var files=(r.response&&r.response.files)||{};
    for(var f in files){
      var lf=await localFile(root,f),mk=getMark(f),S=files[f].savedAt,pull=false;
      if(!lf||!lf.size)pull=true;                         // nothing (or an empty leftover) on this device
      else if(mk.v===S)pull=false;                         // server unchanged since this device last synced
      else if(mk.k===sig(lf))pull=true;                    // server changed, this device has no unsaved changes
      else pull=S>lf.lastModified;                         // both changed: newer one wins
      if(!pull)continue;
      var d=await xhr('GET',API+'/'+f,null,'arraybuffer');
      if(d.status!==200||!d.response||!d.response.byteLength)throw new Error('could not download '+f);
      var w=await (await root.getFileHandle(f,{create:true})).createWritable();await w.write(new Uint8Array(d.response));await w.close();
      setMark(f,await localFile(root,f),S);
    }
  }catch(e){can=false;console.warn('save sync: could not load your cloud save, so uploads are paused this visit',e)}
})();
navigator.storage.getDirectory=function(){return nativeGet().then(function(root){return ready.then(function(){return root})})};
var busy=false;
async function push(){
  if(!can)return 'off';if(busy)return 'busy';busy=true;var sent=0,failed=0;
  try{
    var root=await nativeGet();
    for(var i=0;i<FILES.length;i++){var f=FILES[i],lf=await localFile(root,f);
      if(!lf||!lf.size||getMark(f).k===sig(lf))continue;
      var r=await xhr('PUT',API+'/'+f,await lf.arrayBuffer());
      if(r.status===200){var ver=0;try{ver=JSON.parse(r.responseText).savedAt}catch(e){}setMark(f,lf,ver);sent++}
      else{failed++;console.warn('save sync: upload of '+f+' failed ('+r.status+')');if(r.status===403||r.status===401){can=false;busy=false;return 'off'}}
    }
  }catch(e){failed++;console.warn('save sync (push) failed',e)}
  busy=false;return failed?'error':sent?'saved':'nochange';
}
window.__syncPush=push;ready.then(function(){setInterval(push,10000)});
document.addEventListener('visibilitychange',function(){if(document.hidden)push()});
window.addEventListener('pagehide',push);
})();