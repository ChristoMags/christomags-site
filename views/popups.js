(function(F){try{
if(window.top!==window||!window.EventSource||!F)return;
var WO=window.open;
F('/chat/me',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(m){if(m&&m.me)go(m.me)}).catch(function(){});
function beep(){try{if(localStorage.getItem('snd')==='0')return;var C=window.AudioContext||window.webkitAudioContext,c=window.__ac||(window.__ac=new C());if(c.state==='suspended')c.resume();var t=c.currentTime+.01;[[1568,0,.22],[2349,.09,.38]].forEach(function(n){[[1,.11],[2,.025]].forEach(function(h){var o=c.createOscillator(),g=c.createGain(),s=t+n[1];o.frequency.value=n[0]*h[0];g.gain.setValueAtTime(.0001,s);g.gain.exponentialRampToValueAtTime(h[1],s+.008);g.gain.exponentialRampToValueAtTime(.0001,s+n[2]);o.connect(g);g.connect(c.destination);o.start(s);o.stop(s+n[2]+.02)})})}catch(e){}}
function show(title,text,href){
 beep();var box=document.getElementById('__ping');if(!document.getElementById('__pingcss')){var st=document.createElement('style');st.id='__pingcss';st.textContent='@keyframes __pi{from{opacity:0;transform:translateX(40px)}to{opacity:1;transform:none}}#__ping>div{animation:__pi .3s ease both}@media(prefers-reduced-motion:reduce){#__ping>div{animation:none}}';(document.head||document.documentElement).appendChild(st)}
 if(!box){box=document.createElement('div');box.id='__ping';box.style.cssText='position:fixed;right:14px;bottom:14px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;max-width:320px;font:14px system-ui,sans-serif';(document.body||document.documentElement).appendChild(box)}
 var t=document.createElement('div');t.style.cssText='background:#1b2030;color:#e9ecf5;border:1px solid #6d8dff;border-radius:12px;padding:10px 14px;box-shadow:0 0 24px rgba(109,141,255,.35);cursor:pointer;overflow-wrap:anywhere';
 var b=document.createElement('b');b.textContent=title;var s=document.createElement('div');s.style.cssText='color:#b9c0d4;margin-top:2px';s.textContent=String(text).slice(0,140);t.append(b,s);
 t.onclick=function(){t.remove();try{WO.call(window,href,'_blank')}catch(e){}};box.appendChild(t);setTimeout(function(){t.remove()},9000);
 try{if(document.hidden&&localStorage.getItem('notif')==='1'&&window.Notification&&Notification.permission==='granted')new Notification(title,{body:String(text).slice(0,140)})}catch(e){}
}
function go(ME){
 var es=new EventSource('/chat/stream');
 es.addEventListener('msg',function(e){var d=JSON.parse(e.data);if(d.user!==ME&&(d.mentions||[]).indexOf(ME)>=0&&localStorage.getItem('mute:general')!=='1')show(d.name+' pinged you',d.text||'📷 Image','/chat#general')});
 es.addEventListener('dm',function(e){var d=JSON.parse(e.data);if(d.from!==ME&&localStorage.getItem('mute:dm:'+d.from)!=='1')show('DM from '+(d.name||d.from),d.text||'📷 Image','/chat#dm:'+d.from)});
}
}catch(e){}})(window.fetch&&window.fetch.bind(window));