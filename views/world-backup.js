// Eaglercraft builds keep worlds in the browser (IndexedDB, rows keyed by a path like  .../worlds/<name>/level.dat ) and some builds
// have no export button. This adds a small "Worlds" tab that saves one world to a file, keeps it on the account (through the
// "Save files" bar of the page around the game) and puts it back. The file is our own simple format, not a real .epk.
// It looks through every database of this address, because the Eaglercraft versions keep their worlds in different ones.
(function(){
if(window.__duskWorlds)return;window.__duskWorlds=1;
var MAGIC='DUSKWLD2',_open=IDBFactory.prototype.open;
function req(r){return new Promise(function(ok,no){r.onsuccess=function(){ok(r.result)};r.onerror=function(){no(r.error)}})}
function openDb(name){return new Promise(function(ok,no){var r=_open.call(indexedDB,name);r.onerror=function(){no(r.error)};r.onsuccess=function(){ok(r.result)};r.onblocked=function(){no(new Error('blocked'))}})}
// a key is a string, or a one-item list when the store's keyPath is a list
function norm(k){return Array.isArray(k)&&k.length===1?k[0]:k}
function isBin(v){return v instanceof ArrayBuffer||ArrayBuffer.isView(v)}
function toBytes(v){return v instanceof ArrayBuffer?new Uint8Array(v):new Uint8Array(v.buffer,v.byteOffset,v.byteLength)}
var WORLD=/^((?:.*\/)?worlds\/)([^\/]+)\//i;

// Finds every world: {db, store, prefix, name, keys:[raw keys]}. info describes what was seen (shown when nothing is found).
function scan(){var groups={},info=[];
 return indexedDB.databases().then(function(l){var names=(l||[]).map(function(d){return d.name}).filter(Boolean),i=0;
  function next(){if(i>=names.length)return;var n=names[i++];
   return openDb(n).then(function(db){var sn=[].slice.call(db.objectStoreNames);if(!sn.length){db.close();return}
    var tx=db.transaction(sn),jobs=sn.map(function(s){return req(tx.objectStore(s).getAllKeys()).then(function(keys){
     info.push(n+' / '+s+': '+keys.length+' keys'+(keys.length?', e.g. '+String(norm(keys[0])).slice(0,60):''));
     keys.forEach(function(k){var p=norm(k);if(typeof p!=='string')return;var m=WORLD.exec(p);if(!m)return;
      var id=n+'|'+s+'|'+m[1]+'|'+m[2],g=groups[id]||(groups[id]={db:n,store:s,prefix:m[1],name:m[2],keys:[]});g.keys.push(k)})})});
    return Promise.all(jobs).then(function(){db.close()})}).catch(function(){info.push(n+': could not open')}).then(next)}
  return next()}).then(function(){return {groups:Object.keys(groups).map(function(k){return groups[k]}),info:info}})}

function exportWorld(g){return openDb(g.db).then(function(db){var tx=db.transaction(g.store),st=tx.objectStore(g.store);
 return Promise.all(g.keys.map(function(k){return req(st.get(k)).then(function(v){return {k:k,v:v}})})).then(function(rows){db.close();
  var te=new TextEncoder(),parts=[te.encode(MAGIC)],n=new Uint32Array(1);n[0]=rows.length;parts.push(n.slice());
  rows.forEach(function(r){var bin=null,field=null,rest=r.v;
   if(isBin(r.v)){bin=toBytes(r.v);field=''}
   else if(r.v&&typeof r.v==='object'){rest={};for(var f in r.v){if(isBin(r.v[f])&&bin===null){bin=toBytes(r.v[f]);field=f}else rest[f]=r.v[f]}}
   var h=te.encode(JSON.stringify({d:g.db,s:g.store,k:r.k,r:field===''?null:rest,b:field})),b=bin||new Uint8Array(0),hd=new Uint32Array(2);hd[0]=h.length;hd[1]=b.length;parts.push(hd.slice(),h,b)});
  return {blob:new Blob(parts,{type:'application/octet-stream'}),count:rows.length}})})}

function parse(buf){var u=new Uint8Array(buf),dv=new DataView(buf),td=new TextDecoder(),o=12,rows=[];
 if(u.length<12||td.decode(u.subarray(0,8))!==MAGIC)throw new Error('not a world file made by this tool');
 var cnt=dv.getUint32(8,true);
 for(var i=0;i<cnt;i++){var hl=dv.getUint32(o,true),dl=dv.getUint32(o+4,true);o+=8;var h=JSON.parse(td.decode(u.subarray(o,o+hl)));o+=hl;h.data=buf.slice(o,o+dl);o+=dl;
  if(typeof h.d!=='string'||typeof h.s!=='string'||!WORLD.test(String(norm(h.k)))||String(norm(h.k)).indexOf('..')>=0)throw new Error('bad entry in file');rows.push(h)}
 return rows}
function importRows(rows){var by={};rows.forEach(function(r){(by[r.d+'|'+r.s]||(by[r.d+'|'+r.s]=[])).push(r)});
 return Promise.all(Object.keys(by).map(function(id){var list=by[id];return openDb(list[0].d).then(function(db){
  if(!db.objectStoreNames.contains(list[0].s)){db.close();throw new Error('this game has no storage called '+list[0].s+' - is the file from the same game version?')}
  return new Promise(function(ok,no){var t=db.transaction(list[0].s,'readwrite'),st=t.objectStore(list[0].s);
   list.forEach(function(r){var v;if(r.b===null)v=r.r;else if(r.b==='')v=r.data;else{v=Object.assign({},r.r);v[r.b]=r.data}
    if(st.keyPath!==null)st.put(v);else st.put(v,r.k)});
   t.oncomplete=function(){db.close();ok()};t.onerror=t.onabort=function(){db.close();no(t.error||new Error('write failed'))}})})}))}

// The page around the game (it can reach the account, this page cannot) answers these. Without it (no Save files button, or the game opened on its own) we fall back to plain files.
var pend={};
window.addEventListener('message',function(e){var d=e.data;if(e.source!==window.parent||!d||d.dusk!=='ws'||!pend[d.re])return;var p=pend[d.re];delete pend[d.re];clearTimeout(p.t);p.ok(d)});
function rpc(op,extra,ms){return new Promise(function(ok,no){if(window.parent===window)return no(new Error('standalone'));
 var id=Math.random().toString(36).slice(2),m={dusk:'ws',op:op,id:id},tr=[];for(var k in extra)m[k]=extra[k];if(m.data)tr.push(m.data);
 pend[id]={ok:ok,t:setTimeout(function(){delete pend[id];no(new Error('timeout'))},ms||700)};
 try{window.parent.postMessage(m,'*',tr)}catch(x){delete pend[id];no(x)}})}
var online=false,groups=[];
function B(n){return n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?Math.round(n/1e3)+' KB':n+' B'}

var tab=document.createElement('div');
tab.style.cssText='position:fixed;top:0;right:12px;z-index:2147483646;font:12px system-ui,sans-serif;color:#fff';
var btn=document.createElement('button');btn.textContent='Worlds';
btn.style.cssText='background:rgba(20,20,28,.55);color:#fff;border:1px solid rgba(255,255,255,.25);border-top:0;border-radius:0 0 8px 8px;padding:2px 10px;font:inherit;cursor:pointer;opacity:.45';
btn.onmouseenter=function(){btn.style.opacity=1};btn.onmouseleave=function(){if(!panel.style.display||panel.style.display==='none')btn.style.opacity=.45};
var panel=document.createElement('div');
panel.style.cssText='display:none;margin-top:4px;width:290px;max-height:80vh;overflow:auto;background:rgba(20,20,28,.94);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:10px;box-shadow:0 8px 30px rgba(0,0,0,.5)';
function mk(t,css,txt){var e=document.createElement(t);if(css)e.style.cssText=css;if(txt!=null)e.textContent=txt;return e}
var BS='background:#2d2d3a;color:#fff;border:1px solid #555;border-radius:6px;padding:5px 10px;margin:0 6px 6px 0;font:inherit;cursor:pointer';
var sel=mk('select','width:100%;margin-bottom:8px;background:#111;color:#fff;border:1px solid #444;border-radius:6px;padding:4px');
var bs=mk('button',BS,'Save to my account'),bx=mk('button',BS,'Download file'),bi=mk('button',BS,'Import from file...'),
    list=mk('div','margin-top:6px'),msg=mk('div','margin-top:6px;color:#ccc;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere'),file=mk('input');
file.type='file';file.style.display='none';file.setAttribute('data-dusk-raw','1');
panel.append(sel,bs,bx,bi,list,msg,file);tab.append(btn,panel);
function say(t){msg.textContent=t}
function cur(){return groups[+sel.value]}
function worlds(){return scan().then(function(r){groups=r.groups;sel.innerHTML='';
 groups.forEach(function(g,i){var o=mk('option',null,g.name+' ('+g.keys.length+' files)');o.value=i;sel.appendChild(o)});
 if(!groups.length)say('No worlds found.\n'+r.info.slice(0,10).join('\n'));return groups.length})}
function fileName(g){return g.name.replace(/[^\w .()+-]/g,'_').slice(0,70)+'.dusk-world'}
function accountList(){list.textContent='';if(!online)return Promise.resolve();
 return rpc('list').then(function(r){if(!r.ok){list.append(mk('div','color:#f99',r.error||'Account saves are not available'));return}
  var fs=(r.files||[]).filter(function(f){return /\.dusk-world$/.test(f.name)});
  list.append(mk('div','color:#9aa;margin-bottom:4px',fs.length?'Saved on your account:':'Nothing saved on your account yet.'));
  fs.forEach(function(f){var row=mk('div','display:flex;align-items:center;gap:6px;margin:3px 0'),nm=mk('div','flex:1;min-width:0;overflow-wrap:anywhere',f.name.replace(/\.dusk-world$/,'')+' - '+B(f.size)),
   go=mk('button',BS+';margin:0','Import');go.onclick=function(){say('Loading '+f.name+'...');
    rpc('get',{name:f.name},600000).then(function(g){if(!g.ok)throw new Error(g.error);return applyBuffer(g.data)}).catch(function(e){say('Import failed: '+e.message)})};
   row.append(nm,go);list.append(row)})}).catch(function(){list.textContent=''})}
function applyBuffer(buf){var rows=parse(buf);return importRows(rows).then(function(){say('Imported '+rows.length+' files. Reload the page to see the world.');return worlds()})}
function refresh(){say('Looking for worlds...');
 var ping=rpc('ping').then(function(){online=true},function(){online=false});
 return ping.then(function(){bs.style.display=online?'':'none';return worlds()}).then(function(n){
  if(n)say('Pick a world, then save it. Leave the world to the menu first so the game has written it.')}).catch(function(e){say(e.message)}).then(accountList)}
btn.onclick=function(){var open=panel.style.display==='none'||!panel.style.display;panel.style.display=open?'block':'none';btn.style.opacity=open?1:.45;if(open){if(document.exitPointerLock)document.exitPointerLock();refresh()}};
bs.onclick=function(){var g=cur();if(!g){say('Pick a world first.');return}say('Saving to your account...');
 exportWorld(g).then(function(r){return r.blob.arrayBuffer().then(function(buf){return rpc('put',{name:fileName(g),data:buf},600000)}).then(function(a){
  if(!a.ok)throw new Error(a.error);say((a.replaced?'Replaced ':'Saved ')+a.name+' on your account ('+r.count+' files).');return accountList()})}).catch(function(e){say('Save failed: '+e.message)})};
bx.onclick=function(){var g=cur();if(!g){say('Pick a world first.');return}say('Exporting...');
 exportWorld(g).then(function(r){var a=document.createElement('a');a.href=URL.createObjectURL(r.blob);a.download=fileName(g);a.setAttribute('data-dusk-raw','1');document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},4000);say('Downloaded '+r.count+' files ('+Math.round(r.blob.size/1024)+' KB).')}).catch(function(e){say('Export failed: '+e.message)})};
bi.onclick=function(){file.value='';file.click()};
file.onchange=function(){var f=file.files[0];if(!f)return;say('Reading...');f.arrayBuffer().then(applyBuffer).catch(function(e){say('Import failed: '+e.message)})};
// The game rewrites the page when it starts, which would drop the tab: put it back whenever it is gone.
function mount(){if(!tab.isConnected)(document.body||document.documentElement).appendChild(tab)}
mount();new MutationObserver(mount).observe(document,{childList:true,subtree:true});setInterval(mount,1500);
})();
