(async function(){
// One tab of the Browse page when it uses Scramjet: this page sits inside the tab's frame and loads sites on request.
// It speaks the same messages as the classic proxy's pages: tells the Browse page where it is, obeys back/forward/reload and the hide key.
{{@sj-common.js}}
var cfg={{{cfgJs}}},MAIN=new URL(cfg.main,location.href).origin,OK=[MAIN,location.origin],$=function(i){return document.getElementById(i)},fr=$('fr'),m=$('m');
var hot='',frame=null,queue='',last='',lastT='';
function say(t,err){m.textContent=t;m.className=err?'err':'';m.hidden=!t}
function up(msg){OK.forEach(function(o){try{parent.postMessage(msg,o)}catch(e){}})}
function tell(){var u=duskRealUrl(fr);if(!u)return;var t='';try{t=fr.contentDocument.title||''}catch(e){}if(u!==last||t!==lastT){last=u;lastT=t;up({dusk:'nav',url:u,title:t})}}
function combo(e){return(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code}
function onKey(e){if(!hot||e.repeat||/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code)||combo(e)!==hot)return;var n=e.target&&e.target.tagName;if(/^(INPUT|TEXTAREA|SELECT)$/.test(n)&&!(e.ctrlKey||e.altKey||e.metaKey))return;e.preventDefault();up({dusk:'panic'})}
document.addEventListener('keydown',onKey,true);
fr.addEventListener('load',function(){try{fr.contentWindow.addEventListener('keydown',onKey,true)}catch(e){return}tell();duskHideAds(fr)});
setInterval(tell,500);
window.addEventListener('message',function(e){var d=e.data;if(e.source!==parent||OK.indexOf(e.origin)<0||!d||d.dusk!=='cmd')return;
  var op=d.op;
  if(op==='go'&&typeof d.url==='string'){if(frame)frame.go(d.url);else queue=d.url}
  else if(op==='back'&&frame)frame.back();else if(op==='forward'&&frame)frame.forward();else if(op==='reload'&&frame)frame.reload();
  else if(op==='hush'){try{[].forEach.call(fr.contentDocument.querySelectorAll('video,audio'),function(v){try{v.pause()}catch(x){}})}catch(x){}}
  else if(op==='hotkey')hot=typeof d.key==='string'?d.key:''});
try{
  frame=await duskSjBoot(fr);
  say('');
  up({dusk:'ready'});
  if(queue){var q=queue;queue='';frame.go(q)}
}catch(e){say('Could not start: '+(e&&e.message||e),true);console.error(e)}
})();
