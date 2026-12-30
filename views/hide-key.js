(function(){var C={{{cfgJs}}},ORIGIN=C.content||location.origin;
{{@cover.js}}
function off(){return !!document.getElementById('bw')} // the Browse page has its own hide key; this script sits above the page, so it can only look once the page exists
var cover=duskCover({get:function(){return C},origin:ORIGIN,enabled:function(){return !off()},
  before:function(){[].forEach.call(document.querySelectorAll('video,audio'),function(m){try{m.pause()}catch(e){}})},
  after:function(){try{if(G&&G.contentWindow)G.contentWindow.focus();else window.focus()}catch(e){}}});
var G=document.getElementById('g'); // the game frame on a game page: keys typed inside it are passed up by its own script
function sendHot(){try{if(G&&G.contentWindow)G.contentWindow.postMessage({dusk:'cmd',op:'hotkey',key:C.key},ORIGIN)}catch(x){}}
if(G)G.addEventListener('load',sendHot);
window.addEventListener('message',function(e){var d=e.data;if(off())return;if(G&&e.source===G.contentWindow&&e.origin===ORIGIN&&d&&typeof d==='object'){if(d.dusk==='ready')sendHot();else if(d.dusk==='panic')cover.toggle();return}});
})()
