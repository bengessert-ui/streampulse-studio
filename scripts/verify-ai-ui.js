const { app, BrowserWindow } = require('electron');
const { AiVoiceManager } = require('../src/ai-voice-manager');
const fs = require('fs');
const path = require('path');
const http = require('http');
app.setName('StreamPulse UI Verification');
app.whenReady().then(async () => {
  const manager = new AiVoiceManager(path.join(process.env.APPDATA, 'StreamPulse Studio', 'ai-voices'));
  let activeModel = null;
  const routingSnapshot={strips:[{index:0,device:'Mikrofon (K66)',B1:1,A1:0,A2:0,A3:0},{index:1,device:'CABLE Output (VB-Audio Virtual Cable)',B1:1,A1:1,A2:0,A3:0}],sessionActive:false};
  const publicDir = path.resolve(__dirname, '../public');
  const server = http.createServer(async (req, res) => {
    if(req.url==='/api/voicemeeter/inspect'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(routingSnapshot));return;}
    if(req.url==='/fixture-safe-routing'){routingSnapshot.strips[0].B1=0;routingSnapshot.strips[1].A1=0;res.end('{}');return;}
    if (req.url === '/fixture-start') { let body='';for await(const part of req)body+=part;activeModel=JSON.parse(body);res.end('{}');return; }
    if (req.url === '/fixture-stop') { activeModel=null;res.end('{}');return; }
    if (req.url === '/api/ai-voices') { const status=manager.status();res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({...status,busy:false,active:Boolean(activeModel),activeModel,models:status.models.map(model=>({...model,installed:true}))})); }
    if (req.url === '/') {
      let html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
      html += `<script>window.settings={};window.uiCalls=[];window.showToast=()=>{};window.saveSettingsPatch=async p=>Object.assign(settings,p);window.voiceChanger={isActive:false,_usingAi:false,async start(){const value={id:document.getElementById('vcAiModelId').value,speaker:Number(document.getElementById('vcAiSpeakerId').value)};uiCalls.push('start:'+value.speaker);await fetch('/fixture-start',{method:'POST',body:JSON.stringify(value)});this.isActive=true;this._usingAi=true;},async stop(){uiCalls.push('stop');this.isActive=false;this._usingAi=false;await fetch('/fixture-stop',{method:'POST'});}};</script><script src="/ai-voices.js"></script>`;
      return res.end(html + '<script src="/voice-routing-ui.js"></script>');
    }
    const file = path.resolve(publicDir, '.' + decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadURL(`http://127.0.0.1:${server.address().port}/`);
    await win.webContents.executeJavaScript(`(async()=>{
      document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));document.getElementById('tab-voicechanger').classList.add('active');
      document.getElementById('vcPresetsView').style.display='none';document.getElementById('vcAiView').style.display='block';document.querySelectorAll('.sb-mode-btn').forEach(b=>b.classList.remove('active'));document.getElementById('vcModeAiBtn').classList.add('active');
      await refreshAiVoices();
      if(document.querySelectorAll('.ai-model-card').length!==3)throw Error('Model card missing');
      if(document.querySelectorAll('.ai-target-card').length!==100||document.querySelector('.ai-target-card').dataset.model!=='seed-vctk')throw Error('New Studio library must be the default');
      const filter=document.getElementById('aiVoicePackFilter');filter.value='all';filter.dispatchEvent(new Event('change'));
      if(document.querySelectorAll('.ai-target-card').length!==201)throw Error('Complete voice library missing');
      filter.value='beatrice-jvs';filter.dispatchEvent(new Event('change'));
      document.querySelector('.ai-target-card[data-model="beatrice-jvs"][data-speaker="49"] .voice-btn-activate').click();
      for(let i=0;i<100&&settings.voiceChangerEnabled!==true;i++)await new Promise(r=>setTimeout(r,20));
      await refreshAiVoices();
      if(settings.voiceChangerAiSpeaker!==49||settings.voiceChangerAiEnabled!==true)throw Error('First target was not activated');
      document.querySelector('.ai-target-card[data-model="beatrice-jvs"][data-speaker="99"] .voice-btn-activate').click();
      for(let i=0;i<100&&settings.voiceChangerAiSpeaker!==99;i++)await new Promise(r=>setTimeout(r,20));
      await new Promise(r=>setTimeout(r,100));await refreshAiVoices();
      if(uiCalls.join(',')!=='start:49,stop,start:99')throw Error('Live target change did not restart the correct speaker: '+uiCalls);
      const search=document.getElementById('aiVoiceSearch');search.value='JVS 100';search.dispatchEvent(new Event('input'));
      if(document.querySelectorAll('.ai-target-card').length!==1)throw Error('Voice search failed');
      search.value='';search.dispatchEvent(new Event('input'));
      filter.value='seed-vctk';filter.dispatchEvent(new Event('change'));
      document.querySelector('.ai-target-card[data-model="seed-vctk"][data-speaker="0"] .voice-btn-activate').click();
      for(let i=0;i<100&&settings.voiceChangerAiModel!=='seed-vctk';i++)await new Promise(r=>setTimeout(r,20));
      await new Promise(r=>setTimeout(r,100));await refreshAiVoices();
      if(settings.voiceChangerAiModel!=='seed-vctk'||settings.voiceChangerAiSpeaker!==0)throw Error('Studio voice did not activate');
      voiceChanger._startPromise=Promise.resolve();await refreshAiVoices();
      if(!document.getElementById('aiActiveVoiceLabel').textContent.includes('wird vorbereitet')||!document.querySelector('.ai-target-card .voice-btn-activate').disabled)throw Error('Cold AI startup must show loading feedback');
      voiceChanger._startPromise=null;await refreshAiVoices();
      document.getElementById('aiActiveVoiceLabel').scrollIntoView({block:'start'});
    })()`);
    await new Promise(resolve => setTimeout(resolve, 200));
    await win.webContents.executeJavaScript(`document.getElementById('aiActiveVoiceLabel').scrollIntoView({block:'start'})`);
    await win.webContents.executeJavaScript(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    await new Promise(resolve => setTimeout(resolve, 100));
    await fs.promises.writeFile(path.join(__dirname, '../dist/qa-ai-tab.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(()=>{
      const set=(id,value,label)=>{const el=document.getElementById(id);el.replaceChildren(new Option(label,value));el.value=value;};
      set('vcInputDeviceSelect','mic','Mikrofon (K66)');set('vcOutputDeviceSelect','cable','CABLE Input / VB-Audio');
      set('vcMonitorDeviceSelect','default','Standard-Ausgang');
      document.getElementById('vcVoiceMeeterModeToggle').checked=true;
      document.getElementById('vcMonitorToggle').checked=true;
      document.dispatchEvent(new Event('change'));
      const summary=document.getElementById('vcRouteSummary');
      if(summary.dataset.warning!=='true'||!summary.textContent.includes('Voicemeeter Out B1'))throw Error('Routing summary missing setup warning');
      set('vcMonitorDeviceSelect','headphones','Stealth 500PC');
      document.dispatchEvent(new Event('change'));
      if(summary.dataset.warning!=='false'||!summary.textContent.includes('Stealth 500PC'))throw Error('Selected headphone route not shown');
      voiceChanger.isActive=false;document.dispatchEvent(new Event('change'));
      if(!summary.textContent.includes('Aus · normale Audiowege aktiv'))throw Error('Stopped session reports live route');
      summary.scrollIntoView({block:'center'});
    })()`);
    await new Promise(resolve => setTimeout(resolve, 200));
    await fs.promises.writeFile(path.join(__dirname, '../dist/qa-routing.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async()=>{
      document.getElementById('vcVoiceMeeterModeToggle').checked=false;document.dispatchEvent(new Event('change'));
      const check=document.getElementById('vcInspectRoutesBtn');check.click();
      for(let i=0;i<100&&check.disabled;i++)await new Promise(r=>setTimeout(r,20));
      const findings=document.getElementById('vcRouteFindings');
      if(!findings.textContent.includes('normale UND die veränderte Stimme')||document.getElementById('vcRouteSummary').dataset.warning!=='true')throw Error('Parallel B1 path not shown');
      findings.scrollIntoView({block:'center'});
    })()`);
    await win.webContents.executeJavaScript(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    await fs.promises.writeFile(path.join(__dirname,'../dist/qa-route-warning.png'),(await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async()=>{
      await fetch('/fixture-safe-routing');const check=document.getElementById('vcInspectRoutesBtn');check.click();
      for(let i=0;i<100&&check.disabled;i++)await new Promise(r=>setTimeout(r,20));
      if(document.querySelectorAll('.vc-routing-finding').length!==0)throw Error('Old warning persisted after new snapshot');
      if(document.getElementById('vcVoiceMeeterModeToggle').checked)throw Error('Inspection changed mode preference');
    })()`);
    console.log('AI_UI_OK');
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { win.destroy(); server.closeAllConnections(); server.close(); app.exit(process.exitCode || 0); }
});
