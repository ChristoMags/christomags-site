(async function(){
{{@sj-common.js}}
{{@cover.js}}
var cfg={{{cfgJs}}},$=function(i){return document.getElementById(i)},st=$('st');
function say(t,bad){st.textContent=t;st.className=bad?'err':''}
function norm(v){v=v.trim();if(!v)return '';if(/^[a-z][a-z0-9+.-]*:\/\//i.test(v))return v;if(!/\s/.test(v)&&/^[^\/?#]+\.[a-z]{2,}([\/?#]|$)/i.test(v))return 'https://'+v;return 'https://duckduckgo.com/?q='+encodeURIComponent(v)}
$('home').href=cfg.main||'/';$('classic').href=(cfg.main||'/')+'browse?classic=1';
// the hide key (its key and site are set on the Browse page, Hide-key settings)
var PANIC=cfg.panic||{key:'',url:'',direct:false};
var cover=duskCover({get:function(){return{key:PANIC.key,url:PANIC.url,direct:PANIC.direct,sj:true}},box:$('pn'),after:function(){try{$('fr').contentWindow.focus()}catch(e){}}});
try{
  var frame=await duskSjBoot($('fr'));
  var go=function(v){var u=norm(v);if(!u)return;$('u').value=u;say('Loading '+u+'...');frame.go(u)};
  $('f').onsubmit=function(e){e.preventDefault();go($('u').value)};
  $('bk').onclick=function(){frame.back()};$('fw').onclick=function(){frame.forward()};$('rl').onclick=function(){frame.reload()};
  $('fr').addEventListener('load',function(){say('Ready');duskHideAds($('fr'));try{$('fr').contentWindow.addEventListener('keydown',cover.onKey,true)}catch(e){}});
  say('Ready');
  try{if(location.search)history.replaceState(null,'','/sj/')}catch(e){} // what you opened is not left in the address bar or the browser history
  if(cfg.start)go(cfg.start);else $('u').focus();
}catch(e){say('Could not start: '+(e&&e.message||e),true);console.error(e)}
})();
