// Exercise the complete DSP start with a synthetic microphone. Output stays muted.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path'); const http = require('http');
app.setName('StreamPulse Start Verification');
app.whenReady().then(async () => {
  const server = http.createServer((req, res) => {
    if (['/voice-changer.js', '/voice-pitch-worklet.js', '/ai-voice-worklet.js'].includes(req.url)) { res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(path.join(__dirname, '../public', req.url.slice(1)))); }
    else res.end('<!doctype html><script src="/voice-changer.js"></script>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false });
  try {
    await win.loadURL(`http://127.0.0.1:${server.address().port}`);
    const result = await win.webContents.executeJavaScript(`(async()=>{
      const ctx=new AudioContext();window.__sharedAudioContext=ctx;
      const oscillator=ctx.createOscillator();oscillator.frequency.value=220;
      const destination=ctx.createMediaStreamDestination();oscillator.connect(destination);oscillator.start();
      navigator.mediaDevices.getUserMedia=async()=>destination.stream;
      navigator.mediaDevices.enumerateDevices=async()=>[{kind:'audioinput',deviceId:'synthetic',label:'Synthetic microphone'}];
      window.__validInputDeviceIds=new Set(['synthetic']);
      const started=await voiceChanger.start({inputDeviceId:'synthetic',outputDeviceId:'',monitorEnabled:false});
      await new Promise(resolve=>setTimeout(resolve,500));
      const meter=new Float32Array(256);voiceChanger.outputAnalyser.getFloatTimeDomainData(meter);
      const energy=meter.reduce((sum,value)=>sum+value*value,0);
      if(!started.hasMic||!voiceChanger.isActive||!(energy>0))throw Error('Voice changer did not start with actual audio');
      await voiceChanger.stop(true);oscillator.stop();await ctx.close();return {hasMic:started.hasMic,energy,stopped:!voiceChanger.isActive};
    })()`);
    console.log('VOICE_START_OK',JSON.stringify(result));
  } catch (error) { console.error(error); process.exitCode=1; }
  finally { win.destroy();server.close();app.exit(process.exitCode||0); }
});
