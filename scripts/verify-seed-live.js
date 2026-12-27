// Actual GPU worker + renderer audio graph, using bundled speech, with silent sinks.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs');const path=require('node:path');const http=require('node:http');
const {AiVoiceManager}=require(process.env.STREAMPULSE_VERIFY_ASAR?path.join(process.env.STREAMPULSE_VERIFY_ASAR,'src/ai-voice-manager.js'):'../src/ai-voice-manager');
app.setName('StreamPulse GPU Live Verification');
app.whenReady().then(async()=>{
  const root=process.env.STREAMPULSE_AI_VERIFY_ROOT;
  if(!root){console.error('Explicit isolated AI root required');app.exit(1);return;}
  const manager=new AiVoiceManager(root);let conversions=0,firstWorker=null,reuseConfirmed=false;const timings=[];
  const publicDir=process.env.STREAMPULSE_VERIFY_ASAR?path.join(process.env.STREAMPULSE_VERIFY_ASAR,'public'):path.resolve(__dirname,'../public');
  const server=http.createServer(async(req,res)=>{
    try{
      if(req.url.startsWith('/api/ai-voices/')){
        let raw='';for await(const part of req)raw+=part;
        const body=JSON.parse(raw||'{}');const action=req.url.split('/').at(-1);
        if(action==='start'){await manager.start(body.id,body.speaker,body.pitchMatch);if(!firstWorker)firstWorker=manager.worker;else reuseConfirmed=manager.worker===firstWorker;}
        else if(action==='stop')await manager.stop();
        else if(action==='convert'){const value=await manager.convert(body.audio);conversions++;timings.push(value.ms);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));return;}
        else throw Error('Unexpected API route');
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify(manager.status()));return;
      }
      const allowed=['/voice-changer.js','/ai-voice-worklet.js','/voice-pitch-worklet.js','/sounds/voice_demo_sample.mp3'];
      if(allowed.includes(req.url)){res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'audio/mpeg');res.end(fs.readFileSync(path.join(publicDir,req.url)));return;}
      res.end('<!doctype html><input id="vcAiEnabledToggle" type="checkbox" checked><input id="vcAiModelId" value="seed-vctk"><input id="vcAiSpeakerId" value="0"><div id="vcStartError" hidden></div><script src="/voice-changer.js"></script>');
    }catch(error){res.statusCode=409;res.end(JSON.stringify({error:error.message}));}
  });
  let win;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    win=new BrowserWindow({show:false});await win.loadURL(`http://127.0.0.1:${server.address().port}`);
    const result=await win.webContents.executeJavaScript(`(async()=>{
      const ctx=new AudioContext({sampleRate:48000});window.__sharedAudioContext=ctx;
      const decoded=await ctx.decodeAudioData(await(await fetch('/sounds/voice_demo_sample.mp3')).arrayBuffer());
      const source=ctx.createBufferSource();source.buffer=decoded;source.loop=true;
      const input=ctx.createMediaStreamDestination();source.connect(input);source.start();await ctx.resume();
      navigator.mediaDevices.getUserMedia=async()=>input.stream;
      navigator.mediaDevices.enumerateDevices=async()=>[{kind:'audioinput',deviceId:'synthetic',label:'Synthetic microphone'}];
      window.__validInputDeviceIds=new Set(['synthetic']);
      await voiceChanger.start({inputDeviceId:'synthetic',outputDeviceId:'',monitorEnabled:false});
      let maxEnergy=0;
      for(let i=0;i<32;i++){await new Promise(r=>setTimeout(r,200));const a=new Float32Array(256);voiceChanger.outputAnalyser?.getFloatTimeDomainData(a);maxEnergy=Math.max(maxEnergy,a.reduce((s,v)=>s+v*v,0));}
      await voiceChanger.stop(false,{keepAi:true});
      document.getElementById('vcAiSpeakerId').value='1';
      await voiceChanger.start({inputDeviceId:'synthetic',outputDeviceId:'',monitorEnabled:false});
      for(let i=0;i<16;i++)await new Promise(r=>setTimeout(r,200));
      const active=voiceChanger.isActive;const error=document.getElementById('vcStartError').textContent;
      await voiceChanger.stop(true);source.stop();await ctx.close();
      if(!active||error||maxEnergy<0.001)throw Error('GPU live chain failed: '+JSON.stringify({active,error,maxEnergy}));
      return {active,maxEnergy,stopped:!voiceChanger.isActive};
    })()`);
    if(conversions<12)throw Error('Too few real audio blocks converted');
    if(!reuseConfirmed)throw Error('Live voice switch reloaded the GPU process');
    const report={...result,conversions,reuseConfirmed,averageProcessingMs:timings.reduce((a,b)=>a+b,0)/timings.length,maxProcessingMs:Math.max(...timings)};
    fs.writeFileSync(path.join(__dirname,'../research/seed-vc/live-verification.json'),JSON.stringify(report,null,2));console.log('SEED_LIVE_OK',JSON.stringify(report));
  }catch(error){console.error(error);process.exitCode=1;}
  finally{await manager.stop();win?.destroy();server.closeAllConnections();server.close();app.exit(process.exitCode||0);}
});
