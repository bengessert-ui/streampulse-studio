(() => {
  const $ = id => document.getElementById(id);
  let settings = {}, status = {}, socket, reconnectTimer, exiting = false, overlayOpen = false;
  let count = 0, translatedCount = 0, skippedForBacklog = 0, filterOnlyTranslated = false;
  const RECENT_KEY = 'streampulse_lite_recent_channels';
  const seen = new Set();
  const messages = $('messages');
  const emptyChat = $('emptyChat');
  const player = new LiteAudioQueue({ settings: () => settings, failed: message => {notice(message);window.liteControls?.audioError(message);}, changed: state => {
    window.liteControls?.audioState(state);
    skippedForBacklog = state.skipped;
    if ($('replayBtn')) $('replayBtn').disabled = !state.hasLast;
    $('queueStatus').textContent = !settings.ttsEnabled ? 'Vorlesen ausgeschaltet' :
      `${state.playing ? 'Wird vorgelesen' : 'Bereit zum Vorlesen'}${state.pending ? ` · ${state.pending} warten` : ''}${skippedForBacklog ? ` · ${skippedForBacklog} bei vollem Chat übersprungen` : ''}`;
  } });
  let soundError='';
  const messageSound=new MessageSoundPlayer({settings:()=>settings,failed:message=>{soundError=message;$('messageSoundStatus').textContent=message;window.liteControls?.audioError(message);}});
  function stopAudio(){player.stop();messageSound.stop();}
  function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }
  function loadRecentChannels() {
    try { const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(list) ? list.filter(c => typeof c === 'string' && /^[a-z0-9_]{1,25}$/.test(c)).slice(0, 6) : []; }
    catch { return []; }
  }
  function saveRecentChannel(ch) {
    const clean = String(ch || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{1,25}$/.test(clean)) return;
    const next = [clean, ...loadRecentChannels().filter(c => c !== clean)].slice(0, 6);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch {}
    renderRecentChannels();
  }
  function removeRecentChannel(ch) {
    const next = loadRecentChannels().filter(c => c !== ch);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch {}
    renderRecentChannels();
  }
  function renderRecentChannels() {
    const bar = $('recentChannelsBar'), list = $('recentChannelsList');
    if (!bar || !list) return;
    const recent = loadRecentChannels();
    bar.hidden = recent.length === 0;
    list.replaceChildren();
    for (const ch of recent) {
      const wrap = document.createElement('span');
      wrap.className = `recent-chip${settings.channel === ch ? ' active' : ''}`;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'recent-connect-btn'; btn.textContent = `#${ch}`;
      btn.onclick = () => { $('channel').value = ch; $('connectForm').requestSubmit(); };
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'recent-remove-btn'; del.textContent = '×'; del.setAttribute('aria-label', `${ch} aus Schnellwahl entfernen`);
      del.onclick = () => removeRecentChannel(ch);
      wrap.append(btn, del); list.append(wrap);
    }
  }
  function applyChatFilter() {
    const q = ($('liteChatSearch')?.value || '').trim().toLowerCase();
    for (const card of messages.querySelectorAll('.chat-message')) {
      const matchesQuery = !q || (card.dataset.search || '').includes(q);
      const matchesType = !filterOnlyTranslated || card.dataset.translated === 'true';
      card.hidden = !(matchesQuery && matchesType);
    }
  }
  async function post(path, data = {}) {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const body = await response.json();
    if (!response.ok) throw Error(body.error || 'Die Aktion konnte nicht abgeschlossen werden.');
    return body;
  }
  function applySettings(next) {
    if (!next.liteMode) { stopAudio(); location.replace('/index.html'); return; }
    if (settings.channel !== next.channel) clearChat();
    if (settings.audioDeviceId && settings.audioDeviceId !== next.audioDeviceId) {
      player.stop();
      if (!next.popupSoundAudioDeviceId) messageSound.stop();
    }
    if ((settings.popupSoundAudioDeviceId || '') !== (next.popupSoundAudioDeviceId || '')) {
      messageSound.stop();
    }
    settings = next;
    if (settings.channel) saveRecentChannel(settings.channel);
    else renderRecentChannels();
    if (document.activeElement !== $('channel')) $('channel').value = settings.channel || '';
    $('ttsEnabled').checked = settings.ttsEnabled;
    $('ttsState').textContent=settings.ttsEnabled?'Ein – neue Nachrichten werden vorgelesen.':'Aus – Nachrichten werden nicht vorgelesen.';
    $('messageSoundEnabled').checked=Boolean(settings.popupSoundEnabled);
    $('messageSoundState').textContent=settings.popupSoundEnabled?'Ein – bei neuen Nachrichten erklingt ein Ton.':'Aus – kein Ton bei neuen Nachrichten.';
    $('messageSoundType').value=settings.popupSoundType||'pop';
    $('messageSoundVolume').value=settings.popupSoundVolume??40;
    $('messageSoundVolumeValue').textContent=`${settings.popupSoundVolume??40} %`;
    $('popupEnabled').checked = settings.popupEnabled;
    $('popupState').textContent=settings.popupEnabled?'Ein – neue Nachrichten erscheinen auf dem Bildschirm.':'Aus – keine Nachrichten-Popups.';
    $('litePopupDuration').value=settings.popupDuration??7;
    for(const button of document.querySelectorAll('[data-popup-seconds]'))button.setAttribute('aria-pressed',String(Number(button.dataset.popupSeconds)===settings.popupDuration));
    $('overlayTimerMode').value=settings.overlayAutoHide>0?'timed':'keep';
    $('overlayTimerFields').hidden=!(settings.overlayAutoHide>0);
    if(settings.overlayAutoHide>0)$('liteOverlayDuration').value=settings.overlayAutoHide;
    $('voice').value = settings.voice;
    if ($('ttsRate')) $('ttsRate').value = String(settings.rate ?? 0);
    if ($('readUsername')) $('readUsername').checked = Boolean(settings.readUsername);
    $('volume').value = settings.volume;
    $('volumeValue').textContent = `${settings.volume} %`;
    $('chatHeading').textContent = settings.channel ? `#${settings.channel}` : 'Live-Chat';
    if (!settings.ttsEnabled&&!player.current?.preview&&!player.current?.manual) player.stop();
    player.setVolume(settings.volume);
    player.notify();
    messageSound.update();
    window.liteControls?.applySettings(settings);
  }
  function applyStatus(next) {
    status = next;
    $('connectionStatus').dataset.state = next.status || 'disconnected';
    $('connectionLabel').textContent = next.connected ? `Verbunden mit #${next.channel} · ohne Login` : next.connecting ? `Verbinde mit #${next.channel} …` : next.error ? `Verbindung fehlgeschlagen: ${next.error}` : 'Nicht verbunden';
    $('disconnectBtn').hidden = !next.connected && !next.connecting;
    if (!next.connected) stopAudio();
  }
  function clearChat() {
    stopAudio();
    seen.clear(); count = 0; translatedCount = 0;
    messages.replaceChildren(emptyChat);
    emptyChat.hidden = false;
    $('messageCount').textContent = '0 Nachrichten';
    if ($('translatedCount')) $('translatedCount').textContent = '0 übersetzt';
    $('newMessagesBtn').hidden = true;
  }
  function renderTextWithEmotes(el, text, emotes) {
    const str = String(text || '');
    const list = Array.isArray(emotes) ? emotes.filter(e => e && e.code && typeof e.url === 'string' && /^https:\/\//i.test(e.url)) : [];
    if (!list.length) { el.textContent = str; return; }
    const byCode = new Map(list.map(e => [e.code, e]));
    el.replaceChildren();
    for (const tok of str.split(/(\s+)/)) {
      if (!tok) continue;
      const em = byCode.get(tok);
      if (em) {
        const img = document.createElement('img');
        img.className = 'chat-emote';
        img.src = em.url;
        img.alt = em.code;
        img.title = em.code;
        img.loading = 'lazy';
        el.appendChild(img);
      } else {
        el.appendChild(document.createTextNode(tok));
      }
    }
  }
  function append(message, live = true) {
    if (!message || message.channel !== settings.channel || seen.has(message.id)) return;
    seen.add(message.id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
    const follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 85;
    emptyChat.hidden = true;
    const translated = Boolean(message.isTranslated || message.wasTranslated);
    const mainText = message.translatedText || message.originalText || '';
    const speakText = (message.spokenText !== undefined && message.spokenText !== null) ? message.spokenText : mainText;
    const card = document.createElement('article');
    card.className = 'chat-message'; card.dataset.messageId = message.id;
    card.dataset.translated = String(translated);
    card.dataset.search = `${message.username || ''} ${mainText} ${message.originalText || ''}`.toLowerCase();
    const meta = document.createElement('div'); meta.className = 'message-meta';
    const name = document.createElement('span'); name.className = 'message-user'; name.textContent = message.username || 'Zuschauer';
    const time = document.createElement('time'); time.className = 'message-time';
    const date = new Date(message.timestamp || Date.now());
    time.textContent = Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const actions = document.createElement('span'); actions.className = 'message-actions';
    const speakBtn = document.createElement('button'); speakBtn.type = 'button'; speakBtn.className = 'msg-action-btn'; speakBtn.textContent = 'Vorlesen'; speakBtn.title = 'Diese Nachricht jetzt vorlesen';
    speakBtn.onclick = () => { notice(''); player.speakNow(speakText || mainText, message.id); };
    const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.className = 'msg-action-btn'; copyBtn.textContent = 'Kopieren'; copyBtn.title = 'Nachrichtentext kopieren';
    copyBtn.onclick = async () => { try { await navigator.clipboard?.writeText(mainText); copyBtn.textContent = 'Kopiert ✓'; setTimeout(() => { copyBtn.textContent = 'Kopieren'; }, 1400); } catch {} };
    actions.append(speakBtn, copyBtn);
    const lang = document.createElement('span'); lang.className = 'message-lang';
    lang.textContent = message.sourceLang === 'unknown' ? 'Übersetzung nicht verfügbar' : translated ? `${String(message.sourceLang || 'auto').toUpperCase()} → DE` : 'Original';
    if (message.sourceLang === 'unknown') lang.classList.add('translation-error');
    meta.append(name, time, actions, lang);
    const text = document.createElement('p'); text.className = 'message-text';
    renderTextWithEmotes(text, mainText, message.emotes);
    card.append(meta, text);
    if (translated && message.originalText) {
      const original = document.createElement('p'); original.className = 'message-original';
      renderTextWithEmotes(original, message.originalText, message.emotes);
      card.append(original);
    }
    messages.append(card);
    applyChatFilter();
    const oldHeight = messages.scrollHeight;
    while (messages.querySelectorAll('.chat-message').length > 100) messages.querySelector('.chat-message').remove();
    if (follow) messages.scrollTop = messages.scrollHeight;
    else { messages.scrollTop -= oldHeight - messages.scrollHeight; $('newMessagesBtn').hidden = false; }
    count++; $('messageCount').textContent = `${count} ${count===1?'Nachricht':'Nachrichten'}`;
    if (translated) { translatedCount++; if ($('translatedCount')) $('translatedCount').textContent = `${translatedCount} übersetzt`; }
    if (live && status.connected) {messageSound.play();player.enqueue(message);}
  }
  function openSocket() {
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    socket.onmessage = event => {
      let packet; try { packet = JSON.parse(event.data); } catch { return; }
      const data = packet.data || {};
      switch (packet.type) {
        case 'init':
          applySettings(data.settings); applyStatus(data.status); overlayOpen = data.overlayOpen; updateOverlay();
          $('version').textContent = `StreamPulse Lite · ${data.version}`;
          (data.history || []).slice().sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp))).forEach(message => append(message, false)); break;
        case 'settingsUpdated': applySettings(data); break;
        case 'status': applyStatus(data); break;
        case 'chatMessage': append(data); break;
        case 'chatCleared': clearChat(); break;
        case 'messageDeleted':
          for (const card of messages.querySelectorAll('.chat-message')) if (card.dataset.messageId === String(data.id || data.messageId)) card.remove();
          player.remove(data.id || data.messageId); break;
        case 'emergencyStop': stopAudio(); break;
        case 'overlayStatus': overlayOpen = data.open; updateOverlay(); break;
        case 'popupDragMode':
          $('positionBtn').hidden = Boolean(data.enabled); $('positionDoneBtn').hidden = !data.enabled; break;
        case 'liteError': notice(data.error); break;
        case 'modeChanging': stopAudio(); break;
        case 'hotkeyAction': fetch('/api/settings').then(r => r.json()).then(applySettings).catch(() => {}); break;
      }
    };
    socket.onclose = () => {
      if (exiting) return;
      applyStatus({ status: 'disconnected' });
      $('connectionLabel').textContent = 'Verbindung zur App unterbrochen · verbinde erneut …';
      reconnectTimer = setTimeout(openSocket, 2000);
    };
    socket.onerror = () => socket.close();
  }
  async function save(patch) {
    $('settingsStatus').textContent='Einstellungen werden gespeichert …';
    try { const result = await post('/api/lite/settings', patch); applySettings(result.settings);$('settingsStatus').textContent='Alle Änderungen sind gespeichert.'; return true; }
    catch (error) { notice(error.message);$('settingsStatus').textContent='Speichern fehlgeschlagen. Bitte erneut versuchen.'; fetch('/api/settings').then(r => r.json()).then(applySettings).catch(() => {});return false; }
  }
  $('connectForm').addEventListener('submit', async event => {
    event.preventDefault(); notice(''); player.stop(); $('connectBtn').disabled = true;
    try { const result = await post('/api/lite/connect', { channel: $('channel').value }); applySettings(result.settings); }
    catch (error) { notice(error.message); }
    finally { $('connectBtn').disabled = false; }
  });
  $('disconnectBtn').onclick = () => { player.stop(); post('/api/lite/disconnect').catch(error => notice(error.message)); };
  $('ttsEnabled').onchange = () => { settings.ttsEnabled = $('ttsEnabled').checked; if (!settings.ttsEnabled) player.stop(); save({ ttsEnabled: settings.ttsEnabled }); };
  $('messageSoundEnabled').onchange=()=>{messageSound.stop();save({popupSoundEnabled:$('messageSoundEnabled').checked});};
  $('messageSoundType').onchange=()=>{messageSound.stop();save({popupSoundType:$('messageSoundType').value});};
  $('messageSoundVolume').oninput=()=>{settings.popupSoundVolume=Number($('messageSoundVolume').value);$('messageSoundVolumeValue').textContent=`${settings.popupSoundVolume} %`;messageSound.update();};
  $('messageSoundVolume').onchange=()=>save({popupSoundVolume:Number($('messageSoundVolume').value)});
  $('testMessageSound').onclick=async()=>{
    if(Number(settings.popupSoundVolume)===0){$('messageSoundStatus').textContent='Der Ton ist stumm. Erhöhe die Lautstärke, um ihn anzuhören.';return;}
    soundError='';$('testMessageSound').disabled=true;$('messageSoundStatus').textContent='Der gewählte Ton wird abgespielt …';
    const played=await messageSound.play({preview:true});$('testMessageSound').disabled=false;
    $('messageSoundStatus').textContent=played?'Ton abgespielt.':soundError||'Ton gestoppt.';
  };
  function saveSeconds(input,key,min,max){
    if(!input.value.trim()||!Number.isFinite(Number(input.value))){input.value=settings[key]||min;input.setCustomValidity(`Bitte eine Zahl zwischen ${min} und ${max} Sekunden eingeben.`);input.reportValidity();return;}
    input.setCustomValidity('');
    const value=Math.round(Math.max(min,Math.min(max,Number(input.value))));input.value=value;notice('');save({[key]:value});
  }
  $('litePopupDuration').onchange=()=>saveSeconds($('litePopupDuration'),'popupDuration',2,120);
  $('litePopupDuration').oninput=()=>$('litePopupDuration').setCustomValidity('');
  for(const button of document.querySelectorAll('[data-popup-seconds]'))button.onclick=()=>save({popupDuration:Number(button.dataset.popupSeconds)});
  $('overlayTimerMode').onchange=()=>save({overlayAutoHide:$('overlayTimerMode').value==='keep'?0:Math.max(1,Math.min(300,Number($('liteOverlayDuration').value)||10))});
  $('liteOverlayDuration').onchange=()=>saveSeconds($('liteOverlayDuration'),'overlayAutoHide',1,300);
  $('liteOverlayDuration').oninput=()=>$('liteOverlayDuration').setCustomValidity('');
  $('popupEnabled').onchange = async () => {
    const enabled = $('popupEnabled').checked;
    if (!enabled && !$('positionDoneBtn').hidden) await positionPopups(false);
    save({ popupEnabled: enabled });
  };
  $('voice').onchange = () => { player.stop(); save({ voice: $('voice').value }); };
  if ($('ttsRate')) $('ttsRate').onchange = () => { player.stop(); save({ rate: Number($('ttsRate').value) }); };
  if ($('readUsername')) $('readUsername').onchange = () => save({ readUsername: $('readUsername').checked });
  $('volume').oninput = () => { settings.volume = Number($('volume').value); $('volumeValue').textContent = `${settings.volume} %`; player.setVolume(settings.volume); };
  $('volume').onchange = () => save({ volume: Number($('volume').value) });
  $('skipBtn').onclick = () => player.skip();
  if ($('replayBtn')) $('replayBtn').onclick = () => { notice(''); player.replayLast(); };
  $('stopBtn').onclick = () => {player.stop();save({ttsEnabled:false});};
  $('clearBtn').onclick = clearChat;
  if ($('liteChatSearch')) $('liteChatSearch').oninput = applyChatFilter;
  if ($('filterAllBtn') && $('filterTranslatedBtn')) {
    const syncFilterBtns = (onlyTrans) => {
      filterOnlyTranslated = onlyTrans;
      $('filterAllBtn').setAttribute('aria-pressed', String(!onlyTrans));
      $('filterTranslatedBtn').setAttribute('aria-pressed', String(onlyTrans));
      applyChatFilter();
    };
    $('filterAllBtn').onclick = () => syncFilterBtns(false);
    $('filterTranslatedBtn').onclick = () => syncFilterBtns(true);
  }
  function updateOverlay() { $('overlayBtn').textContent = overlayOpen ? 'Overlay schließen' : 'Overlay öffnen'; $('overlayBtn').setAttribute('aria-pressed', String(Boolean(overlayOpen))); }
  $('overlayBtn').onclick = async () => {
    try { const result = await post(`/api/overlay/${overlayOpen ? 'close' : 'open'}`); overlayOpen = result.open ?? !overlayOpen; updateOverlay(); }
    catch (error) { notice(error.message); }
  };
  async function positionPopups(enabled) {
    try {
      if (enabled && !settings.popupEnabled) { const result = await post('/api/lite/settings', { popupEnabled: true }); applySettings(result.settings); }
      await post('/api/popup/drag-mode', { enabled });
      $('positionBtn').hidden = enabled; $('positionDoneBtn').hidden = !enabled;
    } catch (error) { notice(error.message); }
  }
  $('positionBtn').onclick = () => positionPopups(true);
  $('positionDoneBtn').onclick = () => positionPopups(false);
  $('newMessagesBtn').onclick = () => { messages.scrollTop = messages.scrollHeight; $('newMessagesBtn').hidden = true; };
  messages.onscroll = () => { if (messages.scrollHeight - messages.scrollTop - messages.clientHeight < 85) $('newMessagesBtn').hidden = true; };
  $('studioBtn').onclick = async () => {
    $('studioBtn').disabled = true; player.stop();
    try { await post('/api/lite/mode', { enabled: false }); exiting = true; location.replace('/index.html'); }
    catch (error) { notice(error.message); $('studioBtn').disabled = false; }
  };
  window.addEventListener('beforeunload', () => { exiting = true; clearTimeout(reconnectTimer); stopAudio(); socket?.close(); });
  window.liteControls.bind({getSettings:()=>settings,save,post,notice,stopAudio,stopTts:()=>player.stop(),stopSound:()=>messageSound.stop(),testAudio:()=>{player.testOutput();}});
  openSocket();
})();
