const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const {fixture}=require('./lite-fixture');
app.setName('StreamPulse Lite Design Verification');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
  const f=fixture({liteMode:true,popupBgOpacity:49,overlayTextColor:'#abcdef',audioDeviceId:'studio-output',liteSettings:{channel:'lite_channel',ttsEnabled:false,popupDuration:30}});
  const out=path.resolve(__dirname,'../dist');fs.mkdirSync(out,{recursive:true});
  const windows=[];
  const makeWindow=(width,height)=>{const win=new BrowserWindow({show:false,width,height,webPreferences:{backgroundThrottling:false}});windows.push(win);return win;};
  const win=makeWindow(1280,1000);
  win.webContents.session.webRequest.onBeforeRequest((request,callback)=>callback({cancel:!/^(http|ws):\/\/127\.0\.0\.1:/.test(request.url)&&!request.url.startsWith('devtools:')}));
  async function waitFor(window,expression){for(let i=0;i<160;i++){if(await window.webContents.executeJavaScript(`Boolean(${expression})`))return;await delay(25);}throw Error('UI timeout: '+expression);}
  async function waitSetting(key,value){for(let i=0;i<160;i++){if(f.settings.get()[key]===value)return;await delay(25);}throw Error('Setting not saved: '+key);}
  const run=code=>win.webContents.executeJavaScript(code);
  async function field(key,value){await run(`(()=>{const input=document.getElementById(${JSON.stringify('design-'+key)});if(input.type==='checkbox')input.checked=${JSON.stringify(value)};else input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`);await waitSetting(key,value);}
  async function capture(window,name){await window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(100);fs.writeFileSync(path.join(out,name),(await window.webContents.capturePage()).toPNG());}
  try{
    const port=await f.startServer(0),base=`http://127.0.0.1:${port}`;
    const pkgVersion=require('../package.json').version;
    await win.loadURL(base+'/lite.html');await waitFor(win,`document.getElementById('version').textContent.includes(${JSON.stringify(pkgVersion)})`);
    const overlay=makeWindow(480,640),popup=makeWindow(480,640);
    await overlay.loadURL(base+'/overlay.html');await popup.loadURL(base+'/popup.html');await delay(150);
    const emit=id=>f.twitch.emit('chatMessage',{id,channel:'lite_channel',username:'StreamFan',originalText:'Hello! Glad you are here.',translatedText:'Hallo! Schön, dass du dabei bist.',sourceLang:'en',detectedLang:'en',isTranslated:true,wasTranslated:true,timestamp:new Date().toISOString()});
    emit('design-1');await waitFor(popup,`document.querySelector('.popup-card')`);await waitFor(overlay,`document.querySelector('.ov-msg')`);
    await run(`document.getElementById('popupDesignBtn').click();document.getElementById('textDesignPreset').click()`);
    await waitSetting('popupBgOpacity',0);
    await waitFor(popup,`(()=>{const card=document.querySelector('.popup-card'),s=getComputedStyle(card);return card.classList.contains('is-transparent')&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.borderTopWidth==='0px'&&s.boxShadow==='none'&&s.backdropFilter==='none';})()`);
    await waitFor(win,`getComputedStyle(document.getElementById('designPreviewCard')).backgroundColor==='rgba(0, 0, 0, 0)'`);
    await capture(win,'qa-lite-transparent-design.png');
    await run(`document.getElementById('boxDesignPreset').click()`);await waitSetting('popupBgOpacity',96);
    await field('popupBgColor','#32455a');await field('popupBgOpacity',43);await field('popupTextColor','#ffdeb1');await field('popupFontSize',22);await field('popupBorderRadius',4);await field('popupShowOriginal',false);
    await waitFor(popup,`(()=>{const card=document.querySelector('.popup-card'),s=getComputedStyle(card);return !card.classList.contains('is-transparent')&&s.backgroundColor==='rgba(50, 69, 90, 0.43)'&&s.borderRadius==='4px'&&getComputedStyle(card.querySelector('.popup-message')).fontSize==='22px'&&getComputedStyle(card.querySelector('.popup-original')).display==='none';})()`);
    await capture(win,'qa-lite-popup-editor.png');await capture(popup,'qa-lite-popup-custom.png');
    await run(`document.getElementById('overlayDesignTab').click();document.getElementById('textDesignPreset').click()`);await waitSetting('overlayBubbleBgOpacity',0);
    await waitFor(overlay,`(()=>{const item=document.querySelector('.ov-msg'),s=getComputedStyle(item),frame=getComputedStyle(document.getElementById('overlayFrame'));return item.classList.contains('is-transparent')&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.borderTopWidth==='0px'&&frame.backgroundColor==='rgba(0, 0, 0, 0)'&&frame.boxShadow==='none';})()`);
    await field('overlayBubbleBgOpacity',65);await field('overlayBubbleBgColor','#1d3144');await field('overlayTextColor','#ffe0a6');await field('overlayFontSize',25);await field('overlayShowOriginal',false);await field('overlayShowUsername',false);
    await waitFor(overlay,`(()=>{const item=document.querySelector('.ov-msg'),s=getComputedStyle(item);return !item.classList.contains('is-transparent')&&s.backgroundColor==='rgba(29, 49, 68, 0.65)'&&s.fontSize==='25px'&&s.color==='rgb(255, 224, 166)'&&getComputedStyle(item.querySelector('.ov-orig')).display==='none'&&getComputedStyle(item.querySelector('.ov-user')).display==='none';})()`);
    await capture(win,'qa-lite-overlay-editor.png');await capture(overlay,'qa-lite-overlay-custom.png');
    await run(`document.getElementById('closeAppearance').click();window.qaAudios=[];window.qaAvailableOutputs=['qa-headphones','qa-virtual'];Object.defineProperty(navigator.mediaDevices,'enumerateDevices',{configurable:true,value:async()=>[{kind:'audioinput',deviceId:'not-an-output',label:'Mikrofon'},...qaAvailableOutputs.map(id=>({kind:'audiooutput',deviceId:id,label:id==='qa-headphones'?'Kopfhörer (Test)':'VoiceMeeter Input (Test)'}))]});window.Audio=class{constructor(){qaAudios.push(this)}async setSinkId(id){if(id!=='default'&&!qaAvailableOutputs.includes(id))throw Error('device removed');this.sink=id;}async play(){this.started=true;}pause(){this.paused=true;}};document.getElementById('refreshAudioOutputs').click();`);
    await waitFor(win,`document.getElementById('audioOutput').options.length===3`);
    await run(`document.getElementById('audioOutput').value='qa-headphones';document.getElementById('audioOutput').dispatchEvent(new Event('change'))`);await waitSetting('audioDeviceId','qa-headphones');
    await run(`document.getElementById('testAudioOutput').click()`);await waitFor(win,`window.qaAudios[0]?.started&&window.qaAudios[0].sink==='qa-headphones'`);
    if(f.settings.get().ttsEnabled)throw Error('Output preview enabled chat TTS');
    await run(`qaAudios[0].onended();document.getElementById('ttsEnabled').click()`);await waitSetting('ttsEnabled',true);await delay(50);
    emit('audio-1');await waitFor(win,`window.qaAudios[1]?.started&&window.qaAudios[1].sink==='qa-headphones'`);
    await run(`document.getElementById('audioOutput').value='qa-virtual';document.getElementById('audioOutput').dispatchEvent(new Event('change'))`);await waitSetting('audioDeviceId','qa-virtual');
    await waitFor(win,`qaAudios[1].paused`);emit('audio-2');await waitFor(win,`qaAudios[2]?.started&&qaAudios[2].sink==='qa-virtual'`);
    await run(`document.getElementById('ttsEnabled').click();window.qaAvailableOutputs=['qa-headphones'];document.getElementById('refreshAudioOutputs').click()`);await waitSetting('ttsEnabled',false);
    await waitFor(win,`document.getElementById('audioOutput').value==='qa-virtual'&&document.getElementById('audioOutputStatus').textContent.includes('nicht angeschlossen')`);
    await run(`document.getElementById('testAudioOutput').click()`);await waitFor(win,`document.getElementById('audioOutputStatus').textContent.includes('Audioausgabe ist nicht verfügbar')`);
    if(await run(`qaAudios[3]?.started===true`))throw Error('Missing output played on default');
    await run(`document.getElementById('overlayDesignBtn').click()`);win.setSize(680,1000);await delay(100);
    if(await run(`document.getElementById('appearanceDialog').scrollWidth>document.getElementById('appearanceDialog').clientWidth||document.documentElement.scrollWidth>innerWidth`))throw Error('Design editor overflows compact view');
    await capture(win,'qa-lite-editor-compact.png');
    const raw=f.settings.getRaw();if(raw.popupBgOpacity!==49||raw.overlayTextColor!=='#abcdef'||raw.audioDeviceId!=='studio-output')throw Error('Studio design or audio output changed');
    const report={transparentPopup:true,transparentOverlay:true,liveStyleChanges:true,restoredBackground:true,customFontAndColors:true,hiddenOriginal:true,chosenAudioOutput:true,outputPreviewWithTtsOff:true,outputChangeStopsOldVoice:true,missingOutputStaysSilent:true,compactLayout:true,studioPreserved:true};
    fs.writeFileSync(path.join(out,'qa-lite-design.json'),JSON.stringify(report,null,2));console.log('LITE_DESIGN_OK',JSON.stringify(report));
  }catch(error){fs.writeFileSync(path.join(out,'qa-lite-design-error.txt'),error.stack||String(error));console.error(error);process.exitCode=1;}
  finally{for(const window of windows)if(!window.isDestroyed())window.destroy();f.server.close();app.exit(process.exitCode||0);}
});
