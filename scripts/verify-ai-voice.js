// End-to-end, synthetic and silent: worklet -> localhost -> LLVC -> worklet.
const { app, BrowserWindow } = require('electron');
const { AiVoiceManager, MODEL } = require(process.env.STREAMPULSE_VERIFY_ASAR ? require('path').join(process.env.STREAMPULSE_VERIFY_ASAR, 'src', 'ai-voice-manager.js') : '../src/ai-voice-manager');
const fs = require('fs');
const path = require('path');
const http = require('http');
app.setName('StreamPulse AI Verification');
app.whenReady().then(async () => {
  const manager = new AiVoiceManager(path.join(process.env.APPDATA, 'StreamPulse Studio', 'ai-voices'));
  let conversions = 0;
  const server = http.createServer(async (req, res) => {
    if (req.url === '/api/ai-voices/convert') {
      try {
        let body = ''; for await (const part of req) body += part;
        const result = await manager.convert(JSON.parse(body).audio); conversions++;
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result));
      } catch (error) { res.statusCode = 409; res.end(JSON.stringify({ error: error.message })); }
    } else if (['/ai-voice-worklet.js', '/voice-changer.js'].includes(req.url)) {
      res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(path.join(__dirname, '../public', req.url.slice(1))));
    } else res.end('<!doctype html><script src="/voice-changer.js"></script>');
  });
  let win;
  try {
    await manager.start(MODEL.id);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    win = new BrowserWindow({ show: false });
    await win.loadURL(`http://127.0.0.1:${server.address().port}`);
    const result = await win.webContents.executeJavaScript(`(async()=>{
      const ctx=new AudioContext({sampleRate:48000});await ctx.audioWorklet.addModule('/ai-voice-worklet.js');
      let failure='';const shifter=new AiVoiceShifter(ctx,error=>{failure=error.message});
      const osc=ctx.createOscillator();osc.frequency.value=220;const gain=ctx.createGain();gain.gain.value=0.2;
      const meter=ctx.createAnalyser();meter.fftSize=2048;const mute=ctx.createGain();mute.gain.value=0;
      osc.connect(gain).connect(shifter.node).connect(meter).connect(mute).connect(ctx.destination);osc.start();await ctx.resume();
      await new Promise(resolve=>setTimeout(resolve,2200));const values=new Float32Array(2048);meter.getFloatTimeDomainData(values);
      const energy=values.reduce((sum,value)=>sum+value*value,0);shifter.close();osc.stop();await ctx.close();
      if(failure)throw Error(failure);if(!(energy>0))throw Error('No converted audio returned');return {energy};
    })()`);
    if (conversions < 5) throw new Error('Too few converted blocks');
    console.log('AI_VOICE_END_TO_END_OK', JSON.stringify({ ...result, conversions }));
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { win?.destroy(); await manager.stop(); server.closeAllConnections(); server.close(); app.exit(process.exitCode || 0); }
});
