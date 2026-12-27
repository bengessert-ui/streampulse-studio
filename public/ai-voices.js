(() => {
  let status = null, fingerprint = '', refreshing = false, acting = false, previewAudio = null, previewUrl = null;
  const byId = id => document.getElementById(id);
  const size = bytes => bytes >= 1024**3 ? `${(bytes / 1024**3).toFixed(1)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  async function action(name, body = {}) {
    const response = await fetch(`/api/ai-voices/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error || 'KI-Aktion fehlgeschlagen.');
    return data;
  }
  async function run(callback) {
    if (acting) { showToast('Der Stimmenwechsel läuft noch. Einen Moment warten.', '#f59e0b'); return; }
    acting = true;
    try { await callback(); }
    catch (error) { showToast(error.message, '#ef4444'); }
    finally { acting = false; await window.refreshAiVoices(); }
  }
  async function stopVoice(keepAi = false) {
    previewAudio?.pause();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewAudio = null; previewUrl = null;
    if (window.voiceChanger?.isActive || window.voiceChanger?._startPromise) {
      await window.voiceChanger.stop(false, { keepAi });
      window.updateVoiceMasterButtonUI?.(false);
      await saveSettingsPatch({ voiceChangerEnabled: false }, true);
    }
  }
  async function activateVoice(model, speaker) {
    if (!model.installed) { byId('aiPackagesDetails').open = true; byId(`aiInstall-${model.id}`)?.click(); return; }
    const voice = window.voiceChanger;
    if (!voice) throw new Error('Voice Changer ist noch nicht bereit.');
    if (voice._startPromise) await voice._startPromise.catch(() => {});
    await stopVoice(model.kind === 'seed' && status.activeModel?.id === model.id);
    byId('vcAiEnabledToggle').checked = true; byId('vcAiModelId').value = model.id; byId('vcAiSpeakerId').value = String(speaker);
    await saveSettingsPatch({ voiceChangerAiEnabled: true, voiceChangerAiModel: model.id, voiceChangerAiSpeaker: speaker }, true);
    try {
      await voice.start({ inputDeviceId: byId('vcInputDeviceSelect')?.value || 'default', outputDeviceId: byId('vcOutputDeviceSelect')?.value || '', monitorDeviceId: byId('vcMonitorDeviceSelect')?.value || 'default', monitorEnabled: byId('vcMonitorToggle')?.checked === true, monitorVolume: Number(byId('vcMonitorVolSlider')?.value ?? 75) });
      window.updateVoiceMasterButtonUI?.(true); window.startVcLevelMeter?.();
      await saveSettingsPatch({ voiceChangerEnabled: true }, true);
      byId('vcStartError').hidden = true;
    } catch (error) {
      await voice.stop().catch(() => {}); window.updateVoiceMasterButtonUI?.(false);
      byId('vcStartError').textContent = error.message; byId('vcStartError').hidden = false;
      throw error;
    }
  }
  let voicesFingerprint = '';
  const FAV_KEY = 'streampulse_ai_voice_favs';
  function getFavs() {
    try { const raw = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return new Set(Array.isArray(raw) ? raw : []); }
    catch { return new Set(); }
  }
  function toggleFav(id) {
    const favs = getFavs();
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); } catch {}
    voicesFingerprint = '';
    if (status) renderVoices();
  }
  function renderVoices() {
    const active = status.activeModel;
    const live = window.voiceChanger?.isActive && window.voiceChanger?._usingAi;
    const loading = Boolean(window.voiceChanger?._startPromise) && byId('vcAiEnabledToggle').checked;
    const current = status.models.find(model => model.id === active?.id);
    byId('aiActiveVoiceLabel').textContent = loading ? 'KI-Stimme wird vorbereitet … Beim ersten Start kann das einen Moment dauern.' : live && current ? `KI live: ${current.voices?.[active.speaker]?.name || current.name}` : window.voiceChanger?.isActive ? 'Effekt-Stimme aktiv – KI ist ausgeschaltet' : 'Voice Changer aus · Stimme per Karte aktivieren';
    const query = byId('aiVoiceSearch').value.trim().toLowerCase();
    const filter = byId('aiVoicePackFilter')?.value || 'all';
    const regFilter = byId('aiVoiceRegisterFilter')?.value || 'all';
    const favs = getFavs();
    const key = JSON.stringify([query, filter, regFilter, [...favs], loading, acting, live, active, status.busy, status.models.map(model => model.installed)]);
    if (key === voicesFingerprint) return; voicesFingerprint = key;
    const grid = byId('aiVoiceCardsGrid'); grid.replaceChildren();
    for (const model of [...status.models].sort((a, b) => (b.voices?.length || 1) - (a.voices?.length || 1))) {
      if (filter !== 'all' && model.id !== filter) continue;
      for (const target of model.voices || [{ index: 0, name: model.name }]) {
        const favId = `${model.id}:${target.index}`;
        const isFav = favs.has(favId);
        const register = target.averagePitch ? target.averagePitch < 49 ? 'tief' : target.averagePitch > 55 ? 'hell' : 'mittel' : 'natürlich';
        if (regFilter === 'fav' && !isFav) continue;
        if (regFilter !== 'all' && regFilter !== 'fav' && register !== regFilter) continue;
        if (query && !`${target.name} ${model.name} ${register}`.toLowerCase().includes(query)) continue;
        const isActive = live && active?.id === model.id && active?.speaker === target.index;
        const card = document.createElement('article'); card.className = `voice-card ai-target-card${isActive ? ' active' : ''}`; card.dataset.model = model.id; card.dataset.speaker = String(target.index);
        card.dataset.kind = model.kind || 'llvc';
        if(model.kind === 'seed')card.style.setProperty('--voice-hue',String(Math.round(target.index*137.508)%360));
        const header = document.createElement('div'); header.className = 'voice-card-header';
        const icon = document.createElement('div'); icon.className = 'voice-card-icon'; icon.textContent = model.kind === 'seed' ? target.speaker.replace('p','') : '🎙️';
        const title = document.createElement('div'); title.className = 'voice-card-title'; title.textContent = target.name;
        const favBtn = document.createElement('button'); favBtn.type = 'button'; favBtn.className = `ai-fav-btn${isFav ? ' is-fav' : ''}`; favBtn.textContent = isFav ? '★' : '☆'; favBtn.title = isFav ? 'Aus Favoriten entfernen' : 'Als Favorit merken'; favBtn.setAttribute('aria-label', `${target.name} als Favorit markieren`);
        favBtn.onclick = (e) => { e.stopPropagation(); toggleFav(favId); };
        header.append(icon, title, favBtn);
        const registerLabel = { tief: 'Tiefe', mittel: 'Mittlere', hell: 'Helle', natürlich: 'Natürliche' }[register];
        const description = document.createElement('p'); description.className = 'voice-card-desc'; description.textContent = model.kind === 'seed' ? `${registerLabel} Stimme · Studio-KI` : `${model.kind === 'beatrice' ? `JVS · ${registerLabel} Tonlage` : 'Neuronale LLVC-Zielstimme'} · ${model.nonCommercial ? 'nur nichtkommerziell' : model.license}`;
        const actions = document.createElement('div'); actions.className = 'voice-card-actions';
        const selected = byId('vcAiModelId').value === model.id && Number(byId('vcAiSpeakerId').value) === target.index;
        const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'voice-btn-activate'; choose.textContent = loading && selected ? 'Wird vorbereitet …' : !model.installed ? '📥 Paket installieren' : isActive ? '🟢 Live' : '⚡ Aktivieren'; choose.disabled = status.busy || loading || acting; choose.setAttribute('aria-label', `${target.name} aktivieren`);
        choose.onclick = () => {
          if (!model.installed) { byId('aiPackagesDetails').open = true; byId(`aiInstall-${model.id}`)?.click(); }
          else run(() => activateVoice(model, target.index));
        };
        const demo = document.createElement('button'); demo.type = 'button'; demo.className = 'voice-btn-demo'; demo.textContent = '🔊 Demo'; demo.disabled = !model.installed || status.busy || loading || acting; demo.setAttribute('aria-label', `${target.name} vorhören`); demo.onclick = () => run(() => preview(model, target.index));
        actions.append(choose, demo); card.append(header, description, actions); grid.append(card);
      }
    }
    if (!grid.children.length) { const empty = document.createElement('p'); empty.className = 'hint'; empty.textContent = 'Keine passende KI-Stimme gefunden.'; grid.append(empty); }
  }
  async function preview(model, speaker = 0) {
    if (window.voiceChanger?.isActive) throw new Error('Voice Changer für die separate Hörprobe zuerst ausschalten.');
    const sink = byId('vcMonitorDeviceSelect')?.value;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const device = devices.find(item => item.kind === 'audiooutput' && item.deviceId === sink);
    if (!sink || sink === 'default' || !device || /cable|virtual|voicemeeter/i.test(device.label)) throw new Error('Für die Hörprobe echte Kopfhörer als Monitor-Ausgang auswählen.');
    await stopVoice();
    byId('aiInstallMessage').textContent = 'Hörprobe wird lokal berechnet …';
    const started = await action('start', { id: model.id, speaker, pitchMatch: byId('vcAiPitchMatchToggle').checked });
    const inputSamples = started.activeModel?.inputSamples || 1664, outputRate = started.activeModel?.rate || 16000;
    try {
      const response = await fetch('/sounds/voice_demo_sample.mp3');
      if (!response.ok) throw new Error('Beispielsatz nicht verfügbar.');
      const context = new OfflineAudioContext(1, 1, 16000);
      const decoded = await context.decodeAudioData(await response.arrayBuffer());
      const input = decoded.getChannelData(0), chunks = [];
      for (let offset = 0; offset < input.length; offset += inputSamples) {
        const pcm = new Int16Array(inputSamples);
        for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, input[offset + i] || 0)) * 32767);
        let binary = ''; for (const byte of new Uint8Array(pcm.buffer)) binary += String.fromCharCode(byte);
        const result = await action('convert', { audio: btoa(binary) });
        const bytes = Uint8Array.from(atob(result.audio), value => value.charCodeAt(0)); chunks.push(bytes);
      }
      const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const wave = new Uint8Array(44 + length), view = new DataView(wave.buffer);
      const text = (offset, value) => { for (let i = 0; i < value.length; i++) wave[offset + i] = value.charCodeAt(i); };
      text(0, 'RIFF'); view.setUint32(4, length + 36, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, outputRate, true); view.setUint32(28, outputRate*2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, length, true);
      let offset = 44; for (const chunk of chunks) { wave.set(chunk, offset); offset += chunk.length; }
      previewUrl = URL.createObjectURL(new Blob([wave], { type: 'audio/wav' })); previewAudio = new Audio(previewUrl);
      await previewAudio.setSinkId(sink); await previewAudio.play();
    } finally { await action('stop'); }
  }
  function renderModels() {
    const key = JSON.stringify([status.busy, status.active, status.models.map(model => model.installed), status.hardware.supported, byId('vcAiModelId').value, byId('vcAiSpeakerId').value]);
    if (key === fingerprint) return;
    fingerprint = key;
    const grid = byId('aiVoiceModelGrid'); grid.replaceChildren();
    for (const model of [...status.models].sort((a, b) => (b.voices?.length || 1) - (a.voices?.length || 1))) {
      const card = document.createElement('article'); card.className = 'voice-card ai-model-card';
      const title = document.createElement('h3'); title.textContent = model.name;
      const description = document.createElement('p'); description.className = 'hint'; description.textContent = model.description;
      const meta = document.createElement('span'); meta.className = 'stat-chip'; meta.textContent = `${model.installed ? 'Installiert' : size(model.bytes)} · ${model.license}`;
      const credit = document.createElement('small'); credit.className = 'hint'; credit.textContent = model.credit;
      const license = document.createElement('a'); license.href = model.licenseUrl; license.target = '_blank'; license.rel = 'noopener noreferrer'; license.textContent = 'Quelle & Lizenz';
      let terms = null;
      if (model.nonCommercial) {
        terms = document.createElement('label'); terms.className = 'ai-model-terms';
        const check = document.createElement('input'); check.type = 'checkbox';
        terms.append(check, document.createTextNode(' Ich verwende dieses Paket nur nichtkommerziell und habe die verlinkten Nutzungsbedingungen gelesen.'));
      }
      const speakerSelect = document.createElement('select'); speakerSelect.id = `aiSpeaker-${model.id}`; speakerSelect.setAttribute('aria-label', `Zielstimme in ${model.name}`);
      speakerSelect.hidden = true;
      for (const voice of model.voices || [{ index: 0, name: model.name }]) {
        const option = document.createElement('option'); option.value = String(voice.index); option.textContent = voice.name; speakerSelect.append(option);
      }
      speakerSelect.value = byId('vcAiModelId').value === model.id ? byId('vcAiSpeakerId').value : '0';
      speakerSelect.disabled = !model.installed;
      const row = document.createElement('div'); row.className = 'row-gap';
      const install = document.createElement('button'); install.type = 'button'; install.id = `aiInstall-${model.id}`; install.className = 'btn primary'; install.textContent = model.installed ? 'Stimmen anzeigen' : model.voices ? `${model.voices.length} Stimmen installieren` : 'Herunterladen & installieren';
      install.disabled = status.busy || !status.hardware.supported;
      install.onclick = () => run(async () => {
        if (!model.installed) {
          if (terms && !terms.querySelector('input').checked) { terms.scrollIntoView({ block: 'center' }); terms.querySelector('input').focus(); throw new Error('Für dieses Paket die nichtkommerzielle Nutzung und die Modellbedingungen bestätigen.'); }
          await stopVoice(); await action('stop'); await action('install', { id: model.id, acceptedTerms: terms?.querySelector('input').checked === true });
        }
        else {
          byId('aiVoicePackFilter').value = model.id; byId('aiVoiceSearch').value = ''; renderVoices(); byId('aiVoiceCardsGrid').scrollIntoView({ block: 'start' });
        }
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn ghost'; remove.textContent = model.voices ? 'Stimmenpaket entfernen' : 'Modell entfernen'; remove.disabled = !model.installed || status.busy;
      remove.onclick = () => run(async () => {
        await stopVoice(); await action('remove', { id: model.id });
        byId('vcAiEnabledToggle').checked = false;
        await saveSettingsPatch({ voiceChangerAiEnabled: false }, true);
      });
      const demo = document.createElement('button'); demo.type = 'button'; demo.className = 'btn secondary'; demo.textContent = 'Hörprobe'; demo.disabled = !model.installed || status.busy;
      demo.onclick = () => run(() => preview(model));
      row.append(install, remove); card.append(title, meta, description, credit, license);
      if (terms && !model.installed) card.append(terms);
      card.append(speakerSelect, row); grid.append(card);
    }
  }
  window.refreshAiVoices = async () => {
    if (refreshing) return;
    refreshing = true;
    try {
      const response = await fetch('/api/ai-voices'); if (!response.ok) throw new Error('KI-Status nicht erreichbar.');
      status = await response.json();
      byId('aiInstallMessage').textContent = status.message;
      const progress = byId('aiInstallProgress'); progress.hidden = !status.busy;
      if (status.phase === 'download' && status.total) progress.value = status.downloaded / status.total * 100;
      else progress.removeAttribute('value');
      byId('aiInstallNumbers').textContent = status.phase === 'download' ? `${size(status.downloaded)}${status.total ? ` / ${size(status.total)}` : ''}` : status.runtimeInstalled ? 'Grundausstattung installiert. Modelle lassen sich einzeln entfernen.' : 'Grundausstattung noch nicht installiert.';
      byId('btnAiCancelInstall').hidden = !status.busy;
      const hundredInstalled = status.models.find(model => model.id === 'seed-vctk')?.installed;
      byId('btnAiInstallRuntime').disabled = status.busy || hundredInstalled || !status.hardware.supported;
      byId('btnAiInstallRuntime').textContent = hundredInstalled ? '100 Studio-Stimmen installiert' : '100 Studio-Stimmen installieren';
      byId('btnAiStopEngine').disabled = !status.active;
      renderModels();
      renderVoices();
    } catch (error) { byId('aiInstallMessage').textContent = error.message; }
    finally { refreshing = false; }
  };
  byId('btnAiInstallRuntime').onclick = () => { byId('aiPackagesDetails').open = true; byId('aiInstall-seed-vctk')?.click(); };
  byId('aiVoicePackFilter').onchange = () => { if (status) renderVoices(); };
  if (byId('aiVoiceRegisterFilter')) byId('aiVoiceRegisterFilter').onchange = () => { if (status) renderVoices(); };
  byId('aiVoiceSearch').oninput = () => { if (status) renderVoices(); };
  if (byId('btnAiRandomVoice')) byId('btnAiRandomVoice').onclick = () => {
    const cards = [...byId('aiVoiceCardsGrid').querySelectorAll('.ai-target-card')];
    if (!cards.length) { showToast('Keine passende KI-Stimme in der aktuellen Auswahl.', '#f59e0b'); return; }
    const pick = cards[Math.floor(Math.random() * cards.length)];
    pick.scrollIntoView({ behavior: 'smooth', block: 'center' });
    pick.querySelector('.voice-btn-activate')?.click();
  };
  byId('vcAiPitchMatchToggle').onchange = () => run(async () => {
    await saveSettingsPatch({ voiceChangerAiPitchMatch: byId('vcAiPitchMatchToggle').checked }, true);
    if (window.voiceChanger?.isActive && window.voiceChanger?._usingAi) {
      const model = status.models.find(item => item.id === byId('vcAiModelId').value);
      if (model?.kind === 'beatrice') await activateVoice(model, Number(byId('vcAiSpeakerId').value));
    }
  });
  byId('btnAiCancelInstall').onclick = () => run(() => action('cancel'));
  byId('btnAiStopEngine').onclick = async () => {
    try { await stopVoice(); await action('stop'); }
    catch(error) { showToast(error.message,'#ef4444'); }
    finally { await window.refreshAiVoices(); }
  };
  byId('btnAiRemoveAll').onclick = () => run(async () => {
    if (!window.confirm('Alle lokal installierten KI-Modelle, KI-Pakete und Download-Dateien entfernen? Deine normalen Einstellungen und Effekte bleiben erhalten.')) return;
    await stopVoice(); await action('remove', { id: 'all' });
    byId('vcAiEnabledToggle').checked = false;
    await saveSettingsPatch({ voiceChangerAiEnabled: false }, true);
  });
  byId('vcAiEnabledToggle').onchange = event => run(async () => {
    if (window.voiceChanger?.isActive) {
      event.target.checked = settings.voiceChangerAiEnabled === true;
      throw new Error('Voice Changer zuerst ausschalten.');
    }
    if (event.target.checked && !status?.models.some(model => model.installed && model.id === byId('vcAiModelId').value)) {
      event.target.checked = false;
      await saveSettingsPatch({ voiceChangerAiEnabled: false }, true);
      throw new Error('Voice Changer zuerst ausschalten und eine KI-Stimme installieren.');
    }
    await saveSettingsPatch({ voiceChangerAiEnabled: event.target.checked }, true);
  });
  setInterval(() => { if (byId('vcAiView').style.display !== 'none') window.refreshAiVoices(); }, 1500);
})();
