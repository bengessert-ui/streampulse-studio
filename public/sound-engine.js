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

    // Discord & Virtual Audio Routing
    this.discordRoutingEnabled = false;
    this.discordSinkId = '';
    this.discordVolume = 0.8;
    this.discordGain = null;
    this.discordStreamDest = null;
    this.discordAudioEl = null;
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
    this.discordVolume = Math.max(0, Math.min(1.5, Number(volume) || 0.8));
    this.updateDiscordBridge();
  }

  updateDiscordBridge() {
    if (!this.ctx || !this.discordGain) return;

    // Dedicated sink must be enabled, set, non-default, and connected
    const hasDedicatedSink = Boolean(
      this.discordRoutingEnabled &&
      this.discordSinkId &&
      this.discordSinkId !== 'default' &&
      this.isValidSinkId(this.discordSinkId)
    );

    const targetGain = hasDedicatedSink ? Math.min(1.0, this.discordVolume) : 0;
    this.discordGain.gain.setValueAtTime(targetGain, this.ctx.currentTime);

    if (hasDedicatedSink && typeof this.ctx.createMediaStreamDestination === 'function') {
      if (!this.discordAudioEl) {
        this.discordAudioEl = new Audio();
        if (this.discordStreamDest) {
          this.discordAudioEl.srcObject = this.discordStreamDest.stream;
        }
      }
      this.safeSetSinkId(this.discordAudioEl, this.discordSinkId, 1500).then((ok) => {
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

        // Soundboard audio path (routes to Master Speakers + Discord Virtual Cable)
        this.soundboardGain = this.ctx.createGain();
        this.soundboardGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
        this.soundboardGain.connect(this.masterGain);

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
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0.8));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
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
    if (!src) {
      if (soundId) this.playSynth(soundId, soundId, { isSystem });
      return;
    }
    try {
      // NOTE: Do NOT call this.initContext() here! HTMLAudioElement (new Audio(src))
      // does not use WebAudio AudioContext and calling new AudioContext() on multi-driver
      // Windows audio stacks blocks the main thread for 5-10 seconds.

      // Local Playback Sink Resolution (Shield against virtual cables: streamer MUST hear the sound!)
      const isMainVirtual = this.isVirtualCable(this.mainSinkId);
      const localSink = (!isMainVirtual && this.mainSinkId && this.mainSinkId !== 'default' && this.isValidSinkId(this.mainSinkId))
        ? this.mainSinkId
        : '';

      // Primary playback on the streamer's local audio device (Headphones / Speakers)
      const audio = new Audio(src);
      audio.volume = this.volume;
      this.activeAudios.add(audio);

      const entry = {
        audio,
        stopFn: () => {
          try {
            audio.pause();
            audio.currentTime = 0;
          } catch (e) {}
        }
      };

      if (soundId) {
        if (!this.activeSounds.has(soundId)) {
          this.activeSounds.set(soundId, new Set());
        }
        this.activeSounds.get(soundId).add(entry);
        this.notifySoundStart(soundId);
      }

      const onEndOrErr = () => {
        this.activeAudios.delete(audio);
        if (soundId && this.activeSounds.has(soundId)) {
          const set = this.activeSounds.get(soundId);
          set.delete(entry);
          if (set.size === 0) {
            this.activeSounds.delete(soundId);
            this.notifySoundEnd(soundId);
          }
        }
      };

      audio.onended = () => onEndOrErr();
      audio.onerror = () => onEndOrErr();

      if (localSink && typeof audio.setSinkId === 'function') {
        this.safeSetSinkId(audio, localSink, 1200).then((ok) => {
          if (!ok) {
            return audio.setSinkId('').catch(() => {});
          }
        }).then(() => {
          return audio.play();
        }).catch((err) => {
          if (err && err.name === 'AbortError') return;
          return audio.play();
        }).catch(() => onEndOrErr());
      } else {
        audio.play().catch((err) => {
          if (err && err.name === 'AbortError') return;
          onEndOrErr();
        });
      }

      // Secondary Discord Virtual Cable playback (Plays simultaneously into Discord / VoIP)
      let discordSink = (!isSystem && this.discordRoutingEnabled && this.discordSinkId && this.discordSinkId !== 'default')
        ? this.discordSinkId
        : '';
      if (!discordSink && !isSystem && isMainVirtual) {
        discordSink = this.mainSinkId;
      }

      if (discordSink && this.isValidSinkId(discordSink)) {
        try {
          const discordAudio = new Audio(src);
          discordAudio.volume = Math.max(0, Math.min(1.0, this.discordVolume));
          this.activeAudios.add(discordAudio);
          const discordEntry = {
            audio: discordAudio,
            stopFn: () => {
              try {
                discordAudio.pause();
                discordAudio.currentTime = 0;
              } catch (e) {}
            }
          };
          if (soundId && this.activeSounds.has(soundId)) {
            this.activeSounds.get(soundId).add(discordEntry);
          }
          const onDiscordEnd = () => {
            this.activeAudios.delete(discordAudio);
            if (soundId && this.activeSounds.has(soundId)) {
              const set = this.activeSounds.get(soundId);
              if (set) {
                set.delete(discordEntry);
                if (set.size === 0) {
                  this.activeSounds.delete(soundId);
                  this.notifySoundEnd(soundId);
                }
              }
            }
          };
          discordAudio.onended = onDiscordEnd;
          discordAudio.onerror = onDiscordEnd;
          if (typeof discordAudio.setSinkId === 'function') {
            this.safeSetSinkId(discordAudio, discordSink, 1500).then((ok) => {
              if (ok) {
                discordAudio.play().catch(onDiscordEnd);
              } else {
                onDiscordEnd();
              }
            });
          } else {
            discordAudio.play().catch(onDiscordEnd);
          }
        } catch (e) {}
      }
    } catch (e) {
      if (soundId) this.playSynth(soundId, soundId);
    }
  }

  playSound(soundPayload) {
    if (!soundPayload) return;
    if (soundPayload.volume !== undefined) {
      this.setVolume(soundPayload.volume);
    }
    const isSystem = Boolean(soundPayload.isSystem || soundPayload.sendToDiscord === false);
    const id = soundPayload.soundId || soundPayload.id;
    if (soundPayload.audioSrc) {
      this.playAudioSrc(soundPayload.audioSrc, id, { isSystem });
    } else if (soundPayload.synthType) {
      this.playSynth(soundPayload.synthType, id, { isSystem });
    } else {
      this.playSynth(id, id, { isSystem });
    }
  }
}

// Global singleton instance
window.soundEngine = new SoundEngine();
