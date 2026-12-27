// Silent Electron integration check: no microphone capture or speaker playback.
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
app.setName('StreamPulse Audio Verification');
app.whenReady().then(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', req.url.endsWith('.js') ? 'text/javascript' : 'text/html');
    res.end(req.url.endsWith('.js') ? fs.readFileSync(path.join(__dirname, '../public/voice-pitch-worklet.js')) : '<!doctype html><title>Audio verification</title>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false });
  try {
    await win.loadURL(`http://127.0.0.1:${server.address().port}`);
    const result = await win.webContents.executeJavaScript(`(async()=>{
      const ctx=new OfflineAudioContext(1,96000,48000);await ctx.audioWorklet.addModule('/voice-pitch-worklet.js');
      const pitch=new AudioWorkletNode(ctx,'studio-pitch',{outputChannelCount:[1]});pitch.port.postMessage({pitch:3,gate:0});
      const osc=ctx.createOscillator();osc.frequency.value=220;const gain=ctx.createGain();gain.gain.value=0.2;
      osc.connect(gain).connect(pitch).connect(ctx.destination);osc.start();
      const buffer=await ctx.startRendering();const samples=buffer.getChannelData(0);let energy=0,peak=0;
      for(let i=48000;i<samples.length;i++){if(!Number.isFinite(samples[i]))throw Error('Nonfinite output');energy+=samples[i]*samples[i];peak=Math.max(peak,Math.abs(samples[i]));}
      if(energy<1||peak>0.201)throw Error('Invalid output level');return {rms:Math.sqrt(energy/48000),peak};
    })()`);
    console.log('AUDIO_WORKLET_OK', JSON.stringify(result));
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { win.destroy(); server.close(); app.exit(process.exitCode || 0); }
});
