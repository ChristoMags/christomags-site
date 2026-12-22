
var $=function(i){return document.getElementById(i)},cur=null,raw=null,users=[];
function bytes(n){return n>1048576?(n/1048576).toFixed(1)+' MB':n>1024?(n/1024).toFixed(1)+' KB':n+' B'}
function ago(t){var s=(Date.now()-t)/1000;return s<90?'just now':s<3600?Math.round(s/60)+' min ago':s<86400?Math.round(s/3600)+' h ago':Math.round(s/86400)+' d ago'}
function span(c,t){var e=document.createElement('span');e.className=c;e.textContent=t;return e}
function leaf(v){if(v===null)return span('z','null');if(typeof v==='boolean')return span('b',String(v));
 if(typeof v==='number'){var f=span('n',String(v));if(v>1.5e12&&v<2.6e12){var w=document.createElement('span');w.append(f,span('dt','🕑 '+new Date(v).toLocaleString()));return w}return f}
 var s=String(v);if(/^(••• hidden|🔒)/.test(s))return span('hid',s);return span('s','"'+(s.length>300?s.slice(0,300)+'…':s)+'"')}
function node(key,v,open,dep){dep=dep||0;var isArr=Array.isArray(v),isObj=v&&typeof v==='object';
 var label=function(){var f=document.createDocumentFragment();if(key!==null){f.append(span('k',typeof key==='number'?'['+key+']':'"'+key+'"'),document.createTextNode(': '))}return f};
 if(!isObj){var r=document.createElement('div');r.className='row';r.append(label(),leaf(v));return r}
 var ks=isArr?v.map(function(_,i){return i}):Object.keys(v);
 if(!ks.length){var e=document.createElement('div');e.className='row';e.append(label(),span('m',isArr?'[ ]':'{ }'));return e}
 var d=document.createElement('details');if(open)d.open=true;var sm=document.createElement('summary');sm.append(label(),span('m',(isArr?'list · ':'')+ks.length+(ks.length===1?' item':' items')));
 var ident=['display','name','user','u','username'].filter(function(k){return !isArr&&typeof v[k]==='string'})[0];if(ident)sm.append(span('s','  "'+v[ident]+'"'));
 d.append(sm);var made=false;function fill(){if(made)return;made=true;ks.forEach(function(k){d.append(node(k,v[k],dep<1&&ks.length<=12,dep+1))})}
 if(open)fill();d.addEventListener('toggle',function(){if(d.open)fill()});return d}
function show(){var t=$('tree');t.textContent='';if(!raw)return;if(raw.error){t.append(span('hid',raw.error));return}
 $('meta').textContent=(raw.user?'Showing only '+raw.user+'. ':'')+(raw.total?'Showing the latest '+{{{maxRows}}}+' of '+raw.total+' entries. ':'')+(raw.notes||[]).join(' ');
 var d=raw.data;if(d&&typeof d==='object'&&!Object.keys(d).length||Array.isArray(d)&&!d.length){t.append(span('m','Nothing here'+(raw.user?' for this account.':'.')));return}
 t.append(node(null,d,true))}
function load(){if(!cur)return;$('tree').textContent='Loading…';fetch('/admin/api/file?name='+encodeURIComponent(cur)+'&user='+encodeURIComponent($('who').value)).then(function(r){return r.json()}).then(function(j){raw=j;show()})}
function setAll(o){document.querySelectorAll('#tree details').forEach(function(d){d.open=o})}
fetch('/admin/api/files').then(function(r){return r.json()}).then(function(j){users=j.users;
 $('who').innerHTML='<option value="">Everyone</option>'+users.map(function(u){return '<option value="'+u.name+'">'+u.display.replace(/[<>&"]/g,'')+(u.display.toLowerCase()!==u.name?'':'')+'</option>'}).join('');
 $('fl').innerHTML='';j.files.forEach(function(f){var b=document.createElement('button');b.className='fb';b.type='button';b.innerHTML='<span class="ic"></span><span><b></b><small></small></span>';
  var ic=document.createElement('i');ic.className='ph ph-'+f.icon;b.querySelector('.ic').replaceChildren(ic);b.querySelector('b').textContent=f.name;b.querySelector('small').textContent=f.missing?'not created yet':f.desc+' · '+bytes(f.size)+' · '+ago(f.mtime);
  if(f.missing)b.disabled=true;b.onclick=function(){cur=f.name;document.querySelectorAll('.fb').forEach(function(x){x.classList.toggle('on',x===b)});load()};$('fl').append(b)});
 var first=document.querySelector('.fb:not([disabled])');if(first)first.click()});
$('who').onchange=load;$('rf').onclick=load;$('ex').onclick=function(){setAll(true)};$('co').onclick=function(){setAll(false);var f=document.querySelector('#tree>details');if(f)f.open=true};
$('cp').onclick=function(){if(raw&&raw.data!==undefined)navigator.clipboard.writeText(JSON.stringify(raw.data,null,2)).then(function(){$('cp').textContent='Copied ✓';setTimeout(function(){$('cp').textContent='Copy JSON'},1500)})};
