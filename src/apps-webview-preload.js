// ==========================================================================
// STREAMPULSE STUDIO - LIVE OME.TV COMPOSITOR, CAMERA SWITCH & DISCORD SPLIT-CAM
// 100% Sandboxed Preload for persist:streampulse_apps.
// 1. Hot-swappable webcam selector (change camera inside Ome.tv without reload!)
// 2. Instant live WebGL2 Snapchat Face-Warps + AR Lenses (toggle on/off mid-call!)
// 3. Discord Co-Host Split-Cam (see + hear your Discord friend live in Ome.tv!)
// 4. Strict hardware track release on stop/navigate (prevents Discord Error 2011!)
// ==========================================================================
(() => {
  const state = {
    enabled: false,
    filterId: 'warp_big_eyes',
    cameraId: '',
    cameraLabel: '',
    audioDeviceId: '',
    audioLabel: '',
    studioDirectFeed: false,
    mirror: true,
    intensity: 100,
    offsetY: 0,
    scale: 100,
    brightness: 100,
    reactivity: 100,
    interactive: true
  };

  const DEFAULT_CAMS_NORMAL = [
    { x: 0.21, y: 0.10, w: 0.74, h: 0.75 },
    { x: 0.59, y: 0.22, w: 0.39, h: 0.50 },
    { x: 0.59, y: 0.49, w: 0.39, h: 0.39 }
  ];

  const splitCam = {
    enabled: false,
    camCount: 1, // 1 | 2 | 3
    layout: 'side-by-side', // 1: side-by-side | top-bottom | pip; 2: trio-hero | trio-columns; 3: quad-2x2 | quad-hero
    windowMode: 'normal', // 'normal' (Discord sidebar) | 'popout' (full width)
    autoDetect: false,
    swapSides: false,
    includeAudio: true,
    audioDeviceId: '', // '' = Automatic Windows Loopback + Real-Time Far-End Anti-Echo DSP
    audioLabel: '',
    micVolume: 100,
    cohostVolume: 125,
    antiEcho: true,
    doubleVoiceGuard: true,
    mixerRunning: false,
    physicalHeadphoneLabel: '',
    vaioBypassed: false,
    cams: DEFAULT_CAMS_NORMAL.map((c) => ({ ...c })),
    detectedCams: [],
    detectMeta: { count: 0, lastTs: 0, stableHits: 0, stageLeft: 0.18 },
    cropX: 0.21,
    cropY: 0.10,
    cropW: 0.74,
    cropH: 0.75,
    stream: null,
    audioStream: null,
    audioPump: null,
    video: null,
    audioMode: 'none',
    restrictOwnAudio: false
  };

  let arSession = null;
  const activeRawStreams = new Set();

  // Active Ome.tv video compositor handle (allows live camera hot-swap!)
  let activeVideoComp = null;

  // Active Ome.tv WebAudio mixer handle (mixes Your Mic + Discord Co-Host Audio live!)
  let activeAudioMix = null;

  // ==========================================================================
  // REAL-TIME FAR-END STRANGER ECHO KILLER + DOUBLE-VOICE GUARD + VAIO-BYPASS
  // Zero CPU overhead when splitCam.enabled === false.
  // ==========================================================================
  const nowMsFn = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const isDiscordWebHost = () => /discord\.com/i.test(window.location.hostname || '');
  const localOwnedTrackIds = new Set();
  const remoteAudioTracks = new Map(); // track.id -> MediaStreamTrack
  const activePeerConnections = new Set();
  const observedRemoteMediaEls = new WeakSet();
  let cachedPhysicalSinkId = '';
  let cachedPhysicalSinkLabel = '';

  const DUCK_CONFIG = {
    tickMs: 12,
    domScanEveryTicks: 40, // ~480ms fallback DOM & receiver scan while Split-Cam audio is live
    // Far-End Stranger Echo Suppression (ONLY in system loopback modes)
    remoteOpenRms: 0.012,    // ~ -38.4 dBFS
    remoteCloseRms: 0.007,   // ~ -43.0 dBFS (hysteresis)
    remoteHoldMs: 185,       // swallows Windows WASAPI / VoiceMeeter loopback pipeline tail
    remoteDuckGain: 0.025,   // -32.0 dB -> completely kills stranger self-echo!
    remoteAttackTau: 0.003,  // ~8ms fast attack (beats 12ms lookahead delay -> zero leading click!)
    remoteReleaseTau: 0.065, // ~195ms smooth musical release
    // Near-End Mic / Voice-Changer / Soundboard Double-Voice Protection
    micOpenRms: 0.022,       // ~ -33.0 dBFS (ignores room noise floor)
    micCloseRms: 0.013,      // ~ -37.7 dBFS (hysteresis)
    micHoldMs: 160,          // covers VoiceMeeter / VC monitor / Discord partner speaker bleed
    micDuckGainLoopback: 0.12, // -18.4 dB in loopback -> stops Voice Changer monitor / double-voice!
    micDuckGainDevice: 0.35,   // -9.1 dB on isolated virtual cable -> natural broadcast priority
    micAttackTau: 0.004,     // ~10ms fast attack
    micReleaseTau: 0.060     // ~180ms smooth release
  };

  let audioDuckTimerId = null;
  let audioDuckDomScanCounter = 0;
  const audioDuckState = {
    remoteActive: false,
    micActive: false,
    remoteHoldUntil: 0,
    micHoldUntil: 0,
    lastTargetGain: 1.0,
    remoteRms: 0,
    micRms: 0,
    currentGain: 1.0,
    reason: 'none'
  };

  function trackLocalOwnedAudio(track) {
    if (!track || !track.id) return;
    const id = track.id;
    localOwnedTrackIds.add(id);
    try {
      track.addEventListener('ended', () => { localOwnedTrackIds.delete(id); }, { once: true });
    } catch (_) {}
  }

  function untrackLocalOwnedAudio(tracks) {
    if (!tracks) return;
    for (const t of tracks) {
      if (t && t.id) localOwnedTrackIds.delete(t.id);
    }
  }

  function isLoopbackAudioMode() {
    return splitCam.audioMode === 'loopback' || splitCam.audioMode === 'loopbackWithoutChrome';
  }

  function isDuckingWanted() {
    return Boolean(
      splitCam.enabled &&
      splitCam.includeAudio &&
      !isDiscordWebHost() &&
      activeAudioMix &&
      activeAudioMix.ctx &&
      activeAudioMix.ctx.state !== 'closed' &&
      activeAudioMix.cohostDuckGain
    );
  }

  function sampleAnalyserRms(analyser, floatBuf) {
    if (!analyser || !floatBuf) return 0;
    try {
      analyser.getFloatTimeDomainData(floatBuf);
      let sumSq = 0;
      for (let i = 0; i < floatBuf.length; i++) {
        const s = floatBuf[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / floatBuf.length);
      return Number.isFinite(rms) ? rms : 0;
    } catch (_) {
      return 0;
    }
  }

  function setDuckGainSmooth(mix, targetGain, tau) {
    if (!mix || !mix.ctx || !mix.cohostDuckGain) return;
    try {
      const param = mix.cohostDuckGain.gain;
      if (mix.ctx.state !== 'running') {
        param.value = targetGain;
        audioDuckState.lastTargetGain = targetGain;
        return;
      }
      const now = mix.ctx.currentTime;
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
      }
      if (tau > 0) {
        param.setTargetAtTime(targetGain, now, tau);
      } else {
        param.setValueAtTime(targetGain, now);
      }
      audioDuckState.lastTargetGain = targetGain;
    } catch (_) {}
  }

  function detachRemoteTrackFromMixer(trackId) {
    const mix = activeAudioMix;
    if (!mix || !mix.remoteSources) return;
    const entry = mix.remoteSources.get(trackId);
    if (!entry) return;
    try { entry.src.disconnect(); } catch (_) {}
    mix.remoteSources.delete(trackId);
  }

  function disconnectRemoteSourcesFromMixer() {
    const mix = activeAudioMix;
    if (!mix || !mix.remoteSources) return;
    for (const [id, entry] of Array.from(mix.remoteSources.entries())) {
      try { entry.src.disconnect(); } catch (_) {}
      mix.remoteSources.delete(id);
    }
  }

  function attachRemoteTrackToMixer(track) {
    if (!track || track.kind !== 'audio' || track.readyState !== 'live') return;
    if (localOwnedTrackIds.has(track.id)) return;
    const mix = activeAudioMix;
    if (!mix || !mix.ctx || mix.ctx.state === 'closed' || !mix.remoteSumGain || !mix.remoteSources) return;
    if (mix.remoteSources.has(track.id)) return;
    try {
      const src = mix.ctx.createMediaStreamSource(new MediaStream([track]));
      src.connect(mix.remoteSumGain);
      mix.remoteSources.set(track.id, { track, src });
    } catch (_) {}
  }

  function registerRemoteAudioTrack(track) {
    if (!track || track.kind !== 'audio' || track.readyState !== 'live') return;
    if (localOwnedTrackIds.has(track.id)) return;
    if (!remoteAudioTracks.has(track.id)) {
      remoteAudioTracks.set(track.id, track);
      try {
        track.addEventListener('ended', () => {
          remoteAudioTracks.delete(track.id);
          detachRemoteTrackFromMixer(track.id);
        }, { once: true });
      } catch (_) {}
    }
    if (isDuckingWanted()) {
      attachRemoteTrackToMixer(track);
    }
  }

  function pruneClosedPeerConnections() {
    for (const pc of Array.from(activePeerConnections)) {
      if (!pc || pc.signalingState === 'closed' || pc.connectionState === 'closed' || pc.iceConnectionState === 'closed') {
        activePeerConnections.delete(pc);
      }
    }
  }

  async function resolvePhysicalHeadphoneSinkId(labelHint) {
    const want = String(labelHint || '').trim().toLowerCase();
    if (!want) return '';
    if (cachedPhysicalSinkId && cachedPhysicalSinkLabel === want) return cachedPhysicalSinkId;
    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') return '';
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      const exact = devs.find((d) => String(d.label || '').trim().toLowerCase() === want);
      const partial = exact || devs.find((d) => String(d.label || '').toLowerCase().includes(want) && !/voicemeeter|cable|fxsound|virtual/i.test(d.label || ''));
      if (partial && partial.deviceId && partial.deviceId !== 'default') {
        cachedPhysicalSinkId = partial.deviceId;
        cachedPhysicalSinkLabel = want;
        return partial.deviceId;
      }
    } catch (_) {}
    return '';
  }

  function tryApplyVaioBypassSink(el) {
    if (!el || el.__spInternal || typeof el.setSinkId !== 'function') return;
    if (!splitCam.enabled || !splitCam.includeAudio || !splitCam.antiEcho || !splitCam.mixerRunning || !isLoopbackAudioMode()) return;
    if (!splitCam.physicalHeadphoneLabel) return;
    if (observedRemoteMediaEls.has(el)) return;
    observedRemoteMediaEls.add(el);
    resolvePhysicalHeadphoneSinkId(splitCam.physicalHeadphoneLabel).then((sinkId) => {
      if (!sinkId) return;
      el.setSinkId(sinkId).then(() => {
        splitCam.vaioBypassed = true;
      }).catch(() => {});
    }).catch(() => {});
  }

  function inspectMediaElementForRemoteAudio(el) {
    if (!el || el.__spInternal || !splitCam.enabled || !splitCam.includeAudio || isDiscordWebHost()) return;
    if (el === splitCam.video || el === splitCam.audioPump) return;
    if (activeVideoComp && el === activeVideoComp.rawVideo) return;
    if (el.muted || el.volume === 0) return;
    const srcObj = el.srcObject;
    if (!srcObj || typeof srcObj.getAudioTracks !== 'function') return;
    const aTracks = srcObj.getAudioTracks();
    let foundRemote = false;
    for (let i = 0; i < aTracks.length; i++) {
      const t = aTracks[i];
      if (t && t.readyState === 'live' && !localOwnedTrackIds.has(t.id)) {
        registerRemoteAudioTrack(t);
        foundRemote = true;
      }
    }
    if (foundRemote) {
      tryApplyVaioBypassSink(el);
    }
  }

  function syncRemoteTracksToMixer() {
    if (!isDuckingWanted()) return;
    const mix = activeAudioMix;

    for (const [id, t] of Array.from(remoteAudioTracks.entries())) {
      if (!t || t.readyState !== 'live' || localOwnedTrackIds.has(id)) {
        remoteAudioTracks.delete(id);
        detachRemoteTrackFromMixer(id);
      }
    }
    if (mix && mix.remoteSources) {
      for (const [id, entry] of Array.from(mix.remoteSources.entries())) {
        if (!entry || !entry.track || entry.track.readyState !== 'live' || localOwnedTrackIds.has(id)) {
          detachRemoteTrackFromMixer(id);
        }
      }
    }

    pruneClosedPeerConnections();
    for (const pc of activePeerConnections) {
      try {
        if (typeof pc.getReceivers === 'function') {
          const receivers = pc.getReceivers();
          for (let i = 0; i < receivers.length; i++) {
            const t = receivers[i] && receivers[i].track;
            if (t && t.kind === 'audio' && t.readyState === 'live') {
              registerRemoteAudioTrack(t);
            }
          }
        }
      } catch (_) {}
    }

    try {
      const mediaEls = document.querySelectorAll('video, audio');
      for (let i = 0; i < mediaEls.length; i++) {
        inspectMediaElementForRemoteAudio(mediaEls[i]);
      }
    } catch (_) {}

    for (const t of remoteAudioTracks.values()) {
      attachRemoteTrackToMixer(t);
    }
  }

  function runAudioDuckTick() {
    if (!isDuckingWanted()) {
      stopAudioDucker();
      return;
    }
    const mix = activeAudioMix;
    if (mix.ctx.state !== 'running') return;

    audioDuckDomScanCounter++;
    if (audioDuckDomScanCounter >= DUCK_CONFIG.domScanEveryTicks) {
      audioDuckDomScanCounter = 0;
      syncRemoteTracksToMixer();
    }

    const nowMs = nowMsFn();
    const loopbackMode = isLoopbackAudioMode();

    const remoteRms = (mix.remoteSources && mix.remoteSources.size > 0)
      ? sampleAnalyserRms(mix.remoteAnalyser, mix.remoteFloatBuf)
      : 0;

    const micGainVal = mix.micGain ? mix.micGain.gain.value : 1;
    const rawPostMicRms = micGainVal > 0.01 ? sampleAnalyserRms(mix.micAnalyser, mix.micFloatBuf) : 0;
    const micRms = micGainVal > 0.01 ? (rawPostMicRms / Math.max(0.25, micGainVal)) : 0;

    audioDuckState.remoteRms = remoteRms;
    audioDuckState.micRms = micRms;

    // 1. Far-End Stranger Echo Suppression (ONLY in system loopback modes)
    if (loopbackMode && splitCam.antiEcho !== false) {
      if (remoteRms >= DUCK_CONFIG.remoteOpenRms) {
        audioDuckState.remoteActive = true;
        audioDuckState.remoteHoldUntil = nowMs + DUCK_CONFIG.remoteHoldMs;
      } else if (audioDuckState.remoteActive) {
        if (remoteRms >= DUCK_CONFIG.remoteCloseRms) {
          audioDuckState.remoteHoldUntil = nowMs + DUCK_CONFIG.remoteHoldMs;
        } else if (nowMs >= audioDuckState.remoteHoldUntil) {
          audioDuckState.remoteActive = false;
        }
      }
    } else {
      audioDuckState.remoteActive = false;
      audioDuckState.remoteHoldUntil = 0;
    }

    // 2. Self Double-Voice Protection (Mic / Voice Changer / Soundboard Priority Ducking)
    if (splitCam.doubleVoiceGuard !== false) {
      if (micRms >= DUCK_CONFIG.micOpenRms) {
        audioDuckState.micActive = true;
        audioDuckState.micHoldUntil = nowMs + DUCK_CONFIG.micHoldMs;
      } else if (audioDuckState.micActive) {
        if (micRms >= DUCK_CONFIG.micCloseRms) {
          audioDuckState.micHoldUntil = nowMs + DUCK_CONFIG.micHoldMs;
        } else if (nowMs >= audioDuckState.micHoldUntil) {
          audioDuckState.micActive = false;
        }
      }
    } else {
      audioDuckState.micActive = false;
      audioDuckState.micHoldUntil = 0;
    }

    // 3. Arbitrate target duck gain (Math.min prevents over-stacking; Remote Echo Kill overrides Mic Priority)
    const farEndTarget = audioDuckState.remoteActive ? DUCK_CONFIG.remoteDuckGain : 1.0;
    const nearEndTarget = audioDuckState.micActive
      ? (loopbackMode ? DUCK_CONFIG.micDuckGainLoopback : DUCK_CONFIG.micDuckGainDevice)
      : 1.0;
    const targetGain = Math.min(farEndTarget, nearEndTarget);
    const reason = audioDuckState.remoteActive ? 'remote' : (audioDuckState.micActive ? 'mic' : 'none');

    const prevTarget = audioDuckState.lastTargetGain;
    if (Math.abs(targetGain - prevTarget) > 0.0005) {
      const isAttack = targetGain < prevTarget;
      const tau = isAttack
        ? (reason === 'remote' ? DUCK_CONFIG.remoteAttackTau : DUCK_CONFIG.micAttackTau)
        : (prevTarget <= DUCK_CONFIG.remoteDuckGain + 0.005 ? DUCK_CONFIG.remoteReleaseTau : DUCK_CONFIG.micReleaseTau);
      setDuckGainSmooth(mix, targetGain, tau);
    }

    audioDuckState.reason = reason;
    audioDuckState.currentGain = mix.cohostDuckGain.gain.value;
  }

  function startAudioDucker() {
    if (!isDuckingWanted()) return;
    syncRemoteTracksToMixer();
    if (audioDuckTimerId !== null) return;
    audioDuckDomScanCounter = 0;
    audioDuckTimerId = setInterval(runAudioDuckTick, DUCK_CONFIG.tickMs);
  }

  function stopAudioDucker() {
    if (audioDuckTimerId !== null) {
      clearInterval(audioDuckTimerId);
      audioDuckTimerId = null;
    }
    audioDuckState.remoteActive = false;
    audioDuckState.micActive = false;
    audioDuckState.remoteHoldUntil = 0;
    audioDuckState.micHoldUntil = 0;
    audioDuckState.remoteRms = 0;
    audioDuckState.micRms = 0;
    audioDuckState.reason = 'none';
    audioDuckState.currentGain = 1.0;
    if (activeAudioMix && activeAudioMix.cohostDuckGain) {
      setDuckGainSmooth(activeAudioMix, 1.0, 0.02);
    } else {
      audioDuckState.lastTargetGain = 1.0;
    }
    disconnectRemoteSourcesFromMixer();
  }

  function syncAudioDuckerState() {
    if (isDuckingWanted()) {
      startAudioDucker();
    } else {
      stopAudioDucker();
    }
  }

  function observePeerConnection(pc) {
    if (!pc || isDiscordWebHost()) return;
    pruneClosedPeerConnections();
    activePeerConnections.add(pc);

    const onTrack = (ev) => {
      try {
        const track = ev && ev.track;
        if (track && track.kind === 'audio') {
          registerRemoteAudioTrack(track);
        }
      } catch (_) {}
    };

    const onStateChange = () => {
      if (pc.signalingState === 'closed' || pc.connectionState === 'closed' || pc.iceConnectionState === 'closed') {
        activePeerConnections.delete(pc);
        try {
          if (typeof pc.getReceivers === 'function') {
            for (const r of pc.getReceivers()) {
              if (r && r.track && r.track.id) {
                remoteAudioTracks.delete(r.track.id);
                detachRemoteTrackFromMixer(r.track.id);
              }
            }
          }
        } catch (_) {}
      }
    };

    pc.addEventListener('track', onTrack);
    pc.addEventListener('connectionstatechange', onStateChange);
    pc.addEventListener('iceconnectionstatechange', onStateChange);
  }

  (function installRemoteAudioObserver() {
    try {
      const OrigRTCPeerConnection = window.RTCPeerConnection;
      if (typeof OrigRTCPeerConnection === 'function') {
        const PatchedRTCPeerConnection = new Proxy(OrigRTCPeerConnection, {
          construct(target, args, newTarget) {
            const pc = Reflect.construct(target, args, newTarget === PatchedRTCPeerConnection ? target : newTarget);
            try { observePeerConnection(pc); } catch (_) {}
            return pc;
          }
        });
        window.RTCPeerConnection = PatchedRTCPeerConnection;
        if (window.webkitRTCPeerConnection === OrigRTCPeerConnection) {
          window.webkitRTCPeerConnection = PatchedRTCPeerConnection;
        }
      }
    } catch (_) {}

    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('play', (ev) => {
        if (!splitCam.enabled || !splitCam.includeAudio || isDiscordWebHost()) return;
        const target = ev && ev.target;
        if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')) {
          inspectMediaElementForRemoteAudio(target);
        }
      }, true);
    }
  })();

  function ensureArSession() {
    if (!arSession && window.StreamPulseFaceAR && typeof window.StreamPulseFaceAR.createSession === 'function') {
      arSession = window.StreamPulseFaceAR.createSession();
    }
    return arSession;
  }

  function applyAudioMixerGains() {
    if (!activeAudioMix) return;
    try {
      if (activeAudioMix.ctx && activeAudioMix.ctx.state === 'suspended') {
        activeAudioMix.ctx.resume().catch(() => {});
      }
      if (activeAudioMix.micGain) {
        const mv = Number.isFinite(Number(splitCam.micVolume)) ? Number(splitCam.micVolume) : 100;
        activeAudioMix.micGain.gain.value = Math.max(0, Math.min(2.5, mv / 100));
      }
      if (activeAudioMix.cohostGain) {
        const cv = Number.isFinite(Number(splitCam.cohostVolume)) ? Number(splitCam.cohostVolume) : 125;
        activeAudioMix.cohostGain.gain.value = (splitCam.enabled && splitCam.includeAudio)
          ? Math.max(0, Math.min(2.5, cv / 100))
          : 0;
      }
      syncAudioDuckerState();
    } catch (_) {}
  }

  function ensureAudioContextResumed() {
    if (activeAudioMix && activeAudioMix.ctx && activeAudioMix.ctx.state === 'suspended') {
      activeAudioMix.ctx.resume().catch(() => {});
    }
  }
  window.addEventListener('pointerdown', ensureAudioContextResumed, true);
  window.addEventListener('keydown', ensureAudioContextResumed, true);

  function sampleAnalyserLevel(analyser, buf) {
    if (!analyser || !buf) return 0;
    try {
      analyser.getByteTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const d = (buf[i] - 128) / 128;
        sumSq += d * d;
      }
      return Math.min(1, Math.sqrt(sumSq / buf.length) * 5.2);
    } catch (_) {
      return 0;
    }
  }

  window.__spGetSplitCamAudioStatus = () => {
    const aSrc = splitCam.audioStream || splitCam.stream;
    const hasCohostTrack = Boolean(aSrc && aSrc.getAudioTracks && aSrc.getAudioTracks().some((t) => t.readyState === 'live'));
    const mix = activeAudioMix;
    const isLiveAudio = Boolean(splitCam.enabled && splitCam.includeAudio);
    const duckGain = isLiveAudio ? Number((audioDuckState.currentGain || 1).toFixed(3)) : 1;
    const echoDuckingDb = duckGain < 0.98 ? Math.round(20 * Math.log10(Math.max(duckGain, 0.001))) : 0;
    return {
      active: Boolean(splitCam.enabled),
      mixerReady: Boolean(mix && mix.ctx && mix.ctx.state !== 'closed'),
      hasCohostAudio: hasCohostTrack,
      audioMode: splitCam.audioMode || 'none',
      restrictOwnAudio: Boolean(splitCam.restrictOwnAudio),
      antiEcho: Boolean(splitCam.antiEcho),
      doubleVoiceGuard: Boolean(splitCam.doubleVoiceGuard),
      vaioBypassed: Boolean(splitCam.vaioBypassed),
      videoWidth: splitCam.video ? (splitCam.video.videoWidth || 0) : 0,
      videoHeight: splitCam.video ? (splitCam.video.videoHeight || 0) : 0,
      ctxState: mix && mix.ctx ? mix.ctx.state : 'none',
      micLevel: mix ? sampleAnalyserLevel(mix.micAnalyser, mix.micBuf) : 0,
      cohostLevel: mix && isLiveAudio ? sampleAnalyserLevel(mix.cohostAnalyser, mix.cohostBuf) : 0,
      remoteLevel: mix && isLiveAudio ? Math.min(1, audioDuckState.remoteRms * 5.2) : 0,
      remoteTrackCount: mix && mix.remoteSources ? mix.remoteSources.size : 0,
      duckGain,
      duckReason: isLiveAudio ? audioDuckState.reason : 'none',
      echoSuppressionLevel: isLiveAudio ? Math.max(0, Math.min(1, 1 - duckGain)) : 0,
      echoDuckingDb,
      camCount: splitCam.camCount,
      windowMode: splitCam.windowMode,
      autoDetect: Boolean(splitCam.autoDetect),
      detectedCount: splitCam.detectedCams.length,
      detectedCams: splitCam.detectedCams
    };
  };

  function attachCohostAudioPump(audioOnlyStream) {
    // CRITICAL (Chromium crbug 933677): getDisplayMedia loopback streams MUST also be attached to a muted <audio> element
    // so Chromium actively decodes and pumps PCM samples into AudioContext.createMediaStreamSource()!
    if (splitCam.audioPump) {
      try { splitCam.audioPump.pause(); splitCam.audioPump.srcObject = null; splitCam.audioPump.remove(); } catch (_) {}
      splitCam.audioPump = null;
    }
    if (!audioOnlyStream) return;
    try {
      const pump = document.createElement('audio');
      pump.__spInternal = true;
      pump.muted = true;
      pump.autoplay = true;
      pump.playsInline = true;
      pump.style.display = 'none';
      pump.srcObject = audioOnlyStream;
      if (document.body) document.body.appendChild(pump);
      pump.play().catch(() => {});
      splitCam.audioPump = pump;
    } catch (_) {}
  }

  function connectCohostAudioToMixer(displayOrAudioStream) {
    if (!activeAudioMix || !activeAudioMix.ctx || activeAudioMix.ctx.state === 'closed') return;
    const targetInput = activeAudioMix.cohostInput || activeAudioMix.cohostGain;
    if (!targetInput) return;
    try {
      if (activeAudioMix.cohostSource) {
        try { activeAudioMix.cohostSource.disconnect(); } catch (_) {}
        activeAudioMix.cohostSource = null;
      }
      const srcStream = splitCam.audioStream || displayOrAudioStream;
      const tracks = srcStream && srcStream.getAudioTracks ? srcStream.getAudioTracks().filter((t) => t.readyState === 'live') : [];
      if (tracks.length > 0) {
        trackLocalOwnedAudio(tracks[0]);
        const audioOnly = new MediaStream(tracks.slice(0, 1));
        attachCohostAudioPump(audioOnly);
        const src = activeAudioMix.ctx.createMediaStreamSource(audioOnly);
        src.connect(targetInput);
        activeAudioMix.cohostSource = src;
        if (activeAudioMix.ctx.state === 'suspended') activeAudioMix.ctx.resume().catch(() => {});
        applyAudioMixerGains();
      }
    } catch (_) {}
  }

  function stopSplitCamInternal() {
    splitCam.enabled = false;
    splitCam.audioMode = 'none';
    splitCam.restrictOwnAudio = false;
    splitCam.vaioBypassed = false;
    stopAudioDucker();
    if (splitCam.stream) {
      untrackLocalOwnedAudio(splitCam.stream.getAudioTracks ? splitCam.stream.getAudioTracks() : []);
      splitCam.stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      splitCam.stream = null;
    }
    if (splitCam.audioStream) {
      untrackLocalOwnedAudio(splitCam.audioStream.getAudioTracks ? splitCam.audioStream.getAudioTracks() : []);
      splitCam.audioStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      splitCam.audioStream = null;
    }
    if (splitCam.audioPump) {
      try { splitCam.audioPump.pause(); splitCam.audioPump.srcObject = null; splitCam.audioPump.remove(); } catch (_) {}
      splitCam.audioPump = null;
    }
    if (splitCam.video) {
      try { splitCam.video.pause(); splitCam.video.srcObject = null; splitCam.video.remove(); } catch (_) {}
      splitCam.video = null;
    }
    if (activeAudioMix && activeAudioMix.cohostSource) {
      try { activeAudioMix.cohostSource.disconnect(); } catch (_) {}
      activeAudioMix.cohostSource = null;
    }
    applyAudioMixerGains();
  }

  function releaseAllRawHardwareStreams() {
    stopSplitCamInternal();
    remoteAudioTracks.clear();
    activePeerConnections.clear();
    localOwnedTrackIds.clear();
    for (const s of Array.from(activeRawStreams)) {
      try { s.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} }); } catch (_) {}
      activeRawStreams.delete(s);
    }
    if (arSession) {
      try { arSession.detachAudio(); } catch (_) {}
    }
  }

  window.__spSetFaceFilterState = (next = {}) => {
    Object.assign(state, next);
  };

  window.__spTriggerFaceReaction = (type, nx = null, ny = null) => {
    const sess = ensureArSession();
    if (sess && typeof sess.triggerReaction === 'function') {
      sess.triggerReaction(type, nx, ny);
    }
  };

  function sanitizeCamBox(c, fallback) {
    const fb = fallback || DEFAULT_CAMS_NORMAL[0];
    const x = Math.max(0, Math.min(0.92, Number.isFinite(Number(c?.x)) ? Number(c.x) : fb.x));
    const y = Math.max(0, Math.min(0.92, Number.isFinite(Number(c?.y)) ? Number(c.y) : fb.y));
    const w = Math.max(0.08, Math.min(1 - x, Number.isFinite(Number(c?.w)) ? Number(c.w) : fb.w));
    const h = Math.max(0.08, Math.min(1 - y, Number.isFinite(Number(c?.h)) ? Number(c.h) : fb.h));
    return { x, y, w, h };
  }

  window.__spUpdateSplitCam = (cfg = {}) => {
    const rawCount = cfg.camCount !== undefined ? cfg.camCount : cfg.partnerCount;
    if (rawCount !== undefined) {
      const n = Number(rawCount);
      if (Number.isFinite(n)) splitCam.camCount = Math.max(1, Math.min(3, Math.round(n)));
    }
    if (cfg.layout) splitCam.layout = String(cfg.layout);
    const rawWinMode = cfg.windowMode !== undefined ? cfg.windowMode : cfg.windowType;
    if (rawWinMode !== undefined) {
      const nextMode = rawWinMode === 'popout' ? 'popout' : 'normal';
      if (nextMode !== splitCam.windowMode) {
        splitCam.windowMode = nextMode;
        splitCam.detectedCams = [];
        splitCam.detectMeta.lastTs = 0;
        splitCam.detectMeta.stableHits = 0;
      }
    }
    if (cfg.autoDetect !== undefined || cfg.autoScan !== undefined) {
      splitCam.autoDetect = Boolean(cfg.autoDetect !== undefined ? cfg.autoDetect : cfg.autoScan);
    }
    if (cfg.swapSides !== undefined) splitCam.swapSides = Boolean(cfg.swapSides);
    if (cfg.includeAudio !== undefined) splitCam.includeAudio = Boolean(cfg.includeAudio);
    if (cfg.audioDeviceId !== undefined) splitCam.audioDeviceId = String(cfg.audioDeviceId || '');
    if (cfg.audioLabel !== undefined) splitCam.audioLabel = String(cfg.audioLabel || '');
    if (cfg.micVolume !== undefined) splitCam.micVolume = Number(cfg.micVolume);
    if (cfg.cohostVolume !== undefined) splitCam.cohostVolume = Number(cfg.cohostVolume);
    if (cfg.antiEcho !== undefined || cfg.echoDucking !== undefined) {
      splitCam.antiEcho = Boolean(cfg.antiEcho !== undefined ? cfg.antiEcho : cfg.echoDucking);
    }
    if (cfg.doubleVoiceGuard !== undefined || cfg.micDucking !== undefined) {
      splitCam.doubleVoiceGuard = Boolean(cfg.doubleVoiceGuard !== undefined ? cfg.doubleVoiceGuard : cfg.micDucking);
    }
    if (cfg.mixerRunning !== undefined) splitCam.mixerRunning = Boolean(cfg.mixerRunning);
    if (cfg.physicalHeadphoneLabel !== undefined) splitCam.physicalHeadphoneLabel = String(cfg.physicalHeadphoneLabel || '');

    const boxArr = Array.isArray(cfg.cams) ? cfg.cams : (Array.isArray(cfg.slots) ? cfg.slots : null);
    if (boxArr && boxArr.length > 0) {
      for (let i = 0; i < 3; i++) {
        if (boxArr[i]) {
          splitCam.cams[i] = sanitizeCamBox(boxArr[i], splitCam.cams[i] || DEFAULT_CAMS_NORMAL[i]);
        }
      }
      splitCam.cropX = splitCam.cams[0].x;
      splitCam.cropY = splitCam.cams[0].y;
      splitCam.cropW = splitCam.cams[0].w;
      splitCam.cropH = splitCam.cams[0].h;
    } else {
      let legacyChanged = false;
      if (cfg.cropX !== undefined) { splitCam.cropX = Number(cfg.cropX); legacyChanged = true; }
      if (cfg.cropY !== undefined) { splitCam.cropY = Number(cfg.cropY); legacyChanged = true; }
      if (cfg.cropW !== undefined) { splitCam.cropW = Number(cfg.cropW); legacyChanged = true; }
      if (cfg.cropH !== undefined) { splitCam.cropH = Number(cfg.cropH); legacyChanged = true; }
      if (legacyChanged) {
        splitCam.cams[0] = sanitizeCamBox({ x: splitCam.cropX, y: splitCam.cropY, w: splitCam.cropW, h: splitCam.cropH }, splitCam.cams[0]);
      }
    }
    applyAudioMixerGains();
  };

  window.__spStartSplitCam = async (cfg = {}) => {
    window.__spUpdateSplitCam(cfg);
    if (splitCam.stream) {
      splitCam.stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      splitCam.stream = null;
    }
    if (splitCam.audioStream) {
      splitCam.audioStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      splitCam.audioStream = null;
    }
    if (splitCam.video) {
      try { splitCam.video.pause(); splitCam.video.srcObject = null; splitCam.video.remove(); } catch (_) {}
      splitCam.video = null;
    }
    try {
      const wantAudio = splitCam.includeAudio !== false;
      const useCustomAudioDev = wantAudio && Boolean(splitCam.audioDeviceId || splitCam.audioLabel);
      // CRITICAL: Disable browser AEC/NS/AGC on Discord loopback + enable restrictOwnAudio:true ("loopbackWithoutChrome")
      // so Windows captures pure 48kHz stereo Discord audio WITHOUT echoing the Ome.tv stranger back!
      const loopbackAudioConstraint = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        suppressLocalAudioPlayback: false,
        restrictOwnAudio: true
      };
      let dispStream = null;
      try {
        dispStream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: (wantAudio && !useCustomAudioDev) ? loopbackAudioConstraint : false
        });
      } catch (firstErr) {
        if (wantAudio && !useCustomAudioDev) {
          dispStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30 } },
            audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
          });
        } else {
          throw firstErr;
        }
      }
      if (!dispStream || !dispStream.getVideoTracks().length) {
        return { ok: false, error: 'Kein Video-Track vom gewählten Fenster erhalten.' };
      }

      // Optional dedicated audio input device for Discord (e.g. VoiceMeeter Aux / CABLE-B Output / Stereo Mix)
      let audioSourceStream = dispStream;
      let audioMode = 'none';
      let restrictOwnAudio = false;
      if (useCustomAudioDev && typeof window.__spCaptureCohostAudioDevice === 'function') {
        const customAudio = await window.__spCaptureCohostAudioDevice(splitCam.audioDeviceId, splitCam.audioLabel);
        if (customAudio && customAudio.getAudioTracks().length > 0) {
          splitCam.audioStream = customAudio;
          audioSourceStream = customAudio;
          audioMode = `device:${customAudio.getAudioTracks()[0].label || splitCam.audioLabel || 'Audio'}`;
          restrictOwnAudio = true;
        }
      } else if (wantAudio && dispStream.getAudioTracks().length > 0) {
        const aTrack = dispStream.getAudioTracks()[0];
        const aSet = aTrack.getSettings ? aTrack.getSettings() : {};
        restrictOwnAudio = Boolean(aSet.restrictOwnAudio || aSet.deviceId === 'loopbackWithoutChrome');
        audioMode = restrictOwnAudio ? 'loopbackWithoutChrome' : 'loopback';
      }

      splitCam.stream = dispStream;
      splitCam.audioMode = audioMode;
      splitCam.restrictOwnAudio = restrictOwnAudio;

      // Keep hidden video element inside DOM (2px x 2px) so Chromium NEVER throttles Discord window frame decoding!
      const v = document.createElement('video');
      v.__spInternal = true;
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;';
      v.srcObject = new MediaStream(dispStream.getVideoTracks());
      if (document.body) document.body.appendChild(v);
      await v.play().catch(() => {});
      splitCam.video = v;
      splitCam.enabled = true;
      splitCam.detectedCams = [];
      splitCam.detectMeta.lastTs = 0;
      splitCam.detectMeta.stableHits = 0;

      connectCohostAudioToMixer(audioSourceStream);
      applyAudioMixerGains();
      dispStream.getVideoTracks()[0].addEventListener('ended', stopSplitCamInternal);
      const hasAudio = Boolean(audioSourceStream && audioSourceStream.getAudioTracks().length > 0);
      return { ok: true, hasAudio, audioMode, restrictOwnAudio };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };

  window.__spStopSplitCam = () => {
    stopSplitCamInternal();
    return { ok: true };
  };

  function releaseOnlyPhysicalCameraTracks() {
    // Keep activeVideoComp ALIVE so __spSwitchWebviewCamera('', 'OBS Virtual Camera') can hot-swap seamlessly!
    if (activeVideoComp) activeVideoComp.swapping = true;
    for (const s of Array.from(activeRawStreams)) {
      try { s.getVideoTracks().forEach((t) => { try { t.stop(); } catch (_) {} }); } catch (_) {}
    }
    if (activeVideoComp && Array.isArray(activeVideoComp.videoTracks)) {
      activeVideoComp.videoTracks.forEach((t) => { try { t.stop(); } catch (_) {} });
      activeVideoComp.videoTracks = [];
    }
  }
  window.__spReleaseOnlyPhysicalCamera = releaseOnlyPhysicalCameraTracks;

  window.__spReleaseWebviewCamera = releaseAllRawHardwareStreams;
  window.addEventListener('pagehide', releaseAllRawHardwareStreams);
  window.addEventListener('beforeunload', releaseAllRawHardwareStreams);

  function drawCover(ctx, src, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (!src || !(sw > 0 && sh > 0 && dw > 0 && dh > 0)) return;
    const srcRatio = sw / sh;
    const dstRatio = dw / dh;
    let rx = sx, ry = sy, rw = sw, rh = sh;
    if (srcRatio > dstRatio) {
      rw = sh * dstRatio;
      rx = sx + (sw - rw) * 0.5;
    } else {
      rh = sw / dstRatio;
      ry = sy + (sh - rh) * 0.5;
    }
    ctx.drawImage(src, rx, ry, rw, rh, dx, dy, dw, dh);
  }

  function isActiveTrackStudioVirtualCam() {
    // Check ONLY the actual open video track label — never trust a stale flag!
    const lbl = activeVideoComp && activeVideoComp.videoTracks && activeVideoComp.videoTracks[0]
      ? String(activeVideoComp.videoTracks[0].label || '')
      : '';
    return /obs virtual camera/i.test(lbl);
  }

  // ==========================================================================
  // SMART 160x90 DISCORD MULTI-CAM TILE AUTO-DETECTOR (PRE-ALLOCATED, <1ms)
  // Detects 1, 2, or 3 active Discord partner camera tiles via 3 cues:
  // Chroma + Luma above stage backdrop + Spatial Texture + Temporal Motion
  // ==========================================================================
  const DET_W = 160;
  const DET_H = 90;
  const GRID_W = 80;
  const GRID_H = 45;
  let detCanvas = null;
  let detCtx = null;
  const detPrevLuma = new Uint8Array(DET_W * DET_H);
  let detHasPrev = false;
  const detGrid = new Uint8Array(GRID_W * GRID_H);
  const detGridClean = new Uint8Array(GRID_W * GRID_H);
  const detVisited = new Uint8Array(GRID_W * GRID_H);
  const detBfsQ = new Int16Array(GRID_W * GRID_H);

  function runSplitCamTileDetection(forceCommit = false) {
    const cv = splitCam.video;
    if (!cv || cv.readyState < 2 || !(cv.videoWidth > 0) || !(cv.videoHeight > 0)) {
      return { ok: false, count: 0, boxes: [], stageLeft: splitCam.detectMeta.stageLeft };
    }
    try {
      if (!detCanvas) {
        detCanvas = document.createElement('canvas');
        detCanvas.width = DET_W;
        detCanvas.height = DET_H;
        detCtx = detCanvas.getContext('2d', { willReadFrequently: true });
      }
      if (!detCtx) return { ok: false, count: 0, boxes: [], stageLeft: 0.18 };

      detCtx.drawImage(cv, 0, 0, DET_W, DET_H);
      const data = detCtx.getImageData(0, 0, DET_W, DET_H).data;

      // Determine stage ROI (excludes Discord left sidebar & top/bottom bars)
      const isPopout = splitCam.windowMode === 'popout';
      let roiLeft = isPopout ? 0.01 : 0.16;
      const roiRight = 0.99;
      const roiTop = isPopout ? 0.04 : 0.05;
      const roiBot = isPopout ? 0.92 : 0.90;

      // Refine sidebar gutter in standard Discord window (scan x = 12%..28% for dark stage transition)
      if (!isPopout) {
        const yMin = Math.floor(DET_H * 0.2);
        const yMax = Math.floor(DET_H * 0.8);
        for (let x = Math.floor(DET_W * 0.12); x <= Math.floor(DET_W * 0.28); x++) {
          let darkCnt = 0;
          let tot = 0;
          for (let y = yMin; y < yMax; y += 2) {
            const p = (y * DET_W + x) * 4;
            const lum = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
            if (lum <= 20) darkCnt++;
            tot++;
          }
          if (tot > 0 && darkCnt / tot > 0.68) {
            roiLeft = Math.max(0.14, x / DET_W);
            break;
          }
        }
      }
      splitCam.detectMeta.stageLeft = Number(roiLeft.toFixed(3));

      const gxMin = Math.max(0, Math.floor(roiLeft * GRID_W));
      const gxMax = Math.min(GRID_W - 1, Math.ceil(roiRight * GRID_W));
      const gyMin = Math.max(0, Math.floor(roiTop * GRID_H));
      const gyMax = Math.min(GRID_H - 1, Math.ceil(roiBot * GRID_H));

      // Estimate dark stage backdrop luminance along ROI border
      let bgSum = 0;
      let bgCnt = 0;
      for (let gx = gxMin; gx <= gxMax; gx++) {
        for (const gy of [gyMin, gyMax]) {
          const p = ((gy * 2) * DET_W + (gx * 2)) * 4;
          const lum = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
          if (lum < 48) { bgSum += lum; bgCnt++; }
        }
      }
      const bgLuma = bgCnt > 4 ? Math.min(28, bgSum / bgCnt) : 14;

      detGrid.fill(0);
      for (let gy = gyMin; gy <= gyMax; gy++) {
        const py = gy * 2;
        for (let gx = gxMin; gx <= gxMax; gx++) {
          const px = gx * 2;
          const idx0 = py * DET_W + px;
          const p0 = idx0 * 4;
          const r = data[p0], g = data[p0 + 1], b = data[p0 + 2];
          const lum = (r * 77 + g * 150 + b * 29) >> 8;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);

          const pR = p0 + 4;
          const lumR = (px + 1 < DET_W) ? ((data[pR] * 77 + data[pR + 1] * 150 + data[pR + 2] * 29) >> 8) : lum;
          const pD = p0 + DET_W * 4;
          const lumD = (py + 1 < DET_H) ? ((data[pD] * 77 + data[pD + 1] * 150 + data[pD + 2] * 29) >> 8) : lum;
          const edge = Math.abs(lum - lumR) + Math.abs(lum - lumD);

          const delta = detHasPrev ? Math.abs(lum - detPrevLuma[idx0]) : 0;
          detPrevLuma[idx0] = lum;

          // Exclude static Discord dark-grey UI chrome (#1e1f22 / #2b2d31 / #313338)
          const isStaticDiscordChrome = delta < 4 && chroma < 8 && edge < 8 && lum >= 24 && lum <= 58;
          if (!isStaticDiscordChrome && (chroma > 16 || lum > bgLuma + 16 || edge > 14 || delta > 7)) {
            detGrid[gy * GRID_W + gx] = 1;
          }
        }
      }
      detHasPrev = true;

      // 3x3 majority open pass to sever hairline tooltip/border bridges
      detGridClean.fill(0);
      for (let gy = gyMin + 1; gy < gyMax; gy++) {
        for (let gx = gxMin + 1; gx < gxMax; gx++) {
          const i = gy * GRID_W + gx;
          if (!detGrid[i]) continue;
          const n = detGrid[i - 1] + detGrid[i + 1] + detGrid[i - GRID_W] + detGrid[i + GRID_W]
            + detGrid[i - GRID_W - 1] + detGrid[i - GRID_W + 1] + detGrid[i + GRID_W - 1] + detGrid[i + GRID_W + 1];
          if (n >= 4) detGridClean[i] = 1;
        }
      }

      // BFS connected components
      detVisited.fill(0);
      const rawBoxes = [];
      const vw = cv.videoWidth;
      const vh = cv.videoHeight;

      for (let gy = gyMin; gy <= gyMax; gy++) {
        for (let gx = gxMin; gx <= gxMax; gx++) {
          const start = gy * GRID_W + gx;
          if (!detGridClean[start] || detVisited[start]) continue;
          let head = 0;
          let tail = 0;
          detBfsQ[tail++] = start;
          detVisited[start] = 1;
          let minX = gx, maxX = gx, minY = gy, maxY = gy, area = 0;

          while (head < tail) {
            const cur = detBfsQ[head++];
            const cx = cur % GRID_W;
            const cy = (cur / GRID_W) | 0;
            area++;
            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cy < minY) minY = cy;
            if (cy > maxY) maxY = cy;

            const nbrs = [
              cx > gxMin ? cur - 1 : -1,
              cx < gxMax ? cur + 1 : -1,
              cy > gyMin ? cur - GRID_W : -1,
              cy < gyMax ? cur + GRID_W : -1
            ];
            for (let k = 0; k < 4; k++) {
              const ni = nbrs[k];
              if (ni >= 0 && detGridClean[ni] && !detVisited[ni]) {
                detVisited[ni] = 1;
                detBfsQ[tail++] = ni;
              }
            }
          }

          const bw = (maxX - minX + 1) / GRID_W;
          const bh = (maxY - minY + 1) / GRID_H;
          const bx = minX / GRID_W;
          const by = minY / GRID_H;
          const fill = area / ((maxX - minX + 1) * (maxY - minY + 1));
          const realAr = (bw * vw) / Math.max(1, bh * vh);

          if (bw >= 0.14 && bh >= 0.16 && fill >= 0.42 && realAr >= 0.90 && realAr <= 2.45) {
            if (!(bw > 0.86 && bh > 0.80)) {
              const pad = 0.012;
              const x = Math.max(0, Math.min(0.92, bx + pad));
              const y = Math.max(0, Math.min(0.92, by + pad));
              const w = Math.max(0.10, Math.min(1 - x, bw - pad * 2));
              const h = Math.max(0.10, Math.min(1 - y, bh - pad * 2));
              rawBoxes.push({ x, y, w, h, area });
            }
          }
        }
      }

      // Keep top 3 largest valid camera tiles, sorted in deterministic reading order (row, then column)
      rawBoxes.sort((a, b) => b.area - a.area);
      const topBoxes = rawBoxes.slice(0, 3).map(({ x, y, w, h }) => ({
        x: Number(x.toFixed(3)),
        y: Number(y.toFixed(3)),
        w: Number(w.toFixed(3)),
        h: Number(h.toFixed(3))
      }));
      topBoxes.sort((a, b) => {
        const ra = Math.round(a.y / 0.14);
        const rb = Math.round(b.y / 0.14);
        return ra !== rb ? (ra - rb) : (a.x - b.x);
      });

      const nowTs = nowMsFn();
      splitCam.detectMeta.lastTs = nowTs;
      splitCam.detectMeta.count = topBoxes.length;

      if (topBoxes.length > 0) {
        if (forceCommit) {
          splitCam.detectedCams = topBoxes;
          splitCam.detectMeta.stableHits = 2;
        } else {
          const prev = splitCam.detectedCams;
          let moved = prev.length !== topBoxes.length;
          if (!moved) {
            for (let i = 0; i < topBoxes.length; i++) {
              if (Math.abs(topBoxes[i].x - prev[i].x) > 0.025 || Math.abs(topBoxes[i].y - prev[i].y) > 0.025
                || Math.abs(topBoxes[i].w - prev[i].w) > 0.025 || Math.abs(topBoxes[i].h - prev[i].h) > 0.025) {
                moved = true;
                break;
              }
            }
          }
          if (moved) {
            splitCam.detectMeta.stableHits = (splitCam.detectMeta.stableHits || 0) + 1;
            if (splitCam.detectMeta.stableHits >= 2 || prev.length === 0) {
              splitCam.detectedCams = topBoxes;
              splitCam.detectMeta.stableHits = 0;
            }
          } else {
            splitCam.detectMeta.stableHits = 0;
          }
        }
      }

      return {
        ok: topBoxes.length > 0,
        count: topBoxes.length,
        boxes: topBoxes,
        stageLeft: splitCam.detectMeta.stageLeft
      };
    } catch (_) {
      return { ok: false, count: 0, boxes: [], stageLeft: splitCam.detectMeta.stageLeft };
    }
  }

  window.__spDetectSplitCamTiles = (applyToManual = true) => {
    const res = runSplitCamTileDetection(true);
    if (applyToManual && res.ok && res.boxes.length > 0) {
      for (let i = 0; i < Math.min(3, res.boxes.length); i++) {
        splitCam.cams[i] = sanitizeCamBox(res.boxes[i], splitCam.cams[i]);
      }
      splitCam.cropX = splitCam.cams[0].x;
      splitCam.cropY = splitCam.cams[0].y;
      splitCam.cropW = splitCam.cams[0].w;
      splitCam.cropH = splitCam.cams[0].h;
    }
    return res;
  };
  window.__spAutoDetectSplitCamTiles = window.__spDetectSplitCamTiles;

  function resolveEffectiveLayout(camCount, layout) {
    if (layout === 'grid-auto') {
      if (camCount === 1) return 'side-by-side';
      if (camCount === 2) return 'trio-hero';
      return 'quad-2x2';
    }
    if (camCount === 1) return ['side-by-side', 'top-bottom', 'pip'].includes(layout) ? layout : 'side-by-side';
    if (camCount === 2) return ['trio-hero', 'trio-columns'].includes(layout) ? layout : 'trio-hero';
    return ['quad-2x2', 'quad-hero'].includes(layout) ? layout : 'quad-2x2';
  }

  function getPartnerCrop(idx) {
    const c = (splitCam.autoDetect && splitCam.detectedCams[idx]) || splitCam.cams[idx] || DEFAULT_CAMS_NORMAL[idx] || DEFAULT_CAMS_NORMAL[0];
    return sanitizeCamBox(c, DEFAULT_CAMS_NORMAL[idx] || DEFAULT_CAMS_NORMAL[0]);
  }

  function renderCompositeFrame(outCtx, selfCanvas, selfCtx, rawVideo, w, h) {
    // CRITICAL: Draw rawVideo directly into outCtx (zero redundant 1280x720 selfCanvas blit!)
    // Studio's 478-point MediaPipe 3D Virtual-Cam ("OBS Virtual Camera") already renders all 104 3D filters pixel-accurately!
    const hasSelf = rawVideo && rawVideo.readyState >= 2 && rawVideo.videoWidth > 0;
    const rw = hasSelf ? rawVideo.videoWidth : 0;
    const rh = hasSelf ? rawVideo.videoHeight : 0;

    // 1. If Discord Co-Host Split-Cam is OFF, draw self video directly 1:1
    if (!splitCam.enabled || !splitCam.video || splitCam.video.readyState < 2 || !(splitCam.video.videoWidth > 0)) {
      if (hasSelf) {
        drawCover(outCtx, rawVideo, 0, 0, rw, rh, 0, 0, w, h);
      }
      return;
    }

    // Periodic 160x90 tile auto-scan every 1500ms ONLY when autoDetect is enabled (<1ms budget!)
    if (splitCam.autoDetect && (nowMsFn() - (splitCam.detectMeta.lastTs || 0)) >= 1500) {
      runSplitCamTileDetection(false);
    }

    const cv = splitCam.video;
    const vw = cv.videoWidth;
    const vh = cv.videoHeight;
    const drawSelf = (dx, dy, dw, dh) => {
      if (hasSelf) drawCover(outCtx, rawVideo, 0, 0, rw, rh, dx, dy, dw, dh);
    };
    const drawPartner = (slotIdx, dx, dy, dw, dh) => {
      const r = getPartnerCrop(slotIdx);
      drawCover(outCtx, cv, r.x * vw, r.y * vh, r.w * vw, r.h * vh, dx, dy, dw, dh);
    };

    outCtx.fillStyle = '#07080d';
    outCtx.fillRect(0, 0, w, h);

    const effCount = (splitCam.autoDetect && splitCam.detectedCams.length >= 1)
      ? Math.max(1, Math.min(3, splitCam.detectedCams.length))
      : Math.max(1, Math.min(3, Number(splitCam.camCount) || 1));
    const effLayout = resolveEffectiveLayout(effCount, splitCam.layout);
    const halfW = Math.floor(w / 2);
    const halfH = Math.floor(h / 2);

    if (effLayout === 'quad-2x2') {
      // 3 Discord Partners + You in crisp 2x2 Quad Grid!
      if (splitCam.swapSides) {
        drawPartner(0, 0, 0, halfW, halfH);
        drawSelf(halfW, 0, w - halfW, halfH);
        drawPartner(2, 0, halfH, halfW, h - halfH);
        drawPartner(1, halfW, halfH, w - halfW, h - halfH);
      } else {
        drawSelf(0, 0, halfW, halfH);
        drawPartner(0, halfW, 0, w - halfW, halfH);
        drawPartner(1, 0, halfH, halfW, h - halfH);
        drawPartner(2, halfW, halfH, w - halfW, h - halfH);
      }
      outCtx.fillStyle = '#9146ff';
      outCtx.fillRect(halfW - 1, 0, 2, h);
      outCtx.fillRect(0, halfH - 1, w, 2);
    } else if (effLayout === 'quad-hero') {
      // You Large (56%) + 3 Discord Partners stacked vertically!
      const heroW = Math.floor(w * 0.56);
      const stackW = w - heroW;
      const r1 = Math.floor(h / 3);
      const r2 = Math.floor((h * 2) / 3);
      if (splitCam.swapSides) {
        drawPartner(0, 0, 0, stackW, r1);
        drawPartner(1, 0, r1, stackW, r2 - r1);
        drawPartner(2, 0, r2, stackW, h - r2);
        drawSelf(stackW, 0, heroW, h);
        outCtx.fillStyle = '#9146ff';
        outCtx.fillRect(stackW - 1, 0, 2, h);
        outCtx.fillRect(0, r1 - 1, stackW, 2);
        outCtx.fillRect(0, r2 - 1, stackW, 2);
      } else {
        drawSelf(0, 0, heroW, h);
        drawPartner(0, heroW, 0, stackW, r1);
        drawPartner(1, heroW, r1, stackW, r2 - r1);
        drawPartner(2, heroW, r2, stackW, h - r2);
        outCtx.fillStyle = '#9146ff';
        outCtx.fillRect(heroW - 1, 0, 2, h);
        outCtx.fillRect(heroW, r1 - 1, stackW, 2);
        outCtx.fillRect(heroW, r2 - 1, stackW, 2);
      }
    } else if (effLayout === 'trio-hero') {
      // You Left (50%) + 2 Discord Partners stacked Right!
      if (splitCam.swapSides) {
        drawPartner(0, 0, 0, halfW, halfH);
        drawPartner(1, 0, halfH, halfW, h - halfH);
        drawSelf(halfW, 0, w - halfW, h);
        outCtx.fillStyle = '#9146ff';
        outCtx.fillRect(halfW - 1, 0, 2, h);
        outCtx.fillRect(0, halfH - 1, halfW, 2);
      } else {
        drawSelf(0, 0, halfW, h);
        drawPartner(0, halfW, 0, w - halfW, halfH);
        drawPartner(1, halfW, halfH, w - halfW, h - halfH);
        outCtx.fillStyle = '#9146ff';
        outCtx.fillRect(halfW - 1, 0, 2, h);
        outCtx.fillRect(halfW, halfH - 1, w - halfW, 2);
      }
    } else if (effLayout === 'trio-columns') {
      // 3 Equal Vertical Columns (You + P1 + P2; swap puts You in Center!)
      const c1 = Math.floor(w / 3);
      const c2 = Math.floor((w * 2) / 3);
      if (splitCam.swapSides) {
        drawPartner(0, 0, 0, c1, h);
        drawSelf(c1, 0, c2 - c1, h);
        drawPartner(1, c2, 0, w - c2, h);
      } else {
        drawSelf(0, 0, c1, h);
        drawPartner(0, c1, 0, c2 - c1, h);
        drawPartner(1, c2, 0, w - c2, h);
      }
      outCtx.fillStyle = '#9146ff';
      outCtx.fillRect(c1 - 1, 0, 2, h);
      outCtx.fillRect(c2 - 1, 0, 2, h);
    } else if (effLayout === 'top-bottom') {
      if (splitCam.swapSides) {
        drawPartner(0, 0, 0, w, halfH);
        drawSelf(0, halfH, w, h - halfH);
      } else {
        drawSelf(0, 0, w, halfH);
        drawPartner(0, 0, halfH, w, h - halfH);
      }
      outCtx.fillStyle = '#9146ff';
      outCtx.fillRect(0, halfH - 1, w, 2);
    } else if (effLayout === 'pip') {
      drawSelf(0, 0, w, h);
      const pw = Math.round(w * 0.38);
      const ph = Math.round(h * 0.38);
      const px = splitCam.swapSides ? 14 : (w - pw - 14);
      const py = h - ph - 14;
      outCtx.save();
      outCtx.beginPath();
      outCtx.roundRect(px, py, pw, ph, 12);
      outCtx.clip();
      drawPartner(0, px, py, pw, ph);
      outCtx.restore();
      outCtx.strokeStyle = '#a855f7';
      outCtx.lineWidth = 3;
      outCtx.beginPath();
      outCtx.roundRect(px, py, pw, ph, 12);
      outCtx.stroke();
    } else {
      // Side-by-Side 50/50 Split-Cam (swappable Left/Right!)
      if (splitCam.swapSides) {
        drawPartner(0, 0, 0, halfW, h);
        drawSelf(halfW, 0, w - halfW, h);
      } else {
        drawSelf(0, 0, halfW, h);
        drawPartner(0, halfW, 0, w - halfW, h);
      }
      outCtx.fillStyle = '#9146ff';
      outCtx.fillRect(halfW - 1, 0, 2, h);
    }
  }

  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    const origGUM = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const origEnumDevices = typeof navigator.mediaDevices.enumerateDevices === 'function'
      ? navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices)
      : null;

    // When StreamPulse 3D-Cam (OBS Virtual Camera) is feeding Ome.tv, place it at index 0 of enumerateDevices()
    // so Ome.tv's own automatic camera picker selects the 478-point 3D filtered feed by default!
    if (origEnumDevices) {
      navigator.mediaDevices.enumerateDevices = async function () {
        const list = await origEnumDevices();
        const isDiscordWeb = /discord\.com/i.test(window.location.hostname || '');
        if (!isDiscordWeb && state.studioDirectFeed && Array.isArray(list)) {
          const obsVids = list.filter((d) => d.kind === 'videoinput' && /obs virtual camera/i.test(d.label || ''));
          if (obsVids.length) {
            const rest = list.filter((d) => !obsVids.includes(d));
            return [...obsVids, ...rest];
          }
        }
        return list;
      };
    }

    // CRITICAL: Chromium salts media deviceId hashes per-origin/partition!
    // Always resolve a camera hint (deviceId OR label like "OBS Virtual Camera") inside THIS webview's own origin!
    async function resolveLocalCameraId(deviceIdHint = '', labelHint = '') {
      try {
        const rawDevs = origEnumDevices ? await origEnumDevices() : await navigator.mediaDevices.enumerateDevices();
        const devs = rawDevs.filter((d) => d.kind === 'videoinput');
        if (!devs.length) return '';
        const wantLbl = String(labelHint || '').trim().toLowerCase();
        const preferObs = Boolean(state.studioDirectFeed || /obs virtual camera/i.test(wantLbl));
        // CRITICAL: When Studio 3D-Cam is active, ALWAYS match OBS Virtual Camera by label FIRST (never match a stale physical deviceId)!
        if (preferObs) {
          const obsCam = devs.find((d) => /obs virtual camera/i.test(String(d.label || '')));
          if (obsCam) return obsCam.deviceId;
        }
        if (wantLbl) {
          const exactLbl = devs.find((d) => String(d.label || '').trim().toLowerCase() === wantLbl);
          if (exactLbl) return exactLbl.deviceId;
          const partialLbl = devs.find((d) => String(d.label || '').toLowerCase().includes(wantLbl));
          if (partialLbl) return partialLbl.deviceId;
        }
        if (deviceIdHint && !preferObs) {
          const exactId = devs.find((d) => d.deviceId === deviceIdHint);
          if (exactId) return exactId.deviceId;
        }
      } catch (_) {}
      return '';
    }

    window.__spGetWebviewCameraStatus = () => {
      const track = activeVideoComp && activeVideoComp.videoTracks && activeVideoComp.videoTracks[0]
        ? activeVideoComp.videoTracks[0]
        : null;
      const lbl = track ? String(track.label || '') : '';
      return {
        active: Boolean(activeVideoComp && !activeVideoComp.stopped && track),
        label: lbl,
        readyState: track ? track.readyState : 'none',
        isStudio3dCam: /obs virtual camera/i.test(lbl),
        studioDirectFeed: Boolean(state.studioDirectFeed)
      };
    };

    async function resolveLocalAudioInputId(deviceIdHint = '', labelHint = '') {
      try {
        const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
        if (!devs.length) return { id: '', label: '' };
        if (deviceIdHint) {
          const exactId = devs.find((d) => d.deviceId === deviceIdHint);
          if (exactId) return { id: exactId.deviceId, label: exactId.label || '' };
        }
        const wantLbl = String(labelHint || '').trim().toLowerCase();
        if (wantLbl) {
          const exactLbl = devs.find((d) => String(d.label || '').trim().toLowerCase() === wantLbl);
          if (exactLbl) return { id: exactLbl.deviceId, label: exactLbl.label || '' };
          const partialLbl = devs.find((d) => String(d.label || '').toLowerCase().includes(wantLbl));
          if (partialLbl) return { id: partialLbl.deviceId, label: partialLbl.label || '' };
        }
      } catch (_) {}
      return { id: '', label: '' };
    }

    function buildOmeAudioConstraints(rawAudioConstraint, resolvedId, resolvedLabel) {
      const isVirtualBus = /cable output|voicemeeter|vb-audio|virtual/i.test(resolvedLabel || '');
      const base = (rawAudioConstraint && typeof rawAudioConstraint === 'object') ? { ...rawAudioConstraint } : {};
      if (resolvedId) base.deviceId = { ideal: resolvedId };
      if (isVirtualBus) {
        // CRITICAL: Disable Chromium AGC/NoiseSuppression on Voice Changer / Soundboard virtual cables so FX aren't butchered!
        base.echoCancellation = false;
        base.noiseSuppression = false;
        base.autoGainControl = false;
      }
      return base;
    }

    // Live Microphone Hot-Swap inside Ome.tv (routes Voice Changer + Soundboard CABLE Output / VoiceMeeter B1 into Ome.tv WITHOUT reload!)
    window.__spSwitchWebviewMic = async (deviceId = '', audioLabel = '') => {
      state.audioDeviceId = String(deviceId || '');
      state.audioLabel = String(audioLabel || '');
      if (!activeAudioMix || !activeAudioMix.ctx || activeAudioMix.ctx.state === 'closed') {
        return { ok: true, pending: true, label: state.audioLabel || 'Auto' };
      }
      try {
        const resolved = await resolveLocalAudioInputId(state.audioDeviceId, state.audioLabel);
        const ac = buildOmeAudioConstraints(true, resolved.id, resolved.label || state.audioLabel);
        const nextStream = await origGUM({ video: false, audio: ac });
        const nextTracks = nextStream.getAudioTracks();
        if (!nextTracks.length) return { ok: false, error: 'Kein Audio-Track' };

        const prevTracks = activeAudioMix.micTracks || [];
        untrackLocalOwnedAudio(prevTracks);
        nextTracks.forEach(trackLocalOwnedAudio);
        try { if (activeAudioMix.micSrc) activeAudioMix.micSrc.disconnect(); } catch (_) {}
        const newSrc = activeAudioMix.ctx.createMediaStreamSource(new MediaStream(nextTracks.slice(0, 1)));
        newSrc.connect(activeAudioMix.micGain);
        activeAudioMix.micSrc = newSrc;
        activeAudioMix.micTracks = nextTracks;
        prevTracks.forEach((t) => { try { t.stop(); } catch (_) {} });
        return { ok: true, label: nextTracks[0].label || resolved.label || 'Mikrofon' };
      } catch (err) {
        return { ok: false, error: err?.message || String(err) };
      }
    };

    // Live Camera Hot-Swap inside Ome.tv without reloading or ending the call!
    window.__spSwitchWebviewCamera = async (deviceId = '', cameraLabel = '') => {
      const wantObs = /obs virtual camera/i.test(String(cameraLabel || ''));
      state.cameraId = wantObs ? '' : String(deviceId || '');
      state.cameraLabel = String(cameraLabel || '');
      state.studioDirectFeed = wantObs;

      if (!activeVideoComp || activeVideoComp.stopped) {
        return { ok: true, pending: true };
      }
      // ZERO-COST NO-OP: If OBS Virtual Camera is ALREADY live & running, NEVER tear it down on filter clicks!
      const curTrack = activeVideoComp.videoTracks && activeVideoComp.videoTracks[0];
      if (wantObs && curTrack && curTrack.readyState === 'live' && /obs virtual camera/i.test(String(curTrack.label || ''))) {
        return { ok: true, alreadyActive: true, label: curTrack.label };
      }

      try {
        const localId = await resolveLocalCameraId(state.cameraId, state.cameraLabel);
        // CRITICAL: Mark swapping=true BEFORE stopping old tracks so 'ended' NEVER kills activeVideoComp!
        activeVideoComp.swapping = true;
        const oldTracks = activeVideoComp.videoTracks || [];
        oldTracks.forEach((t) => { try { t.stop(); } catch (_) {} });
        activeVideoComp.videoTracks = [];

        const vc = localId
          ? { deviceId: { exact: localId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 } };
        let nextStream = null;
        try {
          nextStream = await origGUM({ video: vc, audio: false });
        } catch (firstErr) {
          // Fallback: ONLY prefer OBS Virtual Camera when Studio 3D-Cam is actually live!
          // Otherwise exclude OBS Virtual Camera so Ome.tv NEVER receives the blue OBS placeholder logo (auto-ban!)
          const rawDevs = origEnumDevices ? await origEnumDevices() : await navigator.mediaDevices.enumerateDevices();
          const devs = rawDevs.filter((d) => d.kind === 'videoinput' && !/meta quest|nvidia broadcast/i.test(d.label || '') && (state.studioDirectFeed || !/obs virtual camera/i.test(d.label || '')));
          if (state.studioDirectFeed) {
            devs.sort((a, b) => (/obs virtual camera/i.test(a.label || '') ? -1 : 0) - (/obs virtual camera/i.test(b.label || '') ? -1 : 0));
          }
          for (const d of devs) {
            try {
              nextStream = await origGUM({ video: { deviceId: { exact: d.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
              if (nextStream && nextStream.getVideoTracks().length) break;
            } catch (_) {}
          }
          if (!nextStream) throw firstErr;
        }
        const nextTracks = nextStream.getVideoTracks();
        if (!nextTracks.length) return { ok: false, error: 'Kein Video-Track' };

        activeVideoComp.videoTracks = nextTracks;
        activeVideoComp.swapping = false;
        activeRawStreams.add(nextStream);
        activeVideoComp.rawVideo.srcObject = new MediaStream(nextTracks);
        await activeVideoComp.rawVideo.play().catch(() => {});
        return { ok: true, label: nextTracks[0].label || 'Kamera' };
      } catch (err) {
        if (activeVideoComp) activeVideoComp.swapping = false;
        return { ok: false, error: err?.message || String(err) };
      }
    };

    window.__spCaptureCohostAudioDevice = async (deviceId = '', audioLabel = '') => {
      try {
        const resolved = await resolveLocalAudioInputId(deviceId, audioLabel);
        if (!resolved.id) return null;
        return await origGUM({
          video: false,
          audio: {
            deviceId: { exact: resolved.id },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
      } catch (_) {
        return null;
      }
    };

    function cleanupPreviousAudioMix() {
      if (!activeAudioMix) return;
      stopAudioDucker();
      try { untrackLocalOwnedAudio(activeAudioMix.micTracks || []); } catch (_) {}
      try {
        if (activeAudioMix.dest && activeAudioMix.dest.stream) {
          untrackLocalOwnedAudio(activeAudioMix.dest.stream.getAudioTracks());
        }
      } catch (_) {}
      try { (activeAudioMix.micTracks || []).forEach((t) => { try { t.stop(); } catch (_) {} }); } catch (_) {}
      try { if (activeAudioMix.cohostSource) activeAudioMix.cohostSource.disconnect(); } catch (_) {}
      try { if (activeAudioMix.ctx && activeAudioMix.ctx.state !== 'closed') activeAudioMix.ctx.close(); } catch (_) {}
      activeAudioMix = null;
    }

    function createPersistentAudioMix(audioTracks) {
      // Reuse existing live AudioContext across Ome.tv Next/Skip so Discord Co-Host audio NEVER drops or clips!
      if (activeAudioMix && activeAudioMix.ctx && activeAudioMix.ctx.state !== 'closed' && activeAudioMix.dest) {
        const liveOut = activeAudioMix.dest.stream.getAudioTracks()[0];
        if (liveOut && liveOut.readyState === 'live') {
          try {
            const prevTracks = activeAudioMix.micTracks || [];
            untrackLocalOwnedAudio(prevTracks);
            audioTracks.forEach(trackLocalOwnedAudio);
            try { if (activeAudioMix.micSrc) activeAudioMix.micSrc.disconnect(); } catch (_) {}
            const newMicSrc = activeAudioMix.ctx.createMediaStreamSource(new MediaStream(audioTracks.slice(0, 1)));
            newMicSrc.connect(activeAudioMix.micGain);
            activeAudioMix.micSrc = newMicSrc;
            activeAudioMix.micTracks = audioTracks.slice();
            prevTracks.forEach((t) => { try { t.stop(); } catch (_) {} });
            if (activeAudioMix.ctx.state === 'suspended') activeAudioMix.ctx.resume().catch(() => {});
            applyAudioMixerGains();
            if (splitCam.enabled && (splitCam.audioStream || splitCam.stream) && !activeAudioMix.cohostSource) {
              connectCohostAudioToMixer(splitCam.audioStream || splitCam.stream);
            }
            const cloned = liveOut.clone();
            trackLocalOwnedAudio(cloned);
            return cloned;
          } catch (_) {}
        }
      }

      cleanupPreviousAudioMix();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const dest = ctx.createMediaStreamDestination();

      // Studio Broadcast Dynamics: Compressor + Brickwall Limiter (lets Discord boost up to 250% without clipping!)
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 14;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 2;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;
      compressor.connect(limiter);
      limiter.connect(dest);

      // Co-Host Chain: 12ms Lookahead Delay (beats echo transients!) -> Mono-Summed Vocal EQ -> User Gain -> DSP Anti-Echo Duck Gain!
      const cohostLookahead = typeof ctx.createDelay === 'function' ? ctx.createDelay(0.05) : null;
      if (cohostLookahead && cohostLookahead.delayTime) cohostLookahead.delayTime.value = 0.012;
      const cohostHp = ctx.createBiquadFilter();
      cohostHp.type = 'highpass';
      cohostHp.frequency.value = 85;
      try { cohostHp.channelCount = 1; cohostHp.channelCountMode = 'explicit'; } catch (_) {}
      const cohostPresence = ctx.createBiquadFilter();
      cohostPresence.type = 'peaking';
      cohostPresence.frequency.value = 3000;
      cohostPresence.Q.value = 1.1;
      cohostPresence.gain.value = 2.5;
      const cohostGain = ctx.createGain();
      const cohostDuckGain = ctx.createGain();
      cohostDuckGain.gain.value = 1.0;
      const cohostAnalyser = ctx.createAnalyser();
      cohostAnalyser.fftSize = 256;
      if (cohostLookahead) cohostLookahead.connect(cohostHp);
      cohostHp.connect(cohostPresence);
      cohostPresence.connect(cohostGain);
      cohostGain.connect(cohostDuckGain);
      cohostDuckGain.connect(cohostAnalyser);
      cohostDuckGain.connect(compressor);

      audioTracks.forEach(trackLocalOwnedAudio);
      const micSrc = ctx.createMediaStreamSource(new MediaStream(audioTracks.slice(0, 1)));
      const micGain = ctx.createGain();
      const micAnalyser = ctx.createAnalyser();
      micAnalyser.fftSize = 512;
      micAnalyser.smoothingTimeConstant = 0;
      micSrc.connect(micGain);
      micGain.connect(micAnalyser);
      micGain.connect(compressor);

      // Read-Only Far-End Stranger Voice Analyser (zero-gain sink -> ctx.destination forces Blink pull-graph, 100% isolated from dest!)
      const remoteSumGain = ctx.createGain();
      remoteSumGain.gain.value = 1.0;
      const remoteAnalyser = ctx.createAnalyser();
      remoteAnalyser.fftSize = 512;
      remoteAnalyser.smoothingTimeConstant = 0;
      const remoteSilentSink = ctx.createGain();
      remoteSilentSink.gain.value = 0;
      remoteSumGain.connect(remoteAnalyser);
      if (typeof remoteAnalyser.connect === 'function' && ctx.destination) {
        remoteAnalyser.connect(remoteSilentSink);
        remoteSilentSink.connect(ctx.destination);
      }

      const destTracks = dest.stream.getAudioTracks();
      destTracks.forEach(trackLocalOwnedAudio);

      activeAudioMix = {
        ctx, dest, compressor, limiter, micSrc, micTracks: audioTracks.slice(), micGain,
        cohostInput: cohostLookahead || cohostHp, cohostLookahead, cohostGain, cohostDuckGain, cohostSource: null,
        micAnalyser, cohostAnalyser,
        micBuf: new Uint8Array(micAnalyser.frequencyBinCount),
        cohostBuf: new Uint8Array(cohostAnalyser.frequencyBinCount),
        micFloatBuf: new Float32Array(micAnalyser.fftSize),
        remoteSumGain, remoteAnalyser, remoteSilentSink,
        remoteFloatBuf: new Float32Array(remoteAnalyser.fftSize),
        remoteSources: new Map()
      };
      audioDuckState.lastTargetGain = 1.0;
      applyAudioMixerGains();
      if (splitCam.enabled && (splitCam.audioStream || splitCam.stream)) {
        connectCohostAudioToMixer(splitCam.audioStream || splitCam.stream);
      }
      const outTrack = destTracks[0];
      if (!outTrack) return null;
      const clonedOut = outTrack.clone();
      trackLocalOwnedAudio(clonedOut);
      return clonedOut;
    }

    navigator.mediaDevices.getUserMedia = async function (constraints) {
      const isDiscordWeb = /discord\.com/i.test(window.location.hostname || '');
      const wantVideo = Boolean(constraints && constraints.video);
      const wantAudio = Boolean(constraints && constraints.audio);

      // CRITICAL: On Ome.tv Next/Skip, cleanly release our prior compositor BEFORE reopening hardware so Windows NEVER throws NotReadableError!
      if (wantVideo && !isDiscordWeb && activeVideoComp && !activeVideoComp.stopped) {
        try {
          activeVideoComp.stopped = true;
          if (activeVideoComp.timerId) clearInterval(activeVideoComp.timerId);
          if (activeVideoComp.rafId) cancelAnimationFrame(activeVideoComp.rafId);
          (activeVideoComp.videoTracks || []).forEach((t) => { try { t.stop(); } catch (_) {} });
          if (activeVideoComp.rawVideo) { activeVideoComp.rawVideo.pause(); activeVideoComp.rawVideo.srcObject = null; }
        } catch (_) {}
        activeVideoComp = null;
      }

      // Resolve BOTH camera AND microphone inside THIS webview's own origin by label!
      let effConstraints = constraints ? { ...constraints } : {};
      if (wantVideo && !isDiscordWeb) {
        const wantLabel = state.studioDirectFeed ? 'OBS Virtual Camera' : state.cameraLabel;
        const localId = await resolveLocalCameraId(state.studioDirectFeed ? '' : state.cameraId, wantLabel);
        if (localId) {
          const baseV = typeof constraints.video === 'object' ? { ...constraints.video } : {};
          delete baseV.facingMode;
          delete baseV.groupId;
          baseV.deviceId = { exact: localId };
          effConstraints.video = baseV;
        }
      }
      if (wantAudio && !isDiscordWeb && (state.audioDeviceId || state.audioLabel)) {
        const resolvedAudio = await resolveLocalAudioInputId(state.audioDeviceId, state.audioLabel);
        if (resolvedAudio.id) {
          effConstraints.audio = buildOmeAudioConstraints(constraints.audio, resolvedAudio.id, resolvedAudio.label || state.audioLabel);
        }
      }

      let stream;
      try {
        stream = await origGUM(effConstraints);
      } catch (firstErr) {
        if (!wantVideo) {
          // Audio-only fallback to default mic if virtual cable failed
          if (wantAudio) {
            try { stream = await origGUM({ audio: true, video: false }); } catch (_) { throw firstErr; }
          } else {
            throw firstErr;
          }
        } else {
          try {
            const rawDevs = origEnumDevices ? await origEnumDevices() : await navigator.mediaDevices.enumerateDevices();
            const devs = rawDevs.filter((d) => d.kind === 'videoinput');
            let recovered = null;
            const ordered = devs
              .filter((d) => !/meta quest|nvidia broadcast/i.test(d.label || '') && (state.studioDirectFeed || !/obs virtual camera/i.test(d.label || '')))
              .sort((a, b) => {
                if (!state.studioDirectFeed) return 0;
                const aObs = /obs virtual camera/i.test(a.label || '') ? -1 : 0;
                const bObs = /obs virtual camera/i.test(b.label || '') ? -1 : 0;
                return aObs - bObs;
              });
            for (const d of ordered) {
              try {
                const tryC = {
                  video: { deviceId: { exact: d.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
                  audio: wantAudio ? (effConstraints.audio || true) : false
                };
                recovered = await origGUM(tryC);
                if (recovered && recovered.getVideoTracks().length) break;
              } catch (_) {}
            }
            if (!recovered) throw firstErr;
            stream = recovered;
          } catch (_) {
            throw firstErr;
          }
        }
      }

      // POST-OPEN VERIFICATION (CRITICAL!):
      // Before the first getUserMedia() grant, Chromium hides device labels (""), so resolveLocalCameraId() couldn't find "OBS Virtual Camera"!
      // Now that origGUM() succeeded, labels ARE 100% unlocked -> if Ome.tv accidentally opened Depstech/NVIDIA Broadcast while 3D-Cam is active,
      // immediately swap the video track to OBS Virtual Camera BEFORE returning outStream to Ome.tv!
      if (wantVideo && !isDiscordWeb && state.studioDirectFeed && stream && stream.getVideoTracks().length > 0) {
        const openedLbl = String(stream.getVideoTracks()[0].label || '');
        if (!/obs virtual camera/i.test(openedLbl)) {
          try {
            const obsId = await resolveLocalCameraId('', 'OBS Virtual Camera');
            if (obsId) {
              const obsStream = await origGUM({ video: { deviceId: { exact: obsId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
              if (obsStream && obsStream.getVideoTracks().length > 0) {
                stream.getVideoTracks().forEach((t) => { try { t.stop(); stream.removeTrack(t); } catch (_) {} });
                obsStream.getVideoTracks().forEach((t) => stream.addTrack(t));
              }
            }
          } catch (_) {}
        }
      }

      // Handle audio-only getUserMedia cleanly through our persistent AudioMixer so Voice/Split-Cam hot-swap works too!
      if (!wantVideo) {
        if (!isDiscordWeb && stream.getAudioTracks().length > 0) {
          try {
            const mixedTrack = createPersistentAudioMix(stream.getAudioTracks());
            if (mixedTrack) return new MediaStream([mixedTrack]);
          } catch (_) {}
        }
        return stream;
      }
      // On Discord Web, leave native stream untouched unless user turned on Face-Filter or Split-Cam
      if (isDiscordWeb && !state.enabled && !splitCam.enabled) {
        activeRawStreams.add(stream);
        return stream;
      }

      try {
        const videoTracks = stream.getVideoTracks();
        if (!videoTracks.length) return stream;
        activeRawStreams.add(stream);

        const rawVideo = document.createElement('video');
        rawVideo.__spInternal = true;
        rawVideo.muted = true;
        rawVideo.playsInline = true;
        rawVideo.srcObject = new MediaStream(videoTracks);
        await rawVideo.play().catch(() => {});

        const origSettings = videoTracks[0].getSettings ? videoTracks[0].getSettings() : {};
        const w = Math.min(1280, Math.max(640, origSettings.width || 1280));
        const h = Math.min(720, Math.max(360, origSettings.height || 720));

        const outCanvas = document.createElement('canvas');
        outCanvas.width = w;
        outCanvas.height = h;
        const outCtx = outCanvas.getContext('2d');

        const selfCanvas = document.createElement('canvas');
        selfCanvas.width = w;
        selfCanvas.height = h;
        const selfCtx = selfCanvas.getContext('2d');

        const audioTracks = stream.getAudioTracks();
        const compHandle = { stopped: false, swapping: false, timerId: null, rafId: null, rawVideo, videoTracks };
        activeVideoComp = compHandle;

        const stopHardware = () => {
          if (compHandle.stopped || compHandle.swapping) return;
          compHandle.stopped = true;
          if (compHandle.timerId) clearInterval(compHandle.timerId);
          if (compHandle.rafId) cancelAnimationFrame(compHandle.rafId);
          rawVideo.pause();
          rawVideo.srcObject = null;
          (compHandle.videoTracks || []).forEach((t) => { try { t.stop(); } catch (_) {} });
          activeRawStreams.delete(stream);
          if (activeVideoComp === compHandle) activeVideoComp = null;
        };

        // Unthrottled 30 FPS interval keeps Ome.tv camera smooth even while you switch to Voice/Soundboard tabs!
        const renderTick = () => {
          if (compHandle.stopped) return;
          if (rawVideo.readyState >= 2) {
            renderCompositeFrame(outCtx, selfCanvas, selfCtx, rawVideo, w, h);
          }
        };
        renderTick();
        compHandle.timerId = setInterval(renderTick, 33);

        const outStream = outCanvas.captureStream(30);
        const outVideoTrack = outStream.getVideoTracks()[0];
        if (outVideoTrack) {
          const origGetSettings = outVideoTrack.getSettings ? outVideoTrack.getSettings.bind(outVideoTrack) : () => ({});
          outVideoTrack.getSettings = () => ({
            ...origSettings,
            ...origGetSettings(),
            width: w,
            height: h,
            frameRate: 30
          });
          outVideoTrack.applyConstraints = async () => {};
          const origStop = outVideoTrack.stop.bind(outVideoTrack);
          outVideoTrack.stop = () => {
            stopHardware();
            return origStop();
          };
          outVideoTrack.addEventListener('ended', stopHardware);
        }

        // Audio Mixing Pipeline: mixes Your Mic (or Voice Changer/Soundboard CABLE Output!) + Discord Co-Host Audio cleanly into Ome.tv!
        if (audioTracks.length > 0) {
          try {
            const mixedAudioTrack = createPersistentAudioMix(audioTracks);
            if (mixedAudioTrack) {
              // NOTE: Never tear down the shared persistent mixer on a single clone's stop() (Ome.tv stops old peer tracks on Next/Skip!)
              outStream.addTrack(mixedAudioTrack);
            } else {
              audioTracks.forEach((t) => outStream.addTrack(t));
            }
          } catch (_) {
            audioTracks.forEach((t) => outStream.addTrack(t));
          }
        }

        videoTracks[0].addEventListener('ended', stopHardware);
        return outStream;
      } catch (_) {
        return stream;
      }
    };
  }

  // ==========================================================================
  // UNIVERSAL STUDIO MUSIC BRIDGE + SEPARATE 0-200% WEBAUDIO BOOST AMP
  // Volume & Mute are 100% INDEPENDENT from the web app's own slider!
  // Zero random resets to 100%, smooth click-free gain & brickwall limiter!
  // ==========================================================================
  const musicAmp = {
    ctx: null,
    gainNode: null,
    limiter: null,
    wired: new WeakSet(),
    targetVolume: 85, // 0..200 (%)
    muted: false,
    hasAttachedAny: false
  };

  function getMusicAmpGain() {
    if (musicAmp.muted) return 0;
    const v = Number.isFinite(Number(musicAmp.targetVolume)) ? Number(musicAmp.targetVolume) : 85;
    return Math.max(0, Math.min(2.0, v / 100));
  }

  function applyMusicAmpGain() {
    if (!musicAmp.ctx || !musicAmp.gainNode) return;
    try {
      if (musicAmp.ctx.state === 'suspended') {
        musicAmp.ctx.resume().catch(() => {});
      }
      const target = getMusicAmpGain();
      const param = musicAmp.gainNode.gain;
      if (typeof param.setTargetAtTime === 'function' && musicAmp.ctx.state === 'running') {
        param.setTargetAtTime(target, musicAmp.ctx.currentTime, 0.015);
      } else {
        param.value = target;
      }
    } catch (_) {}
  }

  function isEligibleMusicElement(el) {
    if (!el || el.__spInternal) return false;
    if (el === splitCam.video || el === splitCam.audioPump) return false;
    if (activeVideoComp && el === activeVideoComp.rawVideo) return false;
    const h = String(window.location.hostname || '').toLowerCase();
    if (/ome\.tv|discord\.com/.test(h)) return false;
    return true;
  }

  function ensureMusicAmpAttached(media) {
    if (!isEligibleMusicElement(media)) return false;
    if (musicAmp.wired.has(media)) {
      applyMusicAmpGain();
      return true;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      if (!musicAmp.ctx || musicAmp.ctx.state === 'closed') {
        const ctx = new AudioCtx();
        const gainNode = ctx.createGain();
        gainNode.gain.value = getMusicAmpGain();
        // Soft brickwall limiter so 200% Boost stays crisp & punchy with ZERO digital clipping!
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.0;
        limiter.knee.value = 3;
        limiter.ratio.value = 16;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.06;
        gainNode.connect(limiter);
        limiter.connect(ctx.destination);
        musicAmp.ctx = ctx;
        musicAmp.gainNode = gainNode;
        musicAmp.limiter = limiter;
      }
      if (typeof musicAmp.ctx.createMediaElementSource !== 'function') return false;
      const src = musicAmp.ctx.createMediaElementSource(media);
      src.connect(musicAmp.gainNode);
      musicAmp.wired.add(media);
      musicAmp.hasAttachedAny = true;
      applyMusicAmpGain();
      return true;
    } catch (_) {
      return false;
    }
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('play', (ev) => {
      const target = ev && ev.target;
      if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO') && isEligibleMusicElement(target)) {
        const src = detectMediaSourceType();
        if (src === 'ytmusic' || src === 'youtube' || src === 'spotify') {
          ensureMusicAmpAttached(target);
        }
      }
    }, true);
  }
  if (typeof window.addEventListener === 'function') {
    const resumeAmp = () => {
      if (musicAmp.ctx && musicAmp.ctx.state === 'suspended') {
        musicAmp.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeAmp, true);
    window.addEventListener('keydown', resumeAmp, true);
  }

  function detectMediaSourceType() {
    const h = String(window.location.hostname || '').toLowerCase();
    if (/music\.youtube\.com/.test(h)) return 'ytmusic';
    if (/youtube\.com|youtu\.be/.test(h)) return 'youtube';
    if (/spotify\.com/.test(h)) return 'spotify';
    return 'web';
  }

  function findPrimaryMediaElement() {
    try {
      const list = Array.from(document.querySelectorAll('video, audio')).filter((el) => {
        if (!isEligibleMusicElement(el)) return false;
        return Boolean(el.currentSrc || el.src || el.srcObject || el.readyState > 0 || (el.duration && Number.isFinite(el.duration)));
      });
      if (!list.length) return null;
      return list.find((e) => !e.paused && !e.ended && e.readyState >= 2)
        || list.find((e) => Number.isFinite(e.duration) && e.duration > 0)
        || list[0];
    } catch (_) {
      return null;
    }
  }

  function readSiteMetadata(source) {
    let title = '';
    let artist = '';
    let artwork = '';
    try {
      const ms = navigator.mediaSession && navigator.mediaSession.metadata;
      if (ms) {
        if (ms.title) title = String(ms.title).trim();
        if (ms.artist) artist = String(ms.artist).trim();
        if (Array.isArray(ms.artwork) && ms.artwork.length) {
          const best = ms.artwork[ms.artwork.length - 1] || ms.artwork[0];
          if (best && best.src) artwork = String(best.src);
        }
      }
    } catch (_) {}

    try {
      if (source === 'ytmusic') {
        if (!title) title = (document.querySelector('ytmusic-player-bar .title.ytmusic-player-bar')?.textContent || '').trim();
        if (!artist) artist = (document.querySelector('ytmusic-player-bar .byline.ytmusic-player-bar')?.textContent || '').trim().split('•')[0].trim();
        if (!artwork) artwork = document.querySelector('ytmusic-player-bar img.image.ytmusic-player-bar')?.src || '';
      } else if (source === 'youtube') {
        if (!title) title = (document.querySelector('h1.ytd-watch-metadata yt-formatted-string, .ytp-title-link')?.textContent || '').trim();
        if (!artist) artist = (document.querySelector('#channel-name a, ytd-channel-name a')?.textContent || '').trim();
      } else if (source === 'spotify') {
        if (!title) title = (document.querySelector('[data-testid="context-item-info-title"]')?.textContent || '').trim();
        if (!artist) artist = (document.querySelector('[data-testid="context-item-info-subtitles"]')?.textContent || '').trim();
        if (!artwork) artwork = document.querySelector('[data-testid="cover-art-image"]')?.src || '';
      }
    } catch (_) {}

    if (!title && typeof document !== 'undefined' && document.title) {
      const cleaned = String(document.title).replace(/\s*[-–|]\s*(YouTube Music|YouTube|Spotify)\s*$/i, '').trim();
      if (cleaned && !/^(YouTube Music|YouTube|Spotify)$/i.test(cleaned)) title = cleaned;
    }
    return { title, artist, artwork };
  }

  window.__spMediaGetState = () => {
    const source = detectMediaSourceType();
    if (/ome\.tv/i.test(window.location.hostname || '')) {
      return { source: 'ometv', hasMedia: false, playing: false, title: '', artist: '', artwork: '', currentTime: 0, duration: 0, studioVolume: musicAmp.targetVolume, studioMuted: musicAmp.muted, boostActive: musicAmp.targetVolume > 100, ampAttached: false };
    }
    const media = findPrimaryMediaElement();
    const meta = readSiteMetadata(source);
    let playing = false;
    let currentTime = 0;
    let duration = 0;

    if (media) {
      playing = Boolean(!media.paused && !media.ended && media.readyState >= 2);
      currentTime = Number.isFinite(media.currentTime) ? media.currentTime : 0;
      duration = Number.isFinite(media.duration) ? media.duration : 0;
      if (playing && (source === 'ytmusic' || source === 'youtube' || source === 'spotify')) {
        ensureMusicAmpAttached(media);
      }
    } else if (source === 'ytmusic') {
      const ppBtn = document.querySelector('ytmusic-player-bar #play-pause-button');
      const aria = String(ppBtn?.getAttribute('aria-label') || ppBtn?.getAttribute('title') || '').toLowerCase();
      playing = /pause|pausieren/.test(aria);
    }

    return {
      source,
      hasMedia: Boolean(media || meta.title),
      playing,
      title: meta.title,
      artist: meta.artist,
      artwork: meta.artwork,
      currentTime,
      duration,
      studioVolume: musicAmp.targetVolume,
      studioMuted: musicAmp.muted,
      boostActive: musicAmp.targetVolume > 100,
      ampAttached: Boolean(media && musicAmp.wired.has(media))
    };
  };

  window.__spMediaControl = (action, value) => {
    const source = detectMediaSourceType();
    const media = findPrimaryMediaElement();
    const clickSel = (sels) => {
      for (const s of sels) {
        const el = document.querySelector(s);
        if (el && typeof el.click === 'function') { el.click(); return true; }
      }
      return false;
    };

    try {
      if (action === 'toggle') {
        if (source === 'ytmusic' && clickSel(['ytmusic-player-bar #play-pause-button', '#play-pause-button'])) return { ok: true };
        if (source === 'spotify' && clickSel(['[data-testid="control-button-playpause"]'])) return { ok: true };
        if (media) {
          ensureMusicAmpAttached(media);
          if (media.paused) media.play().catch(() => {});
          else media.pause();
          return { ok: true };
        }
        return { ok: false };
      }
      if (action === 'play') {
        if (media && media.paused) { ensureMusicAmpAttached(media); media.play().catch(() => {}); return { ok: true }; }
        if (source === 'ytmusic' && !window.__spMediaGetState().playing) clickSel(['ytmusic-player-bar #play-pause-button']);
        return { ok: true };
      }
      if (action === 'pause') {
        if (media && !media.paused) { media.pause(); return { ok: true }; }
        if (source === 'ytmusic' && window.__spMediaGetState().playing) clickSel(['ytmusic-player-bar #play-pause-button']);
        return { ok: true };
      }
      if (action === 'next') {
        if (source === 'ytmusic' && clickSel(['ytmusic-player-bar .next-button', '.next-button'])) return { ok: true };
        if (source === 'youtube' && clickSel(['.ytp-next-button'])) return { ok: true };
        if (source === 'spotify' && clickSel(['[data-testid="control-button-skip-forward"]'])) return { ok: true };
        return { ok: false };
      }
      if (action === 'prev') {
        if (media && media.currentTime > 4) { media.currentTime = 0; return { ok: true }; }
        if (source === 'ytmusic' && clickSel(['ytmusic-player-bar .previous-button', '.previous-button'])) return { ok: true };
        if (source === 'youtube' && clickSel(['.ytp-prev-button'])) return { ok: true };
        if (source === 'spotify' && clickSel(['[data-testid="control-button-skip-backward"]'])) return { ok: true };
        if (media) { media.currentTime = 0; return { ok: true }; }
        return { ok: false };
      }
      if (action === 'syncAmp') {
        if (value && typeof value === 'object') {
          if (Number.isFinite(Number(value.volume))) {
            musicAmp.targetVolume = Math.max(0, Math.min(200, Math.round(Number(value.volume))));
          }
          if (value.muted !== undefined) {
            musicAmp.muted = Boolean(value.muted);
          }
          if (media) ensureMusicAmpAttached(media);
          applyMusicAmpGain();
        }
        return { ok: true, volume: musicAmp.targetVolume, muted: musicAmp.muted };
      }
      if (action === 'volume') {
        // SEPARATE Studio 0-200% Boost Amp — NEVER modifies the web app's own volume slider!
        const vol = Math.max(0, Math.min(200, Math.round(Number(value))));
        if (Number.isFinite(vol)) {
          musicAmp.targetVolume = vol;
          if (vol > 0 && musicAmp.muted) musicAmp.muted = false;
          const attached = media ? ensureMusicAmpAttached(media) : false;
          applyMusicAmpGain();
          // Graceful fallback ONLY if WebAudio couldn't attach (e.g. non-MSE cross-origin audio)
          if (!attached && media && !musicAmp.hasAttachedAny) {
            media.volume = Math.max(0, Math.min(1, vol / 100));
            if (vol > 0 && media.muted) media.muted = false;
          }
          return { ok: true, volume: vol, boostActive: vol > 100, ampAttached: attached };
        }
        return { ok: false };
      }
      if (action === 'mute') {
        // SEPARATE Studio Mute — NEVER modifies the web app's own mute button!
        musicAmp.muted = value !== undefined ? Boolean(value) : !musicAmp.muted;
        const attached = media ? ensureMusicAmpAttached(media) : false;
        applyMusicAmpGain();
        if (!attached && media && !musicAmp.hasAttachedAny) {
          media.muted = musicAmp.muted;
        }
        return { ok: true, muted: musicAmp.muted, ampAttached: attached };
      }
      if (action === 'seek') {
        const sec = Number(value);
        if (media && Number.isFinite(sec) && Number.isFinite(media.duration) && media.duration > 0) {
          media.currentTime = Math.max(0, Math.min(media.duration, sec));
          return { ok: true, currentTime: media.currentTime };
        }
        return { ok: false };
      }
    } catch (_) {}
    return { ok: false };
  };
})();
