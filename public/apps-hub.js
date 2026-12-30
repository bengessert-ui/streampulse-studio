// ==========================================================================
// STREAMPULSE STUDIO - APPS HUB (OME.TV + WEB APPS + LIVE FUN-BAR)
// ==========================================================================
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof window.escapeHtml === 'function' ? window.escapeHtml(s) : String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const BUILTIN_APPS = [
    { id: 'ometv', name: 'Ome.tv', icon: '🎥', url: 'https://ome.tv', desc: 'Zufälliger Video-Chat mit Live-Filtern, Voice Changer & Sounds', builtin: true },
    { id: 'discord', name: 'Discord Web', icon: '💬', url: 'https://discord.com/app', desc: 'Discord direkt neben Soundboard & Voice Changer', builtin: true },
    { id: 'ytmusic', name: 'YouTube Music', icon: '🎧', url: 'https://music.youtube.com', desc: 'YouTube Music mit Hintergrund-Wiedergabe & Live-Steuerleiste oben', builtin: true },
    { id: 'youtube', name: 'YouTube', icon: '📺', url: 'https://www.youtube.com', desc: 'Videos & Musik direkt im Studio ansehen', builtin: true },
    { id: 'spotify', name: 'Spotify', icon: '🎵', url: 'https://open.spotify.com', desc: 'Deine Playlists & Stream-Musik steuern', builtin: true },
    { id: 'tiktok', name: 'TikTok', icon: '🎬', url: 'https://www.tiktok.com', desc: 'TikTok Live & Clips durchstöbern', builtin: true }
  ];

  let activeAppId = 'ytmusic';
  let webviewEl = null;
  let webviewReady = false;
  let currentLoadedUrl = '';
  let musicWebviewEl = null;
  let musicWebviewReady = false;
  let userPickedManualCam = false;
  let cachedFaceTopoSource = null;
  let cachedFaceMeshSource = null;
  let cachedFaceWarpSource = null;
  let cachedFaceArCoreSource = null;

  const DISCORD_TILE_PRESETS = {
    normal: {
      center: { x: 0.21, y: 0.10, w: 0.74, h: 0.75 },
      left:   { x: 0.18, y: 0.22, w: 0.39, h: 0.50 },
      right:  { x: 0.59, y: 0.22, w: 0.39, h: 0.50 },
      tl:     { x: 0.18, y: 0.07, w: 0.39, h: 0.39 },
      tr:     { x: 0.59, y: 0.07, w: 0.39, h: 0.39 },
      bl:     { x: 0.18, y: 0.49, w: 0.39, h: 0.39 },
      br:     { x: 0.59, y: 0.49, w: 0.39, h: 0.39 },
      row3_1: { x: 0.18, y: 0.29, w: 0.26, h: 0.36 },
      row3_2: { x: 0.45, y: 0.29, w: 0.26, h: 0.36 },
      row3_3: { x: 0.72, y: 0.29, w: 0.26, h: 0.36 },
      full:   { x: 0.00, y: 0.00, w: 1.00, h: 1.00 }
    },
    popout: {
      center: { x: 0.04, y: 0.07, w: 0.92, h: 0.81 },
      left:   { x: 0.02, y: 0.20, w: 0.47, h: 0.54 },
      right:  { x: 0.51, y: 0.20, w: 0.47, h: 0.54 },
      tl:     { x: 0.02, y: 0.05, w: 0.47, h: 0.41 },
      tr:     { x: 0.51, y: 0.05, w: 0.47, h: 0.41 },
      bl:     { x: 0.02, y: 0.49, w: 0.47, h: 0.41 },
      br:     { x: 0.51, y: 0.49, w: 0.47, h: 0.41 },
      row3_1: { x: 0.02, y: 0.28, w: 0.31, h: 0.38 },
      row3_2: { x: 0.34, y: 0.28, w: 0.31, h: 0.38 },
      row3_3: { x: 0.66, y: 0.28, w: 0.31, h: 0.38 },
      full:   { x: 0.00, y: 0.00, w: 1.00, h: 1.00 }
    }
  };

  const SPLIT_MULTI_BUNDLES = {
    2: [
      { id: 'pair_lr', label: '◫ 2er L+R', keys: ['left', 'right'] },
      { id: 'pair_top', label: '⬆️ 2×2 Oben', keys: ['tl', 'tr'] },
      { id: 'pair_notl', label: '👤 Ich OL → OR+UL', keys: ['tr', 'bl'] }
    ],
    3: [
      { id: 'tri_notl', label: '👤 Ich OL → 3 andere', keys: ['tr', 'bl', 'br'] },
      { id: 'tri_nobr', label: '👤 Ich UR → 3 andere', keys: ['tl', 'tr', 'bl'] },
      { id: 'tri_row', label: '⫴ 3er-Reihe', keys: ['row3_1', 'row3_2', 'row3_3'] }
    ]
  };

  const SPLIT_LAYOUT_OPTIONS = {
    1: [
      { value: 'side-by-side', label: '◫ 50/50 Nebeneinander' },
      { value: 'top-bottom', label: '⬒ Oben / Unten' },
      { value: 'pip', label: '🖼️ Bild-im-Bild (Ecke)' }
    ],
    2: [
      { value: 'trio-hero', label: '◧ Du Links + 2 Rechts' },
      { value: 'trio-columns', label: '⫴ 3 Spalten Gleich' }
    ],
    3: [
      { value: 'quad-2x2', label: '⊞ 2×2 Quad-Grid (Du + 3)' },
      { value: 'quad-hero', label: '◧ Du Groß + 3 Rechts' }
    ]
  };

  const splitState = {
    active: false,
    sourceId: '',
    sourceName: '',
    camCount: 1,
    windowMode: 'normal', // 'normal' | 'popout'
    autoDetect: false,
    activeCamIdx: 0,
    layout: 'side-by-side',
    swapSides: false,
    includeAudio: true,
    antiEcho: true,
    doubleVoiceGuard: true,
    audioDeviceId: '',
    audioLabel: '',
    physicalHeadphoneLabel: '',
    micVolume: 100,
    cohostVolume: 125,
    cams: [
      { ...DISCORD_TILE_PRESETS.normal.center },
      { ...DISCORD_TILE_PRESETS.normal.right },
      { ...DISCORD_TILE_PRESETS.normal.br }
    ],
    cropX: 0.21,
    cropY: 0.10,
    cropW: 0.74,
    cropH: 0.75
  };

  function getActiveCamBox() {
    const idx = Math.max(0, Math.min(2, splitState.activeCamIdx || 0));
    return splitState.cams[idx] || splitState.cams[0];
  }

  function syncLegacyCropMirrors() {
    const c0 = splitState.cams[0];
    if (!c0) return;
    splitState.cropX = c0.x;
    splitState.cropY = c0.y;
    splitState.cropW = c0.w;
    splitState.cropH = c0.h;
  }

  function syncSplitCropSlidersUI() {
    const box = getActiveCamBox();
    const xPct = Math.round((box.x || 0) * 100);
    const yPct = Math.round((box.y || 0) * 100);
    const wPct = Math.round((box.w || 0.5) * 100);
    const hPct = Math.round((box.h || 0.5) * 100);
    if ($('splitCamCropX')) $('splitCamCropX').value = String(xPct);
    if ($('splitCamCropY')) $('splitCamCropY').value = String(yPct);
    if ($('splitCamCropW')) $('splitCamCropW').value = String(wPct);
    if ($('splitCamCropH')) $('splitCamCropH').value = String(hPct);
    if ($('splitCamCropXVal')) $('splitCamCropXVal').textContent = `${xPct}%`;
    if ($('splitCamCropYVal')) $('splitCamCropYVal').textContent = `${yPct}%`;
    if ($('splitCamCropWVal')) $('splitCamCropWVal').textContent = `${wPct}%`;
    if ($('splitCamCropHVal')) $('splitCamCropHVal').textContent = `${hPct}%`;
    const lbl = $('splitCamPresetTargetLabel');
    if (lbl) {
      lbl.textContent = splitState.camCount > 1 ? `Cam ${splitState.activeCamIdx + 1} Kachel:` : 'Discord-Kachel:';
    }
  }

  function applyBundleForCount(count, bundleIdx = 0) {
    const modeMap = DISCORD_TILE_PRESETS[splitState.windowMode] || DISCORD_TILE_PRESETS.normal;
    if (count === 1) {
      splitState.cams[0] = { ...modeMap.center };
    } else {
      const list = SPLIT_MULTI_BUNDLES[count] || [];
      const b = list[bundleIdx] || list[0];
      if (b && Array.isArray(b.keys)) {
        b.keys.forEach((k, i) => {
          if (modeMap[k]) splitState.cams[i] = { ...modeMap[k] };
        });
      }
    }
    syncLegacyCropMirrors();
  }

  function syncSplitMultiCamUI() {
    const count = splitState.camCount;
    // Update segmented count buttons
    $('splitCamCountSeg')?.querySelectorAll('[data-cam-count]').forEach((btn) => {
      const val = btn.dataset.camCount;
      const isActive = splitState.autoDetect ? (val === 'auto') : (Number(val) === count);
      btn.classList.toggle('active', isActive);
    });
    // Update window type buttons
    $('splitCamWindowTypeSeg')?.querySelectorAll('[data-window-type]').forEach((btn) => {
      const want = splitState.windowMode === 'popout' ? 'popout' : 'standard';
      btn.classList.toggle('active', btn.dataset.windowType === want);
    });
    // Update dynamic layout options for 1/2/3 partner cams
    const sel = $('splitCamLayoutSelect');
    if (sel) {
      const opts = SPLIT_LAYOUT_OPTIONS[count] || SPLIT_LAYOUT_OPTIONS[1];
      const valid = opts.some((o) => o.value === splitState.layout);
      if (!valid) splitState.layout = opts[0].value;
      sel.innerHTML = opts.map((o) => `<option value="${o.value}"${o.value === splitState.layout ? ' selected' : ''}>${o.label}</option>`).join('');
    }
    // Show Cam 1 / Cam 2 / Cam 3 slot picker ONLY when 2 or 3 cams are active
    const slotWrap = $('splitCamSlotPickerWrap');
    if (slotWrap) slotWrap.style.display = count > 1 ? 'flex' : 'none';
    if (splitState.activeCamIdx >= count) splitState.activeCamIdx = 0;
    $('splitCamSlotPicker')?.querySelectorAll('[data-slot-idx]').forEach((pill) => {
      const idx = Number(pill.dataset.slotIdx);
      pill.style.display = idx < count ? 'inline-flex' : 'none';
      pill.classList.toggle('active', idx === splitState.activeCamIdx);
    });
    // Render 1-click Multi-Grid Bundles when 2 or 3 cams are active
    const bundlesWrap = $('splitCamMultiBundlesWrap');
    const bundlesEl = $('splitCamMultiBundles');
    if (bundlesWrap && bundlesEl) {
      const list = SPLIT_MULTI_BUNDLES[count] || [];
      bundlesWrap.style.display = list.length ? 'flex' : 'none';
      bundlesEl.innerHTML = list.map((b, i) => `<button type="button" class="split-crop-btn" data-multi-bundle="${i}" title="Setzt alle ${count} Discord-Kacheln automatisch">${b.label}</button>`).join('');
    }
    syncSplitCropSlidersUI();
  }

  async function detectPhysicalHeadphoneLabel() {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return '';
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      const physical = devs.find((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'
        && !/voicemeeter|vb-audio|cable|fxsound|virtual|steam streaming/i.test(d.label || ''));
      splitState.physicalHeadphoneLabel = physical ? (physical.label || '') : '';
      return splitState.physicalHeadphoneLabel;
    } catch (_) {
      return '';
    }
  }

  async function loadFaceEnginesSource() {
    if (!cachedFaceTopoSource) {
      try { const res = await fetch('/mediapipe/face-mesh-topology.js'); if (res.ok) cachedFaceTopoSource = await res.text(); } catch (_) {}
    }
    if (!cachedFaceWarpSource) {
      try { const res = await fetch('/face-warp-gl.js'); if (res.ok) cachedFaceWarpSource = await res.text(); } catch (_) {}
    }
    if (!cachedFaceMeshSource) {
      try { const res = await fetch('/face-mesh-gl.js'); if (res.ok) cachedFaceMeshSource = await res.text(); } catch (_) {}
    }
    if (!cachedFaceArCoreSource) {
      try { const res = await fetch('/face-ar-core.js'); if (res.ok) cachedFaceArCoreSource = await res.text(); } catch (_) {}
    }
    return { topoSrc: cachedFaceTopoSource, warpSrc: cachedFaceWarpSource, meshSrc: cachedFaceMeshSource, coreSrc: cachedFaceArCoreSource };
  }

  async function injectFaceArCoreIntoWebview() {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') return;
    const { topoSrc, warpSrc, meshSrc, coreSrc } = await loadFaceEnginesSource();
    try {
      if (topoSrc) {
        const hasTopo = await webviewEl.executeJavaScript('Boolean(window.StreamPulseFaceTopology)', false).catch(() => false);
        if (!hasTopo) await webviewEl.executeJavaScript(topoSrc, false).catch(() => {});
      }
      if (warpSrc) {
        const hasWarp = await webviewEl.executeJavaScript('Boolean(window.StreamPulseFaceWarpGL)', false).catch(() => false);
        if (!hasWarp) await webviewEl.executeJavaScript(warpSrc, false).catch(() => {});
      }
      if (meshSrc) {
        const hasMesh = await webviewEl.executeJavaScript('Boolean(window.StreamPulseFaceMeshGL)', false).catch(() => false);
        if (!hasMesh) await webviewEl.executeJavaScript(meshSrc, false).catch(() => {});
      }
      if (coreSrc) {
        const hasCore = await webviewEl.executeJavaScript('Boolean(window.StreamPulseFaceAR)', false).catch(() => false);
        if (!hasCore) await webviewEl.executeJavaScript(coreSrc, false).catch(() => {});
      }
    } catch (_) {}
  }

  async function switchOmeCamera(deviceId, cameraLabel = '') {
    userPickedManualCam = Boolean(deviceId) && !/obs virtual camera/i.test(cameraLabel || '');
    savePatch({ faceFilterCameraId: userPickedManualCam ? (deviceId || '') : '' });
    if ($('faceCameraSelect') && userPickedManualCam) $('faceCameraSelect').value = deviceId || '';
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') {
      toast('📷 Kamera gespeichert — wird beim nächsten Ome.tv Start genutzt!', '#10b981');
      return;
    }
    try {
      const res = await webviewEl.executeJavaScript(
        `typeof window.__spSwitchWebviewCamera === 'function' ? window.__spSwitchWebviewCamera(${JSON.stringify(deviceId || '')}, ${JSON.stringify(cameraLabel || '')}) : { ok: false, error: 'Bridge nicht aktiv' }`,
        false
      );
      if (res && res.ok) {
        toast(res.label ? `📷 Ome.tv Kamera gewechselt → ${res.label}` : '📷 Ome.tv Kamera übernommen!', '#10b981');
      } else {
        toast(`⚠️ Kamera-Wechsel: ${res?.error || 'Konnte Kamera nicht öffnen (evtl. durch OBS belegt)'}`, '#f59e0b');
      }
    } catch (err) {
      toast(`Kamera-Wechsel Hinweis: ${err.message}`, '#f59e0b');
    }
  }
  window.switchOmeTvCamera = switchOmeCamera;

  async function populateAppsCameraSelect() {
    const sel = $('appsQuickCamSelect');
    if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const vcamOn = typeof window.isStreamPulseVirtualCamActive === 'function' && window.isStreamPulseVirtualCamActive();
      const obsCam = devs.find((d) => /obs virtual camera/i.test(d.label || ''));
      const cur = (vcamOn && obsCam) ? obsCam.deviceId : (getSettings().faceFilterCameraId || '');
      const filtered = devs.filter((d) => !/meta quest/i.test(d.label || ''));
      sel.innerHTML = `<option value="" data-cam-label="">📷 Cam: Auto</option>` + filtered.map((d, idx) => {
        const isObsVcam = /obs virtual camera/i.test(d.label || '');
        const rawLabel = d.label || `Kamera ${idx + 1}`;
        const lbl = isObsVcam
          ? 'StreamPulse 3D-Cam (478-Pkt)'
          : rawLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)/i, '');
        return `<option value="${esc(d.deviceId)}" data-cam-label="${esc(rawLabel)}"${d.deviceId === cur ? ' selected' : ''}>${isObsVcam ? '🧠' : '📷'} ${esc(lbl.slice(0, 28))}</option>`;
      }).join('');
    } catch (_) {}
  }

  let vcamRoutePromise = null;
  async function routeOmeTvToStudio3DCam(silent = true) {
    if (vcamRoutePromise) return vcamRoutePromise;
    vcamRoutePromise = (async () => {
      if (typeof window.ensureStudioVirtualCamForApps !== 'function') return false;
      const res = await window.ensureStudioVirtualCamForApps(silent);
      if (!res || !res.ok) return false;
      if (res.cameraId && $('appsQuickCamSelect')) $('appsQuickCamSelect').value = res.cameraId;
      pushFaceFilterStateToWebview();
      if (webviewEl && webviewReady && typeof webviewEl.executeJavaScript === 'function') {
        // Pass label "OBS Virtual Camera" so Ome.tv resolves its OWN partition-local deviceId (never fails OverconstrainedError!)
        await webviewEl.executeJavaScript(
          `typeof window.__spSwitchWebviewCamera === 'function' ? window.__spSwitchWebviewCamera('', 'OBS Virtual Camera') : null`,
          false
        ).catch(() => {});
      }
      return true;
    })();
    try {
      return await vcamRoutePromise;
    } finally {
      vcamRoutePromise = null;
    }
  }

  // Automatic Ome.tv Microphone Routing:
  // - VoiceMeeter B1 Mode ON -> routes Ome.tv to "Voicemeeter Out B1" (carries K66 mic + Voice Changer + Soundboard cleanly!)
  // - Standard Mode (no VoiceMeeter) -> routes Ome.tv to "CABLE Output" ONLY while Voice Changer is active (never hijacks mic to silent CABLE!)
  async function syncOmeTvMicRouting(silent = true) {
    const s = getSettings();
    const vmMode = Boolean(s.voiceChangerVoicemeeterMode);
    const vcOn = Boolean(window.voiceChanger && window.voiceChanger.isActive);
    const useVirtualMic = vmMode || vcOn;
    const targetLabel = vmMode
      ? 'Voicemeeter Out B1'
      : (vcOn ? 'CABLE Output' : '');

    const micBadge = $('appsQuickMicRouteBadge');
    if (micBadge) {
      micBadge.textContent = vmMode
        ? '🎙️ Ome-Ton: VoiceMeeter B1'
        : (vcOn ? '🎙️ Ome-Ton: Voice+Sounds (CABLE)' : '🎙️ Ome-Ton: Standard-Mikro');
      micBadge.classList.toggle('is-routed', useVirtualMic);
    }

    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function' || !isCameraWebApp(activeAppId)) {
      return false;
    }
    try {
      const res = await webviewEl.executeJavaScript(
        `typeof window.__spSwitchWebviewMic === 'function' ? window.__spSwitchWebviewMic('', ${JSON.stringify(targetLabel)}) : null`,
        false
      );
      if (!silent && res && res.ok && useVirtualMic) {
        toast(`🎙️ Ome.tv hört jetzt live: ${res.label || targetLabel}!`, '#10b981');
      }
      return Boolean(res && res.ok);
    } catch (_) {
      return false;
    }
  }
  window.syncOmeTvMicRouting = syncOmeTvMicRouting;

  function buildSplitCamPayload() {
    const s = getSettings();
    syncLegacyCropMirrors();
    return {
      camCount: splitState.camCount,
      layout: splitState.layout,
      windowMode: splitState.windowMode,
      autoDetect: splitState.autoDetect,
      swapSides: splitState.swapSides,
      includeAudio: splitState.includeAudio,
      antiEcho: splitState.antiEcho,
      doubleVoiceGuard: splitState.doubleVoiceGuard,
      mixerRunning: Boolean(s.voiceChangerVoicemeeterMode || window.soundEngine?.activeMixerState?.running),
      physicalHeadphoneLabel: splitState.physicalHeadphoneLabel || '',
      audioDeviceId: splitState.audioDeviceId,
      audioLabel: splitState.audioLabel,
      micVolume: splitState.micVolume,
      cohostVolume: splitState.cohostVolume,
      cams: splitState.cams.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
      cropX: splitState.cropX,
      cropY: splitState.cropY,
      cropW: splitState.cropW,
      cropH: splitState.cropH
    };
  }

  function pushSplitCamConfigToWebview() {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') return;
    const cfg = buildSplitCamPayload();
    webviewEl.executeJavaScript(
      `if (typeof window.__spUpdateSplitCam === 'function') window.__spUpdateSplitCam(${JSON.stringify(cfg)});`,
      false
    ).catch(() => {});
  }

  async function populateSplitCamAudioSources() {
    const sel = $('splitCamAudioSourceSelect');
    if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const s = getSettings();
      const vmMode = Boolean(s.voiceChangerVoicemeeterMode);
      const vcOn = Boolean(window.voiceChanger && window.voiceChanger.isActive);
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      const curId = splitState.audioDeviceId || '';
      const opts = ['<option value="" data-audio-label="">⚡ Auto: Discord-Ton (Echtzeit Anti-Echo)</option>'];
      // Prioritize isolated virtual audio buses (VoiceMeeter Aux/B2/VAIO3, CABLE-B) and guard against colliding mic buses!
      const sorted = devs.slice().sort((a, b) => {
        const score = (l) => (/voicemeeter.*(aux|b2|vaio3)|cable-b/i.test(l) ? 3 : (/voicemeeter|cable|virtual/i.test(l) ? 1 : 0));
        return score(b.label || '') - score(a.label || '');
      });
      sorted.forEach((d, idx) => {
        if (!d.deviceId || d.deviceId === 'default' || d.deviceId === 'communications') return;
        const lbl = d.label || `Audio-Eingang ${idx + 1}`;
        // Same-Device Collision Guard: block/skip the exact bus Ome.tv already uses as mic (prevents instant double-voice!)
        if (vmMode && /voicemeeter out b1/i.test(lbl)) return;
        if ((vmMode || vcOn) && /^cable output/i.test(lbl.trim())) return;
        const isEchoRisk = /stereo mix|stereomix|what u hear/i.test(lbl);
        const prefix = isEchoRisk ? '⚠️ ' : (/voicemeeter.*(aux|b2|vaio3)|cable-b/i.test(lbl) ? '🛡️ ' : '🎧 ');
        const suffix = isEchoRisk ? ' (Echo-Risiko!)' : '';
        opts.push(`<option value="${esc(d.deviceId)}" data-audio-label="${esc(lbl)}"${d.deviceId === curId ? ' selected' : ''}>${prefix}${esc(lbl.slice(0, 34))}${suffix}</option>`);
      });
      sel.innerHTML = opts.join('');
    } catch (_) {}
  }

  async function refreshSplitCamWindowSources() {
    const listEl = $('splitCamSourcesGrid');
    if (!listEl) return;
    listEl.innerHTML = '<div class="hint" style="padding:10px;">Suche offene Fenster (Discord, Browser, ...).</div>';
    try {
      const res = await fetch('/api/apps/capture-sources');
      const data = await res.json();
      const sources = Array.isArray(data.sources) ? data.sources : [];
      if (!sources.length) {
        listEl.innerHTML = '<div class="hint" style="padding:10px;">Keine offenen Fenster gefunden. Starte Discord und klicke „🔄 Aktualisieren“.</div>';
        return;
      }
      if (!splitState.sourceId) {
        const dc = sources.find((s) => s.isDiscord) || sources[0];
        if (dc) {
          splitState.sourceId = dc.id;
          splitState.sourceName = dc.name;
        }
      }
      listEl.innerHTML = '';
      sources.slice(0, 10).forEach((src) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `split-src-card ${src.id === splitState.sourceId ? 'active' : ''}${src.isDiscord ? ' is-discord' : ''}`;
        card.dataset.sourceId = src.id;
        card.innerHTML = `
          ${src.thumbnail ? `<img src="${src.thumbnail}" alt="" class="split-src-thumb">` : '<div class="split-src-thumb">🪟</div>'}
          <span class="split-src-name">${src.isDiscord ? '💬 ' : ''}${esc(src.name.slice(0, 26))}</span>
        `;
        card.addEventListener('click', async () => {
          splitState.sourceId = src.id;
          splitState.sourceName = src.name;
          // Auto-switch windowMode to Popout when selecting an undocked Discord Popout window!
          const nextMode = /popout/i.test(src.name || '') ? 'popout' : 'normal';
          if (nextMode !== splitState.windowMode) {
            splitState.windowMode = nextMode;
            applyBundleForCount(splitState.camCount, 0);
            syncSplitMultiCamUI();
          }
          listEl.querySelectorAll('.split-src-card').forEach((c) => c.classList.toggle('active', c.dataset.sourceId === src.id));
          await fetch('/api/apps/split-cam/source', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceId: src.id, includeAudio: splitState.includeAudio })
          }).catch(() => {});
          if (splitState.active) {
            // Hot-switch live Split-Cam to the newly clicked Discord window!
            await startOrRestartSplitCamLive(true);
            toast(`🔄 Split-Cam live umgeschaltet → ${src.name}`, '#10b981');
          } else {
            toast(`💬 Co-Host Fenster gewählt: ${src.name}`, '#6366f1');
          }
        });
        listEl.appendChild(card);
      });
    } catch (err) {
      listEl.innerHTML = `<div class="hint" style="padding:10px;">Fehler beim Laden der Fenster: ${esc(err.message)}</div>`;
    }
  }
  window.refreshSplitCamSources = refreshSplitCamWindowSources;

  function updateSplitCamButtonsUI() {
    const startBtn = $('btnSplitCamStartStop');
    const topBtn = $('btnAppsSplitCamToggle');
    if (startBtn) {
      startBtn.textContent = splitState.active ? '⏹️ Split-Cam stoppen' : '▶️ Split-Cam starten';
      startBtn.classList.toggle('danger', splitState.active);
      startBtn.classList.toggle('primary', !splitState.active);
    }
    if (topBtn) {
      topBtn.textContent = splitState.active
        ? `👥 Split-Cam: LIVE (${splitState.camCount} ${splitState.camCount === 1 ? 'Cam' : 'Cams'})`
        : '👥 Discord Split-Cam';
      topBtn.classList.toggle('active', splitState.active);
    }
  }

  async function startOrRestartSplitCamLive(silent = false) {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') {
      if (!silent) toast('Öffne zuerst Ome.tv im Apps-Tab, um die Discord Split-Cam zu starten!', '#f59e0b');
      return false;
    }
    await detectPhysicalHeadphoneLabel();
    await fetch('/api/apps/split-cam/source', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: splitState.sourceId, includeAudio: splitState.includeAudio })
    }).catch(() => {});
    const cfg = buildSplitCamPayload();
    const res = await webviewEl.executeJavaScript(
      `typeof window.__spStartSplitCam === 'function' ? window.__spStartSplitCam(${JSON.stringify(cfg)}) : { ok: false, error: 'Preload nicht bereit' }`,
      false
    ).catch((e) => ({ ok: false, error: e.message }));
    if (res && res.ok) {
      splitState.active = true;
      updateSplitCamButtonsUI();
      if (!silent) {
        const echoTag = splitState.antiEcho ? ' · Anti-Echo & Doppelton-Schutz ✓' : '';
        toast(
          res.hasAudio
            ? `👥 Discord Split-Cam LIVE (${splitState.camCount} ${splitState.camCount === 1 ? 'Partner' : 'Partner'}${echoTag})!`
            : `👥 Discord Split-Cam LIVE (${splitState.camCount} ${splitState.camCount === 1 ? 'Partner' : 'Partner'} · Bild aktiv)!`,
          '#10b981'
        );
      }
      return true;
    }
    if (!silent) toast(`❌ Split-Cam Fehler: ${res?.error || 'Fenster-Aufnahme fehlgeschlagen'}`, '#ef4444');
    return false;
  }

  async function toggleSplitCamLive() {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') {
      toast('Öffne zuerst Ome.tv im Apps-Tab, um die Discord Split-Cam zu starten!', '#f59e0b');
      return;
    }
    if (splitState.active) {
      await webviewEl.executeJavaScript('typeof window.__spStopSplitCam === "function" && window.__spStopSplitCam()', false).catch(() => {});
      splitState.active = false;
      updateSplitCamButtonsUI();
      toast('⏹️ Discord Split-Cam gestoppt — wieder normale Einzel-Cam.', '#94a3b8');
      return;
    }
    await startOrRestartSplitCamLive(false);
  }

  function triggerFaceReactionToWebview(type, nx = null, ny = null) {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') return;
    try {
      webviewEl.executeJavaScript(
        `if (typeof window.__spTriggerFaceReaction === 'function') window.__spTriggerFaceReaction(${JSON.stringify(type)}, ${JSON.stringify(nx)}, ${JSON.stringify(ny)});`,
        false
      ).catch(() => {});
    } catch (_) {}
  }
  window.triggerFaceReactionToAppsWebview = triggerFaceReactionToWebview;

  function releaseAppsWebviewCamera() {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') return;
    try {
      webviewEl.executeJavaScript(
        `if (typeof window.__spReleaseWebviewCamera === 'function') window.__spReleaseWebviewCamera();`,
        false
      ).catch(() => {});
    } catch (_) {}
  }
  window.releaseAppsWebviewPhysicalCamOnly = () => {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') return;
    try {
      webviewEl.executeJavaScript(
        `if (typeof window.__spReleaseOnlyPhysicalCamera === 'function') window.__spReleaseOnlyPhysicalCamera();`,
        false
      ).catch(() => {});
    } catch (_) {}
  };
  window.routeOmeTvToStudio3DCam = routeOmeTvToStudio3DCam;
  window.releaseAppsWebviewCamera = releaseAppsWebviewCamera;

  function toast(msg, color = '#6366f1') {
    if (typeof window.showToast === 'function') window.showToast(msg, color);
  }

  function getSettings() {
    return window.__spSettings || window.settings || {};
  }

  function savePatch(patch) {
    if (window.__spSettings) Object.assign(window.__spSettings, patch);
    if (typeof window.saveSettingsPatch === 'function') window.saveSettingsPatch(patch, true);
  }

  function getAllApps() {
    const custom = Array.isArray(getSettings().customWebApps) ? getSettings().customWebApps : [];
    return [...BUILTIN_APPS, ...custom.filter((a) => a && a.id && a.url)];
  }

  function normalizeAppUrl(raw) {
    const t = String(raw || '').trim();
    if (!t) return '';
    if (/^https?:\/\//i.test(t)) return t;
    return `https://${t}`;
  }

  function isElectronEnv() {
    return /Electron/i.test(navigator.userAgent || '');
  }

  function pushFaceFilterStateToWebview(payload = null) {
    if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') return;
    const data = payload || (typeof window.getFaceFilterState === 'function' ? window.getFaceFilterState() : null);
    if (!data) return;
    try {
      webviewEl.executeJavaScript(
        `if (typeof window.__spSetFaceFilterState === 'function') window.__spSetFaceFilterState(${JSON.stringify(data)});`,
        false
      ).catch(() => {});
    } catch (_) {}
  }
  window.syncFaceFilterToAppsWebview = pushFaceFilterStateToWebview;

  function isCameraWebApp(id) {
    return id === 'ometv' || id === 'discord' || !BUILTIN_APPS.some((b) => b.id === id);
  }

  function ensurePersistentMusicWebview(visible = false) {
    const stage = $('appsStageContainer');
    if (!stage || !isElectronEnv()) return null;
    if (!musicWebviewEl || !stage.contains(musicWebviewEl)) {
      // Remove fallback box if present, while keeping #appsWebview intact!
      stage.querySelectorAll('.apps-fallback-box').forEach((n) => n.remove());
      musicWebviewEl = document.createElement('webview');
      musicWebviewEl.id = 'appsMusicWebview';
      musicWebviewEl.className = 'apps-webview-frame';
      musicWebviewEl.setAttribute('partition', 'persist:streampulse_apps');
      musicWebviewEl.setAttribute('allowpopups', '');
      musicWebviewEl.style.display = visible ? 'flex' : 'none';
      musicWebviewEl.addEventListener('dom-ready', () => {
        musicWebviewReady = true;
        if (activeAppId === 'ytmusic') {
          const badge = $('appsActiveUrlBadge');
          if (badge) badge.textContent = musicWebviewEl.getURL() || 'https://music.youtube.com';
        }
      });
      musicWebviewEl.addEventListener('did-finish-load', () => {
        musicWebviewReady = true;
      });
      musicWebviewEl.addEventListener('did-navigate', (e) => {
        if (activeAppId === 'ytmusic' && e.url) {
          const badge = $('appsActiveUrlBadge');
          if (badge) badge.textContent = e.url;
        }
      });
      musicWebviewEl.src = 'https://music.youtube.com';
      stage.appendChild(musicWebviewEl);
    } else {
      musicWebviewEl.style.display = visible ? 'flex' : 'none';
    }
    return musicWebviewEl;
  }

  window.getAppsMusicWebview = () => (musicWebviewEl && musicWebviewReady ? musicWebviewEl : null);
  window.getAppsPrimaryWebview = () => (webviewEl && webviewReady ? webviewEl : null);
  window.openYouTubeMusicInStudio = () => {
    // Switch cleanly to Apps Hub tab + YouTube Music!
    const navApps = document.querySelector('.nav-btn[data-tab="tab-apps"]');
    if (navApps) navApps.click();
    else {
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      $('tab-apps')?.classList.add('active');
    }
    openAppById('ytmusic', true);
  };
  window.ensureYouTubeMusicBackground = () => ensurePersistentMusicWebview(activeAppId === 'ytmusic');

  function isOmeTvLoaded() {
    return /ome\.tv/i.test(String(currentLoadedUrl || '')) || (webviewEl && /ome\.tv/i.test(String(webviewEl.getAttribute('src') || '')));
  }

  function stopOmeTvInBackground(reason = '') {
    if (!webviewEl || !isOmeTvLoaded()) return false;
    try {
      if (webviewReady && typeof webviewEl.executeJavaScript === 'function') {
        webviewEl.executeJavaScript(`(() => {
          try {
            const stopBtn = Array.from(document.querySelectorAll('button, .btn, div[role="button"]')).find((el) => /^(stopp?|stop)$/i.test((el.textContent || '').trim()));
            if (stopBtn && !stopBtn.disabled && typeof stopBtn.click === 'function') stopBtn.click();
          } catch (_) {}
          try { if (typeof window.__spStopSplitCam === 'function') window.__spStopSplitCam(); } catch (_) {}
          try { if (typeof window.__spReleaseWebviewCamera === 'function') window.__spReleaseWebviewCamera(); } catch (_) {}
        })()`, false).catch(() => {});
      }
      splitState.active = false;
      updateSplitCamButtonsUI();
      webviewReady = false;
      currentLoadedUrl = 'about:blank';
      webviewEl.src = 'about:blank';
      const badge = $('appsActiveUrlBadge');
      if (badge && activeAppId !== 'ytmusic') badge.textContent = 'Ome.tv getrennt (Hintergrund-Schutz)';
      if (reason) {
        toast(`🛡️ Ome.tv automatisch getrennt (${reason}) — Kamera & Sitzung sind sicher aus!`, '#10b981');
      }
      return true;
    } catch (_) {
      return false;
    }
  }
  window.stopOmeTvInBackground = stopOmeTvInBackground;

  async function ensureWebview(url) {
    const stage = $('appsStageContainer');
    if (!stage) return;

    const isYtMusic = activeAppId === 'ytmusic';
    const needsCam = isCameraWebApp(activeAppId);

    // SAFETY: NEVER leave Ome.tv running invisibly behind YouTube Music or any other web app!
    if (activeAppId !== 'ometv' && isOmeTvLoaded()) {
      stopOmeTvInBackground('App-Wechsel');
    }

    // ALWAYS auto-start Studio's 478-point Zero-OBS 3D-Cam BEFORE Ome.tv opens the camera!
    // Result: Ome.tv opens "OBS Virtual Camera" from Frame 1 -> ZERO webcam lock fights, ZERO fake center-of-screen filters, instant 16ms 478-pt 3D switching!
    if (needsCam && activeAppId === 'ometv') {
      const ok3d = await routeOmeTvToStudio3DCam(true);
      if (!ok3d && typeof window.pauseFacePreviewForApps === 'function') {
        window.pauseFacePreviewForApps();
      }
    } else if (needsCam && (window.isStreamPulseVirtualCamActive?.() || window.getFaceFilterState?.()?.enabled)) {
      await routeOmeTvToStudio3DCam(true);
    } else if (!isYtMusic && typeof window.pauseFacePreviewForApps === 'function') {
      window.pauseFacePreviewForApps();
    }

    if (!isElectronEnv()) {
      stage.innerHTML = `
        <div class="apps-fallback-box">
          <div class="apps-fallback-icon">🌐</div>
          <strong>${esc(url)}</strong>
          <p class="hint">Eingebettete Apps (wie YouTube Music &amp; Ome.tv mit Kamera-Filtern) laufen nativ in der StreamPulse Desktop-App.</p>
          <a href="${esc(url)}" target="_blank" rel="noopener" class="btn primary">↗️ Im Browser öffnen</a>
        </div>
      `;
      return;
    }

    // Dedicated persistent YouTube Music webview: keeps playing seamlessly in background while you use Ome.tv, Twitch or Soundboard!
    if (isYtMusic) {
      if (webviewEl) webviewEl.style.display = 'none';
      const mw = ensurePersistentMusicWebview(true);
      const badge = $('appsActiveUrlBadge');
      if (badge) badge.textContent = (mw && musicWebviewReady && typeof mw.getURL === 'function' ? mw.getURL() : '') || url;
      return;
    }

    // Showing a normal web app -> keep persistent YouTube Music alive & hidden in background!
    if (musicWebviewEl) musicWebviewEl.style.display = 'none';

    if (!webviewEl || !stage.contains(webviewEl)) {
      stage.querySelectorAll('.apps-fallback-box').forEach((n) => n.remove());
      webviewEl = document.createElement('webview');
      webviewEl.id = 'appsWebview';
      webviewEl.className = 'apps-webview-frame';
      webviewEl.setAttribute('partition', 'persist:streampulse_apps');
      webviewEl.setAttribute('allowpopups', '');
      webviewEl.addEventListener('dom-ready', async () => {
        webviewReady = true;
        pushFaceFilterStateToWebview();
        if (isCameraWebApp(activeAppId)) {
          syncOmeTvMicRouting(true);
          if (activeAppId === 'ometv' || window.isStreamPulseVirtualCamActive?.() || window.getFaceFilterState?.()?.enabled) {
            routeOmeTvToStudio3DCam(true);
          }
        }
        const badge = $('appsActiveUrlBadge');
        if (badge && activeAppId !== 'ytmusic') badge.textContent = webviewEl.getURL() || url;
      });
      webviewEl.addEventListener('did-finish-load', () => {
        webviewReady = true;
        pushFaceFilterStateToWebview();
        if (isCameraWebApp(activeAppId) && !userPickedManualCam && (activeAppId === 'ometv' || window.isStreamPulseVirtualCamActive?.())) {
          routeOmeTvToStudio3DCam(true);
        }
      });
      webviewEl.addEventListener('did-navigate-in-page', () => {
        pushFaceFilterStateToWebview();
      });
      webviewEl.addEventListener('did-navigate', (e) => {
        const badge = $('appsActiveUrlBadge');
        if (badge && e.url && activeAppId !== 'ytmusic') badge.textContent = e.url;
        setTimeout(() => {
          pushFaceFilterStateToWebview();
          if (isCameraWebApp(activeAppId)) syncOmeTvMicRouting(true);
        }, 300);
      });
      webviewEl.addEventListener('did-fail-load', (e) => {
        if (e.errorCode && e.errorCode !== -3) {
          toast(`App konnte nicht geladen werden (${e.errorDescription || e.errorCode})`, '#f59e0b');
        }
      });
      stage.appendChild(webviewEl);
    }

    webviewEl.style.display = 'flex';
    if (currentLoadedUrl !== url) {
      webviewReady = false;
      currentLoadedUrl = url;
      webviewEl.src = url;
      const badge = $('appsActiveUrlBadge');
      if (badge) badge.textContent = url;
    } else {
      pushFaceFilterStateToWebview();
    }
  }

  function openAppById(appId, shouldLoadStage = true) {
    const apps = getAllApps();
    const target = apps.find((a) => a.id === appId) || apps[0];
    if (!target) return;
    activeAppId = target.id;
    savePatch({ activeWebAppId: activeAppId });
    renderAppsStrip();
    if (shouldLoadStage) {
      ensureWebview(target.url);
    }
  }
  window.openStreamPulseWebApp = openAppById;

  function renderAppsStrip() {
    const strip = $('appsLauncherStrip');
    if (!strip) return;
    const apps = getAllApps();
    strip.innerHTML = '';

    apps.forEach((appItem) => {
      const pill = document.createElement('div');
      pill.className = `apps-tab-pill ${appItem.id === activeAppId ? 'active' : ''}`;
      pill.dataset.appId = appItem.id;
      pill.title = `${appItem.name} (${appItem.url})`;
      pill.innerHTML = `
        <span class="apps-pill-icon">${esc(appItem.icon || '🌐')}</span>
        <span class="apps-pill-name">${esc(appItem.name)}</span>
        ${!appItem.builtin ? '<button type="button" class="apps-pill-remove" title="App entfernen">✕</button>' : ''}
      `;
      pill.addEventListener('click', (e) => {
        if (e.target.closest('.apps-pill-remove')) return;
        openAppById(appItem.id, true);
      });
      pill.querySelector('.apps-pill-remove')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const custom = Array.isArray(getSettings().customWebApps) ? getSettings().customWebApps : [];
        const next = custom.filter((x) => x.id !== appItem.id);
        savePatch({ customWebApps: next });
        if (activeAppId === appItem.id) {
          openAppById('ometv', true);
        } else {
          renderAppsStrip();
        }
        toast(`App "${appItem.name}" entfernt`, '#94a3b8');
      });
      strip.appendChild(pill);
    });
  }

  // ==========================================================================
  // OME.TV LIVE-COCKPIT BAR & COLLAPSIBLE VISUAL DECK (FILTER / VOICE / SOUNDS / KOMBOS)
  // ==========================================================================
  const FACE_DECK_CATS = [
    { id: 'all', label: '✨ Alle' },
    { id: 'favorites', label: '★ Favoriten' },
    { id: 'mesh3d', label: '🧊 3D-Masken' },
    { id: 'warp', label: '🤪 Verzerrung' },
    { id: 'interactive', label: '⚡ Interaktiv' },
    { id: 'ar', label: '🐶 AR Props' },
    { id: 'privacy', label: '🎭 Anonym' },
    { id: 'video_funny', label: '🎬 Studio' }
  ];
  const VOICE_DECK_CATS = [
    { id: 'all', label: '✨ Alle' },
    { id: 'favorites', label: '★ Favoriten' },
    { id: 'gaming', label: '🎮 Studio & Gaming' },
    { id: 'memes', label: '😂 Meme & Troll' },
    { id: 'monsters', label: '👹 Monster' },
    { id: 'scifi', label: '🤖 Sci-Fi & Robo' },
    { id: 'anime', label: '✨ Anime' },
    { id: 'music', label: '🎵 Musik' }
  ];
  const SOUND_DECK_CATS = [
    { id: 'all', label: '✨ Alle' },
    { id: 'favorites', label: '★ Favoriten' },
    { id: 'custom', label: '📁 Eigene' },
    { id: 'meme', label: '😂 Meme' },
    { id: 'gaming', label: '🎮 Gaming' },
    { id: 'twitch', label: '💜 Twitch' },
    { id: 'anime', label: '✨ Anime' },
    { id: 'sfx', label: '🔊 SFX' }
  ];
  const LIVE_REACTIONS = [
    { id: 'rainbow', icon: '🌈', label: 'Regenbogen-Welle' },
    { id: 'fire', icon: '🔥', label: 'Feuer-Atem' },
    { id: 'laser', icon: '⚡', label: 'Laser-Augen' },
    { id: 'hearts', icon: '💖', label: 'Herz-Explosion' },
    { id: 'money', icon: '💸', label: 'Geldregen' },
    { id: 'shockwave', icon: '💥', label: 'Rage Boom' }
  ];

  let activeDeckTab = '';
  const deckCatByTab = { face: 'all', voice: 'all', sounds: 'all' };
  const deckSearchByTab = { face: '', voice: '', sounds: '' };

  function getAllAvailableSounds() {
    if (Array.isArray(window.__spAllSounds) && window.__spAllSounds.length) return window.__spAllSounds;
    if (Array.isArray(window.__sbQuickSlots) && window.__sbQuickSlots.length) return window.__sbQuickSlots;
    if (Array.isArray(window.DEFAULT_BUILTIN_SOUNDS) && window.DEFAULT_BUILTIN_SOUNDS.length) return window.DEFAULT_BUILTIN_SOUNDS;
    return [];
  }

  function toggleDeckFavorite(settingKey, id) {
    const s = getSettings();
    const cur = Array.isArray(s[settingKey]) ? s[settingKey].slice() : [];
    const idx = cur.indexOf(id);
    if (idx >= 0) cur.splice(idx, 1);
    else cur.push(id);
    savePatch({ [settingKey]: cur });
    renderCockpitDeck();
  }

  function setCockpitDeckTab(tabName) {
    const drawer = $('appsCockpitDrawer');
    if (!drawer) return;
    if (!tabName || activeDeckTab === tabName) {
      activeDeckTab = '';
      drawer.style.display = 'none';
      syncCockpitBarButtons();
      return;
    }
    activeDeckTab = tabName;
    drawer.style.display = 'block';
    const searchInput = $('appsDeckSearchInput');
    if (searchInput) {
      searchInput.value = deckSearchByTab[activeDeckTab] || '';
      const ph = {
        face: '104 Face-Filter durchsuchen (z.B. Joker, Anime, 5Head, Hund)...',
        voice: '70+ Stimmen durchsuchen (z.B. Alien, Dämon, Roboter, Studio)...',
        sounds: 'Soundboard durchsuchen (z.B. Airhorn, Bruh, Eigene)...'
      };
      searchInput.placeholder = ph[activeDeckTab] || 'Suchen...';
    }
    syncCockpitBarButtons();
    renderCockpitDeck();
  }

  function syncCockpitBarButtons() {
    const s = getSettings();
    const faceState = typeof window.getFaceFilterState === 'function' ? window.getFaceFilterState() : null;
    const faceOn = faceState ? Boolean(faceState.enabled) : Boolean(s.faceFilterEnabled);
    const faceId = (faceState && faceState.filterId) || s.faceFilterId || 'rainbow_puke';
    const faceCatalog = Array.isArray(window.FACE_FILTER_CATALOG) ? window.FACE_FILTER_CATALOG : [];
    const faceObj = faceCatalog.find((f) => f.id === faceId);

    const facePow = $('appsQuickFaceToggle');
    if (facePow) {
      facePow.textContent = faceOn ? 'AN' : 'AUS';
      facePow.classList.toggle('active', faceOn);
    }
    $('appsSplitFace')?.classList.toggle('is-active', faceOn);
    if ($('appsDeckFaceIcon')) $('appsDeckFaceIcon').textContent = faceObj ? faceObj.icon : '🎭';
    if ($('appsDeckFaceLabel')) $('appsDeckFaceLabel').textContent = faceObj ? faceObj.name : 'Filter wählen';

    const vcOn = Boolean(window.voiceChanger && window.voiceChanger.isActive);
    const presets = Array.isArray(window.__spVoicePresets) ? window.__spVoicePresets : [];
    const activeVoiceId = s.voiceChangerActivePreset || presets[0]?.id || '';
    const voiceObj = presets.find((p) => p.id === activeVoiceId);

    const vcPow = $('appsQuickVoiceToggle');
    if (vcPow) {
      vcPow.textContent = vcOn ? 'LIVE' : 'AUS';
      vcPow.classList.toggle('active', vcOn);
    }
    $('appsSplitVoice')?.classList.toggle('is-active', vcOn);
    if ($('appsDeckVoiceIcon')) $('appsDeckVoiceIcon').textContent = voiceObj ? (voiceObj.icon || '🎙️') : '🎙️';
    if ($('appsDeckVoiceLabel')) $('appsDeckVoiceLabel').textContent = voiceObj ? voiceObj.name : 'Stimme wählen';

    const allSounds = getAllAvailableSounds();
    if ($('appsDeckSoundsLabel')) {
      $('appsDeckSoundsLabel').textContent = allSounds.length ? `Sounds (${allSounds.length})` : 'Sounds';
    }

    $('appsDeckBtnFilter')?.classList.toggle('is-open', activeDeckTab === 'face');
    $('appsDeckBtnVoice')?.classList.toggle('is-open', activeDeckTab === 'voice');
    $('appsDeckBtnSounds')?.classList.toggle('is-open', activeDeckTab === 'sounds');
    $('appsDeckBtnCombos')?.classList.toggle('is-open', activeDeckTab === 'combos');
  }

  function renderCockpitDeck() {
    const drawer = $('appsCockpitDrawer');
    const chipsEl = $('appsDeckCatChips');
    const gridEl = $('appsDeckGrid');
    const searchWrap = $('appsDeckSearchWrap');
    const randomBtn = $('appsDeckRandomBtn');
    const offBtn = $('appsDeckOffBtn');
    if (!drawer || !gridEl || !activeDeckTab) return;

    const s = getSettings();

    if (activeDeckTab === 'combos') {
      if (searchWrap) searchWrap.style.display = 'none';
      if (chipsEl) chipsEl.innerHTML = '<span class="apps-deck-section-hint">⚡ Sofort-Reaktionen &amp; 1-Klick Makro-Kombos direkt live in Ome.tv</span>';
      if (randomBtn) randomBtn.style.display = 'none';
      if (offBtn) offBtn.style.display = 'none';

      gridEl.className = 'apps-deck-combos-wrap';
      gridEl.innerHTML = '';

      const reactSec = document.createElement('div');
      reactSec.className = 'apps-combo-section';
      reactSec.innerHTML = '<div class="apps-combo-title">✨ Live-Reaktionen (Effekt-Explosion im Bild)</div>';
      const reactRow = document.createElement('div');
      reactRow.className = 'apps-react-grid';
      LIVE_REACTIONS.forEach((rx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'apps-react-tile';
        b.innerHTML = `<span class="apps-react-ico">${rx.icon}</span><span>${esc(rx.label)}</span>`;
        b.addEventListener('click', () => {
          b.classList.add('is-fired');
          setTimeout(() => b.classList.remove('is-fired'), 420);
          if (typeof window.triggerFaceReaction === 'function') window.triggerFaceReaction(rx.id);
          else triggerFaceReactionToWebview(rx.id);
        });
        reactRow.appendChild(b);
      });
      reactSec.appendChild(reactRow);
      gridEl.appendChild(reactSec);

      const macros = Array.isArray(s.studioMacros) ? s.studioMacros : [];
      if (macros.length) {
        const macroSec = document.createElement('div');
        macroSec.className = 'apps-combo-section';
        macroSec.innerHTML = '<div class="apps-combo-title">🚀 1-Klick Makro-Kombos (Filter + Stimme + Sound + Reaktion gleichzeitig)</div>';
        const macroGrid = document.createElement('div');
        macroGrid.className = 'apps-macro-deck-grid';
        macros.slice(0, 8).forEach((m) => {
          const isPanic = m.id === 'macro_panic' || m.id === 'panic_clean';
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `apps-macro-card${isPanic ? ' is-panic' : ''}`;
          b.innerHTML = `<span class="apps-macro-ico">${esc(m.icon || '⚡')}</span><span class="apps-macro-name">${esc(m.name)}</span>`;
          b.addEventListener('click', () => {
            b.classList.add('is-fired');
            setTimeout(() => b.classList.remove('is-fired'), 420);
            if (typeof window.runStudioMacro === 'function') window.runStudioMacro(m);
          });
          macroGrid.appendChild(b);
        });
        macroSec.appendChild(macroGrid);
        gridEl.appendChild(macroSec);
      }
      return;
    }

    // Searchable visual grid for Face / Voice / Sounds!
    if (searchWrap) searchWrap.style.display = 'flex';
    if (randomBtn) randomBtn.style.display = 'inline-flex';
    if (offBtn) {
      offBtn.style.display = 'inline-flex';
      offBtn.textContent = activeDeckTab === 'face' ? '✖️ Filter AUS' : (activeDeckTab === 'voice' ? '🔇 Voice AUS' : '⏹️ Alle stoppen');
    }

    const cats = activeDeckTab === 'face' ? FACE_DECK_CATS : (activeDeckTab === 'voice' ? VOICE_DECK_CATS : SOUND_DECK_CATS);
    const activeCat = deckCatByTab[activeDeckTab] || 'all';
    const q = (deckSearchByTab[activeDeckTab] || '').trim().toLowerCase();

    if (chipsEl) {
      chipsEl.innerHTML = '';
      cats.forEach((c) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `apps-deck-chip${c.id === activeCat ? ' active' : ''}`;
        chip.textContent = c.label;
        chip.addEventListener('click', () => {
          deckCatByTab[activeDeckTab] = c.id;
          renderCockpitDeck();
        });
        chipsEl.appendChild(chip);
      });
    }

    gridEl.className = `apps-deck-grid is-${activeDeckTab}`;
    gridEl.innerHTML = '';

    if (activeDeckTab === 'face') {
      const catalog = Array.isArray(window.FACE_FILTER_CATALOG) ? window.FACE_FILTER_CATALOG : [];
      const favSet = new Set(Array.isArray(s.faceFilterFavorites) ? s.faceFilterFavorites : []);
      const faceState = typeof window.getFaceFilterState === 'function' ? window.getFaceFilterState() : null;
      const curOn = faceState ? Boolean(faceState.enabled) : Boolean(s.faceFilterEnabled);
      const curId = (faceState && faceState.filterId) || s.faceFilterId || '';

      let list = catalog.filter((f) => {
        if (f.id === 'none') return false;
        if (activeCat === 'favorites' && !favSet.has(f.id)) return false;
        if (activeCat !== 'all' && activeCat !== 'favorites' && f.category !== activeCat) return false;
        if (q) {
          const hay = `${f.name || ''} ${f.desc || ''} ${f.category || ''} ${(f.badges || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (activeCat === 'all' && !q) {
        list = list.slice().sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0));
      }
      if (!list.length) {
        gridEl.innerHTML = `<div class="apps-deck-empty">${activeCat === 'favorites' ? 'Noch keine Filter-Favoriten — klicke auf ★ bei deinen Lieblingsfiltern!' : 'Keine Face-Filter für diese Suche gefunden.'}</div>`;
        return;
      }
      const catNames = { mesh3d: '3D-Maske', warp: 'Verzerrung', interactive: 'Interaktiv', ar: 'AR Prop', privacy: 'Anonym', video_funny: 'Studio' };
      list.forEach((f) => {
        const isActive = curOn && curId === f.id;
        const isFav = favSet.has(f.id);
        const card = document.createElement('div');
        card.className = `apps-deck-card${isActive ? ' active' : ''}`;
        card.title = f.desc || f.name;
        card.innerHTML = `
          <span class="apps-card-ico">${esc(f.icon || '🎭')}</span>
          <span class="apps-card-info">
            <span class="apps-card-name">${esc(f.name)}</span>
            <span class="apps-card-sub">${esc(catNames[f.category] || 'Filter')}</span>
          </span>
          <button type="button" class="apps-card-fav${isFav ? ' is-fav' : ''}" title="Favorit">★</button>
        `;
        card.addEventListener('click', (e) => {
          if (e.target.closest('.apps-card-fav')) {
            e.stopPropagation();
            toggleDeckFavorite('faceFilterFavorites', f.id);
            return;
          }
          if (typeof window.selectFaceFilter === 'function') {
            window.selectFaceFilter(f.id, true, true);
          }
          userPickedManualCam = false;
          setTimeout(() => routeOmeTvToStudio3DCam(true), 60);
          syncCockpitBarButtons();
          renderCockpitDeck();
        });
        gridEl.appendChild(card);
      });
      return;
    }

    if (activeDeckTab === 'voice') {
      const presets = Array.isArray(window.__spVoicePresets) ? window.__spVoicePresets : [];
      const favSet = new Set(Array.isArray(s.voiceChangerFavorites) ? s.voiceChangerFavorites : []);
      const vcOn = Boolean(window.voiceChanger && window.voiceChanger.isActive);
      const curId = s.voiceChangerActivePreset || '';

      let list = presets.filter((p) => {
        if (activeCat === 'favorites' && !favSet.has(p.id)) return false;
        if (activeCat !== 'all' && activeCat !== 'favorites' && p.category !== activeCat) return false;
        if (q) {
          const hay = `${p.name || ''} ${p.description || ''} ${p.category || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (activeCat === 'all' && !q) {
        list = list.slice().sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0));
      }
      if (!list.length) {
        gridEl.innerHTML = `<div class="apps-deck-empty">${activeCat === 'favorites' ? 'Noch keine Stimmen-Favoriten — klicke auf ★ bei deinen Lieblingsstimmen!' : 'Keine Stimmen gefunden.'}</div>`;
        return;
      }
      const catNames = { gaming: 'Gaming/Studio', memes: 'Meme/Troll', monsters: 'Monster', scifi: 'Sci-Fi', anime: 'Anime', music: 'Musik' };
      list.forEach((p) => {
        const isActive = vcOn && curId === p.id;
        const isFav = favSet.has(p.id);
        const card = document.createElement('div');
        card.className = `apps-deck-card is-voice${isActive ? ' active' : ''}`;
        card.title = p.description || p.name;
        card.innerHTML = `
          <span class="apps-card-ico">${esc(p.icon || '🎙️')}</span>
          <span class="apps-card-info">
            <span class="apps-card-name">${esc(p.name)}</span>
            <span class="apps-card-sub">${esc(catNames[p.category] || 'Voice')}</span>
          </span>
          <button type="button" class="apps-card-fav${isFav ? ' is-fav' : ''}" title="Favorit">★</button>
        `;
        card.addEventListener('click', async (e) => {
          if (e.target.closest('.apps-card-fav')) {
            e.stopPropagation();
            toggleDeckFavorite('voiceChangerFavorites', p.id);
            return;
          }
          if (typeof window.activateVoicePresetById === 'function') {
            await window.activateVoicePresetById(p.id);
          }
          syncCockpitBarButtons();
          syncOmeTvMicRouting(false);
          renderCockpitDeck();
        });
        gridEl.appendChild(card);
      });
      return;
    }

    if (activeDeckTab === 'sounds') {
      const sounds = getAllAvailableSounds();
      const favSet = new Set(Array.isArray(s.soundboardFavorites) ? s.soundboardFavorites : []);

      let list = sounds.filter((snd) => {
        const isCustom = Boolean(snd.isCustom || snd.category === 'custom');
        if (activeCat === 'favorites' && !favSet.has(snd.id)) return false;
        else if (activeCat === 'custom' && !isCustom) return false;
        else if (activeCat === 'gaming' && snd.category !== 'gaming' && snd.category !== 'retro') return false;
        else if (activeCat === 'twitch' && snd.category !== 'twitch' && snd.category !== 'alert') return false;
        else if (!['all', 'favorites', 'custom', 'gaming', 'twitch'].includes(activeCat) && snd.category !== activeCat) return false;
        if (q) {
          const hay = `${snd.name || ''} ${snd.description || ''} ${(snd.triggers || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (activeCat === 'all' && !q) {
        list = list.slice().sort((a, b) => {
          const aScore = favSet.has(a.id) ? 2 : (a.isCustom ? 1 : 0);
          const bScore = favSet.has(b.id) ? 2 : (b.isCustom ? 1 : 0);
          return bScore - aScore;
        });
      }
      if (!list.length) {
        gridEl.innerHTML = `<div class="apps-deck-empty">${activeCat === 'favorites' ? 'Noch keine Sound-Favoriten — klicke auf ★ bei deinen Lieblingssounds!' : 'Keine Sounds für diesen Filter gefunden.'}</div>`;
        return;
      }
      list.forEach((snd) => {
        const isFav = favSet.has(snd.id);
        const isCustom = Boolean(snd.isCustom || snd.category === 'custom');
        const pad = document.createElement('div');
        pad.className = `apps-deck-card is-sound${isCustom ? ' is-custom' : ''}`;
        pad.title = `Klicken zum Abspielen: ${snd.name}`;
        pad.innerHTML = `
          <span class="apps-card-ico">${esc(snd.icon || '🔊')}</span>
          <span class="apps-card-info">
            <span class="apps-card-name">${esc(snd.name)}</span>
            <span class="apps-card-sub">${isCustom ? '📁 Eigener Sound' : esc((snd.category || 'Sound').toUpperCase())}</span>
          </span>
          <button type="button" class="apps-card-fav${isFav ? ' is-fav' : ''}" title="Favorit">★</button>
        `;
        pad.addEventListener('click', (e) => {
          if (e.target.closest('.apps-card-fav')) {
            e.stopPropagation();
            toggleDeckFavorite('soundboardFavorites', snd.id);
            return;
          }
          if (window.soundEngine) {
            window.soundEngine.playSound(snd);
            pad.classList.add('is-fired');
            setTimeout(() => pad.classList.remove('is-fired'), 550);
          }
        });
        gridEl.appendChild(pad);
      });
    }
  }

  let lastCockpitSyncSig = '';
  function populateQuickFunBar() {
    syncCockpitBarButtons();
    if (!activeDeckTab) return;
    // Only re-render open deck if catalog sizes or active states changed (NEVER interrupt user mid-click!)
    const s = getSettings();
    const faceState = typeof window.getFaceFilterState === 'function' ? window.getFaceFilterState() : null;
    const sig = [
      activeDeckTab,
      faceState ? `${faceState.enabled}:${faceState.filterId}` : `${s.faceFilterEnabled}:${s.faceFilterId}`,
      Boolean(window.voiceChanger && window.voiceChanger.isActive),
      s.voiceChangerActivePreset || '',
      (window.FACE_FILTER_CATALOG || []).length,
      (window.__spVoicePresets || []).length,
      getAllAvailableSounds().length
    ].join('|');
    if (sig !== lastCockpitSyncSig) {
      lastCockpitSyncSig = sig;
      renderCockpitDeck();
    }
  }
  window.refreshAppsQuickFunBar = populateQuickFunBar;

  function initAppsHub() {
    if (window.__spAppsHubWired) return;
    window.__spAppsHubWired = true;

    const s = getSettings();
    if (s.activeWebAppId) activeAppId = s.activeWebAppId;
    renderAppsStrip();
    populateQuickFunBar();

    // Add Custom App Modal / Inline Box
    const addBox = $('appsAddCustomBox');
    $('btnAppsAddCustomToggle')?.addEventListener('click', () => {
      if (!addBox) return;
      const open = addBox.style.display === 'none';
      addBox.style.display = open ? 'flex' : 'none';
      if (open) $('appsNewNameInput')?.focus();
    });
    $('btnAppsAddCustomCancel')?.addEventListener('click', () => {
      if (addBox) addBox.style.display = 'none';
    });
    $('btnAppsAddCustomSave')?.addEventListener('click', () => {
      const name = ($('appsNewNameInput')?.value || '').trim();
      const rawUrl = ($('appsNewUrlInput')?.value || '').trim();
      const icon = ($('appsNewIconInput')?.value || '🌐').trim() || '🌐';
      if (!name || !rawUrl) {
        toast('Bitte Name und URL eingeben (z. B. twitch.tv oder omegleapp.me)', '#f59e0b');
        return;
      }
      const cleanUrl = normalizeAppUrl(rawUrl);
      try {
        const u = new URL(cleanUrl);
        if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Nur http/https Links erlaubt');
      } catch (_) {
        toast('Ungültige URL. Beispiel: https://ome.tv', '#ef4444');
        return;
      }
      const custom = Array.isArray(getSettings().customWebApps) ? getSettings().customWebApps.slice() : [];
      const item = { id: `app_${Date.now()}`, name: name.slice(0, 28), icon: icon.slice(0, 4), url: cleanUrl, builtin: false };
      custom.push(item);
      savePatch({ customWebApps: custom });
      if ($('appsNewNameInput')) $('appsNewNameInput').value = '';
      if ($('appsNewUrlInput')) $('appsNewUrlInput').value = '';
      if (addBox) addBox.style.display = 'none';
      openAppById(item.id, true);
      toast(`✅ App "${item.name}" hinzugefügt!`, '#10b981');
    });

    // Toolbar controls
    $('btnAppsReload')?.addEventListener('click', () => {
      const targetWv = activeAppId === 'ytmusic' ? musicWebviewEl : webviewEl;
      if (targetWv && typeof targetWv.reload === 'function') targetWv.reload();
      else openAppById(activeAppId, true);
    });
    $('btnAppsOpenExternal')?.addEventListener('click', () => {
      const target = getAllApps().find((a) => a.id === activeAppId);
      const targetWv = activeAppId === 'ytmusic' ? musicWebviewEl : webviewEl;
      const ready = activeAppId === 'ytmusic' ? musicWebviewReady : webviewReady;
      const url = (targetWv && ready && typeof targetWv.getURL === 'function' ? targetWv.getURL() : '') || target?.url || 'https://ome.tv';
      window.open(url, '_blank');
    });
    $('btnAppsFocusMode')?.addEventListener('click', (e) => {
      const hidden = document.body.classList.toggle('modern-chat-hidden');
      e.currentTarget.classList.toggle('active', hidden);
    });

    // Live Cockpit Bar & Collapsible Visual Deck Controls (Filter / Voice / Soundboard / Kombos)
    $('appsQuickFaceToggle')?.addEventListener('click', () => {
      $('btnToggleFaceFilterMaster')?.click();
      setTimeout(() => {
        if (window.getFaceFilterState?.()?.enabled) routeOmeTvToStudio3DCam(false);
        populateQuickFunBar();
      }, 70);
    });

    $('appsQuickVoiceToggle')?.addEventListener('click', async () => {
      if (typeof window.toggleVoiceChangerMaster === 'function') {
        await window.toggleVoiceChangerMaster();
      } else {
        $('btnToggleVoiceChangerMaster')?.click();
      }
      populateQuickFunBar();
      syncOmeTvMicRouting(false);
    });

    $('appsQuickSoundStop')?.addEventListener('click', () => {
      if (window.soundEngine) window.soundEngine.stopAllSounds();
    });

    // Open / Switch / Toggle Visual Decks (Filter, Voice, Sounds, Kombos)
    ['appsDeckBtnFilter', 'appsDeckBtnVoice', 'appsDeckBtnSounds', 'appsDeckBtnCombos'].forEach((btnId) => {
      $(btnId)?.addEventListener('click', (e) => {
        const tab = e.currentTarget.dataset.deckTab;
        setCockpitDeckTab(tab);
      });
    });

    $('appsDeckCloseBtn')?.addEventListener('click', () => setCockpitDeckTab(''));

    $('appsDeckSearchInput')?.addEventListener('input', (e) => {
      if (!activeDeckTab || activeDeckTab === 'combos') return;
      deckSearchByTab[activeDeckTab] = e.target.value || '';
      renderCockpitDeck();
    });

    $('appsDeckRandomBtn')?.addEventListener('click', () => {
      if (activeDeckTab === 'face') {
        if (typeof window.triggerRandomFaceFilter === 'function') window.triggerRandomFaceFilter();
        setTimeout(() => { routeOmeTvToStudio3DCam(true); populateQuickFunBar(); }, 70);
      } else if (activeDeckTab === 'voice') {
        $('btnVoiceRandomPreset')?.click();
        setTimeout(() => { populateQuickFunBar(); syncOmeTvMicRouting(true); }, 250);
      } else if (activeDeckTab === 'sounds') {
        const sounds = getAllAvailableSounds();
        if (sounds.length && window.soundEngine) {
          const pick = sounds[Math.floor(Math.random() * sounds.length)];
          window.soundEngine.playSound(pick);
          toast(`🎲 Zufalls-Sound: ${pick.name}`, '#a855f7');
        }
      }
    });

    $('appsDeckOffBtn')?.addEventListener('click', async () => {
      if (activeDeckTab === 'face') {
        if (typeof window.selectFaceFilter === 'function') window.selectFaceFilter('none', false, true);
        if (window.getFaceFilterState?.()?.enabled) $('btnToggleFaceFilterMaster')?.click();
        setTimeout(() => populateQuickFunBar(), 60);
      } else if (activeDeckTab === 'voice') {
        if (window.voiceChanger && window.voiceChanger.isActive) {
          if (typeof window.toggleVoiceChangerMaster === 'function') await window.toggleVoiceChangerMaster();
          else $('btnToggleVoiceChangerMaster')?.click();
        }
        populateQuickFunBar();
        syncOmeTvMicRouting(true);
      } else if (activeDeckTab === 'sounds') {
        if (window.soundEngine) window.soundEngine.stopAllSounds();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeDeckTab && $('tab-apps')?.classList.contains('active')) {
        setCockpitDeckTab('');
      }
    });

    window.addEventListener('streampulse:voiceStateChanged', () => {
      populateQuickFunBar();
      syncOmeTvMicRouting(true);
    });

    $('btnAppsReleaseCam')?.addEventListener('click', () => {
      if (typeof window.releaseFaceCameraForExternalApps === 'function') {
        window.releaseFaceCameraForExternalApps(true);
      } else {
        releaseAppsWebviewCamera();
      }
    });

    $('btnAppsClearSession')?.addEventListener('click', async () => {
      try {
        await fetch('/api/apps/clear-session', { method: 'POST' });
        if (webviewEl && typeof webviewEl.reload === 'function') webviewEl.reload();
        toast('🔑 App-Cookies zurückgesetzt — du kannst dich jetzt sauber neu anmelden!', '#10b981');
      } catch (_) {
        toast('Session-Reset fehlgeschlagen.', '#ef4444');
      }
    });

    // Live Ome.tv Camera Switcher Dropdown (passes BOTH deviceId and real label for cross-origin partition matching!)
    $('appsQuickCamSelect')?.addEventListener('change', (e) => {
      const opt = e.target.selectedOptions && e.target.selectedOptions[0];
      const lbl = opt ? (opt.dataset.camLabel || '') : '';
      switchOmeCamera(e.target.value || '', lbl);
    });
    populateAppsCameraSelect();

    // Discord Co-Host Multi-Cam Split-Cam Drawer Controls
    const splitDrawer = $('appsSplitCamDrawer');
    $('btnAppsSplitCamToggle')?.addEventListener('click', () => {
      if (!splitDrawer) return;
      const opening = splitDrawer.style.display === 'none';
      splitDrawer.style.display = opening ? 'flex' : 'none';
      if (opening) {
        syncSplitMultiCamUI();
        refreshSplitCamWindowSources();
        populateSplitCamAudioSources();
        detectPhysicalHeadphoneLabel();
      }
    });
    $('btnSplitCamCloseDrawer')?.addEventListener('click', () => {
      if (splitDrawer) splitDrawer.style.display = 'none';
    });
    $('btnSplitCamRefreshSources')?.addEventListener('click', refreshSplitCamWindowSources);
    $('btnSplitCamStartStop')?.addEventListener('click', toggleSplitCamLive);

    // 1-Click Auto-Detect Active Discord Partner Cams (1, 2, or 3 tiles!)
    $('btnSplitCamAutoDetect')?.addEventListener('click', async () => {
      const btn = $('btnSplitCamAutoDetect');
      if (!webviewEl || !webviewReady || typeof webviewEl.executeJavaScript !== 'function') {
        toast('Öffne zuerst Ome.tv im Apps-Tab!', '#f59e0b');
        return;
      }
      if (btn) btn.classList.add('is-busy');
      const pill = $('splitCamStatusPill');
      if (pill) pill.className = 'splitcam-status-pill is-scanning';
      if ($('splitCamAudioStatusTxt')) $('splitCamAudioStatusTxt').textContent = '🔍 Scanne Discord-Cams...';
      try {
        if (!splitState.active) {
          const started = await startOrRestartSplitCamLive(true);
          if (!started) {
            toast('Starte zuerst die Split-Cam mit gewähltem Discord-Fenster!', '#f59e0b');
            return;
          }
          await new Promise((r) => setTimeout(r, 380));
        }
        const res = await webviewEl.executeJavaScript(
          'typeof window.__spDetectSplitCamTiles === "function" ? window.__spDetectSplitCamTiles(true) : { ok: false, count: 0, boxes: [] }',
          false
        ).catch(() => ({ ok: false, count: 0, boxes: [] }));
        if (res && res.ok && Array.isArray(res.boxes) && res.boxes.length > 0) {
          const detected = Math.max(1, Math.min(3, res.boxes.length));
          splitState.camCount = detected;
          splitState.autoDetect = true;
          res.boxes.slice(0, 3).forEach((b, i) => {
            splitState.cams[i] = { x: b.x, y: b.y, w: b.w, h: b.h };
          });
          syncLegacyCropMirrors();
          syncSplitMultiCamUI();
          updateSplitCamButtonsUI();
          pushSplitCamConfigToWebview();
          toast(`✨ ${detected} aktive Discord-Cam${detected > 1 ? 's' : ''} automatisch erkannt & zugeschnitten!`, '#00f5d4');
        } else {
          toast('⚠️ Keine klaren Cam-Kacheln erkannt — wähle oben 1 / 2 / 3 Cams oder eine Grid-Vorlage!', '#f59e0b');
        }
      } finally {
        if (btn) btn.classList.remove('is-busy');
      }
    });

    // Partner-Cam Count Segmented Selector (1 Cam | 2 Cams | 3 Cams | Auto-Scan)
    $('splitCamCountSeg')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-cam-count]');
      if (!btn) return;
      const val = btn.dataset.camCount;
      if (val === 'auto') {
        splitState.autoDetect = true;
        syncSplitMultiCamUI();
        pushSplitCamConfigToWebview();
        if (splitState.active) $('btnSplitCamAutoDetect')?.click();
        return;
      }
      const nextCount = Math.max(1, Math.min(3, Number(val) || 1));
      splitState.autoDetect = false;
      splitState.camCount = nextCount;
      applyBundleForCount(nextCount, 0);
      syncSplitMultiCamUI();
      updateSplitCamButtonsUI();
      pushSplitCamConfigToWebview();
    });

    // Discord Window Type Segmented Selector (Standard with Sidebar vs. Popout)
    $('splitCamWindowTypeSeg')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-window-type]');
      if (!btn) return;
      splitState.windowMode = btn.dataset.windowType === 'popout' ? 'popout' : 'normal';
      applyBundleForCount(splitState.camCount, 0);
      syncSplitMultiCamUI();
      pushSplitCamConfigToWebview();
    });

    // Partner Slot Tabs (Cam 1 / Cam 2 / Cam 3)
    $('splitCamSlotPicker')?.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-slot-idx]');
      if (!pill) return;
      splitState.activeCamIdx = Math.max(0, Math.min(2, Number(pill.dataset.slotIdx) || 0));
      syncSplitMultiCamUI();
    });

    // Multi-Cam 1-Click Grid Bundles (2er L+R, Ich OL -> 3 andere, 3er-Reihe, etc.)
    $('splitCamMultiBundles')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-multi-bundle]');
      if (!btn) return;
      splitState.autoDetect = false;
      applyBundleForCount(splitState.camCount, Number(btn.dataset.multiBundle) || 0);
      syncSplitMultiCamUI();
      $('splitCamMultiBundles').querySelectorAll('[data-multi-bundle]').forEach((b) => b.classList.toggle('active', b === btn));
      pushSplitCamConfigToWebview();
    });

    $('splitCamLayoutSelect')?.addEventListener('change', (e) => {
      splitState.layout = e.target.value || 'side-by-side';
      pushSplitCamConfigToWebview();
    });
    $('btnSplitCamSwapSides')?.addEventListener('click', (e) => {
      splitState.swapSides = !splitState.swapSides;
      e.currentTarget.classList.toggle('active', splitState.swapSides);
      pushSplitCamConfigToWebview();
    });
    $('splitCamAudioToggle')?.addEventListener('change', (e) => {
      splitState.includeAudio = e.target.checked;
      pushSplitCamConfigToWebview();
    });
    $('splitCamAntiEchoToggle')?.addEventListener('change', (e) => {
      splitState.antiEcho = e.target.checked;
      e.target.closest('.splitcam-guard-pill')?.classList.toggle('is-checked', splitState.antiEcho);
      pushSplitCamConfigToWebview();
    });
    $('splitCamDoubleVoiceToggle')?.addEventListener('change', (e) => {
      splitState.doubleVoiceGuard = e.target.checked;
      e.target.closest('.splitcam-guard-pill')?.classList.toggle('is-checked', splitState.doubleVoiceGuard);
      pushSplitCamConfigToWebview();
    });
    $('splitCamAudioSourceSelect')?.addEventListener('change', async (e) => {
      const opt = e.target.selectedOptions && e.target.selectedOptions[0];
      splitState.audioDeviceId = e.target.value || '';
      splitState.audioLabel = opt ? (opt.dataset.audioLabel || '') : '';
      if (splitState.active) {
        await startOrRestartSplitCamLive(true);
        toast(
          splitState.audioLabel
            ? `🎧 Discord-Tonquelle gewechselt → ${splitState.audioLabel}`
            : '🎧 Discord-Tonquelle: Automatisch (Echtzeit Anti-Echo)',
          '#10b981'
        );
      }
    });
    $('splitCamMicVol')?.addEventListener('input', (e) => {
      splitState.micVolume = Number(e.target.value);
      if ($('splitCamMicVolVal')) $('splitCamMicVolVal').textContent = `${splitState.micVolume}%`;
      pushSplitCamConfigToWebview();
    });
    $('splitCamCohostVol')?.addEventListener('input', (e) => {
      splitState.cohostVolume = Number(e.target.value);
      if ($('splitCamCohostVolVal')) $('splitCamCohostVolVal').textContent = `${splitState.cohostVolume}%`;
      pushSplitCamConfigToWebview();
    });

    const bindCropSlider = (id, prop, valId) => {
      $(id)?.addEventListener('input', (e) => {
        const pct = Number(e.target.value);
        const box = getActiveCamBox();
        box[prop] = pct / 100;
        splitState.autoDetect = false;
        syncLegacyCropMirrors();
        if ($(valId)) $(valId).textContent = `${pct}%`;
        $('splitCamCropPresets')?.querySelectorAll('[data-crop-preset]').forEach((b) => b.classList.remove('active'));
        syncSplitMultiCamUI();
        pushSplitCamConfigToWebview();
      });
    };
    bindCropSlider('splitCamCropX', 'x', 'splitCamCropXVal');
    bindCropSlider('splitCamCropY', 'y', 'splitCamCropYVal');
    bindCropSlider('splitCamCropW', 'w', 'splitCamCropWVal');
    bindCropSlider('splitCamCropH', 'h', 'splitCamCropHVal');

    $('splitCamCropPresets')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-crop-preset]');
      if (!btn) return;
      const modeMap = DISCORD_TILE_PRESETS[splitState.windowMode] || DISCORD_TILE_PRESETS.normal;
      const p = modeMap[btn.dataset.cropPreset];
      if (!p) return;
      splitState.autoDetect = false;
      splitState.cams[splitState.activeCamIdx] = { ...p };
      syncLegacyCropMirrors();
      syncSplitMultiCamUI();
      $('splitCamCropPresets').querySelectorAll('[data-crop-preset]').forEach((b) => b.classList.toggle('active', b === btn));
      pushSplitCamConfigToWebview();
    });
    syncSplitMultiCamUI();

    // Live Triple Audio Meter (Du / Discord / Echo-Schutz) + Live Status Pill inside Split-Cam Drawer!
    setInterval(async () => {
      if (!splitDrawer || splitDrawer.style.display === 'none' || !webviewEl || !webviewReady) return;
      try {
        const st = await webviewEl.executeJavaScript(
          'typeof window.__spGetSplitCamAudioStatus === "function" ? window.__spGetSplitCamAudioStatus() : null',
          false
        );
        if (!st) return;
        const micBar = $('splitCamMicMeterBar');
        const coBar = $('splitCamCohostMeterBar');
        const echoBar = $('splitCamEchoMeterBar');
        const echoVal = $('splitCamEchoMeterVal');
        const echoChip = $('splitCamEchoMeterChip');
        const pill = $('splitCamStatusPill');
        const txt = $('splitCamAudioStatusTxt');

        if (micBar) micBar.style.width = `${Math.max(4, Math.round((st.micLevel || 0) * 100))}%`;
        if (coBar) coBar.style.width = `${Math.max(4, Math.round((st.cohostLevel || 0) * 100))}%`;

        const supPct = Math.round((st.echoSuppressionLevel || 0) * 100);
        const isDucking = Boolean(st.active && st.duckReason && st.duckReason !== 'none' && supPct > 10);
        if (echoBar) echoBar.style.width = `${Math.max(isDucking ? 18 : 10, supPct)}%`;
        if (echoChip) echoChip.classList.toggle('is-ducking', isDucking);
        if (echoVal) {
          if (!st.active) {
            echoVal.textContent = (splitState.antiEcho || splitState.doubleVoiceGuard) ? 'OK' : 'AUS';
          } else if (isDucking && st.echoDuckingDb < 0) {
            echoVal.textContent = `${st.echoDuckingDb}dB`;
          } else if (st.vaioBypassed) {
            echoVal.textContent = 'VAIO✓';
          } else {
            echoVal.textContent = st.antiEcho ? 'AKTIV' : 'AUS';
          }
        }

        if (txt && pill) {
          if (!st.active) {
            pill.className = 'splitcam-status-pill is-idle';
            txt.textContent = 'Bereit';
          } else if (!(st.videoWidth > 0)) {
            pill.className = 'splitcam-status-pill is-warn';
            txt.textContent = '⚠️ Discord-Fenster minimiert? Sichtbar lassen!';
          } else if (st.hasCohostAudio && st.mixerReady) {
            pill.className = 'splitcam-status-pill is-live';
            const camTag = `${st.camCount || splitState.camCount} ${(st.camCount || splitState.camCount) === 1 ? 'Cam' : 'Cams'}`;
            const duckTag = isDucking
              ? (st.duckReason === 'remote' ? ' · 🔇 Anti-Echo aktiv' : ' · 🎙️ Doppelton-Schutz')
              : (st.antiEcho ? ' · Anti-Echo ✓' : '');
            txt.textContent = `LIVE · ${camTag}${duckTag}`;
          } else if (st.hasCohostAudio) {
            pill.className = 'splitcam-status-pill is-warn';
            txt.textContent = '⏳ Bereit — drücke „Start“ in Ome.tv!';
          } else {
            pill.className = 'splitcam-status-pill is-warn';
            txt.textContent = 'Nur Bild (Discord-Ton aus)';
          }
        }
      } catch (_) {}
    }, 200);

    // Lazy-load active web app + camera list when opening tab-apps,
    // AND ALWAYS disconnect Ome.tv cleanly when leaving tab-apps (prevents hidden AFK/black-screen auto-bans!).
    // Note: YouTube Music (#appsMusicWebview) stays alive seamlessly in background!
    const pane = $('tab-apps');
    if (pane && typeof MutationObserver !== 'undefined') {
      let wasAppsActive = pane.classList.contains('active');
      new MutationObserver(() => {
        const isAppsActive = pane.classList.contains('active');
        if (isAppsActive && !wasAppsActive) {
          populateQuickFunBar();
          populateAppsCameraSelect();
          if (typeof window.refreshCameraFixStatus === 'function') window.refreshCameraFixStatus();
          openAppById(activeAppId, true);
        } else if (!isAppsActive && wasAppsActive) {
          stopOmeTvInBackground('Tab verlassen');
        }
        wasAppsActive = isAppsActive;
      }).observe(pane, { attributes: true, attributeFilter: ['class'] });
    }

    // Also disconnect Ome.tv immediately if window is minimized or hidden to tray!
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopOmeTvInBackground('Fenster minimiert / Tray');
      }
    });
    window.addEventListener('beforeunload', () => stopOmeTvInBackground(''));

    setInterval(async () => {
      if ($('tab-apps')?.classList.contains('active')) {
        populateQuickFunBar();
        // Auto-heal: if Ome.tv accidentally opened a raw/NVIDIA camera while 3D-Cam is live, hot-swap straight to OBS Virtual Camera!
        if (activeAppId === 'ometv' && !userPickedManualCam && webviewEl && webviewReady && window.isStreamPulseVirtualCamActive?.()) {
          try {
            const st = await webviewEl.executeJavaScript(
              'typeof window.__spGetWebviewCameraStatus === "function" ? window.__spGetWebviewCameraStatus() : null',
              false
            );
            if (st && st.active && !st.isStudio3dCam) {
              await routeOmeTvToStudio3DCam(true);
            }
          } catch (_) {}
        }
      }
    }, 2500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAppsHub);
  } else {
    setTimeout(initAppsHub, 120);
  }
})();
