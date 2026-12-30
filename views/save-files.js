(function(){var G={{{gameJs}}},A='/api/savefile/'+G,pn=null;
function B(n){return n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?Math.round(n/1e3)+' KB':n+' B'}
function el(t,css,txt){var e=document.createElement(t);if(css)e.style.cssText=css;if(txt!=null)e.textContent=txt;return e}
function btn(t,css){var b=el('button','background:#1b2233;color:#e8ecf5;border:1px solid #2c3550;border-radius:8px;padding:6px 12px;cursor:pointer;font:inherit;font-size:13px;'+(css||''),t);b.type='button';return b}
async function show(){
  if(pn){pn.remove();pn=null;return}
  pn=el('div','position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:grid;place-items:center;font:14px system-ui,sans-serif;color:#e8ecf5');
  var c=el('div','background:#141a28;border:1px solid #2c3550;border-radius:14px;padding:18px 20px;width:min(520px,92vw);max-height:84vh;overflow:auto');pn.append(c);
  pn.onclick=function(e){if(e.target===pn){pn.remove();pn=null}};
  var hd=el('h3','margin:0 0 6px');hd.innerHTML='<i class="ph ph-floppy-disk"></i> Your save files';c.append(hd);
  c.append(el('p','margin:0 0 12px;color:#9aa3b8;font-size:13px;line-height:1.45','In the game, export your save to a file, then upload that file here. To continue on another device, download it from here and import it in the game.'));
  var st=el('div','color:#9aa3b8;font-size:13px;margin:8px 0','Loading…'),box=el('div');c.append(box,st);
  var inp=document.createElement('input');inp.type='file';inp.hidden=true;
  var up=btn('Upload a save file','background:#6d8dff;border-color:#6d8dff;color:#0d1017;font-weight:600'),cl=btn('Close','margin-left:8px');var ui=el('i');ui.className='ph ph-upload-simple';up.prepend(ui,' ');
  up.onclick=function(){inp.click()};cl.onclick=function(){pn.remove();pn=null};
  c.append(el('div','margin-top:12px'),inp);c.lastChild.previousSibling.append(up,cl);
  async function load(){
    try{var r=await fetch(A,{credentials:'same-origin'});var j=await r.json();if(!r.ok){st.textContent=j.error||'Saving is not available';return}
      box.textContent='';st.textContent=j.files.length?'':'No files yet.';
      j.files.forEach(function(f){var row=el('div','display:flex;align-items:center;gap:8px;padding:8px 10px;margin:4px 0;background:#10151f;border:1px solid #252d44;border-radius:9px');
        var nm=el('div','flex:1;min-width:0;overflow-wrap:anywhere');nm.append(el('div','font-weight:600',f.name),el('div','color:#8b93a8;font-size:12px',B(f.size)+' · '+new Date(f.at).toLocaleString()));
        var dl=el('a','background:#1b2233;color:#e8ecf5;border:1px solid #2c3550;border-radius:8px;padding:6px 12px;font-size:13px;text-decoration:none','Download');dl.href=A+'/'+encodeURIComponent(f.name);dl.setAttribute('download',f.name);
        var rm=btn('✕','color:#ff8a8a');rm.title='Delete';rm.onclick=async function(){if(!(await siteConfirm('Delete '+f.name+'? This cannot be undone.',{ok:'Delete',danger:true})))return;await fetch(A+'/'+encodeURIComponent(f.name),{method:'DELETE',credentials:'same-origin'});load()};
        row.append(nm,dl,rm);box.append(row)})
    }catch(e){st.textContent='Could not load your files'}
  }
  inp.onchange=async function(){var f=inp.files[0];inp.value='';if(!f)return;
    if(f.size>250e6){st.textContent='That file is over 250 MB';return}
    if(f.size>95e6)st.textContent='Heads up: files over about 100 MB may be refused by the connection. Trying…';else st.textContent='Uploading '+f.name+'…';
    up.disabled=true;
    try{var r=await fetch(A+'/'+encodeURIComponent(f.name),{method:'PUT',credentials:'same-origin',body:f});var j={};try{j=await r.json()}catch(e){}
      st.textContent=r.ok?(j.replaced?'Replaced '+j.name+' ✓':'Uploaded '+j.name+' ✓'):(j.error||'Upload failed ('+r.status+')')}catch(e){st.textContent='Upload failed'}
    up.disabled=false;if(st.textContent.indexOf('✓')>0)load()};
  document.body.append(pn);load();
}
// The game inside the frame (Eaglercraft's "Worlds" tab) cannot reach the account itself, so it asks this page to list, store and fetch its world files.
var gf=document.getElementById('g');
window.addEventListener('message',async function(e){var d=e.data;if(!gf||e.source!==gf.contentWindow||!d||d.dusk!=='ws')return;
  function re(x,t){x.dusk='ws';x.re=d.id;e.source.postMessage(x,'*',t||[])}
  var nm=encodeURIComponent(String(d.name||''));
  try{
    if(d.op==='ping')return re({ok:true});
    if(d.op==='list'){var r=await fetch(A,{credentials:'same-origin'}),j=await r.json();return re(r.ok?{ok:true,files:j.files}:{ok:false,error:j.error||'Saving is not available'})}
    if(d.op==='put'){if(!(d.data instanceof ArrayBuffer))return re({ok:false,error:'bad data'});var r2=await fetch(A+'/'+nm,{method:'PUT',credentials:'same-origin',body:d.data}),j2={};try{j2=await r2.json()}catch(x){}return re(r2.ok?{ok:true,name:j2.name,replaced:!!j2.replaced}:{ok:false,error:j2.error||'Upload failed ('+r2.status+')'})}
    if(d.op==='get'){var r3=await fetch(A+'/'+nm,{credentials:'same-origin'});if(!r3.ok)return re({ok:false,error:'File not found'});var b=await r3.arrayBuffer();return re({ok:true,data:b},[b])}
  }catch(x){re({ok:false,error:'Could not reach the site'})}
});
document.getElementById('sf').onclick=show})()