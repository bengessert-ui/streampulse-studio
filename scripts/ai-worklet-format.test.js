const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function processor(rate,format={}) {
  let Class;const messages=[];
  class Base {constructor(){this.port={postMessage:value=>messages.push(value)};}}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/ai-voice-worklet.js'),'utf8'),{
    AudioWorkletProcessor:Base,Float32Array,sampleRate:rate,registerProcessor:(name,value)=>{Class=value;}
  });
  return {unit:new Class({processorOptions:format}),messages};
}
for(const rate of [44100,48000])test(`GPU worklet preserves packet length, sample rate and silence without backend at ${rate}Hz`,()=>{
  const {unit,messages}=processor(rate,{inputSamples:3840,outputRate:22050});
  let energy=0;
  for(let block=0;block<Math.ceil(rate*0.5/128);block++){
    const input=Float32Array.from({length:128},(_,i)=>0.3*Math.sin(2*Math.PI*220*(block*128+i)/rate));
    const output=new Float32Array(128);unit.process([[input]],[[output]]);
    energy+=output.reduce((sum,x)=>sum+x*x,0);
  }
  assert.equal(energy,0,'Raw microphone must never bypass conversion');
  assert.ok(messages.length>=2);
  assert.ok(messages.every(item=>item.audio.length===3840));
  const audio=Float32Array.from({length:5292},(_,i)=>0.3*Math.sin(2*Math.PI*440*i/22050));
  unit.port.onmessage({data:{audio}});
  const output=[];
  for(let i=0;i<Math.ceil(rate*0.3/128);i++){const block=new Float32Array(128);unit.process([[]],[[block]]);output.push(...block);}
  const samples=output.slice(Math.round(rate*0.065),Math.round(rate*0.28));
  let crossings=0;for(let i=1;i<samples.length;i++)if(samples[i-1]<0&&samples[i]>=0)crossings++;
  assert.ok(Math.abs(crossings/(samples.length/rate)-440)<8,'Output rate must preserve the target voice pitch');
});
test('older CPU voices retain 1664-sample capture packets',()=>{
  const {unit,messages}=processor(48000);
  for(let i=0;i<50;i++)unit.process([[new Float32Array(128)]],[[new Float32Array(128)]]);
  assert.ok(messages.length>0);assert.ok(messages.every(item=>item.audio.length===1664));
});
test('network transport queues a brief GPU stall instead of dropping spoken blocks',async()=>{
  let Shifter;const calls=[],resolvers=[];
  const window={};
  const source=fs.readFileSync(path.join(__dirname,'../public/voice-changer.js'),'utf8')+'\nwindow.Shifter=AiVoiceShifter;';
  vm.runInNewContext(source,{window,document:{getElementById:()=>null},navigator:{},console,AbortController,
    AudioWorkletNode:class{constructor(){this.port={postMessage(){},close(){}};}},
    fetch:async(url,options)=>{calls.push(JSON.parse(options.body));return new Promise(resolve=>resolvers.push(()=>resolve({ok:true,json:async()=>({audio:Buffer.alloc(32).toString('base64')})})));},
    btoa:value=>Buffer.from(value,'binary').toString('base64'),atob:value=>Buffer.from(value,'base64').toString('binary')});
  let failure;const shifter=new window.Shifter({},error=>{failure=error;});
  for(const value of [0.1,0.2,0.3])await shifter.node.port.onmessage({data:{audio:Float32Array.from({length:16},()=>value)}});
  assert.equal(calls.length,1);
  for(let i=0;i<3;i++){resolvers[i]();for(let turn=0;turn<5;turn++)await new Promise(resolve=>setImmediate(resolve));}
  assert.equal(calls.length,3);assert.equal(failure,undefined);
  assert.deepEqual(calls.map(item=>Buffer.from(item.audio,'base64').readInt16LE()),[3277,6553,9830]);
  shifter.close();
});
