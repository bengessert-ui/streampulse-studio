/**
 * StreamPulse Studio - Professional Real-Time DSP Voice Changer
 * High-Performance Dual-Delay Doppler Pitch Shifter, Vocal Formants,
 * Zero-Noise Dynamic Gate, Robot Vocoder & Low-Latency Audio Routing.
 * Designed for Crystal-Clear Voice Output without Any Background Hiss.
 */

// Precomputed Hann window lookup table (2048 entries) for zero-CPU inner loop
const HANN_TABLE_SIZE = 2048;
const HANN_TABLE_MASK = HANN_TABLE_SIZE - 1;
const HANN_TABLE = new Float32Array(HANN_TABLE_SIZE);
for (let h = 0; h < HANN_TABLE_SIZE; h++) {
  HANN_TABLE[h] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * h) / HANN_TABLE_SIZE));
}

class GranularPitchShifter {
  constructor(ctx, bufferSize = 1024) {
    this.ctx = ctx;
    this.bufferSize = bufferSize;
    this.node = ctx.createScriptProcessor(bufferSize, 1, 1);

    this.pitch = 0; // semitones (-12 to +12)
    this.pitchRatio = 1.0;

    // 65536 sample circular buffer (~1.36s at 48kHz)
    this.bufferLength = 65536;
    this.bufferMask = this.bufferLength - 1;
    this.buffer = new Float32Array(this.bufferLength);
    this.writeIndex = 0;

    // Window / Delay parameters for Doppler pitch shifting
    const sampleRate = ctx.sampleRate || 48000;
    this.sampleRate = sampleRate;
    this.windowLength = Math.max(512, Math.floor(sampleRate * 0.040)); // ~40ms optimal window for human voice
    this.minDelay = Math.max(128, Math.floor(sampleRate * 0.008));     // 8ms min delay
    this.maxDelay = this.minDelay + this.windowLength;
    this.delaySpan = this.maxDelay - this.minDelay;

    // Continuous Doppler phase [0.0, 1.0)
    this.phase = 0.0;

    // Studio-Grade Noise Gate with Fast Attack & Smooth Release
    this.gateEnabled = true;
    this.gateThreshold = 0.0025; // ~ -52 dB default (sensitive, never cuts natural speech)
    this.closeThreshold = 0.0014; // ~ -57 dB (hysteresis prevents fluttering)
    this.gateGain = 1.0; // Start OPEN so first words are instantly audible
    this.envelope = 0.0;
    this.holdSamples = Math.floor(sampleRate * 0.200); // 200ms hold time
    this.holdCounter = this.holdSamples;

    // Filter coefficients:
    // Fast attack (1.5ms), smooth release (160ms), fast envelope follower (3ms)
    this.attackAlpha = 1.0 - Math.exp(-1.0 / (sampleRate * 0.0015));
    this.releaseAlpha = 1.0 - Math.exp(-1.0 / (sampleRate * 0.160));
    this.envAlpha = 1.0 - Math.exp(-1.0 / (sampleRate * 0.003));

    this.node.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      const output = e.outputBuffer.getChannelData(0);
      const len = input.length;

      const buf = this.buffer;
      const mask = this.bufferMask;
      const minD = this.minDelay;
      const span = this.delaySpan;
      const ratio = this.pitchRatio;
      const isPitchBypassed = Math.abs(this.pitch) < 0.05;

      const phaseDelta = (1.0 - ratio) / span;

      let wIdx = this.writeIndex;
      let ph = this.phase;
      let gate = this.gateGain;
      let env = this.envelope;
      let hold = this.holdCounter;
      const openThresh = this.gateThreshold;
      const closeThresh = this.closeThreshold;
      const isGateActive = this.gateEnabled;
      const att = this.attackAlpha;
      const rel = this.releaseAlpha;
      const envCoeff = this.envAlpha;

      for (let i = 0; i < len; i++) {
        const inSample = input[i];
        buf[wIdx] = inSample;

        // Envelope follower (RMS/peak tracking)
        const absSample = Math.abs(inSample);
        env += (absSample - env) * envCoeff;

        // Studio Gate with Hysteresis & Hold:
        if (isGateActive) {
          if (env > openThresh) {
            hold = this.holdSamples;
          }

          let targetGate = 0.0;
          if (hold > 0) {
            hold--;
            targetGate = 1.0;
          } else if (env < closeThresh) {
            targetGate = 0.0;
          } else {
            targetGate = gate; // Stay in current state within hysteresis band
          }

          // Smooth gate gain transition (Zero pops, zero clicks, zero chatter!)
          if (targetGate > gate) {
            gate += (targetGate - gate) * att;
          } else {
            gate += (targetGate - gate) * rel;
          }
        } else {
          gate = 1.0;
        }

        // True zero output during long pauses completely eliminates microphone line hiss!
        if (gate < 0.0005) {
          output[i] = 0.0;
          wIdx = (wIdx + 1) & mask;
          ph += phaseDelta;
          if (ph >= 1.0) ph -= 1.0;
          else if (ph < 0.0) ph += 1.0;
          continue;
        }

        if (isPitchBypassed) {
          // Bit-perfect passthrough with noise gate
          output[i] = inSample * gate;
        } else {
          // --- HEAD A (Continuous Doppler Read with High-Fidelity Float Interpolation) ---
          const phA = ph;
          const delayA = minD + phA * span;
          let readPosA = wIdx - delayA;
          while (readPosA < 0) readPosA += 65536;
          while (readPosA >= 65536) readPosA -= 65536;

          const idxA_0 = Math.floor(readPosA);
          const fracA = readPosA - idxA_0;
          const idxA_1 = (idxA_0 + 1) & mask;
          const sampleA = buf[idxA_0] + fracA * (buf[idxA_1] - buf[idxA_0]);

          // Hann Window for Head A via lookup table (Zero CPU Math.cos calls)
          const hIdxA = (Math.floor(phA * HANN_TABLE_SIZE)) & HANN_TABLE_MASK;
          const gainA = HANN_TABLE[hIdxA];

          // --- HEAD B (180 degrees out of phase) ---
          let phB = ph + 0.5;
          if (phB >= 1.0) phB -= 1.0;
          const delayB = minD + phB * span;
          let readPosB = wIdx - delayB;
          while (readPosB < 0) readPosB += 65536;
          while (readPosB >= 65536) readPosB -= 65536;

          const idxB_0 = Math.floor(readPosB);
          const fracB = readPosB - idxB_0;
          const idxB_1 = (idxB_0 + 1) & mask;
          const sampleB = buf[idxB_0] + fracB * (buf[idxB_1] - buf[idxB_0]);

          // Hann Window for Head B via lookup table
          const hIdxB = (Math.floor(phB * HANN_TABLE_SIZE)) & HANN_TABLE_MASK;
          const gainB = HANN_TABLE[hIdxB];

          // Combine: gainA + gainB == 1.0 identically everywhere -> ZERO distortion or flutter!
          output[i] = (sampleA * gainA + sampleB * gainB) * gate;
        }

        wIdx = (wIdx + 1) & mask;
        ph += phaseDelta;
        if (ph >= 1.0) ph -= 1.0;
        else if (ph < 0.0) ph += 1.0;
      }

      this.writeIndex = wIdx;
      this.phase = ph;
      this.gateGain = gate;
      this.envelope = env;
      this.holdCounter = hold;
    };
  }

  setPitch(semitones) {
    this.pitch = Math.max(-12, Math.min(12, Number(semitones) || 0));
    this.pitchRatio = Math.pow(2, this.pitch / 12);
  }

  setGateThreshold(dB) {
    const val = Number(dB);
    if (isNaN(val) || val <= -55 || val === 0) {
      // Disabled / Bypass
      this.gateEnabled = false;
      this.gateGain = 1.0;
      return;
    }
    this.gateEnabled = true;
    this.gateThreshold = Math.pow(10, val / 20);
    this.closeThreshold = this.gateThreshold * 0.55; // 5 dB hysteresis
  }
}

