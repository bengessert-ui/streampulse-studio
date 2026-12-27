// ==========================================================================
// STREAMPULSE STUDIO - INTERACTIVE FACE-FILTER STUDIO & DISCORD CAM-GUARD (v5.3.0)
// Powers 29 Interactive AR Lenses, Live Sensor HUD, Voice-Reactivity,
// Soundboard Reactions, Ome.tv Camera-Fix & Automatic Discord Error-2011 Cam Release!
// ==========================================================================
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof window.escapeHtml === 'function' ? window.escapeHtml(s) : String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const core = window.StreamPulseFaceAR;
  const FACE_FILTER_CATALOG = (core && Array.isArray(core.FACE_FILTER_CATALOG)) ? core.FACE_FILTER_CATALOG : [];
  window.FACE_FILTER_CATALOG = FACE_FILTER_CATALOG;

  const arSession = core ? core.createSession() : null;

  const state = {
    enabled: false,
    filterId: 'rainbow_puke',
    cameraId: '',
    mirror: true,
    intensity: 100,
    offsetY: 0,
    scale: 100,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    warmth: 0,
    zoom: 100,
    lookPreset: 'standard',
    reactivity: 100,
    interactive: true,
    voiceReactive: true,
    autoReleaseCam: true, // CRITICAL: Prevents Discord Error 2011 when switching away!
    showDebugMesh: false,
    activeCategory: 'all',
    searchQuery: '',
    previewRunning: false,
    virtualCamActive: false,
    pausedReason: '',
    layerStack: false,
    activeLayers: { warp: '', mesh3d: '', ar: '', fx: '' },
    bgBlurEnabled: false,
    bgBlur: 0,
    chatControlEnabled: false,
    chatRole: 'everyone',
    chatCooldown: 12,
    chatAutoRevertSec: 20,
    customAsset: { url: '', anchor: 'headTop', name: '', scale: 100 }
  };

  let rawStream = null;
  let micStream = null;
  let hiddenVideo = null;
  let animFrame = null;
  let hudCounter = 0;
  let faceCamPushWs = null;
  let faceCamPushTimer = null;
  let faceCamPushBusy = false;
  let lastRenderWallMs = 0;
  let pickingCustomFile = false;
  let chatRevertTimer = null;
  let preChatFilterSnapshot = null;
  const meshThumbCache = new Map();

  function getMesh3dThumbDataUrl(maskId) {
    if (!maskId || !maskId.startsWith('mesh_') || maskId === 'mesh_custom') return '';
    if (meshThumbCache.has(maskId)) return meshThumbCache.get(maskId);
    const glApi = window.StreamPulseFaceMeshGL;
    if (!glApi || typeof glApi.generateProceduralMaskCanvas !== 'function') return '';
    try {
      const src = glApi.generateProceduralMaskCanvas(maskId);
      if (!src) return '';
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 48;
      const g = c.getContext('2d');
      g.fillStyle = '#0f1320';
      g.fillRect(0, 0, 48, 48);
      g.drawImage(src, 0, 0, 48, 48);
      const url = c.toDataURL('image/png');
      meshThumbCache.set(maskId, url);
      return url;
    } catch (_) {
      return '';
    }
  }

  function classifyFilterSlot(fid) {
    if (!fid || fid === 'none') return 'none';
    if (fid.startsWith('warp_')) return 'warp';
    if (fid.startsWith('mesh_')) return 'mesh3d';
    if (['fx_cyberpunk_neon', 'fx_golden_hour', 'fx_crt_arcade', 'studio_beauty', 'vhs_retro', 'cinematic_noir', 'comic_pop', 'matrix_cam', 'thermal_cam', 'bass_rage', 'ice_frost', 'rgb_frame'].includes(fid)) return 'fx';
    return 'ar';
  }

  function renderActiveLayersBar() {
    const bar = $('faceActiveLayersBar');
    if (!bar) return;
    if (!state.layerStack) {
      bar.style.display = 'none';
      return;
    }
    const labels = { warp: '🤪 Warp', mesh3d: '🧊 3D-Maske', ar: '🎭 AR-Prop', fx: '✨ FX' };
    const entries = Object.entries(state.activeLayers).filter(([, v]) => Boolean(v));
    bar.style.display = 'flex';
    if (!entries.length) {
      bar.innerHTML = '<span class="hint" style="font-size:11px;">Layer-Stack aktiv: Klicke z.B. 1 Warp + 1 3D-Maske + 1 AR-Prop + 1 Video-FX gleichzeitig!</span>';
      return;
    }
    bar.innerHTML = entries.map(([slot, fid]) => {
      const obj = FACE_FILTER_CATALOG.find((f) => f.id === fid) || { name: fid === 'sticker_custom' || fid === 'mesh_custom' ? (state.customAsset?.name || 'Custom') : fid, icon: '✨' };
      return `<button type="button" class="face-layer-pill" data-clear-slot="${slot}" title="Klicken zum Entfernen">${labels[slot] || slot}: ${obj.icon} ${esc(obj.name)} ✕</button>`;
    }).join('') + '<button type="button" class="face-layer-pill is-clear" data-clear-slot="all">Alle leeren</button>';
  }

  function toast(msg, color = '#6366f1') {
    if (typeof window.showToast === 'function') window.showToast(msg, color);
  }

  function savePatch(patch) {
    if (window.__spSettings) Object.assign(window.__spSettings, patch);
    if (typeof window.saveSettingsPatch === 'function') window.saveSettingsPatch(patch, true);
  }

  function getFaceStatePayload() {
    return {
      enabled: Boolean(state.enabled),
      filterId: state.filterId || 'none',
      cameraId: state.virtualCamActive ? '' : (state.cameraId || ''),
      mirror: Boolean(state.mirror),
      intensity: Number(state.intensity ?? 100),
      offsetY: Number(state.offsetY || 0),
      scale: Number(state.scale || 100),
      brightness: Number(state.brightness || 100),
      contrast: Number(state.contrast || 100),
      saturation: Number(state.saturation || 100),
      warmth: Number(state.warmth || 0),
      zoom: Number(state.zoom || 100),
      reactivity: Number(state.reactivity ?? 100),
      interactive: Boolean(state.interactive),
      studioDirectFeed: Boolean(state.virtualCamActive),
      cameraLabel: state.virtualCamActive ? 'OBS Virtual Camera' : '',
      layerStack: Boolean(state.layerStack),
      activeLayers: { ...state.activeLayers },
      bgBlurEnabled: Boolean(state.bgBlurEnabled),
      bgBlur: Number(state.bgBlur || 0),
      customAsset: state.customAsset ? { ...state.customAsset } : null
    };
  }
  window.getFaceFilterState = getFaceStatePayload;

  function broadcastToAppsWebview() {
    if (typeof window.syncFaceFilterToAppsWebview === 'function') {
      window.syncFaceFilterToAppsWebview(getFaceStatePayload());
    }
  }

  function triggerFaceReaction(type, nx = null, ny = null, silent = false) {
    const byStr = typeof nx === 'string' ? nx : '';
    const numX = typeof nx === 'string' ? null : nx;
    const numY = typeof nx === 'string' ? null : ny;
    if (arSession) arSession.triggerReaction(type, numX, numY, byStr);
    if (typeof window.triggerFaceReactionToAppsWebview === 'function') {
      window.triggerFaceReactionToAppsWebview(type, numX, numY);
    }
    // Also broadcast over server API to /face-cam.html OBS Browser-Source if open
    fetch('/api/face-filter/reaction', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, x: numX, y: numY })
    }).catch(() => {});

    if (!silent) {
      const labels = {
        rainbow: '🌈 Regenbogen-Welle!',
        fire: '🔥 Feuer-Atem!',
        laser: '⚡ Laser-Augen!',
        hearts: '💖 Herz-Explosion!',
        money: '💸 Geldregen!',
        shockwave: '💥 Schockwelle!',
        glasses_drop: '🕶️ Deal With It!',
        confetti: '🎉 Konfetti-Burst!'
      };
      if (labels[type]) toast(labels[type], '#a855f7');
    }
  }
  window.triggerFaceReaction = triggerFaceReaction;

  function updateSensorHud() {
    if (!arSession) return;
    const s = arSession.sensors;
    const setBar = (id, pct) => {
      const el = $(id);
      if (el) el.style.width = `${Math.max(4, Math.min(100, Math.round(pct * 100)))}%`;
    };
    setBar('faceHudMouthBar', s.mouthOpen);
    setBar('faceHudSmileBar', s.smile);
    setBar('faceHudBlinkBar', s.blink);
    setBar('faceHudBrowBar', s.browUp);
    setBar('faceHudVoiceBar', s.voice);

    const aiBadge = $('faceAiTrackBadge');
    if (aiBadge && window.StreamPulseMediaPipeTracker) {
      const st = window.StreamPulseMediaPipeTracker.getStatus();
      if (arSession.trackingMode === 'mediapipe-478' && arSession.face.detected) {
        const boostTag = st.lowLightBoost ? ' · 🌙 Nacht-Boost' : '';
        const msTag = st.detectMs ? ` · ${st.detectMs}ms` : '';
        aiBadge.textContent = `🧠 478-Punkt TRACKING AKTIV (${st.delegate || 'KI'}${msTag}${boostTag}) ✓`;
        aiBadge.classList.add('is-locked');
      } else if (st.state === 'ready') {
        aiBadge.textContent = state.previewRunning ? '🧠 478-Punkt KI sucht Gesicht (schau in die Kamera)' : st.text;
        aiBadge.classList.remove('is-locked');
      } else if (st.state === 'loading' || st.state === 'error') {
        aiBadge.textContent = st.text;
        aiBadge.classList.remove('is-locked');
      }
    }
  }

  function shouldRunPreviewLoop() {
    if (state.virtualCamActive) return true;
    const pFace = $('tab-facefilter');
    const pCam = $('tab-camera-studio');
    return Boolean((pFace && pFace.classList.contains('active')) || (pCam && pCam.classList.contains('active')));
  }

  function stopPreviewLoop() {
    if (animFrame) {
      cancelAnimationFrame(animFrame);
      animFrame = null;
    }
  }

  function startPreviewLoop() {
    const canvas = $('faceFilterCanvas');
    if (!canvas || !arSession) return;
    if (!shouldRunPreviewLoop()) {
      stopPreviewLoop();
      return;
    }
    const ctx = canvas.getContext('2d');
    if (animFrame) cancelAnimationFrame(animFrame);

    const loop = () => {
      if (!shouldRunPreviewLoop()) {
        animFrame = null;
        return;
      }
      // Share Voice Changer's live mic RMS instead of competing for a 2nd microphone!
      if (state.voiceReactive && window.voiceChanger && window.voiceChanger.isActive && typeof window.voiceChanger.getLevels === 'function') {
        const lv = window.voiceChanger.getLevels();
        if (lv && typeof lv.input === 'number') {
          arSession.sensors.voice = Math.max(arSession.sensors.voice * 0.82, Math.min(1, lv.input));
        }
      }
      arSession.render(ctx, hiddenVideo, canvas.width, canvas.height, state);
      // Mirror live 1280x720 preview into dedicated Kamera-Studio canvas when open (0 extra webcam overhead!)
      const camStudioPane = $('tab-camera-studio');
      if (camStudioPane && camStudioPane.classList.contains('active')) {
        const csCanvas = $('camStudioPreviewCanvas');
        if (csCanvas) {
          const csCtx = csCanvas.getContext('2d');
          if (csCtx) csCtx.drawImage(canvas, 0, 0, csCanvas.width, csCanvas.height);
        }
      }
      lastRenderWallMs = Date.now();
      hudCounter++;
      if (hudCounter % 4 === 0) updateSensorHud();
      animFrame = requestAnimationFrame(loop);
    };
    animFrame = requestAnimationFrame(loop);
  }

  function stopPreviewCamera(reason = '') {
    const wasRunning = state.previewRunning;
    if (rawStream) {
      rawStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      rawStream = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      micStream = null;
    }
    if (arSession) arSession.detachAudio();
    if (hiddenVideo) {
      hiddenVideo.pause();
      hiddenVideo.srcObject = null;
    }
    state.previewRunning = false;
    state.pausedReason = reason || '';

    const statusChip = $('faceCamLiveBadge');
    if (statusChip) {
      statusChip.classList.remove('is-live');
      if (reason === 'discord-guard') {
        statusChip.textContent = '🔓 Kamera freigegeben (für Discord / andere Apps frei)';
      } else if (reason === 'apps-handoff') {
        statusChip.textContent = '🌐 Kamera aktiv im Apps-Tab (Ome.tv)';
      } else if (reason === 'manual-release') {
        statusChip.textContent = '🔓 Kamera freigegeben — Discord & OBS können sie nutzen';
      } else {
        statusChip.textContent = '📷 Demo-Vorschau (Kamera pausiert)';
      }
    }
    updateFaceMasterButtons();
    return wasRunning;
  }
  window.isStreamPulseVirtualCamActive = () => Boolean(state.virtualCamActive);
  window.pauseFacePreviewForApps = () => {
    // NEVER kill Studio's 478-point preview camera while Zero-OBS Virtual-Cam is actively feeding Ome.tv & Discord!
    if (state.virtualCamActive) return false;
    return stopPreviewCamera('apps-handoff');
  };
  window.releaseFaceCameraForExternalApps = (notify = true) => {
    const stopped = stopPreviewCamera('manual-release');
    if (typeof window.releaseAppsWebviewCamera === 'function') {
      window.releaseAppsWebviewCamera();
    }
    if (notify) {
      toast(
        stopped
          ? '🔓 Webcam sofort freigegeben! Du kannst sie jetzt direkt in Discord / OBS aktivieren.'
          : '🔓 Webcam ist bereits frei (kein StreamPulse-Zugriff aktiv).',
        '#10b981'
      );
    }
  };

  async function loadCameras(autoPick = false) {
    const sel = $('faceCameraSelect');
    const vcamChip = $('faceVirtualCamStatus');
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const cams = devs.filter((d) => d.kind === 'videoinput');
      const virtualCams = cams.filter((d) => /obs virtual|snap camera|splitcam|unity|manycam|xsplit|nvidia broadcast/i.test(d.label || ''));
      const physicalCams = cams.filter((d) => !/obs virtual|snap camera|splitcam|unity|manycam|xsplit/i.test(d.label || ''));

      if (vcamChip) {
        if (virtualCams.length > 0) {
          vcamChip.textContent = `Virtuelle Cam erkannt: ${virtualCams[0].label}`;
          vcamChip.classList.add('is-ready');
        } else {
          vcamChip.textContent = 'Ome.tv im Apps-Tab nutzt Filter direkt · Für Discord: OBS Virtual Cam';
          vcamChip.classList.remove('is-ready');
        }
      }

      if (sel) {
        sel.innerHTML = '';
        const autoOpt = document.createElement('option');
        autoOpt.value = '';
        autoOpt.textContent = physicalCams.length
          ? `⚡ Automatisch (${physicalCams[0].label || 'Standard-Webcam'})`
          : '⚡ Standard-Webcam (Automatisch)';
        sel.appendChild(autoOpt);

        cams.forEach((c, idx) => {
          const opt = document.createElement('option');
          opt.value = c.deviceId;
          const isVirt = /obs virtual|snap camera|splitcam/i.test(c.label || '');
          opt.textContent = isVirt ? `⚠️ ${c.label || 'Virtuelle Kamera'} (Virtuell)` : `📷 ${c.label || `Kamera ${idx + 1}`}`;
          if (state.cameraId && state.cameraId === c.deviceId) opt.selected = true;
          sel.appendChild(opt);
        });

        if (autoPick && !state.cameraId && physicalCams.length > 0) {
          state.cameraId = physicalCams[0].deviceId;
          sel.value = state.cameraId;
          savePatch({ faceFilterCameraId: state.cameraId });
        }
        // Mirror camera options into dedicated Kamera-Studio dropdown too!
        const csSel = $('camStudioCameraSelect');
        if (csSel) {
          csSel.innerHTML = sel.innerHTML;
          csSel.value = state.cameraId || '';
        }
      }
      return { cams, physicalCams, virtualCams };
    } catch (_) {
      return { cams: [], physicalCams: [], virtualCams: [] };
    }
  }

  async function attachVoiceReactiveMicIfEnabled() {
    if (!state.voiceReactive || !arSession) return;
    // CRITICAL: Avoid triple mic contention — if Voice Changer is already active, we read RMS directly from it!
    if (window.voiceChanger && window.voiceChanger.isActive) {
      if (micStream) {
        micStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
        micStream = null;
      }
      return;
    }
    try {
      if (micStream) {
        micStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
        micStream = null;
      }
      const savedMic = window.__spSettings?.voiceChangerInputDeviceId;
      const audioConstraints = (savedMic && savedMic !== 'default')
        ? { deviceId: { ideal: savedMic }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      arSession.attachAudioStream(micStream);
    } catch (_) {}
  }

  async function diagnoseAllCameras() {
    const banner = $('faceCameraFixStatusBanner');
    stopPreviewCamera('manual-release');
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      if (!devs.length) {
        if (banner) banner.textContent = '⚠️ Keine Kamera auf diesem PC gefunden.';
        return [];
      }
      const report = [];
      for (const d of devs) {
        const name = d.label || 'Kamera';
        if (/meta quest/i.test(name)) continue;
        try {
          const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } }, audio: false });
          s.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
          report.push({ deviceId: d.deviceId, label: name, ok: true });
        } catch (err) {
          report.push({ deviceId: d.deviceId, label: name, ok: false, err: err.name || err.message });
        }
      }
      const lockedPhys = report.filter((r) => !r.ok && !/obs virtual|nvidia broadcast/i.test(r.label));
      const freeCams = report.filter((r) => r.ok);
      const summaryParts = report.map((r) => `${r.ok ? '🟢' : '🔒'} ${r.label}${r.ok ? '' : ' (belegt)'}`);
      let hint = '';
      if (lockedPhys.length > 0) {
        hint = ' · TIPP: Deine physische Webcam ist von einem anderen Programm (z. B. OBS Studio „Facecam“-Quelle) belegt! In OBS die normale Webcam-Quelle deaktivieren → dann funktioniert sie in Discord & StreamPulse wieder sofort!';
      }
      if (banner) {
        banner.textContent = `🩺 Kamera-Check: ${summaryParts.join(' · ')}${hint}`;
        banner.classList.toggle('is-ok', lockedPhys.length === 0 && freeCams.length > 0);
      }
      toast(
        lockedPhys.length > 0
          ? `🔒 ${lockedPhys[0].label} ist belegt (z. B. durch OBS Facecam-Quelle)! Frei: ${freeCams.map((f) => f.label).join(', ') || 'keine'}`
          : `✅ Alle getesteten Kameras frei: ${freeCams.map((f) => f.label).join(', ')}`,
        lockedPhys.length > 0 ? '#f59e0b' : '#10b981'
      );
      return report;
    } catch (err) {
      toast(`Kamera-Diagnose Fehler: ${err.message}`, '#ef4444');
      return [];
    }
  }
  window.diagnoseFaceCameras = diagnoseAllCameras;

  async function startPreviewCamera() {
    stopPreviewCamera('');
    const statusChip = $('faceCamLiveBadge');
    const tryConstraintsList = [];
    if (state.cameraId) {
      tryConstraintsList.push({ labelHint: 'Gewählte Kamera', vc: { deviceId: { exact: state.cameraId }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    }
    tryConstraintsList.push({ labelHint: 'Standard-Webcam', vc: { width: { ideal: 1280 }, height: { ideal: 720 } } });
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      // CRITICAL: Never auto-fallback onto OBS Virtual Camera (causes infinite black self-capture loop!) or Meta Quest / NVIDIA Broadcast standby!
      devs.filter((d) => !/obs virtual|snap camera|splitcam|manycam|xsplit|unity|meta quest|nvidia broadcast/i.test(d.label || '')).forEach((d) => {
        if (!state.cameraId || d.deviceId !== state.cameraId) {
          tryConstraintsList.push({ labelHint: d.label || 'Kamera', vc: { deviceId: { exact: d.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        }
      });
    } catch (_) {}

    let lastErr = null;
    let lockedPrimaryName = '';
    for (let i = 0; i < tryConstraintsList.length; i++) {
      const item = tryConstraintsList[i];
      try {
        rawStream = await navigator.mediaDevices.getUserMedia({ video: item.vc, audio: false });
        if (rawStream && rawStream.getVideoTracks().length > 0) {
          const activeLabel = rawStream.getVideoTracks()[0].label || item.labelHint;
          if (!hiddenVideo) {
            hiddenVideo = document.createElement('video');
            hiddenVideo.muted = true;
            hiddenVideo.playsInline = true;
            hiddenVideo.autoplay = true;
            hiddenVideo.setAttribute('aria-hidden', 'true');
            // CRITICAL: Keep inside viewport (left:0;top:0;width:2px;height:2px) so Chromium NEVER throttles GPU video decode!
            hiddenVideo.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;';
            if (document.body) document.body.appendChild(hiddenVideo);
          }
          hiddenVideo.srcObject = rawStream;
          await hiddenVideo.play().catch(() => {});
          state.previewRunning = true;
          state.pausedReason = '';

          // Boot local MediaPipe 478-point 3D FaceLandmarker + 52 Blendshapes immediately!
          if (window.StreamPulseMediaPipeTracker && typeof window.StreamPulseMediaPipeTracker.ensureReady === 'function') {
            window.StreamPulseMediaPipeTracker.ensureReady().catch(() => {});
          }

          await attachVoiceReactiveMicIfEnabled();

          if (statusChip) {
            statusChip.textContent = lockedPrimaryName
              ? `🟢 LIVE über Fallback: ${activeLabel} (${lockedPrimaryName} belegt)`
              : `🟢 Kamera LIVE: ${activeLabel}`;
            statusChip.classList.add('is-live');
          }
          if (lockedPrimaryName) {
            toast(`ℹ️ ${lockedPrimaryName} war von OBS/anderer App belegt — Vorschau läuft stattdessen über ${activeLabel}!`, '#f59e0b');
          }
          await loadCameras(false);
          startPreviewLoop();
          updateFaceMasterButtons();
          return true;
        }
      } catch (err) {
        lastErr = err;
        if (i === 0 && !lockedPrimaryName) lockedPrimaryName = item.labelHint;
      }
    }

    if (statusChip) {
      statusChip.textContent = '⚠️ Alle Webcams belegt (z. B. OBS Facecam-Quelle) — Klicke „🩺 Kamera-Check“!';
      statusChip.classList.remove('is-live');
    }
    startPreviewLoop();
    toast(`Kamera belegt (${lastErr?.message || 'NotReadableError'}) — Klicke „🩺 Kamera-Check“ für die genaue Ursache!`, '#f59e0b');
    updateFaceMasterButtons();
    return false;
  }

  function updateFaceMasterButtons() {
    const masterBtn = $('btnToggleFaceFilterMaster');
    const isCustom = state.filterId === 'sticker_custom' || state.filterId === 'mesh_custom';
    const activeObj = isCustom
      ? { name: state.customAsset?.name || 'Online-Maske', icon: state.filterId === 'mesh_custom' ? '🧊' : '🌐' }
      : (FACE_FILTER_CATALOG.find((f) => f.id === state.filterId) || FACE_FILTER_CATALOG[0] || { name: 'Aus', icon: '🎥' });
    if (masterBtn) {
      const txt = state.enabled ? `🟢 Face-Filter: AN (${activeObj.name})` : '🔴 Face-Filter: AUS';
      masterBtn.textContent = txt;
      masterBtn.dataset.origText = txt;
      masterBtn.classList.toggle('active', state.enabled);
    }
    const camBtn = $('btnToggleFacePreviewCam');
    if (camBtn) {
      camBtn.textContent = state.previewRunning ? '⏹️ Vorschau stoppen (Cam freigeben)' : '📷 Kamera starten';
    }
    const appsToggle = $('appsQuickFaceToggle');
    if (appsToggle) {
      appsToggle.textContent = state.enabled ? 'AN' : 'AUS';
      appsToggle.classList.toggle('active', state.enabled);
    }
    const appsSel = $('appsQuickFaceSelect');
    if (appsSel && appsSel.value !== state.filterId) {
      appsSel.value = state.filterId;
    }
    if (typeof window.refreshAppsQuickFunBar === 'function') {
      window.refreshAppsQuickFunBar();
    }
    broadcastToAppsWebview();
  }

  function selectFaceFilter(filterId, autoEnable = true, replaceAll = false) {
    const found = FACE_FILTER_CATALOG.find((f) => f.id === filterId)
      || (filterId === 'sticker_custom' || filterId === 'mesh_custom' ? { id: filterId, name: state.customAsset?.name || 'Custom Maske', icon: '🌐' } : null)
      || FACE_FILTER_CATALOG[0];
    if (!found) return;
    if (replaceAll || !state.layerStack) {
      // Clean single-filter switch: ALWAYS clear every previous layer so old filters NEVER stay stuck on!
      state.activeLayers = { warp: '', mesh3d: '', ar: '', fx: '' };
      if (found.id !== 'none') {
        const slot = classifyFilterSlot(found.id);
        state.activeLayers[slot] = found.id;
      }
      state.filterId = found.id;
      if (autoEnable) state.enabled = found.id !== 'none';
      if (replaceAll && state.layerStack) {
        state.layerStack = false;
        if ($('faceLayerStackToggle')) $('faceLayerStackToggle').checked = false;
        savePatch({ faceFilterLayerStack: false });
      }
      renderActiveLayersBar();
    } else {
      if (found.id === 'none') {
        state.activeLayers = { warp: '', mesh3d: '', ar: '', fx: '' };
        state.filterId = 'none';
        state.enabled = false;
      } else {
        const slot = classifyFilterSlot(found.id);
        state.activeLayers[slot] = state.activeLayers[slot] === found.id ? '' : found.id;
        const anyActive = Object.values(state.activeLayers).find(Boolean) || 'none';
        state.filterId = state.activeLayers[slot] || anyActive;
        if (autoEnable) state.enabled = anyActive !== 'none';
      }
      renderActiveLayersBar();
    }
    if (found.id === 'deal_with_it' && arSession) arSession.triggerReaction('glasses_drop');
    savePatch({ faceFilterId: state.filterId, faceFilterEnabled: state.enabled });
    updateFaceMasterButtons();
    renderFaceFiltersGrid();
    toast(`🎭 Face-Filter: ${found.icon} ${found.name}`, '#a855f7');
  }
  window.selectFaceFilter = selectFaceFilter;

  // Chat-Triggered Face-AR (!filter <name> in own Twitch channel) with Auto-Revert!
  window.handleChatTriggeredFaceFilter = function handleChatTriggeredFaceFilter(payload = {}) {
    const query = String(payload.filterId || payload.query || '').trim().toLowerCase();
    const by = String(payload.by || 'Chat');
    if (!query) return;

    let match = FACE_FILTER_CATALOG.find((f) => f.id.toLowerCase() === query)
      || FACE_FILTER_CATALOG.find((f) => f.name.toLowerCase().includes(query))
      || FACE_FILTER_CATALOG.find((f) => f.id.toLowerCase().includes(query));
    if (query === 'random' || query === 'zufall') {
      const pool = FACE_FILTER_CATALOG.filter((f) => f.id !== 'none');
      match = pool[Math.floor(Math.random() * pool.length)];
    }
    if (!match) return;

    if (!preChatFilterSnapshot) {
      preChatFilterSnapshot = { filterId: state.filterId, enabled: state.enabled };
    }
    selectFaceFilter(match.id, true);
    if (arSession && typeof arSession.setChatBanner === 'function') {
      arSession.setChatBanner(`⚡ @${by} → ${match.icon} ${match.name}`, 5000);
    }
    toast(`💬 @${by} hat deinen Face-Filter auf ${match.icon} ${match.name} gestellt!`, '#a855f7');

    const revertSec = Number(state.chatAutoRevertSec ?? 20);
    clearTimeout(chatRevertTimer);
    if (revertSec > 0 && preChatFilterSnapshot) {
      chatRevertTimer = setTimeout(() => {
        const snap = preChatFilterSnapshot;
        preChatFilterSnapshot = null;
        if (snap) {
          state.filterId = snap.filterId;
          state.enabled = snap.enabled;
          updateFaceMasterButtons();
          renderFaceFiltersGrid();
        }
      }, revertSec * 1000);
    }
  };

  function triggerRandomFaceFilter() {
    const pool = FACE_FILTER_CATALOG.filter((f) => f.id !== 'none' && f.id !== state.filterId);
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    selectFaceFilter(pick.id, true, true);
  }
  window.triggerRandomFaceFilter = triggerRandomFaceFilter;

  function renderFaceFiltersGrid() {
    const grid = $('faceFiltersGrid');
    const onlinePanel = $('faceOnlineDbPanel');
    if (onlinePanel) onlinePanel.style.display = state.activeCategory === 'online' ? 'block' : 'none';
    if (!grid) return;
    grid.style.display = state.activeCategory === 'online' ? 'none' : '';
    if (state.activeCategory === 'online') return;
    grid.innerHTML = '';

    const favSet = new Set(Array.isArray(window.__spSettings?.faceFilterFavorites) ? window.__spSettings.faceFilterFavorites : []);
    let list = FACE_FILTER_CATALOG.filter((f) => {
      if (state.activeCategory === 'favorites' && !favSet.has(f.id)) return false;
      else if (state.activeCategory === 'video_funny' && f.category !== 'video' && f.category !== 'funny') return false;
      else if (state.activeCategory !== 'all' && state.activeCategory !== 'favorites' && state.activeCategory !== 'video_funny' && f.category !== state.activeCategory) return false;
      if (state.searchQuery) {
        const q = state.searchQuery;
        const trigStr = (f.triggers || []).join(' ').toLowerCase();
        if (!f.name.toLowerCase().includes(q) && !f.desc.toLowerCase().includes(q) && !f.category.includes(q) && !trigStr.includes(q)) return false;
      }
      return true;
    });

    if (state.activeCategory === 'all' && favSet.size > 0) {
      list = list.slice().sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0));
    }

    if (!list.length) {
      grid.innerHTML = '<div class="hint" style="grid-column:1/-1;padding:28px;text-align:center;">Keine Gesichtsfilter für diesen Filter gefunden.</div>';
      return;
    }

    list.forEach((f) => {
      const isAct = state.enabled && (state.layerStack
        ? Object.values(state.activeLayers).includes(f.id)
        : state.filterId === f.id);
      const isFav = favSet.has(f.id);
      const triggersHtml = Array.isArray(f.triggers) && f.triggers.length
        ? `<div class="face-trigger-tags">${f.triggers.map((t) => `<span class="face-trigger-pill">${esc(t)}</span>`).join('')}</div>`
        : '';
      const catBadge = f.category === 'mesh3d' ? '🧊 3D UV-MASKE'
        : f.category === 'warp' ? '🤪 GPU VERZERRUNG'
        : f.category === 'interactive' ? '⚡ INTERAKTIV'
        : esc(f.category.toUpperCase());
      const thumbUrl = f.category === 'mesh3d' ? getMesh3dThumbDataUrl(f.id) : '';
      const iconHtml = thumbUrl
        ? `<img class="face-card-thumb" src="${thumbUrl}" alt="${esc(f.name)}" width="42" height="42">`
        : `<span class="face-card-icon">${f.icon}</span>`;
      const card = document.createElement('div');
      card.className = `face-filter-card ${isAct ? 'active' : ''}${f.category === 'interactive' ? ' is-interactive-lens' : ''}${f.category === 'mesh3d' ? ' is-mesh3d-lens' : ''}`;
      card.dataset.filterId = f.id;
      card.innerHTML = `
        <div class="face-card-top">
          ${iconHtml}
          <div class="face-card-meta">
            <strong>${esc(f.name)}</strong>
            <span>${catBadge}</span>
          </div>
          <button type="button" class="face-fav-btn ${isFav ? 'is-fav' : ''}" title="${isFav ? 'Aus Favoriten entfernen' : 'Als Favorit merken'}">${isFav ? '★' : '☆'}</button>
        </div>
        ${triggersHtml}
        <p class="face-card-desc">${esc(f.desc)}</p>
      `;
      card.querySelector('.face-fav-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (favSet.has(f.id)) favSet.delete(f.id);
        else favSet.add(f.id);
        savePatch({ faceFilterFavorites: Array.from(favSet) });
        renderFaceFiltersGrid();
      });
      card.addEventListener('click', () => {
        selectFaceFilter(f.id, f.id !== 'none');
      });
      grid.appendChild(card);
    });
  }

  // --- 1-CLICK STREAMPULSE VIRTUAL-CAM FOR DISCORD, OME.TV & ALL PC APPS ---
  function updateVirtualCamButtonsUI(active) {
    state.virtualCamActive = Boolean(active);
    const label = state.virtualCamActive
      ? '🟢 StreamPulse Cam: LIVE (in Discord „OBS Virtual Camera“ wählen!)'
      : '🎥 StreamPulse Cam (Discord & Ome.tv): AUS';
    const shortLabel = state.virtualCamActive
      ? '🟢 StreamPulse Cam: LIVE'
      : '🎥 StreamPulse Cam: AUS';

    const faceBtn = $('btnFaceVirtualCamStart');
    if (faceBtn) {
      faceBtn.textContent = label;
      faceBtn.dataset.origText = label;
      faceBtn.classList.toggle('active', state.virtualCamActive);
      faceBtn.classList.toggle('is-vcam-live', state.virtualCamActive);
    }
    const appsBtn = $('btnAppsVirtualCamStart');
    if (appsBtn) {
      appsBtn.textContent = shortLabel;
      appsBtn.dataset.origText = shortLabel;
      appsBtn.classList.toggle('active', state.virtualCamActive);
      appsBtn.classList.toggle('is-vcam-live', state.virtualCamActive);
    }
    const camBtn = $('btnCamStudioStartVcam');
    if (camBtn) {
      camBtn.textContent = shortLabel;
      camBtn.dataset.origText = shortLabel;
      camBtn.classList.toggle('active', state.virtualCamActive);
      camBtn.classList.toggle('is-vcam-live', state.virtualCamActive);
    }
  }

  async function refreshVirtualCamStatus() {
    try {
      const res = await fetch('/api/virtual-cam/status');
      if (!res.ok) return null;
      const data = await res.json();
      updateVirtualCamButtonsUI(Boolean(data.active));
      return data;
    } catch (_) {
      return null;
    }
  }
  window.refreshStreamPulseVirtualCamStatus = refreshVirtualCamStatus;

  function stopVirtualCamFrameBroadcaster() {
    if (faceCamPushTimer) {
      clearInterval(faceCamPushTimer);
      faceCamPushTimer = null;
    }
    if (faceCamPushWs) {
      try { faceCamPushWs.close(); } catch (_) {}
      faceCamPushWs = null;
    }
    faceCamPushBusy = false;
  }

  function startVirtualCamFrameBroadcaster() {
    stopVirtualCamFrameBroadcaster();
    const canvas = $('faceFilterCanvas');
    if (!canvas) return;

    const openWs = () => {
      if (!state.virtualCamActive) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/?role=facecam_send`);
      ws.onclose = () => {
        if (state.virtualCamActive && faceCamPushWs === ws) {
          setTimeout(openWs, 1000);
        }
      };
      ws.onerror = () => { try { ws.close(); } catch (_) {} };
      faceCamPushWs = ws;
    };
    openWs();

    // 30 FPS binary JPEG push over localhost WS -> native NV12 Virtual Cam!
    // CRITICAL: When minimized or focused on Discord, requestAnimationFrame pauses!
    // We force a fresh arSession.render() right here so Discord NEVER freezes at 30 FPS!
    const ctx = canvas.getContext('2d');
    faceCamPushTimer = setInterval(() => {
      if (!state.virtualCamActive || !state.previewRunning) return;
      if (arSession && ctx && (Date.now() - lastRenderWallMs > 38)) {
        try {
          arSession.render(ctx, hiddenVideo, canvas.width, canvas.height, state);
          lastRenderWallMs = Date.now();
        } catch (_) {}
      }
      if (!faceCamPushWs || faceCamPushWs.readyState !== WebSocket.OPEN) return;
      if (faceCamPushBusy || faceCamPushWs.bufferedAmount > 256 * 1024) return;
      faceCamPushBusy = true;
      try {
        canvas.toBlob((blob) => {
          try {
            if (blob && faceCamPushWs && faceCamPushWs.readyState === WebSocket.OPEN) {
              faceCamPushWs.send(blob);
            }
          } catch (_) {}
          faceCamPushBusy = false;
        }, 'image/jpeg', 0.84);
      } catch (_) {
        faceCamPushBusy = false;
      }
    }, 33);
  }

  async function toggleStreamPulseVirtualCam() {
    if (state.virtualCamActive) {
      stopVirtualCamFrameBroadcaster();
      updateVirtualCamButtonsUI(false);
      stopPreviewCamera('manual-release');
      try {
        const res = await fetch('/api/virtual-cam/stop', { method: 'POST' });
        const data = await res.json();
        startPreviewLoop();
        toast('⏹️ StreamPulse Virtual-Cam gestoppt — OBS-Szene & normale Kamera wiederhergestellt!', '#94a3b8');
        return data;
      } catch (err) {
        toast(`❌ Virtual-Cam Stop Fehler: ${err.message}`, '#ef4444');
        return null;
      }
    }

    // 1. Ensure a filter is enabled so user immediately sees it live!
    if (!state.enabled) {
      state.enabled = true;
      if (!state.filterId || state.filterId === 'none') state.filterId = 'warp_big_eyes';
      savePatch({ faceFilterEnabled: true, faceFilterId: state.filterId });
      updateFaceMasterButtons();
      renderFaceFiltersGrid();
    }

    // 2. Stop any webview camera first so physical Depstech webcam is 100% free for Studio!
    if (typeof window.releaseAppsWebviewCamera === 'function') window.releaseAppsWebviewCamera();

    try {
      const res = await fetch('/api/virtual-cam/start', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Virtual-Cam konnte nicht gestartet werden');
      updateVirtualCamButtonsUI(true);

      // 3. Wait briefly for OBS to release DirectShow lock on Depstech webcam, then Studio acquires it directly!
      let camStarted = false;
      for (let attempt = 0; attempt < 4 && !camStarted; attempt++) {
        await new Promise((r) => setTimeout(r, attempt === 0 ? 550 : 650));
        // Prefer physical webcam (never OBS Virtual Camera — that would cause an infinite feedback mirror!)
        const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        const phys = devs.find((d) => !/obs virtual|nvidia broadcast|meta quest|snap camera/i.test(d.label || ''));
        if (phys) {
          state.cameraId = phys.deviceId;
          if ($('faceCameraSelect')) $('faceCameraSelect').value = phys.deviceId;
        }
        camStarted = await startPreviewCamera();
      }

      // 4. Start 30 FPS binary frame push straight into OBS /face-cam.html -> OBS Virtual Camera!
      startVirtualCamFrameBroadcaster();

      // 5. Point Ome.tv Apps Hub directly to StreamPulse 3D-Cam (OBS Virtual Camera) so Discord & Ome.tv BOTH get the live 478-pt 3D feed!
      try {
        if (typeof window.routeOmeTvToStudio3DCam === 'function') {
          window.routeOmeTvToStudio3DCam(true);
        }
      } catch (_) {}

      const hiddenTxt = Array.isArray(data.hiddenObsCams) && data.hiddenObsCams.length
        ? ` (OBS „${data.hiddenObsCams[0]}“ freigegeben)`
        : '';
      const modeTxt = data.mode === 'direct-shm' ? ' (Direkt-Modus — ohne OBS!)' : '';
      toast(`✅ StreamPulse Cam LIVE${modeTxt}!${hiddenTxt} Wähle in Discord jetzt „OBS Virtual Camera“ — dein gefiltertes 3D-Live-Bild läuft direkt rein!`, '#10b981');
      return data;
    } catch (err) {
      stopVirtualCamFrameBroadcaster();
      updateVirtualCamButtonsUI(false);
      toast(`⚠️ StreamPulse Cam: ${err.message}`, '#f59e0b');
      return null;
    }
  }
  window.toggleStreamPulseVirtualCam = toggleStreamPulseVirtualCam;

  // Silent 1-click auto-bootstrap for Ome.tv Apps Hub: powers ALL 104+ 478-point 3D masks & 200k+ online DB inside Ome.tv!
  window.ensureStudioVirtualCamForApps = async (silent = true) => {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const obsCam = devs.find((d) => /obs virtual camera/i.test(d.label || ''));
      if (!obsCam) return { ok: false, reason: 'no-vcam-driver' };

      if (!state.virtualCamActive) {
        const res = await fetch('/api/virtual-cam/start', { method: 'POST' });
        const data = await res.json();
        if (!res.ok || !data.ok) return { ok: false, error: data.error };
        updateVirtualCamButtonsUI(true);
      }

      if (!state.previewRunning) {
        // Release ONLY the webview's physical webcam tracks (keeps Discord Split-Cam alive!) so Studio acquires it cleanly!
        if (typeof window.releaseAppsWebviewPhysicalCamOnly === 'function') {
          window.releaseAppsWebviewPhysicalCamOnly();
          await new Promise((r) => setTimeout(r, 220));
        } else if (typeof window.releaseAppsWebviewCamera === 'function') {
          window.releaseAppsWebviewCamera();
        }
        const phys = devs.find((d) => !/obs virtual|nvidia broadcast|meta quest|snap camera/i.test(d.label || ''));
        if (phys) {
          state.cameraId = phys.deviceId;
          if ($('faceCameraSelect')) $('faceCameraSelect').value = phys.deviceId;
        }
        let started = false;
        for (let attempt = 0; attempt < 3 && !started; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 380));
          started = await startPreviewCamera();
        }
        if (!started) {
          // Cleanly stop Virtual-Cam helper on failure so Discord/Ome.tv don't stay stuck on standby screen!
          stopVirtualCamFrameBroadcaster();
          updateVirtualCamButtonsUI(false);
          fetch('/api/virtual-cam/stop', { method: 'POST' }).catch(() => {});
          return { ok: false, reason: 'physical-cam-busy' };
        }
      }

      if (!faceCamPushTimer) startVirtualCamFrameBroadcaster();
      if (window.StreamPulseMediaPipeTracker && typeof window.StreamPulseMediaPipeTracker.ensureReady === 'function') {
        window.StreamPulseMediaPipeTracker.ensureReady().catch(() => {});
      }
      startPreviewLoop();
      broadcastToAppsWebview();
      if (!silent) {
        toast('🧠 478-Punkt 3D-Filter aktiv in Ome.tv & Discord (StreamPulse 3D-Cam)!', '#10b981');
      }
      return { ok: true, cameraId: obsCam.deviceId, label: obsCam.label };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };

  // --- OME.TV & WINDOWS KAMERA-FIX CONTROLLER (AN/AUS TOGGLE) ---
  async function refreshCameraFixStatus() {
    try {
      const res = await fetch('/api/camera-fix/status');
      if (!res.ok) return null;
      const data = await res.json();
      updateCameraFixButtonsUI(data);
      return data;
    } catch (_) {
      return null;
    }
  }
  window.refreshCameraFixStatus = refreshCameraFixStatus;

  function updateCameraFixButtonsUI(data) {
    if (!data) return;
    const isOn = Boolean(data.enabled);
    const allOk = Boolean(data.allAllowed);
    const label = isOn
      ? (allOk ? '🎥 Ome.tv Kamera-Fix: AN ✓' : '🎥 Ome.tv Kamera-Fix: AN (Prüfen)')
      : '🎥 Ome.tv Kamera-Fix: AUS';

    ['btnFaceCameraFixToggle', 'btnAppsCameraFixToggle'].forEach((id) => {
      const btn = $(id);
      if (!btn) return;
      btn.textContent = label;
      btn.dataset.origText = label;
      btn.classList.toggle('active', isOn);
      btn.classList.toggle('is-fixed', isOn && allOk);
    });

    const banner = $('faceCameraFixStatusBanner');
    if (banner) {
      const conflicts = Array.isArray(data.conflictApps) && data.conflictApps.length
        ? ` · Hinweis: ${data.conflictApps.join(', ')} läuft gerade (könnte Webcam belegen).`
        : '';
      banner.textContent = `${allOk ? '✅' : '⚠️'} ${data.summary}${conflicts}`;
      banner.classList.toggle('is-ok', allOk);
    }
  }

  async function toggleCameraFix() {
    try {
      const res = await fetch('/api/camera-fix/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Kamera-Fix fehlgeschlagen');
      updateCameraFixButtonsUI(data);
      toast(
        data.enabled
          ? '✅ Ome.tv Kamera-Fix AKTIVIERT (Windows Kamera- & Desktop-App-Freigabe gesetzt)!'
          : '↩️ Ome.tv Kamera-Fix AUS (ursprüngliche Windows-Einstellungen wiederhergestellt).',
        data.enabled ? '#10b981' : '#94a3b8'
      );
      return data;
    } catch (err) {
      toast(`❌ Kamera-Fix Fehler: ${err.message}`, '#ef4444');
      return null;
    }
  }
  window.toggleCameraFix = toggleCameraFix;

  function syncFromSettings(s = {}) {
    if (s.faceFilterEnabled !== undefined) state.enabled = Boolean(s.faceFilterEnabled);
    if (s.faceFilterId) state.filterId = s.faceFilterId;
    if (s.faceFilterCameraId !== undefined) state.cameraId = s.faceFilterCameraId;
    if (s.faceFilterMirror !== undefined) state.mirror = Boolean(s.faceFilterMirror);
    if (s.faceFilterIntensity !== undefined) state.intensity = Number(s.faceFilterIntensity);
    if (s.faceFilterOffsetY !== undefined) state.offsetY = Number(s.faceFilterOffsetY);
    if (s.faceFilterScale !== undefined) state.scale = Number(s.faceFilterScale);
    if (s.faceFilterBrightness !== undefined) state.brightness = Number(s.faceFilterBrightness);
    if (s.faceFilterContrast !== undefined) state.contrast = Number(s.faceFilterContrast) || 100;
    if (s.faceFilterSaturation !== undefined) state.saturation = Number(s.faceFilterSaturation) || 100;
    if (s.faceFilterWarmth !== undefined) state.warmth = Number(s.faceFilterWarmth) || 0;
    if (s.faceFilterZoom !== undefined) state.zoom = Number(s.faceFilterZoom) || 100;
    if (s.faceFilterLookPreset) state.lookPreset = s.faceFilterLookPreset;
    if (s.faceFilterReactivity !== undefined) state.reactivity = Number(s.faceFilterReactivity);
    if (s.faceFilterVoiceReactive !== undefined) state.voiceReactive = Boolean(s.faceFilterVoiceReactive);
    if (s.faceFilterAutoRelease !== undefined) state.autoReleaseCam = Boolean(s.faceFilterAutoRelease);
    if (s.faceFilterLayerStack !== undefined) state.layerStack = Boolean(s.faceFilterLayerStack);
    if (s.faceFilterBgBlurEnabled !== undefined) state.bgBlurEnabled = Boolean(s.faceFilterBgBlurEnabled);
    if (s.faceFilterBgBlur !== undefined) state.bgBlur = Number(s.faceFilterBgBlur) || 0;
    if (s.faceFilterCustomAsset && typeof s.faceFilterCustomAsset === 'object' && s.faceFilterCustomAsset.url) {
      state.customAsset = { ...state.customAsset, ...s.faceFilterCustomAsset };
    }
    if (s.faceChatControlEnabled !== undefined) state.chatControlEnabled = Boolean(s.faceChatControlEnabled);
    if (s.faceChatRole) state.chatRole = s.faceChatRole;
    if (s.faceChatCooldown !== undefined) state.chatCooldown = Number(s.faceChatCooldown) || 12;
    if (s.faceChatAutoRevertSec !== undefined) state.chatAutoRevertSec = Number(s.faceChatAutoRevertSec) || 20;

    if ($('faceMirrorToggle')) $('faceMirrorToggle').checked = state.mirror;
    if ($('camStudioMirrorToggle')) $('camStudioMirrorToggle').checked = state.mirror;
    if ($('faceVoiceReactiveToggle')) $('faceVoiceReactiveToggle').checked = state.voiceReactive;
    if ($('faceAutoReleaseToggle')) $('faceAutoReleaseToggle').checked = state.autoReleaseCam;
    if ($('camStudioAutoReleaseToggle')) $('camStudioAutoReleaseToggle').checked = state.autoReleaseCam;
    if ($('faceLayerStackToggle')) $('faceLayerStackToggle').checked = state.layerStack;
    if ($('faceBgBlurToggle')) $('faceBgBlurToggle').checked = state.bgBlurEnabled;
    if ($('camStudioBgBlurToggle')) $('camStudioBgBlurToggle').checked = state.bgBlurEnabled;
    if ($('faceBgBlurSlider')) $('faceBgBlurSlider').value = String(state.bgBlur);
    if ($('faceBgBlurVal')) $('faceBgBlurVal').textContent = state.bgBlurEnabled ? `${state.bgBlur}%` : 'AUS';
    if ($('camStudioBgBlurSlider')) $('camStudioBgBlurSlider').value = String(state.bgBlur);
    if ($('camStudioBgBlurVal')) $('camStudioBgBlurVal').textContent = state.bgBlurEnabled ? `${state.bgBlur}%` : 'AUS';
    if ($('camStudioBrightnessSlider')) $('camStudioBrightnessSlider').value = String(state.brightness);
    if ($('camStudioBrightnessVal')) $('camStudioBrightnessVal').textContent = `${state.brightness}%`;
    if ($('camStudioContrastSlider')) $('camStudioContrastSlider').value = String(state.contrast);
    if ($('camStudioContrastVal')) $('camStudioContrastVal').textContent = `${state.contrast}%`;
    if ($('camStudioSaturationSlider')) $('camStudioSaturationSlider').value = String(state.saturation);
    if ($('camStudioSaturationVal')) $('camStudioSaturationVal').textContent = `${state.saturation}%`;
    if ($('camStudioWarmthSlider')) $('camStudioWarmthSlider').value = String(state.warmth);
    if ($('camStudioWarmthVal')) $('camStudioWarmthVal').textContent = state.warmth === 0 ? 'Neutral' : (state.warmth > 0 ? `+${state.warmth} Warm` : `${state.warmth} Kühl`);
    if ($('camStudioZoomSlider')) $('camStudioZoomSlider').value = String(state.zoom);
    if ($('camStudioZoomVal')) $('camStudioZoomVal').textContent = `${state.zoom}%`;
    document.querySelectorAll('[data-cam-look]').forEach((b) => b.classList.toggle('active', b.dataset.camLook === state.lookPreset));
    if ($('faceChatControlToggle')) $('faceChatControlToggle').checked = state.chatControlEnabled;
    if ($('faceChatRoleSelect')) $('faceChatRoleSelect').value = state.chatRole;
    if ($('faceChatCooldownInput')) $('faceChatCooldownInput').value = String(state.chatCooldown);
    if ($('faceChatAutoRevertInput')) $('faceChatAutoRevertInput').value = String(state.chatAutoRevertSec);
    if ($('faceIntensitySlider')) $('faceIntensitySlider').value = String(state.intensity);
    if ($('faceIntensityVal')) $('faceIntensityVal').textContent = `${state.intensity}%`;
    if ($('faceOffsetYSlider')) $('faceOffsetYSlider').value = String(state.offsetY);
    if ($('faceOffsetYVal')) $('faceOffsetYVal').textContent = `${state.offsetY}`;
    if ($('faceScaleSlider')) $('faceScaleSlider').value = String(state.scale);
    if ($('faceScaleVal')) $('faceScaleVal').textContent = `${state.scale}%`;
    if ($('faceBrightnessSlider')) $('faceBrightnessSlider').value = String(state.brightness);
    if ($('faceBrightnessVal')) $('faceBrightnessVal').textContent = `${state.brightness}%`;
    if ($('faceReactivitySlider')) $('faceReactivitySlider').value = String(state.reactivity);
    if ($('faceReactivityVal')) $('faceReactivityVal').textContent = `${state.reactivity}%`;

    renderActiveLayersBar();
    updateFaceMasterButtons();
    renderFaceFiltersGrid();
  }
  window.syncFaceFilterFromSettings = syncFromSettings;

  function wireSoundboardReactivityHook() {
    if (window.soundEngine && !window.soundEngine.__spFaceHooked && typeof window.soundEngine.playSound === 'function') {
      window.soundEngine.__spFaceHooked = true;
      const origPlay = window.soundEngine.playSound.bind(window.soundEngine);
      window.soundEngine.playSound = function (...args) {
        if (state.enabled && state.interactive) {
          triggerFaceReaction('soundboard', null, null, true);
        }
        return origPlay(...args);
      };
    }
  }

  function initFaceFilterStudio() {
    if (window.__spFaceStudioWired) return;
    window.__spFaceStudioWired = true;

    $('btnToggleFaceFilterMaster')?.addEventListener('click', () => {
      state.enabled = !state.enabled;
      if (state.enabled && state.filterId === 'none') state.filterId = 'rainbow_puke';
      savePatch({ faceFilterEnabled: state.enabled, faceFilterId: state.filterId });
      updateFaceMasterButtons();
      renderFaceFiltersGrid();
    });

    $('btnToggleFacePreviewCam')?.addEventListener('click', () => {
      if (state.previewRunning) stopPreviewCamera('manual-release');
      else startPreviewCamera();
    });

    $('btnFaceReleaseCamNow')?.addEventListener('click', () => {
      window.releaseFaceCameraForExternalApps(true);
    });

    $('btnFaceRandomFilter')?.addEventListener('click', triggerRandomFaceFilter);

    $('btnFaceAutoCamSetup')?.addEventListener('click', async () => {
      await loadCameras(true);
      await startPreviewCamera();
    });

    $('btnFaceDiagCams')?.addEventListener('click', diagnoseAllCameras);

    $('faceDebugMeshToggle')?.addEventListener('change', (e) => {
      state.showDebugMesh = e.target.checked;
    });

    $('btnFaceSnapshot')?.addEventListener('click', () => {
      const canvas = $('faceFilterCanvas');
      if (!canvas) return;
      const a = document.createElement('a');
      a.download = `streampulse_face_${Date.now()}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('📸 Schnappschuss gespeichert!', '#00f5d4');
    });

    $('btnFaceCopyObsLink')?.addEventListener('click', async () => {
      // Release preview cam automatically so OBS Browser-Source gets immediate exclusive camera access!
      if (state.previewRunning) stopPreviewCamera('manual-release');
      const url = `${window.location.origin}/face-cam.html`;
      try {
        await navigator.clipboard.writeText(url);
        toast('🔗 OBS Face-Cam Link kopiert & Vorschau-Cam freigegeben! In OBS als Browser-Source einfügen → OBS Virtuelle Kamera starten → in Discord auswählen.', '#10b981');
      } catch (_) {
        toast(`OBS Link: ${url}`, '#6366f1');
      }
    });

    // Click directly on canvas -> spawn interactive reaction right where user clicked!
    $('faceFilterCanvas')?.addEventListener('click', (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const mapByFilter = {
        rainbow_puke: 'rainbow',
        dragon_fire: 'fire',
        laser_eyes: 'laser',
        heart_burst: 'hearts',
        money_rain: 'money',
        bass_rage: 'shockwave',
        deal_with_it: 'glasses_drop',
        clown_meme: 'confetti'
      };
      triggerFaceReaction(mapByFilter[state.filterId] || 'hearts', nx, ny, true);
    });

    // Live Reaction Buttons in Studio
    $('faceReactionStrip')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-face-react]');
      if (!btn) return;
      triggerFaceReaction(btn.dataset.faceReact);
    });

    $('btnFaceCameraFixToggle')?.addEventListener('click', toggleCameraFix);
    $('btnAppsCameraFixToggle')?.addEventListener('click', toggleCameraFix);
    $('btnFaceVirtualCamStart')?.addEventListener('click', toggleStreamPulseVirtualCam);
    $('btnAppsVirtualCamStart')?.addEventListener('click', toggleStreamPulseVirtualCam);
    $('btnFaceOpenWinPrivacy')?.addEventListener('click', () => {
      fetch('/api/camera-fix/open-windows-settings', { method: 'POST' }).catch(() => {});
    });

    $('faceCameraSelect')?.addEventListener('change', (e) => {
      state.cameraId = e.target.value || '';
      savePatch({ faceFilterCameraId: state.cameraId });
      if (state.previewRunning) startPreviewCamera();
    });

    $('faceMirrorToggle')?.addEventListener('change', (e) => {
      state.mirror = e.target.checked;
      savePatch({ faceFilterMirror: state.mirror });
      broadcastToAppsWebview();
    });

    $('faceVoiceReactiveToggle')?.addEventListener('change', async (e) => {
      state.voiceReactive = e.target.checked;
      savePatch({ faceFilterVoiceReactive: state.voiceReactive });
      if (state.voiceReactive && state.previewRunning) {
        await attachVoiceReactiveMicIfEnabled();
      } else if (!state.voiceReactive && arSession) {
        if (micStream) { micStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} }); micStream = null; }
        arSession.detachAudio();
      }
    });

    $('faceAutoReleaseToggle')?.addEventListener('change', (e) => {
      state.autoReleaseCam = e.target.checked;
      savePatch({ faceFilterAutoRelease: state.autoReleaseCam });
    });

    $('faceLayerStackToggle')?.addEventListener('change', (e) => {
      state.layerStack = e.target.checked;
      if (state.layerStack && state.enabled && state.filterId && state.filterId !== 'none') {
        const slot = classifyFilterSlot(state.filterId);
        state.activeLayers[slot] = state.filterId;
      }
      savePatch({ faceFilterLayerStack: state.layerStack });
      renderActiveLayersBar();
      renderFaceFiltersGrid();
      broadcastToAppsWebview();
      toast(state.layerStack ? '🧩 4-Layer Stacking AN: Kombiniere Warp + 3D-Maske + AR + Video-FX gleichzeitig!' : '🧩 Einzel-Filter-Modus aktiv', '#a855f7');
    });

    $('faceActiveLayersBar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clear-slot]');
      if (!btn) return;
      const slot = btn.dataset.clearSlot;
      if (slot === 'all') {
        state.activeLayers = { warp: '', mesh3d: '', ar: '', fx: '' };
        state.filterId = 'none';
        state.enabled = false;
      } else if (slot in state.activeLayers) {
        state.activeLayers[slot] = '';
        const nextAny = Object.values(state.activeLayers).find(Boolean) || 'none';
        state.filterId = nextAny;
        state.enabled = nextAny !== 'none';
      }
      renderActiveLayersBar();
      updateFaceMasterButtons();
      renderFaceFiltersGrid();
    });

    $('btnFaceCalibrateNeutral')?.addEventListener('click', () => {
      if (arSession && typeof arSession.calibrateNeutral === 'function') {
        arSession.calibrateNeutral();
        toast('🎯 Neutral-Gesicht kalibriert! Mimik-Sensoren reagieren jetzt exakt auf deine Bewegung.', '#10b981');
      }
    });

    // Chat Face-AR Controls (!filter & !react)
    $('faceChatControlToggle')?.addEventListener('change', (e) => {
      state.chatControlEnabled = e.target.checked;
      savePatch({ faceChatControlEnabled: state.chatControlEnabled });
      toast(state.chatControlEnabled ? '💬 Chat Face-AR AN! Zuschauer können jetzt !filter <name> & !react <effekt> nutzen.' : '💬 Chat Face-AR AUS', '#a855f7');
    });
    $('faceChatRoleSelect')?.addEventListener('change', (e) => {
      state.chatRole = e.target.value || 'everyone';
      savePatch({ faceChatRole: state.chatRole });
    });
    $('faceChatCooldownInput')?.addEventListener('change', (e) => {
      state.chatCooldown = Math.max(3, Math.min(300, Number(e.target.value) || 12));
      savePatch({ faceChatCooldown: state.chatCooldown });
    });
    $('faceChatAutoRevertInput')?.addEventListener('change', (e) => {
      state.chatAutoRevertSec = Math.max(0, Math.min(300, Number(e.target.value) || 0));
      savePatch({ faceChatAutoRevertSec: state.chatAutoRevertSec });
    });

    const bindRange = (id, valId, key, settingKey, suffix = '') => {
      $(id)?.addEventListener('input', (e) => {
        const v = Number(e.target.value);
        state[key] = v;
        if ($(valId)) $(valId).textContent = `${v}${suffix}`;
        savePatch({ [settingKey]: v });
        broadcastToAppsWebview();
      });
    };
    bindRange('faceIntensitySlider', 'faceIntensityVal', 'intensity', 'faceFilterIntensity', '%');
    bindRange('faceOffsetYSlider', 'faceOffsetYVal', 'offsetY', 'faceFilterOffsetY', '');
    bindRange('faceScaleSlider', 'faceScaleVal', 'scale', 'faceFilterScale', '%');
    bindRange('faceBrightnessSlider', 'faceBrightnessVal', 'brightness', 'faceFilterBrightness', '%');
    $('faceBrightnessSlider')?.addEventListener('input', (e) => {
      if ($('camStudioBrightnessSlider')) $('camStudioBrightnessSlider').value = e.target.value;
      if ($('camStudioBrightnessVal')) $('camStudioBrightnessVal').textContent = `${e.target.value}%`;
    });
    bindRange('faceReactivitySlider', 'faceReactivityVal', 'reactivity', 'faceFilterReactivity', '%');

    // Synced 1-Click Background Blur Toggle + Strength across BOTH Face-Filter & Kamera-Studio!
    const syncBlurUI = () => {
      if ($('faceBgBlurToggle')) $('faceBgBlurToggle').checked = state.bgBlurEnabled;
      if ($('camStudioBgBlurToggle')) $('camStudioBgBlurToggle').checked = state.bgBlurEnabled;
      if ($('faceBgBlurSlider')) $('faceBgBlurSlider').value = String(state.bgBlur);
      if ($('camStudioBgBlurSlider')) $('camStudioBgBlurSlider').value = String(state.bgBlur);
      const txt = state.bgBlurEnabled ? `${state.bgBlur}%` : 'AUS';
      if ($('faceBgBlurVal')) $('faceBgBlurVal').textContent = txt;
      if ($('camStudioBgBlurVal')) $('camStudioBgBlurVal').textContent = txt;
    };
    const onBlurToggle = (checked) => {
      state.bgBlurEnabled = Boolean(checked);
      if (state.bgBlurEnabled && state.bgBlur < 10) state.bgBlur = 45;
      savePatch({ faceFilterBgBlurEnabled: state.bgBlurEnabled, faceFilterBgBlur: state.bgBlur });
      syncBlurUI();
      broadcastToAppsWebview();
      toast(state.bgBlurEnabled ? `🌫️ Hintergrund-Blur AN (${state.bgBlur}%)` : '🌫️ Hintergrund-Blur AUS', '#38bdf8');
    };
    const onBlurRange = (v) => {
      state.bgBlur = Number(v) || 0;
      state.bgBlurEnabled = state.bgBlur > 0;
      savePatch({ faceFilterBgBlur: state.bgBlur, faceFilterBgBlurEnabled: state.bgBlurEnabled });
      syncBlurUI();
      broadcastToAppsWebview();
    };
    $('faceBgBlurToggle')?.addEventListener('change', (e) => onBlurToggle(e.target.checked));
    $('camStudioBgBlurToggle')?.addEventListener('change', (e) => onBlurToggle(e.target.checked));
    $('faceBgBlurSlider')?.addEventListener('input', (e) => onBlurRange(e.target.value));
    $('camStudioBgBlurSlider')?.addEventListener('input', (e) => onBlurRange(e.target.value));

    // Dedicated Kamera-Studio Base Controls (Standard Webcam Look for Discord, Ome.tv & OBS!)
    $('camStudioCameraSelect')?.addEventListener('change', (e) => {
      state.cameraId = e.target.value || '';
      if ($('faceCameraSelect')) $('faceCameraSelect').value = state.cameraId;
      savePatch({ faceFilterCameraId: state.cameraId });
      if (state.previewRunning) startPreviewCamera();
    });
    $('camStudioMirrorToggle')?.addEventListener('change', (e) => {
      state.mirror = e.target.checked;
      if ($('faceMirrorToggle')) $('faceMirrorToggle').checked = state.mirror;
      savePatch({ faceFilterMirror: state.mirror });
      broadcastToAppsWebview();
    });
    $('camStudioAutoReleaseToggle')?.addEventListener('change', (e) => {
      state.autoReleaseCam = e.target.checked;
      if ($('faceAutoReleaseToggle')) $('faceAutoReleaseToggle').checked = state.autoReleaseCam;
      savePatch({ faceFilterAutoRelease: state.autoReleaseCam });
    });
    bindRange('camStudioBrightnessSlider', 'camStudioBrightnessVal', 'brightness', 'faceFilterBrightness', '%');
    $('camStudioBrightnessSlider')?.addEventListener('input', (e) => {
      if ($('faceBrightnessSlider')) $('faceBrightnessSlider').value = e.target.value;
      if ($('faceBrightnessVal')) $('faceBrightnessVal').textContent = `${e.target.value}%`;
    });
    bindRange('camStudioContrastSlider', 'camStudioContrastVal', 'contrast', 'faceFilterContrast', '%');
    bindRange('camStudioSaturationSlider', 'camStudioSaturationVal', 'saturation', 'faceFilterSaturation', '%');
    bindRange('camStudioZoomSlider', 'camStudioZoomVal', 'zoom', 'faceFilterZoom', '%');
    $('camStudioWarmthSlider')?.addEventListener('input', (e) => {
      const v = Number(e.target.value) || 0;
      state.warmth = v;
      if ($('camStudioWarmthVal')) $('camStudioWarmthVal').textContent = v === 0 ? 'Neutral' : (v > 0 ? `+${v} Warm` : `${v} Kühl`);
      savePatch({ faceFilterWarmth: v });
      broadcastToAppsWebview();
    });

    const CAM_LOOKS = {
      standard: { brightness: 100, contrast: 100, saturation: 100, warmth: 0 },
      studio_clean: { brightness: 108, contrast: 106, saturation: 108, warmth: 6 },
      warm_cinema: { brightness: 104, contrast: 112, saturation: 115, warmth: 20 },
      cool_gaming: { brightness: 102, contrast: 110, saturation: 118, warmth: -18 },
      high_contrast: { brightness: 105, contrast: 124, saturation: 112, warmth: 0 }
    };
    document.querySelectorAll('[data-cam-look]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.camLook;
        const p = CAM_LOOKS[key];
        if (!p) return;
        Object.assign(state, p, { lookPreset: key });
        savePatch({
          faceFilterLookPreset: key,
          faceFilterBrightness: p.brightness,
          faceFilterContrast: p.contrast,
          faceFilterSaturation: p.saturation,
          faceFilterWarmth: p.warmth
        });
        syncFromSettings(window.__spSettings || {});
        broadcastToAppsWebview();
        toast(`🎨 Kamera-Look aktiv: ${btn.textContent.trim()}`, '#00f5d4');
      });
    });

    $('btnCamStudioResetAll')?.addEventListener('click', () => {
      Object.assign(state, { brightness: 100, contrast: 100, saturation: 100, warmth: 0, zoom: 100, bgBlurEnabled: false, bgBlur: 0, lookPreset: 'standard', mirror: true });
      savePatch({
        faceFilterBrightness: 100, faceFilterContrast: 100, faceFilterSaturation: 100,
        faceFilterWarmth: 0, faceFilterZoom: 100, faceFilterBgBlurEnabled: false,
        faceFilterBgBlur: 0, faceFilterLookPreset: 'standard', faceFilterMirror: true
      });
      syncFromSettings(window.__spSettings || {});
      broadcastToAppsWebview();
      toast('↩️ Alle Kamera-Standardwerte zurückgesetzt!', '#10b981');
    });
    $('btnCamStudioStartVcam')?.addEventListener('click', toggleStreamPulseVirtualCam);
    $('btnCamStudioDiag')?.addEventListener('click', diagnoseAllCameras);

    let onlineDbLoadedOnce = false;
    function activateCustomFaceAsset(url, name, anchorChoice) {
      const selAnchor = $('faceOnlineAnchorSelect')?.value || 'auto';
      const effAnchor = selAnchor !== 'auto' ? selAnchor : (anchorChoice || 'headTop');
      const isMeshWrap = effAnchor === 'mesh3d';
      state.customAsset = { url, name: name || 'Online-Maske', anchor: isMeshWrap ? 'face' : effAnchor, scale: state.scale || 100 };
      const targetId = isMeshWrap ? 'mesh_custom' : 'sticker_custom';
      if (state.layerStack) {
        state.activeLayers[isMeshWrap ? 'mesh3d' : 'ar'] = targetId;
        renderActiveLayersBar();
      }
      state.filterId = targetId;
      state.enabled = true;
      // Persist online URLs and reasonable-size PNG dataURLs so custom masks survive app restart!
      const patch = { faceFilterId: targetId, faceFilterEnabled: true };
      if (url && url.length < 250000) patch.faceFilterCustomAsset = { ...state.customAsset };
      savePatch(patch);
      updateFaceMasterButtons();
      toast(`🌐 Aktiv: ${name || 'Online-Maske'} (${isMeshWrap ? '3D Haut-Wrap' : effAnchor})`, '#00f5d4');
    }

    async function searchOnlineMasks(query, defaultAnchor = '') {
      const grid = $('faceOnlineResultsGrid');
      const statusEl = $('faceOnlineStatusLine');
      if (!grid) return;
      onlineDbLoadedOnce = true;
      if (statusEl) statusEl.textContent = `⏳ Suche in 200.000+ Online-Assets nach „${query}“...`;
      grid.innerHTML = '';
      try {
        const res = await fetch(`/api/face-assets/search?q=${encodeURIComponent(query)}&limit=54&anchor=${encodeURIComponent(defaultAnchor)}`);
        const data = await res.json();
        const items = Array.isArray(data.items) ? data.items : [];
        if (statusEl) {
          statusEl.textContent = items.length
            ? `✅ ${items.length} von ${data.total || items.length} Treffern für „${query}“ — Klicke ein Asset, um es sofort auf deinem 3D-Gesicht zu tragen!`
            : `Keine Treffer für „${query}“. Probiere z.B. Brille, Krone, Maske, Drache, Pirat oder Katze.`;
        }
        items.forEach((item) => {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = `face-online-card ${state.customAsset?.url === item.svgUrl ? 'active' : ''}`;
          card.title = `${item.name} (${item.prefix}) — Klick setzt es auf dein 3D-Gesicht!`;
          card.innerHTML = `<img src="${esc(item.svgUrl)}" alt="${esc(item.name)}" loading="lazy"><span>${esc(item.name)}</span>`;
          card.addEventListener('click', () => {
            grid.querySelectorAll('.face-online-card').forEach((c) => c.classList.remove('active'));
            card.classList.add('active');
            activateCustomFaceAsset(item.svgUrl, item.name, item.anchor);
          });
          grid.appendChild(card);
        });
      } catch (err) {
        if (statusEl) statusEl.textContent = `⚠️ Online-Suche fehlgeschlagen: ${err.message}`;
      }
    }

    $('btnFaceOnlineSearch')?.addEventListener('click', () => {
      const q = ($('faceOnlineSearchInput')?.value || '').trim() || 'glasses';
      searchOnlineMasks(q);
    });
    $('faceOnlineSearchInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = (e.currentTarget.value || '').trim() || 'glasses';
        searchOnlineMasks(q);
      }
    });
    $('faceOnlinePacksRow')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-online-q]');
      if (!btn) return;
      $('faceOnlinePacksRow').querySelectorAll('.online-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      searchOnlineMasks(btn.dataset.onlineQ, btn.dataset.onlineAnchor || '');
    });
    $('faceOnlineAnchorSelect')?.addEventListener('change', () => {
      if ((state.filterId === 'sticker_custom' || state.filterId === 'mesh_custom') && state.customAsset?.url) {
        activateCustomFaceAsset(state.customAsset.url, state.customAsset.name, state.customAsset.anchor);
      }
    });
    $('btnFaceUploadCustomPng')?.addEventListener('click', () => {
      pickingCustomFile = true;
      setTimeout(() => { pickingCustomFile = false; }, 15000);
      $('faceUploadCustomPngInput')?.click();
    });
    $('faceUploadCustomPngInput')?.addEventListener('change', (e) => {
      pickingCustomFile = false;
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          activateCustomFaceAsset(reader.result, file.name.replace(/\.[^.]+$/, ''), 'face');
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });

    $('faceCategoryChips')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.online-chip');
      if (!btn) return;
      $('faceCategoryChips').querySelectorAll('.online-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      state.activeCategory = btn.dataset.faceCat || 'all';
      renderFaceFiltersGrid();
      if (state.activeCategory === 'online' && !onlineDbLoadedOnce) {
        searchOnlineMasks('glasses sunglasses goggles', 'eyes');
      }
    });

    let searchDebounce = null;
    $('faceSearchInput')?.addEventListener('input', (e) => {
      const val = (e.target.value || '').trim().toLowerCase();
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        state.searchQuery = val;
        renderFaceFiltersGrid();
      }, 110);
    });

    // Auto-start preview on BOTH #tab-facefilter AND #tab-camera-studio, pause 60fps rAF when leaving both!
    const pFace = $('tab-facefilter');
    const pCam = $('tab-camera-studio');
    const onCameraTabClassChange = () => {
      const isAnyActive = Boolean((pFace && pFace.classList.contains('active')) || (pCam && pCam.classList.contains('active')));
      if (isAnyActive) {
        if (window.StreamPulseMediaPipeTracker) {
          window.StreamPulseMediaPipeTracker.ensureReady().catch(() => {});
        }
        if (!state.previewRunning && state.pausedReason !== 'manual-release') {
          startPreviewCamera();
        } else {
          startPreviewLoop();
        }
      } else {
        if (state.previewRunning && state.autoReleaseCam && !state.virtualCamActive) {
          stopPreviewCamera('discord-guard');
        }
        if (!state.virtualCamActive) stopPreviewLoop();
      }
    };
    if (typeof MutationObserver !== 'undefined') {
      if (pFace) new MutationObserver(onCameraTabClassChange).observe(pFace, { attributes: true, attributeFilter: ['class'] });
      if (pCam) new MutationObserver(onCameraTabClassChange).observe(pCam, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('focus', () => {
      pickingCustomFile = false;
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.previewRunning && state.autoReleaseCam && !state.virtualCamActive) {
        stopPreviewCamera('discord-guard');
        stopPreviewLoop();
      }
    });
    window.addEventListener('beforeunload', () => {
      stopVirtualCamFrameBroadcaster();
      stopPreviewCamera('');
    });

    wireSoundboardReactivityHook();
    setTimeout(wireSoundboardReactivityHook, 1200);

    syncFromSettings(window.__spSettings || {});
    loadCameras(false);
    refreshCameraFixStatus();
    refreshVirtualCamStatus();
    if (shouldRunPreviewLoop()) startPreviewLoop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFaceFilterStudio);
  } else {
    setTimeout(initFaceFilterStudio, 80);
  }
})();
