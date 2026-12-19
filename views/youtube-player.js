// remembers volume, mute and speed between videos
(function(){var v=document.getElementById('vp'),s=document.getElementById('spd');
var vol=parseFloat(localStorage.getItem('yt:vol')),sp=parseFloat(localStorage.getItem('yt:speed'))||1;
if(vol>=0&&vol<=1)v.volume=vol;v.muted=localStorage.getItem('yt:muted')==='1';
v.defaultPlaybackRate=v.playbackRate=sp;s.value=String(sp);
s.onchange=function(){v.defaultPlaybackRate=v.playbackRate=Number(s.value)};
v.addEventListener('volumechange',function(){localStorage.setItem('yt:vol',v.volume);localStorage.setItem('yt:muted',v.muted?'1':'0')});
v.addEventListener('ratechange',function(){localStorage.setItem('yt:speed',v.playbackRate);s.value=String(v.playbackRate)})})()
