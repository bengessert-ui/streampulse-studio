const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const {fixture}=require('./lite-fixture');
app.setName('StreamPulse Notification Verification');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
  const f=fixture({liteMode:true,popupSoundEnabled:true,popupSoundType:'arcade',popupDuration:44,popupClickThrough:false,liteSettings:{channel:'lite_channel',ttsEnabled:false,popupClickThrough:false,popupDuration:10,audioDeviceId:'qa-headphones'}});
  const studio=fixture({popupSoundEnabled:true,popupSoundType:'chime',popupClickThrough:false,popupDuration:2});
  const out=path.resolve(__dirname,'../dist');fs.mkdirSync(out,{recursive:true});const windows=[];
  const make=(width=1280,height=1000)=>{const w=new BrowserWindow({show:false,width,height,webPreferences:{backgroundThrottling:false}});windows.push(w);return w;};
  const win=make();win.webContents.session.webRequest.onBeforeRequest((req,cb)=>cb({cancel:!/^(http|ws):\/\/127\.0\.0\.1:/.test(req.url)&&!req.url.startsWith('devtools:')}));
  const run=code=>win.webContents.executeJavaScript(code);
  async function waitFor(w,expression){for(let i=0;i<220;i++){if(await w.webContents.executeJavaScript(`Boolean(${expression})`))return;await delay(25);}throw Error('UI timeout: '+expression);}
  async function waitSetting(key,value){for(let i=0;i<160;i++){if(f.settings.get()[key]===value)return;await delay(25);}throw Error('Not saved: '+key);}
  async function field(id,value,key){await run(`(()=>{const el=document.getElementById(${JSON.stringify(id)});if(el.type==='checkbox')el.checked=${JSON.stringify(value)};else el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);if(key)await waitSetting(key,value);}
  async function spy(w){await w.webContents.executeJavaScript(`window.qaPlayed=[];window.qaBlobs=new Map();const makeUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=makeUrl(blob);qaBlobs.set(url,{type:blob.type,bytes:blob.size});return url;};window.Audio=class{constructor(url){this.url=url;}async setSinkId(id){this.sink=id;}async play(){qaPlayed.push({sink:this.sink||'default',volume:this.volume,...qaBlobs.get(this.url)});this.done=setTimeout(()=>this.onended?.(),60);}pause(){clearTimeout(this.done);}};void 0;`);}
  async function capture(w,name){await w.webContents.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await delay(100);fs.writeFileSync(path.join(out,name),(await w.webContents.capturePage()).toPNG());}
  try{
    const base=`http://127.0.0.1:${await f.startServer(0)}`,studioBase=`http://127.0.0.1:${await studio.startServer(0)}`;
    const pkgVersion=require('../package.json').version;
    await win.loadURL(base+'/lite.html');await waitFor(win,`document.getElementById('version').textContent.includes(${JSON.stringify(pkgVersion)})`);
    const decoded=await run(`(async()=>{const ctx=new OfflineAudioContext(1,24000,24000),result=[];for(const type of Object.keys(MESSAGE_SOUNDS)){const wave=createMessageTone(type),audio=await ctx.decodeAudioData(wave.buffer.slice(0));result.push({type,duration:audio.duration,channels:audio.numberOfChannels});}return result;})()`);
    if(decoded.length<12||decoded.some(sound=>sound.channels!==1||sound.duration<=0))throw Error('A selectable sound cannot be decoded');
    const popup=make(480,640),overlay=make(480,640),studioPopup=make(480,640);
    await popup.loadURL(base+'/popup.html');await overlay.loadURL(base+'/overlay.html');await studioPopup.loadURL(studioBase+'/popup.html');
    await delay(180);await spy(win);await spy(popup);await spy(studioPopup);
    await run(`Object.defineProperty(navigator.mediaDevices,'enumerateDevices',{configurable:true,value:async()=>[{kind:'audiooutput',deviceId:'qa-headphones',label:'Kopfhörer (Test)'},{kind:'audiooutput',deviceId:'qa-speakers',label:'Lautsprecher (Test)'}]});document.getElementById('refreshAudioOutputs').click()`);
    const message=(id,channel='lite_channel')=>({id,channel,username:'StreamFan',originalText:'Eine neue Nachricht zum Testen.',translatedText:'Eine neue Nachricht zum Testen.',sourceLang:'de',detectedLang:'de',wasTranslated:false,timestamp:new Date().toISOString()});
    const emit=id=>f.twitch.emit('chatMessage',message(id));
    emit('quiet');await waitFor(popup,`document.querySelector('.popup-card')`);await delay(100);
    if(await run('qaPlayed.length'))throw Error('Sound played while disabled');
    if(await popup.webContents.executeJavaScript(`document.querySelector('.popup-card button')!==null`))throw Error('Lite popup still has a close button');
    studio.twitch.emit('chatMessage',message('studio','studio_channel'));await waitFor(studioPopup,`document.querySelector('.popup-card')&&window.qaPlayed.length===1`);
    if(await studioPopup.webContents.executeJavaScript(`document.querySelector('.popup-card button')!==null`))throw Error('Studio popup still has a close button');
    await capture(popup,'qa-popup-without-close-button.png');
    await field('messageSoundType','arcade','popupSoundType');await field('messageSoundVolume',22,'popupSoundVolume');await field('messageSoundEnabled',true,'popupSoundEnabled');
    emit('live-1');await waitFor(win,`qaPlayed.length===1`);
    if(await run(`qaPlayed[0].sink!=='qa-headphones'||qaPlayed[0].volume!==.22||qaPlayed[0].type!=='audio/wav'`))throw Error('Notification did not use chosen output/volume');
    await delay(100);if(await popup.webContents.executeJavaScript('qaPlayed.length'))throw Error('Duplicate notification from Lite popup');
    await field('popupEnabled',false,'popupEnabled');emit('no-popup');await waitFor(win,`qaPlayed.length===2`);
    await field('messageSoundVolume',0,'popupSoundVolume');emit('zero-volume');await delay(150);if(await run('qaPlayed.length!==2'))throw Error('Zero volume played a sound');
    await field('messageSoundEnabled',false,'popupSoundEnabled');await field('messageSoundVolume',33,'popupSoundVolume');await field('messageSoundType','chime','popupSoundType');
    await field('messageSoundAudioOutput','qa-speakers','popupSoundAudioDeviceId');
    await run(`document.getElementById('testMessageSound').click()`);await waitFor(win,`qaPlayed.length===3&&!document.getElementById('testMessageSound').disabled`);
    if(await run(`qaPlayed[2].sink!=='qa-speakers'`))throw Error('Dedicated message sound output device was not used');
    await field('messageSoundAudioOutput','','popupSoundAudioDeviceId');
    if(f.settings.get().ttsEnabled||f.settings.get().popupSoundEnabled)throw Error('Preview enabled live sound or TTS');
    await capture(win,'qa-lite-notification-settings.png');
    await field('popupEnabled',true,'popupEnabled');await field('litePopupDuration',2,'popupDuration');
    await field('overlayTimerMode','timed');await waitSetting('overlayAutoHide',10);await field('liteOverlayDuration',2,'overlayAutoHide');
    f.twitch.emit('chatCleared',{});emit('timer-2');await waitFor(popup,`document.querySelector('[data-msg-id="timer-2"]')`);await waitFor(overlay,`document.querySelector('[data-msg-id="timer-2"]')`);
    await waitFor(popup,`!document.querySelector('[data-msg-id="timer-2"]')`);await waitFor(overlay,`!document.querySelector('[data-msg-id="timer-2"]')`);
    await field('overlayTimerMode','keep');await waitSetting('overlayAutoHide',0);emit('keep');await waitFor(overlay,`document.querySelector('[data-msg-id="keep"]')`);await delay(2500);
    if(!await overlay.webContents.executeJavaScript(`Boolean(document.querySelector('[data-msg-id="keep"]'))`))throw Error('Keep messages setting expired');
    await field('litePopupDuration',10,'popupDuration');await field('overlayTimerMode','timed');await field('liteOverlayDuration',10,'overlayAutoHide');
    f.twitch.emit('chatCleared',{});emit('changed-timer');await waitFor(popup,`document.querySelector('[data-msg-id="changed-timer"]')`);await delay(400);
    await field('litePopupDuration',2,'popupDuration');await field('liteOverlayDuration',2,'overlayAutoHide');
    await waitFor(popup,`!document.querySelector('[data-msg-id="changed-timer"]')`);await waitFor(overlay,`!document.querySelector('[data-msg-id="changed-timer"]')`);
    await run(`document.querySelector('[data-popup-seconds="10"]').click()`);await waitSetting('popupDuration',10);
    await run(`document.getElementById('displaySettings').scrollIntoView({block:'start'})`);await capture(win,'qa-lite-message-timers.png');
    const accessibility=await run(`({buttonHeight:document.getElementById('testMessageSound').getBoundingClientRect().height,labelSize:parseFloat(getComputedStyle(document.querySelector('label[for="litePopupDuration"]')).fontSize),timerLabel:document.getElementById('litePopupDuration').labels.length,dialogButton:document.getElementById('closeAppearance').textContent.trim(),quickGuide:document.querySelectorAll('.quick-guide li').length})`);
    if(accessibility.buttonHeight<44||accessibility.labelSize<14||!accessibility.timerLabel||accessibility.dialogButton!=='Fertig'||accessibility.quickGuide!==3)throw Error('Simple controls are not readable/labeled');
    win.setSize(680,1000);await delay(100);if(await run(`document.documentElement.scrollWidth>innerWidth`))throw Error('Compact layout overflows');await capture(win,'qa-lite-simple-compact.png');
    if(f.settings.getRaw().popupDuration!==44||f.settings.getRaw().popupSoundType!=='arcade')throw Error('Lite overwrote Studio settings');
    const report={noCloseButtonInLite:true,noCloseButtonInStudio:true,fourSelectableSounds:true,decodedSounds:decoded,explicitPreview:true,selectedAudioOutput:true,noDuplicateSound:true,soundIndependentOfPopupsAndTts:true,zeroVolumeSilent:true,popupTimerWorks:true,overlayTimerWorks:true,keepMessagesWorks:true,liveTimerChangesWork:true,largeLabeledControls:accessibility,compactLayout:true,studioPreserved:true};
    fs.writeFileSync(path.join(out,'qa-lite-notifications.json'),JSON.stringify({...report,verifiedAt:new Date().toISOString()},null,2));
    const staleError=path.join(out,'qa-lite-notifications-error.txt');if(fs.existsSync(staleError))fs.unlinkSync(staleError);
    console.log('NOTIFICATIONS_UI_OK',JSON.stringify(report));
  }catch(error){fs.writeFileSync(path.join(out,'qa-lite-notifications-error.txt'),error.stack||String(error));console.error(error);process.exitCode=1;}
  finally{for(const w of windows)if(!w.isDestroyed())w.destroy();f.server.close();studio.server.close();app.exit(process.exitCode||0);}
});
