// Compare identical bundled speech through multiple target speakers. No microphone.
const { app, BrowserWindow } = require('electron');
const { AiVoiceManager } = require('../src/ai-voice-manager');
const fs = require('fs'); const path = require('path'); const http = require('http');
function median(values) { values.sort((a,b)=>a-b); return values[Math.floor(values.length/2)]; }
function f0(pcm) {
  const pitches=[];
  for(let offset=16000;offset+1024<pcm.length/2;offset+=512){
    const frame=Float64Array.from({length:1024},(_,i)=>pcm.readInt16LE((offset+i)*2)/32768);
    const mean=frame.reduce((s,v)=>s+v,0)/1024;for(let i=0;i<1024;i++)frame[i]-=mean;
    if(frame.reduce((s,v)=>s+v*v,0)/1024<0.0001)continue;
    const scores=[];
    for(let lag=40;lag<=320;lag++){let sum=0,a=0,b=0;for(let i=0;i<1024-lag;i++){sum+=frame[i]*frame[i+lag];a+=frame[i]*frame[i];b+=frame[i+lag]*frame[i+lag];}scores[lag]=sum/Math.sqrt(a*b||1);}
    const peaks=[];for(let lag=41;lag<320;lag++)if(scores[lag]>scores[lag-1]&&scores[lag]>=scores[lag+1])peaks.push(lag);
    const max=Math.max(...peaks.map(lag=>scores[lag]));const lag=peaks.find(lag=>scores[lag]>Math.max(0.65,max*0.9));
    if(lag)pitches.push(16000/lag);
  }
  return pitches.length?Math.round(median(pitches)):null;
}
function wav(pcm){const header=Buffer.alloc(44);header.write('RIFF');header.writeUInt32LE(pcm.length+36,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(16000,24);header.writeUInt32LE(32000,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);return Buffer.concat([header,pcm]);}
app.setName('StreamPulse Voice Comparison');
app.whenReady().then(async()=>{
  const manager=new AiVoiceManager(path.join(process.env.APPDATA,'StreamPulse Studio','ai-voices'));
  const server=http.createServer((req,res)=>{if(req.url==='/demo.mp3')res.end(fs.readFileSync(path.join(__dirname,'../public/sounds/voice_demo_sample.mp3')));else res.end('<!doctype html>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const win=new BrowserWindow({show:false});
  try{
    await win.loadURL(`http://127.0.0.1:${server.address().port}`);
    const encoded=await win.webContents.executeJavaScript(`(async()=>{const ctx=new OfflineAudioContext(1,1,16000);const decoded=await ctx.decodeAudioData(await(await fetch('/demo.mp3')).arrayBuffer());const data=decoded.getChannelData(0);const pcm=new Int16Array(data.length);for(let i=0;i<data.length;i++)pcm[i]=Math.round(Math.max(-1,Math.min(1,data[i]))*32767);let raw='';for(const byte of new Uint8Array(pcm.buffer))raw+=String.fromCharCode(byte);return btoa(raw)})()`);
    const input=Buffer.from(encoded,'base64');
    const voices=manager.status().models.find(model=>model.id==='beatrice-jvs').voices;
    const low=voices.reduce((a,b)=>a.averagePitch<b.averagePitch?a:b), high=voices.reduce((a,b)=>a.averagePitch>b.averagePitch?a:b);
    const folder=path.join(__dirname,'../dist/voice-comparison');fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,'original.wav'),wav(input));
    const results=[];
    for(const match of [false,true])for(const target of [low,high]){
      await manager.start('beatrice-jvs',target.index,match);const chunks=[];let shift=0;
      for(let offset=0;offset<input.length;offset+=3328){const block=Buffer.alloc(3328);input.copy(block,0,offset,Math.min(input.length,offset+3328));const output=await manager.convert(block.toString('base64'));chunks.push(Buffer.from(output.audio,'base64'));shift=output.pitchShift;}
      await manager.stop();const pcm=Buffer.concat(chunks);const file=`${target.name.replace(' ','-')}-${match?'matched':'original-pitch'}.wav`;fs.writeFileSync(path.join(folder,file),wav(pcm));
      results.push({voice:target.name,targetMidi:target.averagePitch,match,measuredHz:f0(pcm),shift,file});
    }
    const matched=results.filter(result=>result.match);if(!matched.every(result=>result.measuredHz))throw Error('Pitch comparison could not be measured');
    const semitones=Math.abs(12*Math.log2(matched[1].measuredHz/matched[0].measuredHz));
    if(semitones<6)throw Error('Target pitches still too similar: '+semitones);
    console.log('VOICE_COMPARISON',JSON.stringify({results,measuredDifferenceSemitones:semitones}));
    fs.writeFileSync(path.join(folder,'comparison.json'),JSON.stringify({results,measuredDifferenceSemitones:semitones},null,2));
  }catch(error){console.error(error);process.exitCode=1;}
  finally{await manager.stop();win.destroy();server.close();app.exit(process.exitCode||0);}
});