class StreamPulseVoiceChanger {
  constructor() {
    this.ctx = null;
    this.isActive = false;
    this.stream = null;
    this.sourceNode = null;

    // DSP Nodes
    this.shifter = null;
    this.preFilter = null;
    this.preAmpGain = null;
    this.bassNode = null;
    this.midNode = null;
    this.trebleNode = null;
    this.formantFilter1 = null;
    this.formantFilter2 = null;
    this.ringOsc = null;
    this.ringModGain = null;
    this.ringDryGain = null;
    this.ringWetGain = null;
    this.shaperNode = null;
    this.distortionDry = null;
    this.distortionWet = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.delayDry = null;
    this.delayWet = null;
    this.reverbNode = null;
    this.reverbDry = null;
    this.reverbWet = null;
    this.masterGain = null;
    this.limiterNode = null;

    // Dual Output Nodes
    this.monitorGain = null;
    this.discordGain = null;
    this.discordDest = null;
    this.discordAudio = null;

    // Parameters
    this.params = {
      pitch: 0,
      formant: 0,
      robot: 0,
      distortion: 0,
      reverb: 0,
      echo: 0,
      noiseGate: -45,
      eqBass: 0,
      eqMid: 0,
      eqTreble: 0,
      masterVolume: 90,
      monitorVolume: 75,
      monitorEnabled: true
    };

    this.inputDeviceId = 'default';
    this.outputDeviceId = '';
    this.monitorDeviceId = 'default';
  }

