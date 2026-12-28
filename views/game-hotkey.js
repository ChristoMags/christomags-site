(function(){if(window.parent===window||window.parent!==window.top)return;var MAIN={{{mainJs}}}||location.origin,hot='';
// Runs inside a game's own page. Keys pressed there never reach the wrapper page around it, so the one hide-key combination is passed up.
window.addEventListener('message',function(e){if(e.source!==window.parent||e.origin!==MAIN||!e.data||e.data.dusk!=='cmd'||e.data.op!=='hotkey')return;hot=typeof e.data.key==='string'?e.data.key:''});
window.addEventListener('keydown',function(e){if(!hot||e.repeat||/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code))return;
var k=(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(e.metaKey?'Meta+':'')+e.code;if(k!==hot)return;
e.preventDefault();e.stopImmediatePropagation();try{window.parent.postMessage({dusk:'panic'},MAIN)}catch(x){}},true);
// Some games stop the browser from focusing their frame when clicked (they cancel the mouse press), so no key ever arrives: take the keyboard ourselves.
function grab(){try{window.focus()}catch(x){}}
['pointerdown','mousedown','touchstart'].forEach(function(t){window.addEventListener(t,grab,true)});grab();
try{window.parent.postMessage({dusk:'ready'},MAIN)}catch(x){}})();
