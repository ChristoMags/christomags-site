(function(){var ADMIN={{{isAdmin}}},GUEST={{{isGuest}}},NOTES={{{hasNotes}}},ov,inp,list,sel=0,items=[],D=null;
var PAGES=[['Home','/'],['YouTube','/yt'],['Games','/games'],['Chat','/chat'],['People','/people'],['Profile','/profile'],['Help','/help']].concat(NOTES?[['Notes','/notes']]:[]).concat(ADMIN?[['Admin panel','/admin'],['Admin log','/admin/log'],['Health','/admin/health'],['Data viewer','/admin/data']]:[]);
function icon(n){var s=el('span','width:22px;text-align:center'),i=el('i');i.className='ph ph-'+n;s.append(i);return s}
function el(t,c,x){var e=document.createElement(t);if(c)e.style.cssText=c;if(x!=null)e.textContent=x;return e}
function load(){if(D)return;D={games:[],people:[]};fetch('/api/jump').then(function(r){return r.json()}).then(function(j){D=j;draw()}).catch(function(){})}
function build(q){var n=q.trim().toLowerCase(),o=[];function has(s){return!n||s.toLowerCase().indexOf(n)>=0}
 PAGES.forEach(function(p){if(has(p[0]))o.push({i:'arrow-right',t:p[0],s:'Page',u:p[1]})});
 (D.games||[]).forEach(function(g){if(n&&has(g.title))o.push({i:'game-controller',t:g.title,s:'Game',u:'/games/play/'+encodeURIComponent(g.id)})});
 (D.people||[]).forEach(function(p){if(n&&has(p.display)){o.push({i:'user',t:p.display,s:'Profile',u:'/profile/'+encodeURIComponent(p.name)});if(D.canChat)o.push({i:'chat-circle',t:'Message '+p.display,s:'Chat',u:'/chat#dm:'+p.name})}});
 if(n){if(/^(https?:\/\/)?[^\s\/]+\.[a-z]{2,}(\/\S*)?$/i.test(q.trim()))o.push({i:'globe',t:'Open '+q.trim(),s:'Through the proxy',u:'/go?url='+encodeURIComponent(q.trim())});
  else if(D.canProxy!==false)o.push({i:'magnifying-glass',t:'Search the web for "'+q.trim()+'"',s:'DuckDuckGo',u:'/go?url='+encodeURIComponent(q.trim())});
  if(D.canYt)o.push({i:'play-circle',t:'Search YouTube for "'+q.trim()+'"',s:'YouTube',u:'/yt/search?q='+encodeURIComponent(q.trim())})}
 return o.slice(0,12)}
function draw(){if(!ov)return;items=build(inp.value);if(sel>=items.length)sel=0;list.textContent='';
 items.forEach(function(it,k){var r=el('div','display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:9px;cursor:pointer;'+(k===sel?'background:rgba(109,141,255,.18)':''));r.append(icon(it.i),el('span','flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap',it.t),el('small','color:var(--mu)',it.s));r.onmouseenter=function(){sel=k;draw()};r.onclick=function(){go(it)};list.append(r)});
 if(!items.length)list.append(el('div','padding:12px;color:var(--mu)','Nothing found'))}
function go(it){close();location.href=it.u}
function close(){if(ov){ov.remove();ov=null}}
function open(){if(ov){close();return}load();sel=0;ov=el('div','position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99998;display:flex;justify-content:center;align-items:flex-start;padding-top:12vh');ov.onclick=function(e){if(e.target===ov)close()};
 var c=el('div','width:min(560px,92vw);background:var(--glass,#141a28);border:1px solid var(--line,#2c3550);border-radius:14px;padding:10px;box-shadow:0 20px 60px rgba(0,0,0,.5);font:15px system-ui,sans-serif;color:var(--tx,#e8ecf5)');
 inp=el('input','width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;border:1px solid var(--line,#2c3550);background:var(--inp,#0d1017);color:inherit;font:inherit;outline:0');inp.placeholder='Jump to a page, game or person, or search…';inp.autocomplete='off';
 list=el('div','margin-top:8px;max-height:50vh;overflow-y:auto');c.append(inp,list,el('div','padding:8px 4px 0;font-size:12px;color:var(--mu)','↑ ↓ to choose · Enter to open · Esc to close'));ov.append(c);document.body.append(ov);
 inp.oninput=function(){sel=0;draw()};inp.onkeydown=function(e){if(e.key==='ArrowDown'){e.preventDefault();sel=Math.min(items.length-1,sel+1);draw()}else if(e.key==='ArrowUp'){e.preventDefault();sel=Math.max(0,sel-1);draw()}else if(e.key==='Enter'){e.preventDefault();if(items[sel])go(items[sel])}else if(e.key==='Escape')close()};draw();inp.focus()}
document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();open()}else if(e.key==='Escape')close()});
window.__jump=open})()