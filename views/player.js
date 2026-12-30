// The site's video player: wraps <video id="vp"> with its own control bar. Used by YouTube and Movies.
// Remembers volume, mute and speed between videos.
(function(){
var v=document.getElementById('vp');if(!v||v.dataset.player)return;v.dataset.player='1';
var SPEEDS=[0.5,0.75,1,1.25,1.5,1.75,2];
function svg(p){return '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">'+p+'</svg>'}
var I={play:svg('<path d="M8 5l12 7-12 7z"/>'),pause:svg('<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>'),
 vol:svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
 mute:svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
 pip:svg('<path d="M3 5h18v14H3zm2 2v10h14V7z" fill-rule="evenodd"/><path d="M12 12h6v4h-6z"/>'),
 full:svg('<path d="M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z"/>')};
function el(tag,cls,html){var e=document.createElement(tag);if(cls)e.className=cls;if(html)e.innerHTML=html;return e}
function btn(cls,label,html){var b=el('button','pl-b '+cls,html);b.type='button';b.title=label;b.setAttribute('aria-label',label);return b}
var box=el('div','pl');box.tabIndex=0;v.parentNode.insertBefore(box,v);box.appendChild(v);
v.controls=false;
var big=btn('pl-big','Play',I.play),bar=el('div','pl-bar'),seek=el('input','pl-seek');
seek.type='range';seek.min=0;seek.max=1000;seek.step=1;seek.value=0;seek.setAttribute('aria-label','Seek');
var row=el('div','pl-row'),play=btn('pl-play','Play (K)',I.play),mute=btn('pl-mute','Mute (M)',I.vol),vol=el('input','pl-vol'),time=el('span','pl-time','<span class="pl-cur">0:00</span><span class="pl-tot"> / 0:00</span>'),gap=el('span','pl-gap');
vol.type='range';vol.min=0;vol.max=1;vol.step=0.05;vol.setAttribute('aria-label','Volume');
var cc=btn('pl-cc','Captions (C)','CC'),spd=btn('pl-spd','Speed','1×'),pip=btn('pl-pip','Picture in picture',I.pip),full=btn('pl-full','Full screen (F)',I.full);
var menu=el('div','pl-menu');menu.hidden=true;
row.append(play,mute,vol,time,gap,cc,spd,pip,full);bar.append(seek,row);box.append(big,menu,bar);

function fmt(s){s=Math.max(0,Math.floor(s||0));var h=Math.floor(s/3600),m=Math.floor(s/60)%60,x=String(s%60).padStart(2,'0');return h?h+':'+String(m).padStart(2,'0')+':'+x:m+':'+x}
var dragging=false;
function paintSeek(){var d=v.duration||0,p=d?v.currentTime/d*100:0,b=0;
 if(d)for(var i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=v.currentTime+1)b=Math.max(b,v.buffered.end(i)/d*100);
 if(!dragging)seek.value=Math.round(p*10);else p=seek.value/10;
 seek.style.setProperty('--at',p+'%');seek.style.setProperty('--buf',Math.max(p,b)+'%');
 time.firstChild.textContent=fmt(dragging?p/100*d:v.currentTime);time.lastChild.textContent=' / '+fmt(d)}
['timeupdate','progress','durationchange','loadedmetadata','seeked'].forEach(function(n){v.addEventListener(n,paintSeek)});
seek.addEventListener('input',function(){dragging=true;paintSeek()});
seek.addEventListener('change',function(){if(v.duration)v.currentTime=seek.value/1000*v.duration;dragging=false});

// preview picture above the seek bar, when the page supplies frames (data-storyboard, made by lib/storyboard.js)
(function(){
var sb=null;try{sb=JSON.parse(v.dataset.storyboard||'null')}catch(e){}
if(!sb||!sb.sheets||!sb.sheets.length)return;
var THUMB=13,scale=sb.size/Math.max(sb.w,sb.h),per=sb.cols*sb.rows,sheets={},want=0,over=false,timer;
var tip=el('div','pl-tip'),pic=el('div','pl-tip-pic'),lab=el('div','pl-tip-time');tip.hidden=true;tip.append(pic,lab);bar.appendChild(tip);
pic.style.width=Math.round(sb.w*scale)+'px';pic.style.height=Math.round(sb.h*scale)+'px';
function draw(){var n=Math.floor(want/per),i=want%per,s=sheets[n],ok=!!s&&s.ok;pic.classList.toggle('on',ok);if(!ok){pic.style.backgroundImage='';return}
 pic.style.backgroundImage='url("'+s.img.src+'")';
 pic.style.backgroundSize=s.img.naturalWidth*scale+'px '+s.img.naturalHeight*scale+'px'; // the real size: the last sheet can be cut short
 pic.style.backgroundPosition=-(i%sb.cols)*sb.w*scale+'px '+-Math.floor(i/sb.cols)*sb.h*scale+'px'}
function fetchSheet(n){if(sheets[n])return;var s=sheets[n]={img:new Image(),ok:false};
 s.img.onload=function(){s.ok=true;draw()};s.img.onerror=function(){setTimeout(function(){delete sheets[n]},5000)}; // no picture: the time still shows, and it may try again later
 s.img.src=sb.sheets[n]}
function show(p){if(!v.duration)return;p=Math.round(Math.max(0,Math.min(1,p))*1000)/1000;var t=p*v.duration; // the same steps as the slider, so the time shown is where a click lands
 tip.hidden=false;lab.textContent=fmt(t);want=Math.min(sb.count-1,Math.floor(t/sb.every));draw();
 clearTimeout(timer);timer=setTimeout(function(){fetchSheet(Math.floor(want/per))},60); // sweeping across does not load every sheet on the way
 var r=seek.getBoundingClientRect(),b=bar.getBoundingClientRect(),x=r.left+THUMB/2+p*(r.width-THUMB)-b.left-bar.clientLeft,w=tip.offsetWidth;
 tip.style.left=Math.max(0,Math.min(bar.clientWidth-w,x-w/2))+'px'}
function hide(){tip.hidden=true;clearTimeout(timer)}
seek.addEventListener('pointermove',function(e){over=true;var r=seek.getBoundingClientRect();show((e.clientX-r.left-THUMB/2)/(r.width-THUMB))});
seek.addEventListener('pointerleave',function(){over=false;if(!dragging)hide()});
seek.addEventListener('pointercancel',function(){over=false;hide()});
seek.addEventListener('input',function(){show(seek.value/1000)}); // dragging, also with a finger
seek.addEventListener('change',function(){if(!over)hide()});
})();

function toggle(){if(v.paused||v.ended)v.play().catch(function(){});else v.pause()}
function paintPlay(){var on=!v.paused&&!v.ended;play.innerHTML=on?I.pause:I.play;play.title=on?'Pause (K)':'Play (K)';play.setAttribute('aria-label',play.title);big.hidden=on;box.classList.toggle('paused',!on);wake()}
['play','pause','ended'].forEach(function(n){v.addEventListener(n,paintPlay)});
play.onclick=big.onclick=toggle;
v.addEventListener('waiting',function(){box.classList.add('loading')});
['playing','canplay','error','pause'].forEach(function(n){v.addEventListener(n,function(){box.classList.remove('loading')})});

// volume, mute, speed (same saved settings for every video)
var saved=parseFloat(localStorage.getItem('yt:vol')),sp=parseFloat(localStorage.getItem('yt:speed'))||1;
if(saved>=0&&saved<=1)v.volume=saved;v.muted=localStorage.getItem('yt:muted')==='1';
v.defaultPlaybackRate=v.playbackRate=sp;
function paintVol(){var off=v.muted||!v.volume;mute.innerHTML=off?I.mute:I.vol;vol.value=off?0:v.volume;vol.style.setProperty('--at',(off?0:v.volume*100)+'%')}
v.addEventListener('volumechange',function(){localStorage.setItem('yt:vol',v.volume);localStorage.setItem('yt:muted',v.muted?'1':'0');paintVol()});
mute.onclick=function(){v.muted=!v.muted;if(!v.muted&&!v.volume)v.volume=0.5};
vol.oninput=function(){v.volume=Number(vol.value);v.muted=!v.volume};
function paintSpeed(){spd.textContent=v.playbackRate+'×'}
v.addEventListener('ratechange',function(){localStorage.setItem('yt:speed',v.playbackRate);paintSpeed()});
function setSpeed(x){v.defaultPlaybackRate=v.playbackRate=x}

// pop-up menu (speed and captions)
var openFor=null;
function closeMenu(){menu.hidden=true;openFor=null}
function openMenu(who,items){if(openFor===who){closeMenu();return}openFor=who;menu.textContent='';
 items.forEach(function(it){var b=el('button',it.on?'on':'');b.type='button';b.textContent=it.label;b.onclick=function(){it.pick();closeMenu();box.focus()};menu.appendChild(b)});menu.hidden=false;wake()}
spd.onclick=function(){openMenu('spd',SPEEDS.map(function(x){return{label:x===1?'Normal':x+'×',on:v.playbackRate===x,pick:function(){setSpeed(x)}}}))};

// captions: the button only shows when the video has some
var tracks=function(){return [].slice.call(v.textTracks).filter(function(t){return t.kind==='subtitles'||t.kind==='captions'})};
function current(){return tracks().filter(function(t){return t.mode==='showing'})[0]||null}
function paintCc(){cc.hidden=!tracks().length;cc.classList.toggle('on',!!current());cc.setAttribute('aria-pressed',current()?'true':'false')}
function showTrack(t){tracks().forEach(function(x){x.mode=x===t?'showing':'disabled'});localStorage.setItem('yt:cc',t?t.label:'');paintCc()}
function toggleCc(){var l=tracks();if(!l.length)return;if(current())return showTrack(null);var want=localStorage.getItem('yt:ccLast');showTrack(l.filter(function(t){return t.label===want})[0]||l[0])}
cc.onclick=function(){var l=tracks();if(l.length===1)return toggleCc();
 openMenu('cc',[{label:'Off',on:!current(),pick:function(){showTrack(null)}}].concat(l.map(function(t){return{label:t.label,on:t===current(),pick:function(){localStorage.setItem('yt:ccLast',t.label);showTrack(t)}}})))};
(function(){var want=localStorage.getItem('yt:cc');tracks().forEach(function(t){t.mode=want&&t.label===want?'showing':'disabled'})})();
v.textTracks.addEventListener&&v.textTracks.addEventListener('change',paintCc);

// picture in picture, full screen
if(!document.pictureInPictureEnabled||!v.requestPictureInPicture)pip.hidden=true;
pip.onclick=function(){(document.pictureInPictureElement?document.exitPictureInPicture():v.requestPictureInPicture()).catch(function(){})};
// full screen: the browser's own if it allows it, otherwise the player fills the window itself (so it always does something)
var filled=false,exit=btn('pl-exit','Exit full screen','✕');box.appendChild(exit);
function realFull(){return document.fullscreenElement||document.webkitFullscreenElement}
function fill(on){if(on===filled)return;filled=on;box.classList.toggle('pl-fill',on);document.documentElement.classList.toggle('pl-noscroll',on);
 if(on)history.pushState({plFill:1},'');else if(history.state&&history.state.plFill)history.back();wake()}
window.addEventListener('popstate',function(){if(filled){filled=false;box.classList.remove('pl-fill');document.documentElement.classList.remove('pl-noscroll')}});
function landscape(on){try{var o=screen.orientation;if(on)o.lock('landscape').catch(function(){});else o.unlock()}catch(e){}}
function fs(){
 if(filled){fill(false);return}
 if(realFull()){(document.exitFullscreen||document.webkitExitFullscreen).call(document);return}
 var ask=box.requestFullscreen||box.webkitRequestFullscreen;
 if(!ask){if(v.webkitEnterFullscreen&&/iPhone|iPod/.test(navigator.userAgent))v.webkitEnterFullscreen();else fill(true);return}
 try{var r=ask.call(box);if(r&&r.then)r.then(function(){landscape(true)},function(){fill(true)})}catch(e){fill(true)}
 setTimeout(function(){if(!realFull()&&!filled)fill(true)},700) // some browsers never answer; do not leave the button dead
}
exit.onclick=function(e){e.stopPropagation();fs()};
document.addEventListener('fullscreenchange',function(){if(!realFull())landscape(false)});
full.onclick=fs;

// controls hide while playing
var idle;
function wake(){box.classList.add('show');clearTimeout(idle);if(!v.paused&&menu.hidden)idle=setTimeout(function(){box.classList.remove('show')},2500)}
box.addEventListener('pointermove',wake);box.addEventListener('focusin',wake);
box.addEventListener('pointerleave',function(e){if(e.pointerType==='touch')return; // a finger leaves the moment it lifts
 if(!v.paused&&menu.hidden)box.classList.remove('show')});
var wasShown=true,touch=false;
v.addEventListener('pointerdown',function(e){touch=e.pointerType==='touch';wasShown=box.classList.contains('show')});
v.addEventListener('click',function(){if(!menu.hidden){closeMenu();return}
 if(touch&&!wasShown){wake();return} // first tap on a phone only brings the controls up
 toggle();box.focus()});
v.addEventListener('dblclick',function(){if(!touch)fs()});
document.addEventListener('click',function(e){if(!menu.hidden&&!menu.contains(e.target)&&e.target!==spd&&e.target!==cc)closeMenu()});

// keyboard shortcuts (not while typing, and not while a site dialog is open)
document.addEventListener('keydown',function(e){
 if(e.ctrlKey||e.metaKey||e.altKey||document.querySelector('.__dbk'))return;
 var t=e.target,tag=t&&t.tagName;
 if(tag==='TEXTAREA'||tag==='SELECT'||(t&&t.isContentEditable)||(tag==='INPUT'&&t!==seek&&t!==vol&&t.type!=='checkbox'))return;
 if((tag==='BUTTON'||tag==='A'||tag==='INPUT')&&(e.key===' '||e.key==='Enter'))return;
 if((t===seek||t===vol)&&/^Arrow/.test(e.key))return;
 var k=e.key.length===1?e.key.toLowerCase():e.key,d=v.duration||0;
 function jump(s){v.currentTime=Math.max(0,Math.min(d||1e9,v.currentTime+s))}
 if(k===' '||k==='k')toggle();else if(k==='ArrowLeft')jump(-5);else if(k==='ArrowRight')jump(5);else if(k==='j')jump(-10);else if(k==='l')jump(10);
 else if(k==='ArrowUp'){v.muted=false;v.volume=Math.min(1,v.volume+0.05)}else if(k==='ArrowDown')v.volume=Math.max(0,v.volume-0.05);
 else if(k==='m')mute.onclick();else if(k==='f')fs();else if(k==='c')toggleCc();else if(k==='Escape'){if(filled)fill(false);else closeMenu()}
 else if(k>='0'&&k<='9'&&d)v.currentTime=d*Number(k)/10;else return;
 e.preventDefault();wake()});

paintVol();paintSpeed();paintCc();paintSeek();paintPlay();
})();
