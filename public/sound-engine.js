// ==========================================================================
// STREAMPULSE - ULTRA WEB AUDIO SYNTHESIS & SOUNDBOARD ENGINE
// 100% Offline, Zero Delay, Studio Quality Synthesis for 35+ Sounds
// ==========================================================================

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.audioCache = new Map();
    this.volume = 0.8;
    this.activeAudios = new Set();
    this.activeSounds = new Map(); // soundId -> Set of { audio, stopFn }
    this.listeners = {
      start: new Set(),
      end: new Set(),
      stopAll: new Set()
    };

    // Main Audio Output Sink
    this.mainSinkId = 'default';
    this.outputDevices = new Map(); // deviceId -> { deviceId, label, groupId }
    this.localMonitorMode = 'auto'; // 'auto' | 'on' | 'off' — verhindert Doppelton bei VoiceMeeter / gleichem Gerät
    this.activeMixerState = null; // Live PC state: { running, voicemeeterRunning, cableMonitoredByMixer }
    this.lastTriggeredAt = new Map(); // soundId -> timestamp (anti-double-trigger guard)

    // Pro Studio Playback FX & Modes
    this.singlePlaybackMode = false; // true = Einzeln (stoppt vorherigen Sound), false = Überlappen
    this.fxMode = 'normal'; // 'normal' | 'slowed' | 'deep' | 'nightcore' | 'chipmunk'
    this.playbackRate = 1.0;

    // Discord & Virtual Audio Routing
    this.discordRoutingEnabled = false;
    this.discordSinkId = '';
    this.discordVolume = 0.8;
    this.discordGain = null;
    this.localSoundboardGain = null;
    this.discordStreamDest = null;
    this.discordAudioEl = null;
  }

  setOutputDevices(devices = []) {
    this.outputDevices.clear();
    if (Array.isArray(devices)) {
      devices.forEach((d) => {
        if (d && d.deviceId) {
          this.outputDevices.set(d.deviceId, {
            deviceId: d.deviceId,
            label: String(d.label || ''),
            groupId: String(d.groupId || '')
          });
        }
      });
    }
    this.updateDiscordBridge();
  }

  setLocalMonitorMode(mode = 'auto') {
    const clean = ['auto', 'on', 'off'].includes(mode) ? mode : 'auto';
    this.localMonitorMode = clean;
    this.updateDiscordBridge();
  }

  setActiveMixerState(state = null) {
    this.activeMixerState = state && typeof state === 'object' ? { ...state } : null;
    this.updateDiscordBridge();
  }

  setSinglePlaybackMode(enabled = false) {
    this.singlePlaybackMode = Boolean(enabled);
  }

  setSoundFxMode(mode = 'normal') {
    const rates = {
      normal: 1.0,
      slowed: 0.82,
      deep: 0.70,
      nightcore: 1.26,
      chipmunk: 1.52
    };
    this.fxMode = Object.hasOwn(rates, mode) ? mode : 'normal';
    this.playbackRate = rates[this.fxMode];
    // Apply live to any currently playing HTML audio elements
    this.activeAudios.forEach((a) => {
      try {
        if ('preservesPitch' in a) a.preservesPitch = this.fxMode === 'normal';
        if ('webkitPreservesPitch' in a) a.webkitPreservesPitch = this.fxMode === 'normal';
        a.playbackRate = this.playbackRate;
      } catch (_) {}
    });
  }

  isMixerAutoMonitoredDevice(sinkId) {
    if (!sinkId) return false;
    const dev = this.outputDevices.get(sinkId);
    const lbl = (dev && dev.label ? dev.label : '').toLowerCase();
    return /voicemeeter|vaio|aux input|banana|potato|wave link|sonar|goxlr|elgato/i.test(lbl);
  }

  isVirtualCableLabel(sinkId) {
    if (!sinkId) return false;
    const dev = this.outputDevices.get(sinkId);
    const lbl = (dev && dev.label ? dev.label : '').toLowerCase();
    return /cable input|cable in|vb-audio|virtual cable/i.test(lbl);
  }

  hasVirtualMixerSystem() {
    for (const dev of this.outputDevices.values()) {
      const lbl = (dev && dev.label ? dev.label : '').toLowerCase();
      if (/voicemeeter|wave link|sonar|goxlr/i.test(lbl)) return true;
    }
    return false;
  }

  isSamePhysicalOutput(mainSinkId, discordSinkId) {
    if (!discordSinkId || discordSinkId === 'default') return false;
    const mId = mainSinkId || 'default';
    if (mId === discordSinkId) return true;
    const mainDev = this.outputDevices.get(mId) || this.outputDevices.get('default');
    const discDev = this.outputDevices.get(discordSinkId);
    if (mainDev && discDev) {
      if (mainDev.groupId && discDev.groupId && mainDev.groupId === discDev.groupId) return true;
      const mLabel = (mainDev.label || '').replace(/^standard\s*-\s*|^default\s*-\s*/i, '').trim().toLowerCase();
      const dLabel = (discDev.label || '').replace(/^standard\s*-\s*|^default\s*-\s*/i, '').trim().toLowerCase();
      if (mLabel && dLabel && mLabel === dLabel) return true;
    }
    return false;
  }

  analyzeRouting(isSystem = false) {
    const isMainVirtual = this.isVirtualCable(this.mainSinkId);
    const localSink = (!isMainVirtual && this.mainSinkId && this.mainSinkId !== 'default' && this.isValidSinkId(this.mainSinkId))
      ? this.mainSinkId
      : '';

    let discordSink = (!isSystem && this.discordRoutingEnabled && this.discordSinkId && this.discordSinkId !== 'default')
      ? this.discordSinkId
      : '';
    if (!discordSink && !isSystem && isMainVirtual) {
      discordSink = this.mainSinkId;
    }
    const validDiscord = Boolean(discordSink && this.isValidSinkId(discordSink));

    if (isSystem || !validDiscord) {
      return { localSink, discordSink: '', playLocal: true, playDiscord: false, reason: 'local-only' };
    }

    const sameDevice = this.isSamePhysicalOutput(this.mainSinkId, discordSink);
    const isMixer = this.isMixerAutoMonitoredDevice(discordSink);
    const mixerHandlesCableMonitor = this.activeMixerState
      ? Boolean(this.activeMixerState.running && this.activeMixerState.cableMonitoredByMixer !== false)
      : this.hasVirtualMixerSystem();
    const isCableThroughMixer = this.isVirtualCableLabel(discordSink) && mixerHandlesCableMonitor;

    if (sameDevice) {
      return { localSink, discordSink, playLocal: false, playDiscord: true, reason: 'same-device-dedup' };
    }
    if (this.localMonitorMode === 'off') {
      return { localSink, discordSink, playLocal: false, playDiscord: true, reason: 'monitor-off' };
    }
    if (this.localMonitorMode === 'auto' && isMixer) {
      return { localSink, discordSink, playLocal: false, playDiscord: true, reason: 'mixer-auto-dedup' };
    }
    if (this.localMonitorMode === 'auto' && isCableThroughMixer) {
      return { localSink, discordSink, playLocal: false, playDiscord: true, reason: 'cable-via-mixer-dedup' };
    }
    return { localSink, discordSink, playLocal: true, playDiscord: true, reason: 'dual-synced' };
  }

  onSoundStart(fn) { if (typeof fn === 'function') this.listeners.start.add(fn); }
  onSoundEnd(fn) { if (typeof fn === 'function') this.listeners.end.add(fn); }
  onAllStop(fn) { if (typeof fn === 'function') this.listeners.stopAll.add(fn); }

  notifySoundStart(id) {
    if (!id) return;
    this.listeners.start.forEach((fn) => { try { fn(id); } catch (e) {} });
  }

  notifySoundEnd(id) {
    if (!id) return;
    this.listeners.end.forEach((fn) => { try { fn(id); } catch (e) {} });
  }

  notifyAllStop() {
    this.listeners.stopAll.forEach((fn) => { try { fn(); } catch (e) {} });
  }

  isSoundPlaying(soundId) {
    if (!soundId) return false;
    const entries = this.activeSounds.get(soundId);
    return Boolean(entries && entries.size > 0);
  }

  stopSound(soundId) {
    if (!soundId) return;
    const entries = this.activeSounds.get(soundId);
    if (entries) {
      entries.forEach((e) => {
        try {
          if (e.audio) {
            e.audio.pause();
            e.audio.currentTime = 0;
            this.activeAudios.delete(e.audio);
          }
          if (e.stopFn) {
            e.stopFn();
          }
        } catch (err) {}
      });
      this.activeSounds.delete(soundId);
    }
    this.notifySoundEnd(soundId);
  }

  stopAllSounds() {
    return this.stopAll();
  }

  stopAll() {
    this.activeSounds.forEach((entries, soundId) => {
      entries.forEach((e) => {
        try {
          if (e.audio) {
            e.audio.pause();
            e.audio.currentTime = 0;
          }
          if (e.stopFn) e.stopFn();
        } catch (err) {}
      });
      this.notifySoundEnd(soundId);
    });
    this.activeSounds.clear();

    this.activeAudios.forEach((a) => {
      try {
        a.pause();
        a.currentTime = 0;
      } catch (e) {}
    });
    this.activeAudios.clear();

    if (this.ctx && this.masterGain) {
      try {
        this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
        setTimeout(() => {
          if (this.masterGain && this.ctx) {
            this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
          }
        }, 80);
      } catch (e) {}
    }
    this.notifyAllStop();
  }

  isVirtualCable(sinkId) {
    if (!sinkId || sinkId === 'default') return false;
    if (this.discordSinkId && sinkId === this.discordSinkId) return true;
    if (typeof window !== 'undefined' && window.settings && window.settings.discordAudioDeviceId && sinkId === window.settings.discordAudioDeviceId) {
      return true;
    }
    return false;
  }

  isValidSinkId(sinkId) {
    if (!sinkId || sinkId === 'default') return false;
    if (typeof window !== 'undefined' && window.__validOutputDeviceIds instanceof Set && window.__validOutputDeviceIds.size > 0) {
      return window.__validOutputDeviceIds.has(sinkId);
    }
    return true;
  }

  safeSetSinkId(audioEl, sinkId, timeoutMs = 1500) {
    if (!audioEl || typeof audioEl.setSinkId !== 'function' || !this.isValidSinkId(sinkId)) {
      return Promise.resolve(false);
    }
    return Promise.race([
      audioEl.setSinkId(sinkId).then(() => true).catch(() => false),
      new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs))
    ]);
  }

  setMainSinkId(sinkId) {
    this.mainSinkId = String(sinkId || 'default');
    this.updateDiscordBridge();
  }

  setDiscordRouting(enabled, sinkId = null, volume = null) {
    this.discordRoutingEnabled = Boolean(enabled);
    if (sinkId !== null && sinkId !== undefined) {
      this.discordSinkId = String(sinkId);
    }
    if (volume !== null && volume !== undefined) {
      this.discordVolume = Math.max(0, Math.min(1.5, Number(volume) || 0.8));
    }
    this.updateDiscordBridge();
  }

  setDiscordSinkId(sinkId) {
    this.discordSinkId = String(sinkId || '');
    this.updateDiscordBridge();
  }

  setDiscordVolume(volume) {
    this.discordVolume = Math.max(0, Math.min(1.5, Number.isFinite(Number(volume)) ? Number(volume) : 0.8));
    this.updateDiscordBridge();
    this.activeAudios.forEach((a) => {
      if (a && a.__spBus === 'discord') {
        try { a.volume = Math.max(0, Math.min(1, this.discordVolume * (a.__spBoost || 1))); } catch (_) {}
      }
    });
  }

  updateDiscordBridge() {
    if (!this.ctx || !this.discordGain) return;

    const route = this.analyzeRouting(false);
    const hasDedicatedSink = route.playDiscord;

    // Anti-Doppelton für Synth-Sounds: wenn Discord-Routing aktiv ist und VoiceMeeter/gleiches Gerät
    // bereits auf den Kopfhörern landet, wird der lokale Synth-Zweig stumm geschaltet!
    if (this.localSoundboardGain) {
      this.localSoundboardGain.gain.setValueAtTime(route.playLocal ? 1.0 : 0.0, this.ctx.currentTime);
    }

    const targetGain = hasDedicatedSink ? Math.min(1.0, this.discordVolume) : 0;
    this.discordGain.gain.setValueAtTime(targetGain, this.ctx.currentTime);

    if (hasDedicatedSink && typeof this.ctx.createMediaStreamDestination === 'function') {
      if (!this.discordAudioEl) {
        this.discordAudioEl = new Audio();
        if (this.discordStreamDest) {
          this.discordAudioEl.srcObject = this.discordStreamDest.stream;
        }
      }
      this.safeSetSinkId(this.discordAudioEl, route.discordSink, 1500).then((ok) => {
        if (ok && this.discordAudioEl) {
          this.discordAudioEl.play().catch(() => {});
        }
      });
    } else if (this.discordAudioEl) {
      try {
        this.discordAudioEl.pause();
        this.discordAudioEl.srcObject = null;
      } catch (e) {}
      this.discordAudioEl = null;
    }
  }

  initContext() {
    if (!this.ctx || this.ctx.state === 'closed') {
      if (typeof window !== 'undefined' && window.__sharedAudioContext && window.__sharedAudioContext.state !== 'closed') {
        this.ctx = window.__sharedAudioContext;
      } else {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx({ latencyHint: 'interactive' });
          if (typeof window !== 'undefined') {
            window.__sharedAudioContext = this.ctx;
          }
        }
      }
      if (this.ctx) {
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
        this.masterGain.connect(this.ctx.destination);

        // Soundboard audio path (routes to Master Speakers via localSoundboardGain + Discord Virtual Cable)
        this.soundboardGain = this.ctx.createGain();
        this.soundboardGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
        this.localSoundboardGain = this.ctx.createGain();
        this.localSoundboardGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
        this.soundboardGain.connect(this.localSoundboardGain);
        this.localSoundboardGain.connect(this.masterGain);

        // System / Activity alert path (routes ONLY to Master Speakers, NEVER to Discord!)
        this.systemGain = this.ctx.createGain();
        this.systemGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
        this.systemGain.connect(this.masterGain);

        try {
          if (typeof this.ctx.createMediaStreamDestination === 'function') {
            this.discordStreamDest = this.ctx.createMediaStreamDestination();
            this.discordGain = this.ctx.createGain();
            this.soundboardGain.connect(this.discordGain);
            this.discordGain.connect(this.discordStreamDest);
            this.updateDiscordBridge();
          }
        } catch (bridgeErr) {
          console.warn('[SoundEngine] Discord Bridge Warning:', bridgeErr);
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(Number(vol)) ? Number(vol) : 0.8));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
    this.activeAudios.forEach((a) => {
      if (a && a.__spBus === 'local') {
        try { a.volume = Math.max(0, Math.min(1, this.volume * (a.__spBoost || 1))); } catch (_) {}
      }
    });
  }

  playSynth(type, soundId = null, options = {}) {
    const ctx = this.initContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sid = soundId || type;
    const isSystem = Boolean(options && (options.isSystem || options.sendToDiscord === false));
    const targetBus = isSystem ? (this.systemGain || this.masterGain) : (this.soundboardGain || this.masterGain);

    if (sid) {
      this.notifySoundStart(sid);
      if (!this.activeSounds.has(sid)) {
        this.activeSounds.set(sid, new Set());
      }
      const synthEntry = {
        audio: null,
        stopFn: () => {}
      };
      this.activeSounds.get(sid).add(synthEntry);
      setTimeout(() => {
        if (this.activeSounds.has(sid)) {
          const s = this.activeSounds.get(sid);
          s.delete(synthEntry);
          if (s.size === 0) {
            this.activeSounds.delete(sid);
            this.notifySoundEnd(sid);
          }
        }
      }, 1200);
    }

    switch (type) {
      case 'airhorn': {
        const freqs = [466.16, 466.16, 622.25, 466.16, 622.25, 466.16];
        const times = [0, 0.12, 0.24, 0.36, 0.48, 0.65];
        times.forEach((t, i) => {
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const gain = ctx.createGain();
          osc1.type = 'sawtooth';
          osc2.type = 'square';
          osc1.frequency.setValueAtTime(freqs[i], now + t);
          osc2.frequency.setValueAtTime(freqs[i] * 1.005, now + t);
          gain.gain.setValueAtTime(0.35, now + t);
          gain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.18);
          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(targetBus);
          osc1.start(now + t);
          osc2.start(now + t);
          osc1.stop(now + t + 0.18);
          osc2.stop(now + t + 0.18);
        });
        break;
      }

      case 'bruh': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(145, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.4);
        gain.gain.setValueAtTime(0.5, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.45);
        break;
      }

      case 'coin': {
        // 8-bit Mario Coin: B5 (988 Hz) -> E6 (1319 Hz)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(987.77, now);
        osc.frequency.setValueAtTime(1318.51, now + 0.08);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.setValueAtTime(0.3, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.45);
        break;
      }

      case '1up': {
        // Retro Level Up Arpeggio: E5, G5, E6, C6, D6, G6
        const notes = [659.25, 783.99, 1318.51, 1046.5, 1174.66, 1567.98];
        notes.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(f, now + idx * 0.07);
          gain.gain.setValueAtTime(0.25, now + idx * 0.07);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.15);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now + idx * 0.07);
          osc.stop(now + idx * 0.07 + 0.16);
        });
        break;
      }

      case 'laser': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1100, now);
        osc.frequency.exponentialRampToValueAtTime(80, now + 0.22);
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.23);
        break;
      }

      case 'explosion': {
        // Noise buffer + sub bass
        const bufferSize = ctx.sampleRate * 0.6;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(450, now);
        filter.frequency.exponentialRampToValueAtTime(40, now + 0.55);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.5, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(targetBus);
        noise.start(now);
        noise.stop(now + 0.6);
        break;
      }

      case 'fail': {
        // Sad trombone: D4, C#4, C4, B3 with pitch drop
        const notes = [293.66, 277.18, 261.63, 246.94];
        notes.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          const t = now + idx * 0.28;
          osc.frequency.setValueAtTime(f, t);
          if (idx === 3) {
            osc.frequency.linearRampToValueAtTime(f * 0.85, t + 0.6);
          }
          gain.gain.setValueAtTime(0.3, t);
          gain.gain.linearRampToValueAtTime(0.001, t + (idx === 3 ? 0.65 : 0.26));
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(t);
          osc.stop(t + (idx === 3 ? 0.65 : 0.27));
        });
        break;
      }

      case 'gg':
      case 'victory': {
        // Fanfare: C5, E5, G5, C6
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          const t = now + idx * 0.12;
          const dur = idx === 3 ? 0.6 : 0.15;
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.35, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(t);
          osc.stop(t + dur);
        });
        break;
      }

      case 'rimshot': {
        // Ba-Dum-Tss
        // Ba (Tom)
        const osc1 = ctx.createOscillator();
        const g1 = ctx.createGain();
        osc1.frequency.setValueAtTime(160, now);
        osc1.frequency.exponentialRampToValueAtTime(80, now + 0.1);
        g1.gain.setValueAtTime(0.4, now);
        g1.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc1.connect(g1);
        g1.connect(this.masterGain);
        osc1.start(now);
        osc1.stop(now + 0.12);

        // Dum
        const osc2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        osc2.frequency.setValueAtTime(120, now + 0.18);
        osc2.frequency.exponentialRampToValueAtTime(60, now + 0.28);
        g2.gain.setValueAtTime(0.4, now + 0.18);
        g2.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc2.connect(g2);
        g2.connect(this.masterGain);
        osc2.start(now + 0.18);
        osc2.stop(now + 0.3);

        // Tss (Cymbal noise)
        const bSize = ctx.sampleRate * 0.4;
        const b = ctx.createBuffer(1, bSize, ctx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < bSize; i++) d[i] = Math.random() * 2 - 1;
        const n = ctx.createBufferSource();
        n.buffer = b;
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.setValueAtTime(5000, now + 0.36);
        const g3 = ctx.createGain();
        g3.gain.setValueAtTime(0.35, now + 0.36);
        g3.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
        n.connect(f);
        f.connect(g3);
        g3.connect(this.masterGain);
        n.start(now + 0.36);
        n.stop(now + 0.76);
        break;
      }

      case 'bell': {
        // Doorbell: F#5 (740 Hz) -> D5 (587 Hz)
        const notes = [739.99, 587.33];
        notes.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          const t = now + idx * 0.38;
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.4, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(t);
          osc.stop(t + 0.86);
        });
        break;
      }

      case 'discord': {
        // Discord Ping: 440 Hz -> 880 Hz
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(880, now + 0.08);
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.setValueAtTime(0.35, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.4);
        break;
      }

      case 'money': {
        // Cha-Ching
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1800, now);
        osc.frequency.setValueAtTime(2400, now + 0.08);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.5);
        break;
      }

      case 'punch': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.exponentialRampToValueAtTime(30, now + 0.16);
        gain.gain.setValueAtTime(0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.18);
        break;
      }

      case 'alarm': {
        // Siren warble
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(600, now);
        osc.frequency.linearRampToValueAtTime(950, now + 0.2);
        osc.frequency.linearRampToValueAtTime(600, now + 0.4);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.45);
        break;
      }

      case 'vineboom': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(95, now);
        osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);
        gain.gain.setValueAtTime(0.8, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.9);
        break;
      }

      case 'hitmarker': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1800, now);
        osc.frequency.setValueAtTime(900, now + 0.04);
        gain.gain.setValueAtTime(0.4, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.09);
        break;
      }

      case 'bonk': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(130, now + 0.18);
        gain.gain.setValueAtTime(0.65, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.28);
        break;
      }

      case 'roblox': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.linearRampToValueAtTime(140, now + 0.16);
        gain.gain.setValueAtTime(0.5, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.18);
        break;
      }

      case 'metalgear': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(900, now);
        osc.frequency.setValueAtTime(1600, now + 0.05);
        gain.gain.setValueAtTime(0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.35);
        break;
      }

      case 'dingdong': {
        [659.25, 523.25].forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + i * 0.35);
          gain.gain.setValueAtTime(0.5, now + i * 0.35);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.35 + 0.8);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now + i * 0.35);
          osc.stop(now + i * 0.35 + 0.8);
        });
        break;
      }

      case 'quest': {
        const notes = [587.33, 739.99, 880, 1174.66];
        const times = [0, 0.12, 0.24, 0.38];
        notes.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + times[i]);
          gain.gain.setValueAtTime(0.4, now + times[i]);
          gain.gain.exponentialRampToValueAtTime(0.001, now + times[i] + (i === 3 ? 0.6 : 0.18));
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now + times[i]);
          osc.stop(now + times[i] + (i === 3 ? 0.6 : 0.18));
        });
        break;
      }

      case 'zelda': {
        const notes = [440, 466.16, 493.88, 523.25, 587.33, 659.25, 698.46, 783.99];
        notes.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + i * 0.08);
          gain.gain.setValueAtTime(0.35, now + i * 0.08);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.25);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now + i * 0.08);
          osc.stop(now + i * 0.08 + 0.25);
        });
        break;
      }

      case 'nani': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(800, now);
        osc.frequency.exponentialRampToValueAtTime(2400, now + 0.25);
        gain.gain.setValueAtTime(0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.4);
        break;
      }

      case 'uwu': {
        const freqs = [587.33, 880, 1174.66];
        freqs.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + i * 0.1);
          gain.gain.setValueAtTime(0.35, now + i * 0.1);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.3);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now + i * 0.1);
          osc.stop(now + i * 0.1 + 0.3);
        });
        break;
      }

      case 'hypetrain': {
        // Steam train whistle
        [523.25, 659.25].forEach((f) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, now);
          gain.gain.setValueAtTime(0.3, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now);
          osc.stop(now + 0.65);
        });
        break;
      }

      case 'subhorn': {
        [440, 554.37, 659.25].forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(f, now + i * 0.08);
          gain.gain.setValueAtTime(0.3, now + i * 0.08);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.45);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(now + i * 0.08);
          osc.stop(now + i * 0.08 + 0.45);
        });
        break;
      }

      case 'gong':
      case 'boxingbell': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1480, now);
        gain.gain.setValueAtTime(0.6, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 1.2);
        break;
      }

      case 'modhammer': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.exponentialRampToValueAtTime(45, now + 0.22);
        gain.gain.setValueAtTime(0.7, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.connect(gain);
        gain.connect(targetBus);
        osc.start(now);
        osc.stop(now + 0.35);
        break;
      }

      default: {
        // Unique deterministic multi-note synth signature based on soundId so NO two sounds ever sound the same!
        const seedStr = String(sid || type || 'chime');
        let h = 2166136261;
        for (let i = 0; i < seedStr.length; i++) {
          h ^= seedStr.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        const absH = Math.abs(h);
        const waveTypes = ['sine', 'triangle', 'sawtooth', 'square'];
        const wave = waveTypes[absH % waveTypes.length];
        const baseFreq = 220 + (absH % 660);
        const stepRatio = 1.15 + ((absH >> 4) % 50) / 100;
        const notesCount = 2 + (absH % 3);
        for (let n = 0; n < notesCount; n++) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = wave;
          const t0 = now + n * 0.09;
          const freq = n % 2 === 0 ? baseFreq * Math.pow(stepRatio, n) : baseFreq / stepRatio;
          osc.frequency.setValueAtTime(Math.max(90, Math.min(2400, freq)), t0);
          gain.gain.setValueAtTime(0.32, t0);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
          osc.connect(gain);
          gain.connect(targetBus);
          osc.start(t0);
          osc.stop(t0 + 0.19);
        }
        break;
      }
    }
  }

  playAudioSrc(src, fallbackId, options = {}) {
    const soundId = fallbackId;
    const isSystem = Boolean(options && (options.isSystem || options.sendToDiscord === false));
    const startSec = Math.max(0, Number(options.startSec) || 0);
    const endSec = Math.max(0, Number(options.endSec) || 0);
    const hasEnd = endSec > startSec;
    const boost = Math.max(0.1, Math.min(1.5, Number(options.volumeBoost ?? 1) || 1));
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const onEndedCb = typeof options.onEnded === 'function' ? options.onEnded : null;

    if (!src) {
      if (soundId) this.playSynth(soundId, soundId, { isSystem });
      return null;
    }
    if (soundId && !options.allowOverlap) {
      const nowTs = Date.now();
      const prevTs = this.lastTriggeredAt.get(soundId) || 0;
      if (nowTs - prevTs < 140) return null;
      this.lastTriggeredAt.set(soundId, nowTs);
    }
    try {
      // NOTE: Do NOT call this.initContext() here! HTMLAudioElement (new Audio(src))
      // does not use WebAudio AudioContext and calling new AudioContext() on multi-driver
      // Windows audio stacks blocks the main thread for 5-10 seconds.

      const route = this.analyzeRouting(isSystem);

      let ended = false;
      let audio = null;
      let discordAudio = null;

      const stopAudioEl = (el) => {
        if (!el) return;
        try {
          el.pause();
          el.currentTime = 0;
        } catch (e) {}
      };

      let trimWatcher = null;
      const clearTrimWatcher = () => {
        if (trimWatcher) {
          clearInterval(trimWatcher);
          trimWatcher = null;
        }
      };

      const onEndOrErr = (errMsg = '') => {
        if (ended) return;
        ended = true;
        clearTrimWatcher();
        if (audio) {
          stopAudioEl(audio);
          this.activeAudios.delete(audio);
        }
        if (discordAudio) {
          stopAudioEl(discordAudio);
          this.activeAudios.delete(discordAudio);
        }
        if (soundId && this.activeSounds.has(soundId)) {
          const set = this.activeSounds.get(soundId);
          set.delete(entry);
          if (set.size === 0) {
            this.activeSounds.delete(soundId);
            this.notifySoundEnd(soundId);
          }
        }
        if (errMsg && typeof options.onError === 'function') {
          try { options.onError(errMsg); } catch (_) {}
        }
        if (onEndedCb) {
          try { onEndedCb(); } catch (_) {}
        }
      };

      const seekToStartCleanly = (el, targetVol) => {
        if (!el || startSec <= 0) return;
        try {
          if (Number.isFinite(el.duration) && startSec < el.duration) {
            // Briefly mute before seeking so zero-second blip is never heard
            if (startSec > 0.08 && el.currentTime < startSec - 0.05) {
              el.volume = 0;
              const restore = () => {
                if (!ended) el.volume = targetVol;
              };
              el.addEventListener('seeked', restore, { once: true });
              setTimeout(restore, 180);
            }
            el.currentTime = startSec;
          }
        } catch (_) {}
      };

      const attachTrimAndProgress = (el, isPrimary, targetVol) => {
        if (startSec > 0) {
          el.addEventListener('loadedmetadata', () => {
            if (!ended) seekToStartCleanly(el, targetVol);
          }, { once: true });
        }
        el.addEventListener('timeupdate', () => {
          if (ended) return;
          if (isPrimary && onProgress) {
            try { onProgress(el.currentTime || 0, el.duration || 0); } catch (_) {}
          }
          if (hasEnd && el.currentTime >= endSec) {
            if (options.loop) {
              try { el.currentTime = startSec; } catch (_) {}
            } else {
              stopAudioEl(el);
              if (isPrimary) onEndOrErr();
            }
          }
        });
      };

      const applyFxToEl = (el) => {
        if (!el) return;
        const rate = options.playbackRate !== undefined ? Number(options.playbackRate) : (this.playbackRate || 1.0);
        const loop = Boolean(options.loop);
        try {
          // When a custom endSec trim is active, let the high-precision trim watcher handle looping back to startSec
          el.loop = loop && !hasEnd;
          if ('preservesPitch' in el) el.preservesPitch = rate === 1.0;
          if ('mozPreservesPitch' in el) el.mozPreservesPitch = rate === 1.0;
          if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = rate === 1.0;
          el.playbackRate = Math.max(0.5, Math.min(2.0, rate));
        } catch (_) {}
      };

      // Build primary local player (skipped automatically when VoiceMeeter / same-device would cause double audio!)
      const localTargetVol = Math.max(0, Math.min(1, this.volume * boost));
      const discordTargetVol = Math.max(0, Math.min(1.0, (this.volume === 0 ? 0 : (route.playLocal ? this.discordVolume : Math.min(1, this.discordVolume * (this.volume / 0.8 || 1)))) * boost));

      if (route.playLocal) {
        audio = new Audio(src);
        audio.__spBus = 'local';
        audio.__spBoost = boost;
        audio.preload = 'auto';
        audio.volume = localTargetVol;
        applyFxToEl(audio);
        this.activeAudios.add(audio);
        attachTrimAndProgress(audio, true, localTargetVol);
        audio.onended = () => {
          if (options.loop) {
            try { audio.currentTime = startSec; audio.play().catch(() => {}); } catch (_) {}
          } else {
            onEndOrErr();
          }
        };
        audio.onerror = () => onEndOrErr('Audio-Stream konnte nicht abgespielt werden.');
      }

      // Build Discord Virtual Cable player
      if (route.playDiscord && route.discordSink) {
        try {
          discordAudio = new Audio(src);
          discordAudio.__spBus = 'discord';
          discordAudio.__spBoost = boost;
          discordAudio.preload = 'auto';
          discordAudio.volume = discordTargetVol;
          applyFxToEl(discordAudio);
          this.activeAudios.add(discordAudio);
          attachTrimAndProgress(discordAudio, !route.playLocal, discordTargetVol);
          if (!route.playLocal) {
            discordAudio.onended = () => {
              if (options.loop) {
                try { discordAudio.currentTime = startSec; discordAudio.play().catch(() => {}); } catch (_) {}
              } else {
                onEndOrErr();
              }
            };
            discordAudio.onerror = () => onEndOrErr('Discord Audio-Stream konnte nicht abgespielt werden.');
          } else {
            const onDiscordEnd = () => {
              if (options.loop) {
                try { discordAudio.currentTime = startSec; discordAudio.play().catch(() => {}); } catch (_) {}
              } else {
                this.activeAudios.delete(discordAudio);
              }
            };
            discordAudio.onended = onDiscordEnd;
            discordAudio.onerror = () => this.activeAudios.delete(discordAudio);
          }
        } catch (e) {
          discordAudio = null;
        }
      }

      // Fallback safety: if discordAudio failed to construct and no local audio exists, create local audio
      if (!audio && !discordAudio) {
        audio = new Audio(src);
        audio.preload = 'auto';
        audio.volume = localTargetVol;
        applyFxToEl(audio);
        this.activeAudios.add(audio);
        attachTrimAndProgress(audio, true, localTargetVol);
        audio.onended = () => {
          if (options.loop) {
            try { audio.currentTime = startSec; audio.play().catch(() => {}); } catch (_) {}
          } else {
            onEndOrErr();
          }
        };
        audio.onerror = () => onEndOrErr('Audio-Quelle nicht verfügbar.');
      }

      // High-precision 25ms trim boundary watcher (prevents 250ms timeupdate overshoot on tight cuts!)
      if (hasEnd) {
        trimWatcher = setInterval(() => {
          if (ended) { clearTrimWatcher(); return; }
          const lead = audio || discordAudio;
          if (!lead || lead.paused) return;
          if (lead.currentTime >= endSec - 0.015) {
            if (options.loop) {
              try { if (audio) audio.currentTime = startSec; } catch (_) {}
              try { if (discordAudio) discordAudio.currentTime = startSec; } catch (_) {}
            } else {
              onEndOrErr();
            }
          }
        }, 25);
      }

      const primaryEl = audio || discordAudio;
      const entry = {
        audio: primaryEl,
        stopFn: () => {
          ended = true;
          clearTrimWatcher();
          stopAudioEl(audio);
          stopAudioEl(discordAudio);
        }
      };

      if (soundId) {
        if (!this.activeSounds.has(soundId)) {
          this.activeSounds.set(soundId, new Set());
        }
        this.activeSounds.get(soundId).add(entry);
        this.notifySoundStart(soundId);
      }

      // Prepare sink assignments FIRST, then trigger playback simultaneously (eliminates echo/phasing!)
      const prepTasks = [];
      if (audio && route.localSink && typeof audio.setSinkId === 'function') {
        prepTasks.push(
          this.safeSetSinkId(audio, route.localSink, 1400).then((ok) => {
            if (!ok) return audio.setSinkId('').catch(() => {});
          })
        );
      }
      let discordSinkReady = Boolean(discordAudio);
      if (discordAudio && route.discordSink && typeof discordAudio.setSinkId === 'function') {
        prepTasks.push(
          this.safeSetSinkId(discordAudio, route.discordSink, 1400).then((ok) => {
            if (!ok) {
              discordSinkReady = false;
              stopAudioEl(discordAudio);
            }
          })
        );
      }

      const startElement = (el, isMain, targetVol) => {
        if (!el || ended) return;
        if (startSec > 0 && el.readyState >= 1) {
          seekToStartCleanly(el, targetVol);
        }
        el.play().catch((err) => {
          if (err && err.name === 'AbortError') return;
          if (isMain) onEndOrErr(err?.message || 'Wiedergabe blockiert');
        });
      };

      Promise.all(prepTasks).then(() => {
        if (ended) return;
        if (audio) startElement(audio, true, localTargetVol);
        if (discordAudio && discordSinkReady) startElement(discordAudio, !audio, discordTargetVol);
        else if (!audio && !discordSinkReady) onEndOrErr('Kein Audio-Ausgang bereit');
      });

      return {
        audio: primaryEl,
        getDiscordAudio: () => discordAudio,
        pause: () => {
          try { if (audio) audio.pause(); } catch (_) {}
          try { if (discordAudio) discordAudio.pause(); } catch (_) {}
        },
        resume: () => {
          if (ended) return;
          try { if (audio) audio.play().catch(() => {}); } catch (_) {}
          try { if (discordAudio && discordSinkReady) discordAudio.play().catch(() => {}); } catch (_) {}
        },
        seek: (sec) => {
          const t = Math.max(0, Number(sec) || 0);
          try { if (audio) audio.currentTime = t; } catch (_) {}
          try { if (discordAudio) discordAudio.currentTime = t; } catch (_) {}
        },
        setVolume: (v) => {
          const clamped = Math.max(0, Math.min(1, Number(v) || 0));
          try { if (audio) audio.volume = clamped; } catch (_) {}
          try { if (discordAudio) discordAudio.volume = Math.max(0, Math.min(1, clamped * (audio ? (this.discordVolume || 0.8) : 1))); } catch (_) {}
        },
        stop: () => onEndOrErr()
      };
    } catch (e) {
      if (soundId) this.playSynth(soundId, soundId);
      return null;
    }
  }

  playSound(soundPayload) {
    if (!soundPayload) return null;
    if (soundPayload.volume !== undefined) {
      this.setVolume(soundPayload.volume);
    }
    const isSystem = Boolean(soundPayload.isSystem || soundPayload.sendToDiscord === false);
    if (!isSystem && this.singlePlaybackMode) {
      this.stopAll();
    }
    const id = soundPayload.soundId || soundPayload.id;
    if (soundPayload.audioSrc) {
      return this.playAudioSrc(soundPayload.audioSrc, id, {
        isSystem,
        startSec: Number(soundPayload.startSec) || 0,
        endSec: Number(soundPayload.endSec) || 0,
        volumeBoost: soundPayload.volumeBoost !== undefined ? Number(soundPayload.volumeBoost) : 1,
        loop: Boolean(soundPayload.loop)
      });
    } else if (soundPayload.synthType) {
      this.playSynth(soundPayload.synthType, id, { isSystem });
    } else {
      this.playSynth(id, id, { isSystem });
    }
    return null;
  }
}

// Global singleton instance
window.soundEngine = new SoundEngine();
