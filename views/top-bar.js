// Collapses the top bar to a logo and a menu button when its items would not fit on one row.
(function(){
var top=document.querySelector('header.top'),btn=top&&top.querySelector('.menu-btn');if(!top||!btn)return;
var width=0;
function wraps(){var kids=[].slice.call(top.children).filter(function(k){return k.offsetParent!==null}),y=kids.length?kids[0].offsetTop:0;
 return top.scrollWidth>top.clientWidth+1||kids.some(function(k){return Math.abs(k.offsetTop-y)>8})}
function check(force){var w=window.innerWidth;if(!force&&w===width)return;width=w; // the address bar sliding away changes the height only; leave the menu alone then
 top.classList.remove('compact','open');btn.setAttribute('aria-expanded','false');
 if(wraps())top.classList.add('compact')}
btn.onclick=function(e){e.stopPropagation();var o=top.classList.toggle('open');btn.setAttribute('aria-expanded',o?'true':'false')};
function close(){top.classList.remove('open');btn.setAttribute('aria-expanded','false')}
document.addEventListener('click',function(e){if(top.classList.contains('open')&&!top.contains(e.target))close()});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&top.classList.contains('open')){close();btn.focus()}});
window.addEventListener('resize',function(){check(false)});window.addEventListener('orientationchange',function(){setTimeout(function(){check(true)},200)});
window.addEventListener('load',function(){check(true)});
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){check(true)});
check(true);
})();
