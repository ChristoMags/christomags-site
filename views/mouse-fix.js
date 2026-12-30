(function(){
// Chrome sometimes reports a huge mouse jump (about a screen's worth) in one event while the pointer is locked, which makes the
// camera snap when the mouse moves fast. Real movement per event is tiny (tens of pixels), so a jump that big is dropped.
var LIM=250,P=MouseEvent.prototype,dx=Object.getOwnPropertyDescriptor(P,'movementX'),dy=Object.getOwnPropertyDescriptor(P,'movementY');
if(!dx||!dx.get||!dy||!dy.get)return;
function spike(e){if(!document.pointerLockElement)return false;var x=dx.get.call(e),y=dy.get.call(e);return Math.abs(x)>LIM||Math.abs(y)>LIM}
Object.defineProperty(P,'movementX',{configurable:true,enumerable:dx.enumerable,get:function(){return spike(this)?0:dx.get.call(this)}});
Object.defineProperty(P,'movementY',{configurable:true,enumerable:dy.enumerable,get:function(){return spike(this)?0:dy.get.call(this)}});
})();
