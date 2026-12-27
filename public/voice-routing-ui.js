(() => {
  const byId = id => document.getElementById(id);
  let last = '', context = '', inspection = null, inspecting = false, inspectionError = '', lastAutoContext = '';
  function analyze(snapshot, options) {
    const strips = snapshot.strips || [];
    const mic = strips.find(strip => strip.index === options.strip);
    const cable = strips.find(strip => /cable output/i.test(strip.device || ''));
    const findings = [];
    if (!mic?.device || /cable|virtual|voicemeeter/i.test(mic.device)) findings.push({code:'microphone',text:'Die gewählte Hardware-Spur ist kein erkennbares echtes Mikrofon. Wähle die Mikrofonspur für den B1-Modus.'});
    if (!cable) findings.push({code:'cable',text:'Keine eigene CABLE-Output-Spur erkannt. Die B1-Einrichtung kann so nicht geprüft werden.'});
    if (mic?.device && cable && mic.index !== cable.index && mic.B1 === 1 && cable.B1 === 1) findings.push({code:'parallel-b1',text:`${mic.device} und ${cable.device} liegen gleichzeitig auf B1. Bei aktivem Voice Changer und Discord-Eingang „Voicemeeter Out B1“ hört man die normale UND die veränderte Stimme. Voice Changer ausschalten und „Discord über VoiceMeeter B1 verwenden“ einschalten; die übrigen PC-Audiowege bleiben erhalten.`});
    if (cable && [cable.A1,cable.A2,cable.A3].some(value => value === 1)) findings.push({code:'cable-monitor',text:options.monitor?'Die Kabelspur wird zusätzlich in VoiceMeeter abgehört. Zusammen mit StreamPulse kann die veränderte Stimme zweimal bei dir ankommen. Der optionale B1-Modus übernimmt auch das Abhören vorübergehend.':'VoiceMeeter hört die Kabelspur selbst ab. Deshalb kann die veränderte Stimme bei dir hörbar bleiben, obwohl das Abhören in StreamPulse aus ist. Der optionale B1-Modus übernimmt diesen Weg nur während der Stimmumwandlung.'});
    if (cable && cable.B1 === 0 && options.mixer) findings.push({code:'cable-b1',text:'CABLE Output erreicht B1 nicht. Der B1-Modus kann darüber keine veränderte Stimme an Discord senden.'});
    if(options.mixer && !options.active)for(const finding of findings){
      if(finding.code==='parallel-b1'){finding.level='info';finding.text='Mikrofon und Kabel liegen momentan auf B1. Der B1-Modus ist bereits ausgewählt: Beim Start ersetzt StreamPulse die normale Mikrofonspur vorübergehend und stellt sie beim Stoppen wieder her.';}
      if(finding.code==='cable-monitor'){finding.level='info';finding.text='Die Kabelspur wird momentan in VoiceMeeter abgehört. Der gewählte B1-Modus übergibt das Abhören während des Voice Changers an den Monitor-Schalter und stellt den vorherigen Weg danach wieder her.';}
    }
    return findings;
  }
  window.analyzeVoiceMeeterRoutes = analyze;
  function contextKey() {
    return JSON.stringify([Boolean(window.voiceChanger?.isActive),Boolean(window.voiceChanger?._startPromise),Boolean(window.voiceChanger?._vmToken),byId('vcVoiceMeeterModeToggle')?.checked,byId('vcVoiceMeeterStripSelect')?.value,byId('vcInputDeviceSelect')?.value,byId('vcOutputDeviceSelect')?.value,byId('vcMonitorDeviceSelect')?.value,byId('vcMonitorToggle')?.checked]);
  }
  async function inspect() {
    if (inspecting) return;
    inspecting = true; inspectionError = '';
    const capturedContext = contextKey(), button = byId('vcInspectRoutesBtn');
    if (button) {button.disabled = true;button.textContent = 'Prüfe Audiowege …';}
    refresh();
    try {
      const response = await fetch('/api/voicemeeter/inspect',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'VoiceMeeter konnte nicht ausgelesen werden.');
      if (contextKey() === capturedContext) inspection = {...data,checkedAt:new Date().toLocaleTimeString('de-DE')};
    } catch(error) {if(contextKey() === capturedContext)inspectionError=error.message;}
    finally {inspecting=false;if(button){button.disabled=false;button.textContent='Audiowege prüfen';}refresh();}
  }
  function refresh() {
    const panel = byId('vcRouteSummary');
    if (!panel) return;
    const mixer = byId('vcVoiceMeeterModeToggle')?.checked;
    const active = window.voiceChanger?.isActive;
    const preparing = Boolean(window.voiceChanger?._startPromise);
    const nextContext = contextKey();
    if (nextContext !== context) {context=nextContext;inspection=null;inspectionError='';}
    const selected = id => byId(id)?.selectedOptions?.[0]?.textContent || 'Noch nicht gewählt';
    const mic = selected('vcInputDeviceSelect');
    const cable = selected('vcOutputDeviceSelect');
    const monitor = byId('vcMonitorToggle')?.checked;
    const headphone = byId('vcMonitorDeviceSelect');
    const needsHeadphones = mixer && monitor && (!headphone?.value || headphone.value === 'default');
    const status = preparing ? 'Voice Changer wird vorbereitet …' : active ? (mixer ? 'Live · VoiceMeeter-B1-Modus' : 'Live · direkter Kabelweg gewählt') : 'Aus · normale Audiowege aktiv';
    const findings = inspection ? analyze(inspection,{strip:Number(byId('vcVoiceMeeterStripSelect')?.value || 0),monitor,mixer,active}) : [];
    const warnings=findings.filter(item=>item.level!=='info');
    const text = JSON.stringify([mic,cable,mixer,monitor,needsHeadphones,status,inspection,findings,inspecting,inspectionError]);
    if (text === last) return;
    last = text;
    panel.replaceChildren();
    const heading = document.createElement('strong'); heading.textContent = status; panel.append(heading);
    const path = document.createElement('span');
    path.textContent = `${mic} → Stimmumwandlung → ${cable} · In Discord dafür wählen: ${mixer ? 'Voicemeeter Out B1' : 'CABLE Output (bei VB-CABLE)'}`;
    panel.append(path);
    const ownVoice = document.createElement('span');
    ownVoice.textContent = needsHeadphones ? 'Zum Abhören bitte echte Kopfhörer auswählen.' : `Eigene Stimme: ${monitor ? selected('vcMonitorDeviceSelect') : 'Abhören aus'}`;
    panel.append(ownVoice);
    if (warnings.length) {const warning=document.createElement('strong');warning.textContent=warnings.some(item=>item.code==='parallel-b1')?'Doppelter Mikrofonweg auf B1 erkannt – Audiowege unten prüfen':'VoiceMeeter-Einrichtung prüfen – Hinweise unten';panel.append(warning);}
    panel.dataset.warning = String(needsHeadphones || warnings.length > 0);
    const details=byId('vcRouteFindings');
    if(details){
      details.replaceChildren();
      const note=document.createElement('p');
      note.className='hint';
      note.textContent=inspecting?'VoiceMeeter wird nur ausgelesen.':inspection?`Geprüft um ${inspection.checkedAt} · Momentaufnahme, keine Änderung vorgenommen.`:inspectionError?`Prüfung nicht verfügbar: ${inspectionError}`:'Für die B1-Einrichtung kannst du die aktuellen Wege prüfen.';
      details.append(note);
      for(const finding of findings){const item=document.createElement('p');item.className='vc-routing-finding';item.dataset.level=finding.level||'warning';item.textContent=finding.text;details.append(item);}
      if(inspection&&!findings.length){const item=document.createElement('p');item.className='hint';item.textContent='Auf den geprüften Hardware-Spuren wurde kein paralleler Mikrofon-/Kabelweg nach B1 und kein zusätzlicher Kabel-Abhörweg erkannt. Discords eigene Eingabeauswahl wird hier nicht geprüft.';details.append(item);}
    }
    if (active && !preparing && (!mixer || window.voiceChanger?._vmToken) && /cable input/i.test(cable) && lastAutoContext !== context) {lastAutoContext=context;void inspect();}
  }
  byId('vcInspectRoutesBtn')?.addEventListener('click',inspect);
  document.addEventListener('change', refresh);
  setInterval(refresh, 750);
  refresh();
})();
