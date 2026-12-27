// A message keeps its original display time when colors or timer settings change.
class MessageTimer {
  constructor({exitClass,fadeMs=320,now=()=>Date.now(),schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id)}={}){
    Object.assign(this,{exitClass,fadeMs,now,schedule,cancel});this.entries=new Map();
  }
  clear(node){const entry=this.entries.get(node);if(entry){this.cancel(entry.wait);this.cancel(entry.fade);this.entries.delete(node);}node.classList.remove(this.exitClass);}
  prune(){for(const node of this.entries.keys())if(!node.isConnected)this.clear(node);}
  set(node,seconds){
    this.prune();this.clear(node);node._messageShownAt??=this.now();
    const age=Math.max(0,this.now()-node._messageShownAt),duration=Math.max(0,Number(seconds)||0)*1000;
    if(duration===0)return {age:age/1000,remaining:Infinity};
    const entry={};this.entries.set(node,entry);
    entry.wait=this.schedule(()=>{
      node.classList.add(this.exitClass);
      entry.fade=this.schedule(()=>{node.remove();this.entries.delete(node);},this.fadeMs);
    },Math.max(0,duration-age));
    return {age:age/1000,remaining:Math.max(0,duration-age)/1000};
  }
  clearAll(){for(const node of this.entries.keys())this.clear(node);}
}
if(typeof module!=='undefined')module.exports={MessageTimer};else window.MessageTimer=MessageTimer;
