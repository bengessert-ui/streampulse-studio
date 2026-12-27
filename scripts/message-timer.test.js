const {test}=require('node:test');const assert=require('node:assert/strict');
const {MessageTimer}=require('../public/message-timer');
function fixture(){
  let now=0,id=0;const tasks=new Map();
  const timer=new MessageTimer({exitClass:'leaving',fadeMs:320,now:()=>now,schedule:(fn,ms)=>{tasks.set(++id,{fn,time:now+ms});return id;},cancel:id=>tasks.delete(id)});
  const classes=new Set();const node={isConnected:true,classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)},remove(){this.isConnected=false;}};
  function advance(ms){const until=now+ms;for(;;){const next=[...tasks].filter(([,t])=>t.time<=until).sort((a,b)=>a[1].time-b[1].time)[0];if(!next)break;tasks.delete(next[0]);now=next[1].time;next[1].fn();}now=until;}
  return{timer,node,classes,tasks,advance};
}
test('A message fades and disappears after its chosen display duration',()=>{
  const f=fixture();f.timer.set(f.node,2);f.advance(1999);assert.equal(f.classes.has('leaving'),false);f.advance(1);assert.equal(f.classes.has('leaving'),true);f.advance(320);assert.equal(f.node.isConnected,false);assert.equal(f.timer.entries.size,0);
});
test('Changing a duration uses the original display time and cancels the old deadline',()=>{
  const f=fixture();f.timer.set(f.node,7);f.advance(1000);assert.deepEqual(f.timer.set(f.node,3),{age:1,remaining:2});f.advance(1999);assert.equal(f.classes.has('leaving'),false);f.advance(321);assert.equal(f.node.isConnected,false);assert.equal(f.tasks.size,0);
});
test('Keep messages visible cancels both expiration and an already running fade',()=>{
  const f=fixture();f.timer.set(f.node,2);f.advance(2100);assert.equal(f.classes.has('leaving'),true);f.timer.set(f.node,0);f.advance(60000);assert.equal(f.node.isConnected,true);assert.equal(f.classes.has('leaving'),false);assert.equal(f.tasks.size,0);
});
test('A longer duration can rescue a fading message and removed messages are pruned',()=>{
  const f=fixture();f.timer.set(f.node,2);f.advance(2100);f.timer.set(f.node,5);f.advance(500);assert.equal(f.node.isConnected,true);assert.equal(f.classes.has('leaving'),false);f.node.remove();f.timer.prune();assert.equal(f.tasks.size,0);assert.equal(f.timer.entries.size,0);
});