  async initAudioContext() {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  createDistortionCurve(amount = 0) {
    const k = Math.max(0, Math.min(100, amount)) * 0.75;
    const nSamples = 1024;
    const curve = new Float32Array(nSamples);
    for (let i = 0; i < nSamples; ++i) {
      const x = (i * 2) / nSamples - 1;
      if (k === 0) {
        curve[i] = x;
      } else {
        curve[i] = ((1 + k * 0.04) * x) / (1 + k * 0.04 * Math.abs(x));
      }
    }
    return curve;
  }

  createReverbBuffer(duration = 0.6, decay = 2.5) {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const buffer = this.ctx.createBuffer(2, length, rate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    // Clean reflection impulse spikes without random white noise
    const taps = [150, 420, 850, 1400, 2200, 3100, 4500, 6200, 8400, 11200, 15000];
    taps.forEach((tap, idx) => {
      if (tap < length) {
        const env = Math.pow(1 - (tap / length), decay) * (0.28 / (idx * 0.18 + 1));
        const sign = idx % 2 === 0 ? 1 : -0.85;
        left[tap] = env * sign;
        right[Math.min(length - 1, tap + 35)] = env * -sign * 0.9;
      }
    });
    return buffer;
  }

  async start(options = {}) {
    await this.initAudioContext();
    this.inputDeviceId = options.inputDeviceId || this.inputDeviceId || 'default';
    this.outputDeviceId = options.outputDeviceId !== undefined ? options.outputDeviceId : this.outputDeviceId;
    this.monitorDeviceId = options.monitorDeviceId || this.monitorDeviceId || 'default';
    this.params.monitorEnabled = options.monitorEnabled !== undefined ? Boolean(options.monitorEnabled) : true;
    this.params.monitorVolume = options.monitorVolume !== undefined ? Number(options.monitorVolume) : (this.params.monitorVolume || 80);

    try {
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }

      // Windows / Realtek safe microphone capture
      // autoGainControl is DISABLED to stop Realtek drivers from boosting background line noise!
      let audioStream = null;
      try {
        const constraints = {
          audio: (this.inputDeviceId && this.inputDeviceId !== 'default')
            ? {
                deviceId: { ideal: this.inputDeviceId },
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: false
              }
            : {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: false
              }
        };
        audioStream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (devErr) {
        console.warn('[VoiceChanger] Specific device failed, using default microphone:', devErr);
        audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      this.stream = audioStream;
      this.buildAudioGraph();
      this.isActive = true;
      return { ok: true };
    } catch (err) {
      console.error('[VoiceChanger] Start Error:', err);
      this.isActive = false;
      throw err;
    }
  }

  buildAudioGraph() {
    if (!this.ctx || !this.stream) return;
    const now = this.ctx.currentTime;

    // 1. Microphone Input
    this.sourceNode = this.ctx.createMediaStreamSource(this.stream);

    // Input VU-Meter Analyser
    this.inputAnalyser = this.ctx.createAnalyser();
    this.inputAnalyser.fftSize = 256;
    this.sourceNode.connect(this.inputAnalyser);

    // 2. High-Pass Pre-Filter (removes low rumbling below 75Hz)
    this.preFilter = this.ctx.createBiquadFilter();
    this.preFilter.type = 'highpass';
    this.preFilter.frequency.setValueAtTime(75, now);

    // 2b. Clean Vocal Pre-Amp
    this.preAmpGain = this.ctx.createGain();
    this.preAmpGain.gain.setValueAtTime(1.15, now);

    // 3. 3-Band Clean Equalizer
    this.bassNode = this.ctx.createBiquadFilter();
    this.bassNode.type = 'lowshelf';
    this.bassNode.frequency.setValueAtTime(160, now);
    this.bassNode.gain.setValueAtTime(this.params.eqBass || 0, now);

    this.midNode = this.ctx.createBiquadFilter();
    this.midNode.type = 'peaking';
    this.midNode.frequency.setValueAtTime(1200, now);
    this.midNode.Q.setValueAtTime(1.0, now);
    this.midNode.gain.setValueAtTime(this.params.eqMid || 0, now);

    this.trebleNode = this.ctx.createBiquadFilter();
    this.trebleNode.type = 'highshelf';
    this.trebleNode.frequency.setValueAtTime(4500, now);
    this.trebleNode.gain.setValueAtTime(this.params.eqTreble || 0, now);

    // 4. Ultra-Clean Doppler Pitch Shifter with Built-in Noise Gate
    this.shifter = new GranularPitchShifter(this.ctx, 1024);
    this.shifter.setPitch(this.params.pitch || 0);
    this.shifter.setGateThreshold(this.params.noiseGate || -45);
    if (typeof window !== 'undefined') {
      window._activePitchShifterNode = this.shifter.node;
    }

    // 5. Dual Formant Filters (Natural vocal resonance)
    this.formantFilter1 = this.ctx.createBiquadFilter();
    this.formantFilter1.type = 'peaking';
    this.formantFilter1.Q.setValueAtTime(1.2, now);

    this.formantFilter2 = this.ctx.createBiquadFilter();
    this.formantFilter2.type = 'peaking';
    this.formantFilter2.Q.setValueAtTime(1.3, now);

    this.updateFormantFrequencies();

    // 6. Robot Ring Modulator
    this.ringOsc = this.ctx.createOscillator();
    this.ringOsc.type = 'sine';
    this.ringOsc.frequency.setValueAtTime(68, now);
    try { this.ringOsc.start(now); } catch (e) {}

    this.ringModGain = this.ctx.createGain();
    this.ringModGain.gain.setValueAtTime(0, now);
    this.ringOsc.connect(this.ringModGain.gain);

    this.ringDryGain = this.ctx.createGain();
    this.ringWetGain = this.ctx.createGain();
    const rMix = Math.max(0, Math.min(1, (this.params.robot || 0) / 100));
    this.ringDryGain.gain.setValueAtTime(1 - rMix, now);
    this.ringWetGain.gain.setValueAtTime(rMix, now);

    // 7. WaveShaper Distortion / Saturation
    this.shaperNode = this.ctx.createWaveShaper();
    this.shaperNode.curve = this.createDistortionCurve(this.params.distortion || 0);
    this.shaperNode.oversample = '2x';

    this.distortionDry = this.ctx.createGain();
    this.distortionWet = this.ctx.createGain();
    const dMix = Math.max(0, Math.min(1, (this.params.distortion || 0) / 100));
    this.distortionDry.gain.setValueAtTime(1 - dMix * 0.5, now);
    this.distortionWet.gain.setValueAtTime(dMix * 0.6, now);

    // 8. Echo / Delay
    this.delayNode = this.ctx.createDelay(1.0);
    this.delayNode.delayTime.setValueAtTime(0.22, now);
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.setValueAtTime(0.20, now);
    this.delayNode.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);

    this.delayDry = this.ctx.createGain();
    this.delayWet = this.ctx.createGain();
    const eMix = Math.max(0, Math.min(1, (this.params.echo || 0) / 100));
    this.delayDry.gain.setValueAtTime(1, now);
    this.delayWet.gain.setValueAtTime(eMix * 0.5, now);

    // 9. Reverb Convolver
    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = this.createReverbBuffer(0.7, 2.5);

    this.reverbDry = this.ctx.createGain();
    this.reverbWet = this.ctx.createGain();
    const revMix = Math.max(0, Math.min(1, (this.params.reverb || 0) / 100));
    this.reverbDry.gain.setValueAtTime(1, now);
    this.reverbWet.gain.setValueAtTime(revMix * 0.5, now);

    // 10. Master Volume
    this.masterGain = this.ctx.createGain();
    const mVol = Math.max(0, Math.min(1.2, (this.params.masterVolume ?? 90) / 100));
    this.masterGain.gain.setValueAtTime(mVol, now);

    // 11. Brickwall Peak Limiter (-1 dB threshold)
    this.limiterNode = this.ctx.createDynamicsCompressor();
    this.limiterNode.threshold.setValueAtTime(-1.0, now);
    this.limiterNode.knee.setValueAtTime(0, now);
    this.limiterNode.ratio.setValueAtTime(20, now);
    this.limiterNode.attack.setValueAtTime(0.002, now);
    this.limiterNode.release.setValueAtTime(0.05, now);

    // --- AUDIO PIPELINE WIRING ---
    // Source -> PreFilter -> PreAmp -> EQ
    this.sourceNode.connect(this.preFilter);
    this.preFilter.connect(this.preAmpGain);
    this.preAmpGain.connect(this.bassNode);
    this.bassNode.connect(this.midNode);
    this.midNode.connect(this.trebleNode);

    // EQ -> Clean Doppler Pitch Shifter
    this.trebleNode.connect(this.shifter.node);

    // Pitch Shifter -> Formant Filters
    this.shifter.node.connect(this.formantFilter1);
    this.formantFilter1.connect(this.formantFilter2);

    // Formants -> Robot Modulator
    this.formantFilter2.connect(this.ringDryGain);
    this.formantFilter2.connect(this.ringModGain);
    this.ringModGain.connect(this.ringWetGain);

    this.postRingGain = this.ctx.createGain();
    this.ringDryGain.connect(this.postRingGain);
    this.ringWetGain.connect(this.postRingGain);

    // Robot -> Distortion
    this.postRingGain.connect(this.distortionDry);
    this.postRingGain.connect(this.shaperNode);
    this.shaperNode.connect(this.distortionWet);

    this.postDistGain = this.ctx.createGain();
    this.distortionDry.connect(this.postDistGain);
    this.distortionWet.connect(this.postDistGain);

    // Distortion -> Delay
    this.postDistGain.connect(this.delayDry);
    this.postDistGain.connect(this.delayNode);
    this.delayNode.connect(this.delayWet);

    this.postDelayGain = this.ctx.createGain();
    this.delayDry.connect(this.postDelayGain);
    this.delayWet.connect(this.postDelayGain);

    // Delay -> Reverb
    this.postDelayGain.connect(this.reverbDry);
    this.postDelayGain.connect(this.reverbNode);
    this.reverbNode.connect(this.reverbWet);

    this.postReverbGain = this.ctx.createGain();
    this.reverbDry.connect(this.postReverbGain);
    this.reverbWet.connect(this.postReverbGain);

    // PostReverb -> Master Gain -> Limiter
    this.postReverbGain.connect(this.masterGain);
    this.masterGain.connect(this.limiterNode);

    // Output VU-Meter Analyser
    this.outputAnalyser = this.ctx.createAnalyser();
    this.outputAnalyser.fftSize = 256;
    this.limiterNode.connect(this.outputAnalyser);

    // --- DUAL OUTPUT ROUTING ---
    // A. MONITOR (Headphones)
    this.monitorGain = this.ctx.createGain();
    const isMonOn = Boolean(this.params.monitorEnabled);
    const monVol = Math.max(0, Math.min(1.0, (this.params.monitorVolume ?? 80) / 100));
    this.monitorGain.gain.setValueAtTime(isMonOn ? monVol : 0, now);

    this.limiterNode.connect(this.monitorGain);
    this.monitorGain.connect(this.ctx.destination);

    // Set destination sink if available
    const monSink = (this.monitorDeviceId && this.monitorDeviceId !== 'default') ? this.monitorDeviceId : '';
    if (monSink && typeof this.ctx.setSinkId === 'function') {
      this.ctx.setSinkId(monSink).catch(() => {});
    }

    // B. DISCORD (Virtual Audio Cable)
    this.discordGain = this.ctx.createGain();
    this.limiterNode.connect(this.discordGain);
    this.discordDest = this.ctx.createMediaStreamDestination();
    this.discordGain.connect(this.discordDest);

    this.discordAudio = document.getElementById('vcDiscordAudioElement');
    if (!this.discordAudio) {
      this.discordAudio = document.createElement('audio');
      this.discordAudio.id = 'vcDiscordAudioElement';
      this.discordAudio.autoplay = false;
      this.discordAudio.muted = false;
      this.discordAudio.style.display = 'none';
      document.body.appendChild(this.discordAudio);
    }
    this.discordAudio.srcObject = this.discordDest.stream;

    this.updateDiscordSink();
    this.updateMonitorSink();
  }

  updateFormantFrequencies() {
    if (!this.ctx || !this.formantFilter1 || !this.formantFilter2) return;
    const now = this.ctx.currentTime;
    const fVal = Math.max(-100, Math.min(100, Number(this.params.formant) || 0));
    const pitchVal = Math.max(-12, Math.min(12, Number(this.params.pitch) || 0));

    // Base vocal formants
    const shiftMultiplier = Math.pow(2, (fVal * 0.45 + pitchVal * 0.25) / 12);
    const targetF1 = Math.max(220, Math.min(2800, 650 * shiftMultiplier));
    const targetF2 = Math.max(600, Math.min(5400, 2100 * shiftMultiplier));

    const gainBoost = Math.abs(fVal) > 5 ? 3.0 : 0;
    this.formantFilter1.frequency.setTargetAtTime(targetF1, now, 0.05);
    this.formantFilter1.gain.setTargetAtTime(gainBoost, now, 0.05);

    this.formantFilter2.frequency.setTargetAtTime(targetF2, now, 0.05);
    this.formantFilter2.gain.setTargetAtTime(gainBoost * 0.7, now, 0.05);
  }

  updateDiscordSink() {
    if (!this.ctx || !this.discordGain || !this.discordAudio) return;
    const now = this.ctx.currentTime;
    const sink = String(this.outputDeviceId || '').trim();
    const isVirtual = Boolean(sink && sink !== 'default');
    this.discordGain.gain.setTargetAtTime(isVirtual ? 1.0 : 0, now, 0.05);

    if (isVirtual) {
      if (this.discordDest && this.discordAudio.srcObject !== this.discordDest.stream) {
        this.discordAudio.srcObject = this.discordDest.stream;
      }
      if (typeof this.discordAudio.setSinkId === 'function') {
        this.discordAudio.setSinkId(sink).then(() => {
          this.discordAudio.play().catch(() => {});
        }).catch((err) => {
          console.warn('[VoiceChanger] Discord setSinkId warning:', err);
        });
      } else {
        this.discordAudio.play().catch(() => {});
      }
    } else {
      try {
        this.discordAudio.pause();
        this.discordAudio.srcObject = null;
      } catch (e) {}
    }
  }

  updateMonitorSink() {
    if (!this.ctx || !this.monitorGain) return;
    const now = this.ctx.currentTime;
    const isMonEnabled = Boolean(this.params.monitorEnabled);
    const monVol = Math.max(0, Math.min(1.0, (this.params.monitorVolume ?? 75) / 100));

    this.monitorGain.gain.setTargetAtTime(isMonEnabled ? monVol : 0, now, 0.05);

    let monSink = (this.monitorDeviceId && this.monitorDeviceId !== 'default') ? this.monitorDeviceId : '';
    // LOOP PROTECTION: Never send monitor audio to the Discord virtual cable!
    if (monSink && (monSink === this.outputDeviceId || (window.settings && monSink === window.settings.discordAudioDeviceId))) {
      console.warn('[VoiceChanger] Loop protection: Monitor device was virtual cable, routing to default headphones instead.');
      monSink = '';
    }
    if (typeof this.ctx.setSinkId === 'function') {
      this.ctx.setSinkId(monSink).catch(() => {});
    }
  }

  setParameters(newParams = {}) {
    this.params = { ...this.params, ...newParams };
    if (!this.ctx || !this.isActive) return;
    const now = this.ctx.currentTime;

    // Pitch
    if (this.shifter && newParams.pitch !== undefined) {
      this.shifter.setPitch(newParams.pitch);
    }

    // Formants
    this.updateFormantFrequencies();

    // Noise Gate
    if (this.shifter && newParams.noiseGate !== undefined) {
      this.shifter.setGateThreshold(newParams.noiseGate);
    }

    // 3-Band EQ
    if (this.bassNode && newParams.eqBass !== undefined) {
      this.bassNode.gain.setTargetAtTime(Number(newParams.eqBass) || 0, now, 0.05);
    }
    if (this.midNode && newParams.eqMid !== undefined) {
      this.midNode.gain.setTargetAtTime(Number(newParams.eqMid) || 0, now, 0.05);
    }
    if (this.trebleNode && newParams.eqTreble !== undefined) {
      this.trebleNode.gain.setTargetAtTime(Number(newParams.eqTreble) || 0, now, 0.05);
    }

    // Robot Vocoder
    if (this.ringDryGain && this.ringWetGain && newParams.robot !== undefined) {
      const r = Math.max(0, Math.min(1, Number(newParams.robot) / 100));
      this.ringDryGain.gain.setTargetAtTime(1 - r, now, 0.05);
      this.ringWetGain.gain.setTargetAtTime(r, now, 0.05);
    }

    // Distortion
    if (this.shaperNode && newParams.distortion !== undefined) {
      const d = Math.max(0, Math.min(100, Number(newParams.distortion)));
      this.shaperNode.curve = this.createDistortionCurve(d);
      const distMix = d / 100;
      if (this.distortionDry) this.distortionDry.gain.setTargetAtTime(1 - distMix * 0.5, now, 0.05);
      if (this.distortionWet) this.distortionWet.gain.setTargetAtTime(distMix * 0.6, now, 0.05);
    }

    // Echo / Delay
    if (this.delayWet && newParams.echo !== undefined) {
      const e = Math.max(0, Math.min(1, Number(newParams.echo) / 100));
      this.delayWet.gain.setTargetAtTime(e * 0.5, now, 0.05);
    }

    // Reverb
    if (this.reverbWet && newParams.reverb !== undefined) {
      const rev = Math.max(0, Math.min(1, Number(newParams.reverb) / 100));
      this.reverbWet.gain.setTargetAtTime(rev * 0.5, now, 0.05);
    }

    // Master Volume
    if (this.masterGain && newParams.masterVolume !== undefined) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.2, Number(newParams.masterVolume) / 100)), now, 0.05);
    }

    // Monitor Volume & Enable
    if (newParams.monitorVolume !== undefined || newParams.monitorEnabled !== undefined) {
      this.updateMonitorSink();
    }
  }

  applyPreset(preset) {
    if (!preset) return;
    this.setParameters({
      pitch: preset.pitch ?? 0,
      formant: preset.formant ?? 0,
      robot: preset.robot ?? 0,
      distortion: preset.distortion ?? 0,
      reverb: preset.reverb ?? 0,
      echo: preset.echo ?? 0,
      noiseGate: preset.noiseGate ?? -45,
      eqBass: preset.eqBass ?? 0,
      eqMid: preset.eqMid ?? 0,
      eqTreble: preset.eqTreble ?? 0
    });
  }

  async setInputDevice(deviceId) {
    this.inputDeviceId = deviceId || 'default';
    if (this.isActive) {
      await this.start({
        inputDeviceId: this.inputDeviceId,
        outputDeviceId: this.outputDeviceId,
        monitorDeviceId: this.monitorDeviceId,
        monitorEnabled: this.params.monitorEnabled
      });
    }
  }

  setOutputDevice(deviceId) {
    this.outputDeviceId = deviceId || '';
    this.updateDiscordSink();
  }

  setMonitorDevice(deviceId, enabled = null, volume = null) {
    if (deviceId !== undefined) this.monitorDeviceId = deviceId || 'default';
    if (enabled !== null) this.params.monitorEnabled = Boolean(enabled);
    if (volume !== null) this.params.monitorVolume = Number(volume);

    this.updateMonitorSink();
  }

  getLevels() {
    if (!this.isActive || !this.inputAnalyser) return { input: 0, output: 0 };
    const inData = new Uint8Array(this.inputAnalyser.frequencyBinCount);
    this.inputAnalyser.getByteTimeDomainData(inData);
    let inSum = 0;
    for (let i = 0; i < inData.length; i++) {
      const v = (inData[i] - 128) / 128;
      inSum += v * v;
    }
    const inRms = Math.sqrt(inSum / inData.length);

    let outRms = 0;
    if (this.outputAnalyser) {
      const outData = new Uint8Array(this.outputAnalyser.frequencyBinCount);
      this.outputAnalyser.getByteTimeDomainData(outData);
      let outSum = 0;
      for (let i = 0; i < outData.length; i++) {
        const v = (outData[i] - 128) / 128;
        outSum += v * v;
      }
      outRms = Math.sqrt(outSum / outData.length);
    }
    return {
      input: Math.min(1.0, inRms * 3.8),
      output: Math.min(1.0, outRms * 3.8)
    };
  }

  stop() {
    this.isActive = false;
    if (this.stream) {
      try {
        this.stream.getTracks().forEach((t) => t.stop());
      } catch (e) {}
      this.stream = null;
    }
    if (this.discordAudio) {
      try {
        this.discordAudio.pause();
        this.discordAudio.srcObject = null;
      } catch (e) {}
    }
    if (this.monitorGain) {
      try {
        this.monitorGain.gain.setValueAtTime(0, this.ctx.currentTime);
      } catch (e) {}
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        this.ctx.close().catch(() => {});
      } catch (e) {}
      this.ctx = null;
    }
  }
}

// Global Singleton Instance
window.voiceChanger = new StreamPulseVoiceChanger();
