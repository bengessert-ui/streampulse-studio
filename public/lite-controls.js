(() => {
  const $=id=>document.getElementById(id);
  const range=(key,label,min,max,unit='')=>({key,label,type:'range',min,max,unit});
  const color=(key,label)=>({key,label,type:'color'});
  const check=(key,label)=>({key,label,type:'checkbox'});
  const select=(key,label,options)=>({key,label,type:'select',options});
  const fonts=['Segoe UI','Arial','Verdana','Georgia','Courier New','Inter'];
  const fields={
    popup:[
      color('popupBgColor','Hintergrundfarbe'),range('popupBgOpacity','Hintergrund sichtbar (0 % = unsichtbar)',0,100,'%'),
      color('popupTextColor','Textfarbe'),color('popupAccentColor','Namens- und Akzentfarbe'),
      range('popupFontSize','Schriftgröße',10,48,'px'),select('popupFontFamily','Schriftart',fonts),
      range('popupBorderWidth','Rahmenstärke',0,8,'px'),color('popupBorderColor','Rahmenfarbe'),
      range('popupBorderRadius','Runde Ecken',0,40,'px'),range('popupDuration','Nachricht sichtbar für',2,120,'Sekunden'),
      check('popupShowOriginal','Originaltext zusätzlich anzeigen'),check('popupShowUsername','Namen anzeigen'),
      check('popupShowTime','Uhrzeit anzeigen'),check('popupShowTimerBar','Zeitbalken anzeigen')
    ],
    overlay:[
      color('overlayBubbleBgColor','Nachrichten-Hintergrund'),range('overlayBubbleBgOpacity','Hintergrund sichtbar (0 % = unsichtbar)',0,100,'%'),
      color('overlayTextColor','Textfarbe'),color('overlayAccentColor','Namensfarbe'),
      range('overlayFontSize','Schriftgröße',10,48,'px'),select('overlayFontFamily','Schriftart',fonts),
      range('overlayBubbleBorderWidth','Nachrichten-Rahmen',0,8,'px'),color('overlayBubbleBorderColor','Rahmenfarbe'),
      range('overlayBorderRadius','Runde Ecken',0,40,'px'),range('overlayMessageGap','Nachrichtenabstand',0,32,'px'),
      check('overlayShowOriginal','Originaltext zusätzlich anzeigen'),check('overlayShowUsername','Namen anzeigen'),
      check('overlayShowTimestamp','Uhrzeit anzeigen'),select('overlayTextShadow','Textschatten',[['none','Aus'],['soft','Dezent'],['strong','Kräftig']])
    ]
  };
  const advanced={
    popup:[
      check('popupUseGradient','Farbverlauf verwenden'),color('popupBgColor2','Zweite Hintergrundfarbe'),range('popupGlowStrength','Leuchten (mit Hintergrund)',0,40,'px'),
      range('popupMaxCount','Gleichzeitige Popups',1,8),range('popupWidth','Breite',260,1000,'px'),range('popupHeight','Höhe des Popup-Bereichs',180,1200,'px'),
      select('popupPosition','Bildschirmecke',[['top-right','Oben rechts'],['top-left','Oben links'],['bottom-right','Unten rechts'],['bottom-left','Unten links'],['custom','Eigene Position']]),
      check('popupClickThrough','Mausklicks durch Popups durchlassen')
    ],
    overlay:[
      color('overlayBgColor','Fenster-Hintergrund'),range('overlayBgOpacity','Fenster-Deckkraft',0,100,'%'),
      range('overlayOuterBorderWidth','Fenster-Rahmen',0,8,'px'),color('overlayOuterBorderColor','Fenster-Rahmenfarbe'),range('overlayOuterGlow','Fenster-Leuchten',0,40,'px'),
      range('overlayWidth','Fensterbreite',240,1200,'px'),range('overlayHeight','Fensterhöhe',180,1400,'px'),
      range('overlayAutoHide','Ausblenden nach (0 = stehen lassen)',0,300,'Sekunden'),range('overlayMaxMessages','Sichtbare Nachrichten',1,100),
      select('overlayDirection','Neue Nachrichten',[['bottom-up','Unten anhängen'],['top-down','Oben einfügen']]),
      select('overlayTopbarMode','Titelleiste zum Verschieben',[['hover','Beim Berühren mit der Maus'],['visible','Immer anzeigen'],['hidden','Verbergen']]),
      check('overlayClickThrough','Mausklicks durch Overlay durchlassen')
    ]
  };
  let api,active='popup',devices=[];
  function makeField(spec){
    const label=document.createElement('label');label.className=`design-field ${spec.type==='checkbox'?'design-check':''}`;
    const title=document.createElement('span');title.textContent=spec.label;
    const input=document.createElement(spec.type==='select'?'select':'input');input.id='design-'+spec.key;input.dataset.setting=spec.key;
    if(spec.type==='select')for(const option of spec.options){const [value,text]=Array.isArray(option)?option:[option,option];input.add(new Option(text,value));}
    else input.type=spec.type;
    if(spec.type==='range'){input.min=spec.min;input.max=spec.max;input.step=1;const output=document.createElement('output');output.id=input.id+'-value';title.append(output);}
    if(spec.type==='checkbox')label.append(input,title);else label.append(title,input);
    input.addEventListener('input',()=>{
      const value=spec.type==='checkbox'?input.checked:spec.type==='range'?Number(input.value):input.value;
      Object.assign(api.getSettings(),{[spec.key]:value});updateOutput(spec);renderPreview();
    });
    input.addEventListener('change',()=>commit({[spec.key]:spec.type==='checkbox'?input.checked:spec.type==='range'?Number(input.value):input.value}));
    return label;
  }
  function updateOutput(spec){const out=$('design-'+spec.key+'-value');if(out)out.textContent=`${$('design-'+spec.key).value}${spec.unit?' '+spec.unit:''}`;}
  async function commit(patch){
    $('designSaveStatus').textContent='Wird gespeichert …';
    const ok=await api.save(patch);
    $('designSaveStatus').textContent=ok?'Änderungen gespeichert.':'Speichern fehlgeschlagen. Bitte erneut versuchen.';
  }
  function open(target){
    active=target;
    for(const name of ['popup','overlay']){
      $(name+'DesignFields').hidden=name!==target;
      $(name+'DesignTab').setAttribute('aria-selected',String(name===target));
    }
    $('testDesignPopup').hidden=target!=='popup';renderPreview();
    if(!$('appearanceDialog').open)$('appearanceDialog').showModal();
  }
  function rgba(hex,opacity){const value=parseInt(String(hex||'#000000').slice(1),16);return `rgba(${value>>16&255},${value>>8&255},${value&255},${Number(opacity)/100})`;}
  function renderPreview(){
    const s=api.getSettings(),popup=active==='popup',p=popup?'popup':'overlay';
    const card=$('designPreviewCard'),frame=$('designPreviewFrame');
    const opacity=popup?s.popupBgOpacity:s.overlayBubbleBgOpacity;
    const bg=popup?s.popupBgColor:s.overlayBubbleBgColor;
    const border=popup?s.popupBorderWidth:s.overlayBubbleBorderWidth;
    const borderColor=popup?s.popupBorderColor:s.overlayBubbleBorderColor;
    card.style.background=opacity===0?'transparent':popup&&s.popupUseGradient?`linear-gradient(135deg,${rgba(bg,opacity)},${rgba(s.popupBgColor2,opacity)})`:rgba(bg,opacity);
    card.style.border=`${border}px solid ${borderColor}`;
    card.style.borderRadius=`${popup?s.popupBorderRadius:s.overlayBorderRadius}px`;
    card.style.fontFamily=s[p+'FontFamily'];card.style.fontSize=s[p+'FontSize']+'px';card.style.color=s[p+'TextColor'];
    card.style.boxShadow=popup&&opacity>0&&s.popupGlowStrength>0?`0 0 ${s.popupGlowStrength}px ${rgba(s.popupBorderColor,50)}`:'none';
    frame.style.background=popup?'transparent':rgba(s.overlayBgColor,s.overlayBgOpacity);
    frame.style.border=popup?'none':`${s.overlayOuterBorderWidth}px solid ${s.overlayOuterBorderColor}`;
    frame.style.boxShadow=!popup&&s.overlayOuterGlow>0?`0 0 ${s.overlayOuterGlow}px ${rgba(s.overlayOuterBorderColor,50)}`:'none';
    $('designPreviewName').style.color=s[p+'AccentColor'];
    $('designPreviewName').hidden=s[p+'ShowUsername']===false;
    $('designPreviewOriginal').hidden=s[p+'ShowOriginal']===false;
    $('designPreviewTime').hidden=popup?!s.popupShowTime:!s.overlayShowTimestamp;
    $('designPreviewTimer').hidden=!popup||!s.popupShowTimerBar;
    $('designPreviewTimer').style.background=s.popupAccentColor;
    $('designPreviewText').style.textShadow=!popup&&s.overlayTextShadow==='strong'?'0 2px 6px #000':!popup&&s.overlayTextShadow==='soft'?'0 1px 3px #000b':'none';
  }
  function renderDevices(){
    const s=api.getSettings();
    const selected=s.audioDeviceId||'default',select=$('audioOutput');
    select.replaceChildren(new Option('Windows-Standard','default'));
    const unique=new Set(['default']);
    for(const device of devices){
      if(!device.deviceId||unique.has(device.deviceId))continue;
      unique.add(device.deviceId);select.add(new Option(device.label||`Audioausgabe ${unique.size-1}`,device.deviceId));
    }
    if(!unique.has(selected))select.add(new Option('Gespeicherte Ausgabe · nicht verfügbar',selected));
    select.value=selected;
    $('audioOutputStatus').textContent=unique.has(selected)?'': 'Das gespeicherte Gerät ist nicht angeschlossen oder noch nicht verfügbar.';

    const soundSelect=$('messageSoundAudioOutput');
    if(soundSelect){
      const soundSelected=s.popupSoundAudioDeviceId||'';
      soundSelect.replaceChildren(new Option('Wie Vorlesen (Standard)',''),new Option('Windows-Standard','default'));
      const uniqueSound=new Set(['','default']);
      for(const device of devices){
        if(!device.deviceId||uniqueSound.has(device.deviceId))continue;
        uniqueSound.add(device.deviceId);soundSelect.add(new Option(device.label||`Audioausgabe ${uniqueSound.size-2}`,device.deviceId));
      }
      if(!uniqueSound.has(soundSelected))soundSelect.add(new Option('Gespeicherte Ausgabe · nicht verfügbar',soundSelected));
      soundSelect.value=soundSelected;
      const soundStatus=$('messageSoundOutputStatus');
      if(soundStatus)soundStatus.textContent=uniqueSound.has(soundSelected)?'':'Das gespeicherte Ton-Gerät ist nicht angeschlossen oder noch nicht verfügbar.';
    }
  }
  async function refreshDevices(){
    try{
      if(!navigator.mediaDevices?.enumerateDevices)throw Error('Audiogeräte können hier nicht geladen werden. Bitte die StreamPulse-App verwenden.');
      devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='audiooutput');
      renderDevices();
      const s=api.getSettings();
      if(s.audioDeviceId&&s.audioDeviceId!=='default'&&!devices.some(device=>device.deviceId===s.audioDeviceId))api.stopAudio();
      if(s.popupSoundAudioDeviceId&&s.popupSoundAudioDeviceId!=='default'&&!devices.some(device=>device.deviceId===s.popupSoundAudioDeviceId))api.stopSound?.();
    }catch(error){$('audioOutputStatus').textContent=error.message;}
  }
  window.liteControls={
    bind(actions){
      api=actions;
      for(const name of ['popup','overlay']){
        const grid=document.createElement('div');grid.className='design-grid';fields[name].forEach(spec=>grid.append(makeField(spec)));$(name+'DesignFields').append(grid);
        const details=document.createElement('details');details.className='design-advanced';const summary=document.createElement('summary');summary.textContent='Weitere Einstellungen';details.append(summary);
        const advancedGrid=document.createElement('div');advancedGrid.className='design-grid';advanced[name].forEach(spec=>advancedGrid.append(makeField(spec)));details.append(advancedGrid);$(name+'DesignFields').append(details);
        $(name+'DesignBtn').onclick=()=>open(name);$(name+'DesignTab').onclick=()=>open(name);
      }
      $('closeAppearance').onclick=()=>$('appearanceDialog').close();
      $('appearanceDialog').addEventListener('click',event=>{if(event.target===$('appearanceDialog')){const b=$('appearanceDialog').getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)$('appearanceDialog').close();}});
      for(const [id,preset] of [['textDesignPreset','text'],['boxDesignPreset','box'],['mintDesignPreset','mint'],['violetDesignPreset','violet'],['oledDesignPreset','oled'],['goldDesignPreset','gold'],['resetDesignPreset','reset']]){const btn=$(id);if(btn)btn.onclick=()=>commit({designPreset:`${active}-${preset}`});}
      $('previewBackdropBtn').onclick=()=>$('designPreviewStage').classList.toggle('light');
      $('testDesignPopup').onclick=()=>api.post('/api/popup/test').catch(error=>{$('designSaveStatus').textContent=error.message;});
      $('audioOutput').onchange=()=>{api.stopTts?.();if(!api.getSettings().popupSoundAudioDeviceId)api.stopSound?.();api.notice('');Object.assign(api.getSettings(),{audioDeviceId:$('audioOutput').value});api.save({audioDeviceId:$('audioOutput').value});};
      if($('messageSoundAudioOutput'))$('messageSoundAudioOutput').onchange=()=>{api.stopSound?.();api.notice('');const v=$('messageSoundAudioOutput').value;Object.assign(api.getSettings(),{popupSoundAudioDeviceId:v});api.save({popupSoundAudioDeviceId:v});};
      $('refreshAudioOutputs').onclick=refreshDevices;
      if($('refreshSoundAudioOutputs'))$('refreshSoundAudioOutputs').onclick=refreshDevices;
      $('testAudioOutput').onclick=()=>{api.notice('');if(api.getSettings().audioDeviceId)api.testAudio();};
      navigator.mediaDevices?.addEventListener?.('devicechange',refreshDevices);
      refreshDevices();
    },
    applySettings(settings){
      if(!api)return;
      for(const spec of [...fields.popup,...fields.overlay,...advanced.popup,...advanced.overlay]){
        const input=$('design-'+spec.key);
        if(document.activeElement!==input){if(spec.type==='checkbox')input.checked=Boolean(settings[spec.key]);else input.value=settings[spec.key];}
        updateOutput(spec);
      }
      renderDevices();renderPreview();
      $('design-popupGlowStrength').disabled=settings.popupBgOpacity===0;
    },
    audioState(state){$('testAudioOutput').disabled=state.preview;$('testAudioOutput').textContent=state.preview?'Test läuft …':'Ausgabe testen';},
    audioError(message){$('audioOutputStatus').textContent=message;}
  };
})();
