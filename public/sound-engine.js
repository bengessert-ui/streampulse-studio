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
  }

  stopAll() {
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
        }, 120);
      } catch (e) {}
    }
  }

  initContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
        this.masterGain.connect(this.ctx.destination);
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

  playSynth(type) {
    const ctx = this.initContext();
    if (!ctx) return;
    const now = ctx.currentTime;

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
          gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
          gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
          gain.connect(this.masterGain);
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
          gain.connect(this.masterGain);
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
          gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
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
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.45);
        break;
      }

      default: {
        // Generic crisp notification chime
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.12);
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.42);
        break;
      }
    }
  }

  playAudioSrc(src) {
    if (!src) return;
    try {
      const audio = new Audio(src);
      audio.volume = this.volume;
      this.activeAudios.add(audio);
      audio.onended = () => this.activeAudios.delete(audio);
      audio.play().catch((err) => {
        this.activeAudios.delete(audio);
        console.warn('Audio play failed:', err);
      });
    } catch (e) {
      console.warn('Audio error:', e);
    }
  }

  playSound(soundPayload) {
    if (!soundPayload) return;
    if (soundPayload.volume !== undefined) {
      this.setVolume(soundPayload.volume);
    }
    if (soundPayload.audioSrc) {
      this.playAudioSrc(soundPayload.audioSrc);
    } else if (soundPayload.synthType) {
      this.playSynth(soundPayload.synthType);
    } else {
      this.playSynth(soundPayload.soundId);
    }
  }
}

// Global singleton instance
window.soundEngine = new SoundEngine();
