// Runs inside a game that keeps its saves as files (the games in FILE_GAMES). The game's own "export" and "import" buttons
// then use the account's "Save files" instead of the computer's Downloads folder and file dialog:
//   - a download the game starts (an <a download> pointing at a blob) is uploaded to the account instead
//   - a file picker the game opens (<input type=file>) is replaced by a list of the account's files, with a "this device" choice
// The page around the game (it can reach the account, this page cannot) answers over postMessage. When it does not answer
// (guest, no saves permission, game opened on its own) nothing changes and the browser's normal download and picker are used.
(function(){
if(window.__duskBridge||window.parent===window)return;window.__duskBridge=1;
var pend={},online=false,tries=0;
window.addEventListener('message',function(e){var d=e.data;if(e.source!==window.parent||!d||d.dusk!=='ws'||!pend[d.re])return;var p=pend[d.re];delete pend[d.re];clearTimeout(p.t);p.ok(d)});
function rpc(op,extra,ms){return new Promise(function(ok,no){
 var id=Math.random().toString(36).slice(2),m={dusk:'ws',op:op,id:id},tr=[];for(var k in extra)m[k]=extra[k];if(m.data)tr.push(m.data);
 pend[id]={ok:ok,t:setTimeout(function(){delete pend[id];no(new Error('timeout'))},ms||800)};
 try{window.parent.postMessage(m,'*',tr)}catch(x){delete pend[id];no(x)}})}
function ping(){if(online||tries>12)return;tries++;rpc('ping').then(function(r){if(r&&r.ok)online=true},function(){}).then(function(){if(!online)setTimeout(ping,tries<4?800:3000)})}
ping();

var toastEl=null,toastT=0;
function toast(t,bad){if(!toastEl){toastEl=document.createElement('div');toastEl.style.cssText='position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483647;max-width:86vw;padding:9px 16px;border-radius:10px;font:14px system-ui,sans-serif;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.5);pointer-events:none'}
 toastEl.style.background=bad?'#7a2630':'#1f3a2a';toastEl.textContent=t;(document.body||document.documentElement).appendChild(toastEl);clearTimeout(toastT);toastT=setTimeout(function(){toastEl.remove()},4500)}

// ---- downloads -> account ----
var origClick=HTMLAnchorElement.prototype.click,origDispatch=EventTarget.prototype.dispatchEvent;
function ours(a){return a instanceof HTMLAnchorElement&&a.hasAttribute('download')&&!a.hasAttribute('data-dusk-raw')&&/^(blob|data):/i.test(a.href)}
function plain(a){a.setAttribute('data-dusk-raw','1');origClick.call(a)}
function take(a){var name=(a.getAttribute('download')||'').trim()||'save';
 toast('Saving '+name+' to your account...');
 fetch(a.href).then(function(r){return r.arrayBuffer()}).then(function(buf){return rpc('put',{name:name,data:buf},600000)}).then(function(r){
  if(!r.ok)throw new Error(r.error||'failed');toast('Saved '+(r.name||name)+' to your account');
 }).catch(function(e){toast('Could not save to your account ('+e.message+'). Downloading it instead.',true);plain(a)})}
HTMLAnchorElement.prototype.click=function(){if(online&&ours(this))return take(this);return origClick.apply(this,arguments)};
EventTarget.prototype.dispatchEvent=function(ev){if(online&&ev&&ev.type==='click'&&ours(this)){take(this);return true}return origDispatch.apply(this,arguments)};
window.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');if(online&&a&&ours(a)){e.preventDefault();e.stopImmediatePropagation();take(a)}},true);

// ---- file pickers -> account ----
var box=null;
function B(n){return n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?Math.round(n/1e3)+' KB':n+' B'}
function mk(t,css,txt){var e=document.createElement(t);if(css)e.style.cssText=css;if(txt!=null)e.textContent=txt;return e}
var BS='background:#2d2d3a;color:#fff;border:1px solid #555;border-radius:6px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer';
function close(){if(box){box.remove();box=null}}
function pick(input){close();
 box=mk('div','position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:grid;place-items:center;font:14px system-ui,sans-serif;color:#fff');
 var c=mk('div','background:#141a28;border:1px solid #2c3550;border-radius:14px;padding:16px 18px;width:min(440px,92vw);max-height:80vh;overflow:auto');box.append(c);
 box.onclick=function(e){if(e.target===box)close()};
 c.append(mk('div','font-weight:700;margin-bottom:8px','Import from your account'));
 var st=mk('div','color:#9aa3b8;font-size:13px;margin:6px 0','Loading...'),lst=mk('div');c.append(lst,st);
 var dev=mk('button',BS,'Choose a file from this device...'),cl=mk('button',BS+';margin-left:8px','Cancel'),row=mk('div','margin-top:10px');row.append(dev,cl);c.append(row);
 dev.onclick=function(){close();plainPick(input)};cl.onclick=close;
 (document.body||document.documentElement).appendChild(box);
 rpc('list').then(function(r){if(!r.ok)throw new Error(r.error||'failed');st.textContent=r.files.length?'':'Nothing saved on your account yet.';
  r.files.forEach(function(f){var line=mk('div','display:flex;align-items:center;gap:8px;margin:4px 0;padding:7px 9px;background:#10151f;border:1px solid #252d44;border-radius:9px'),
   nm=mk('div','flex:1;min-width:0;overflow-wrap:anywhere'),go=mk('button',BS,'Import');
   nm.append(mk('div','font-weight:600',f.name),mk('div','color:#8b93a8;font-size:12px',B(f.size)+' - '+new Date(f.at).toLocaleString()));
   go.onclick=function(){st.textContent='Loading '+f.name+'...';rpc('get',{name:f.name},600000).then(function(g){if(!g.ok)throw new Error(g.error);
    var dt=new DataTransfer();dt.items.add(new File([g.data],f.name));input.files=dt.files;close();
    input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));toast('Loaded '+f.name+' from your account')
   }).catch(function(e){st.textContent='Could not load it ('+e.message+')'})};
   line.append(nm,go);lst.append(line)})}).catch(function(e){st.textContent='Could not read your account files ('+e.message+')'})}
var origInputClick=HTMLInputElement.prototype.click;
function plainPick(input){input.setAttribute('data-dusk-raw','1');origInputClick.call(input);setTimeout(function(){input.removeAttribute('data-dusk-raw')},1000)}
window.addEventListener('click',function(e){var t=e.target;
 if(online&&t instanceof HTMLInputElement&&t.type==='file'&&!t.hasAttribute('data-dusk-raw')&&!t.webkitdirectory){e.preventDefault();e.stopImmediatePropagation();pick(t)}},true);
})();
