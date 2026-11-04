/**
 * StreamPulse Studio - Professional Real-Time DSP Voice Changer (v3.7.3)
 * Multi-Microphone Smart Capture, Low-Latency Doppler Pitch Shifter, Vocal Formants,
 * Robot Vocoder, WaveShaper Distortion, Echo, Studio Reverb & Race-Free Hardware Routing.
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
    // ~28ms optimal window for human speech: clear formant retention, zero flutter
    this.windowLength = Math.max(512, Math.floor(sampleRate * 0.028));
    this.minDelay = Math.max(128, Math.floor(sampleRate * 0.005));
    this.maxDelay = this.minDelay + this.windowLength;
    this.delaySpan = this.maxDelay - this.minDelay;

    // Continuous Doppler phase [0.0, 1.0)
    this.phase = 0.0;

    // Gentle Noise Gate (Never mutes normal speech)
    this.gateEnabled = false;
    this.gateThreshold = Math.pow(10, -55 / 20);
    this.gateGain = 1.0;
    this.envelope = 0.0;
    this.holdCounter = 0;
    this.holdSamples = Math.floor(sampleRate * 0.050);

    // Single-pole anti-aliasing lowpass filter when pitching up
    this.lpState = 0.0;

    this.node.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      const output = e.outputBuffer.getChannelData(0);
      const len = input.length;

      const buf = this.buffer;
      const mask = this.bufferMask;
      const minD = this.minDelay;
      const span = this.delaySpan;
      const ratio = this.pitchRatio;
      const isPitchBypassed = Math.abs(this.pitch) < 0.04;

      const phaseDelta = (1.0 - ratio) / span;

      let wIdx = this.writeIndex;
      let ph = this.phase;
      let env = this.envelope;
      let gGain = this.gateGain;
      let gThresh = this.gateThreshold;
      let isGateOn = this.gateEnabled;
      let hold = this.holdCounter;
      const maxHold = this.holdSamples;

      const isPitchUp = ratio > 1.05;
      const aaAlpha = isPitchUp ? Math.max(0.42, Math.min(0.88, 1.0 / (ratio * 1.12))) : 1.0;
      let lp = this.lpState;

      for (let i = 0; i < len; i++) {
        let inSample = Number(input[i]) || 0;
        if (!isFinite(inSample)) inSample = 0;

        // 1. Envelope Follower & Gentle Expander
        const absVal = Math.abs(inSample);
        if (absVal > env) {
          env = env + (absVal - env) * 0.35;
        } else {
          env = env + (absVal - env) * 0.0008;
        }
        if (!isFinite(env)) env = 0;

        if (isGateOn) {
          if (env >= gThresh) {
            hold = maxHold;
            gGain += (1.0 - gGain) * 0.12;
          } else if (hold > 0) {
            hold--;
            gGain += (1.0 - gGain) * 0.05;
          } else {
            // Soft expander floor (0.50) so quiet voices are NEVER muted!
            gGain += (0.50 - gGain) * 0.005;
          }
          inSample *= gGain;
        }

        // 2. Anti-aliasing filter if pitched up
        if (isPitchUp) {
          lp = lp + aaAlpha * (inSample - lp);
          if (!isFinite(lp)) lp = 0;
          buf[wIdx] = lp;
        } else {
          buf[wIdx] = inSample;
        }

        if (isPitchBypassed) {
          output[i] = inSample;
        } else {
          // --- HEAD A ---
          const phA = ph;
          const delayA = minD + phA * span;
          let readPosA = (wIdx - delayA) % 65536;
          if (readPosA < 0) readPosA += 65536;

          const idxA_0 = Math.floor(readPosA) & mask;
          const fracA = readPosA - Math.floor(readPosA);
          const idxA_1 = (idxA_0 + 1) & mask;
          const sampleA = buf[idxA_0] + fracA * (buf[idxA_1] - buf[idxA_0]);

          const hIdxA = (Math.floor(phA * HANN_TABLE_SIZE)) & HANN_TABLE_MASK;
          const gainA = HANN_TABLE[hIdxA];

          // --- HEAD B (180 degrees out of phase) ---
          let phB = ph + 0.5;
          if (phB >= 1.0) phB -= 1.0;
          const delayB = minD + phB * span;
          let readPosB = (wIdx - delayB) % 65536;
          if (readPosB < 0) readPosB += 65536;

          const idxB_0 = Math.floor(readPosB) & mask;
          const fracB = readPosB - Math.floor(readPosB);
          const idxB_1 = (idxB_0 + 1) & mask;
          const sampleB = buf[idxB_0] + fracB * (buf[idxB_1] - buf[idxB_0]);

          const hIdxB = (Math.floor(phB * HANN_TABLE_SIZE)) & HANN_TABLE_MASK;
          const gainB = HANN_TABLE[hIdxB];

          const outVal = sampleA * gainA + sampleB * gainB;
          output[i] = isFinite(outVal) ? outVal : 0;
        }

        wIdx = (wIdx + 1) & mask;
        ph += phaseDelta;
        if (!isFinite(ph) || isNaN(ph)) ph = 0;
        if (ph >= 1.0) ph -= 1.0;
        else if (ph < 0.0) ph += 1.0;
      }

      this.writeIndex = wIdx;
      this.phase = ph;
      this.envelope = env;
      this.gateGain = gGain;
      this.holdCounter = hold;
      this.lpState = lp;
    };
  }

  setPitch(semitones) {
    this.pitch = Math.max(-12, Math.min(12, Number(semitones) || 0));
    this.pitchRatio = Math.pow(2, this.pitch / 12);
  }

  setGateThreshold(dB) {
    const val = Number(dB);
    // Only engage gentle expander if user sets threshold above -35 dB
    if (isNaN(val) || val <= -35 || val === 0) {
      this.gateEnabled = false;
      this.gateGain = 1.0;
      return;
    }
    this.gateEnabled = true;
    this.gateThreshold = Math.pow(10, val / 20);
  }
}

class StreamPulseVoiceChanger {
  constructor() {
    this.ctx = null;
    this.isActive = false;
    this.stream = null;
    this.extraStreams = [];
    this.sourceNodes = [];
    this._pumpAudios = [];
    this._watchdogInterval = null;
    this._cachedDemoBuffer = null;
    this._activeDemoSource = null;
    this._startPromise = null;

    // DSP Nodes
    this.inputBus = null;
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
    this.directMonitorGain = null;
    this.monitorDest = null;
    this.monitorAudio = null;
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
      noiseGate: -55,
      eqBass: 0,
      eqMid: 0,
      eqTreble: 0,
      masterVolume: 100,
      monitorVolume: 100,
      monitorEnabled: true
    };

    this.inputDeviceId = 'default';
    this.outputDeviceId = '';
    this.monitorDeviceId = 'default';
  }

  static isVirtualOrLoopbackInput(label = '') {
    const l = String(label || '').toLowerCase();
    return (
      l.includes('cable') ||
      l.includes('voicemeeter') ||
      l.includes('virtual') ||
      l.includes('steam streaming') ||
      l.includes('oculus') ||
      l.includes('stereo mix') ||
      l.includes('stereomix') ||
      l.includes('what u hear') ||
      l.includes('loopback') ||
      l.includes('vb-audio')
    );
  }

  isValidOutputDevice(sinkId) {
    if (!sinkId || sinkId === 'default') return false;
    if (typeof window !== 'undefined' && window.__validOutputDeviceIds instanceof Set && window.__validOutputDeviceIds.size > 0) {
      return window.__validOutputDeviceIds.has(sinkId);
    }
    return true;
  }

  isValidInputDevice(deviceId) {
    if (!deviceId || deviceId === 'default') return false;
    if (typeof window !== 'undefined' && window.__validInputDeviceIds instanceof Set && window.__validInputDeviceIds.size > 0) {
      return window.__validInputDeviceIds.has(deviceId);
    }
    return true;
  }

  async initAudioContext() {
    if (!this.ctx || this.ctx.state === 'closed') {
      if (typeof window !== 'undefined' && window.__sharedAudioContext && window.__sharedAudioContext.state !== 'closed') {
        this.ctx = window.__sharedAudioContext;
      } else {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        if (typeof window !== 'undefined') {
          window.__sharedAudioContext = this.ctx;
        }
      }
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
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

  createReverbBuffer(duration = 0.7, decay = 2.2) {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate || 48000;
    const length = Math.floor(rate * duration);
    const buffer = this.ctx.createBuffer(2, length, rate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    let lpL = 0;
    let lpR = 0;
    const damping = 0.82;
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const env = Math.exp(-progress * decay * 4.0);
      const rawL = (Math.random() * 2 - 1) * env;
      const rawR = (Math.random() * 2 - 1) * env;
      lpL = lpL * damping + rawL * (1 - damping);
      lpR = lpR * damping + rawR * (1 - damping);
      left[i] = lpL * 0.45;
      right[i] = lpR * 0.45;
    }
    return buffer;
  }

  cleanupStreamsAndGraph(keepMicStream = false) {
    if (this._watchdogInterval) {
      clearInterval(this._watchdogInterval);
      this._watchdogInterval = null;
    }
    if (this._activeDemoSource) {
      try { this._activeDemoSource.stop(); } catch (e) {}
      this._activeDemoSource = null;
    }
    if (this.sourceNodes && this.sourceNodes.length > 0) {
      this.sourceNodes.forEach((n) => {
        try { n.disconnect(); } catch (e) {}
      });
      this.sourceNodes = [];
    }
    if (this._pumpAudios && this._pumpAudios.length > 0) {
      this._pumpAudios.forEach((a) => {
        try {
          a.pause();
          a.srcObject = null;
        } catch (e) {}
      });
      this._pumpAudios = [];
    }
    if (!keepMicStream) {
      if (this.stream) {
        try { this.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
        this.stream = null;
      }
      if (this.extraStreams && this.extraStreams.length > 0) {
        this.extraStreams.forEach((s) => {
          try { s.getTracks().forEach((t) => t.stop()); } catch (e) {}
        });
        this.extraStreams = [];
      }
    }
    if (this.shifter && this.shifter.node) {
      try {
        this.shifter.node.onaudioprocess = null;
        this.shifter.node.disconnect();
      } catch (e) {}
    }
    if (this.ringOsc) {
      try {
        this.ringOsc.stop();
        this.ringOsc.disconnect();
      } catch (e) {}
      this.ringOsc = null;
    }
    if (this.limiterNode) {
      try { this.limiterNode.disconnect(); } catch (e) {}
    }
    if (this.monitorGain) {
      try { this.monitorGain.disconnect(); } catch (e) {}
    }
    if (this.directMonitorGain) {
      try { this.directMonitorGain.disconnect(); } catch (e) {}
    }
    if (this.keepAliveGain) {
      try { this.keepAliveGain.disconnect(); } catch (e) {}
    }
  }

  /**
   * Connects a hardware microphone MediaStream to the internal DSP Input Bus
   */
  _attachStreamToInputBus(stream, gainBoost = 1.0) {
    if (!this.ctx || !this.inputBus || !stream) return;
    try {
      const srcNode = this.ctx.createMediaStreamSource(stream);
      const micGain = this.ctx.createGain();
      micGain.gain.setValueAtTime(gainBoost, this.ctx.currentTime);
      srcNode.connect(micGain);
      micGain.connect(this.inputBus);
      this.sourceNodes.push(srcNode, micGain);
    } catch (e) {
      console.warn('[VoiceChanger] Could not attach stream to inputBus:', e);
    }
  }

  _hasLiveStream() {
    if (!this.stream) return false;
    const tracks = this.stream.getAudioTracks();
    return tracks.length > 0 && tracks.some((t) => t.readyState === 'live');
  }

  async _acquireMicrophoneInBackground(requestedDeviceId) {
    if (this._micAcquirePromise) return this._micAcquirePromise;
    this._micAcquirePromise = (async () => {
      // Reuse existing live stream if same deviceId
      if (this._hasLiveStream() && this._activeStreamDeviceId === requestedDeviceId) {
        if (this.isActive && this.sourceNodes.length === 0) {
          this._attachStreamToInputBus(this.stream, 1.0);
        }
        return this.stream;
      }

      if (this.stream) {
        try { this.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
        this.stream = null;
      }

      const openWithTimeout = (constraints, ms = 10000) => {
        return Promise.race([
          navigator.mediaDevices.getUserMedia(constraints),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Mic device request timed out')), ms))
        ]);
      };

      let micStream = null;
      try {
        // A. Try requested device if specific AND verified to exist in connected inputs
        if (requestedDeviceId && requestedDeviceId !== 'default' && this.isValidInputDevice(requestedDeviceId)) {
          try {
            micStream = await openWithTimeout({
              audio: {
                deviceId: { exact: requestedDeviceId },
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
              }
            }, 8000);
          } catch (e1) {
            console.warn('[VoiceChanger] Preferred mic unavailable, falling back to default:', e1.message);
          }
        }

        // B. Fallback to default Windows microphone (10s timeout for multi-driver Windows audio stacks)
        if (!micStream) {
          micStream = await openWithTimeout({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false
            }
          }, 10000);
        }
      } catch (micErr) {
        console.warn('[VoiceChanger] Microphone capture error:', micErr.message);
      }

      if (micStream && micStream.getAudioTracks().length > 0) {
        this.stream = micStream;
        this._activeStreamDeviceId = requestedDeviceId;
        if (this.isActive && this.ctx && this.inputBus) {
          this._attachStreamToInputBus(micStream, 1.0);
        }
        console.log('[VoiceChanger] Mikrofon erfolgreich aktiviert!');
      } else {
        console.warn('[VoiceChanger] Kein Mikrofon aktiv (DSP-Graph läuft für Demo-Vorhören).');
      }
      return micStream;
    })().finally(() => {
      this._micAcquirePromise = null;
    });
    return this._micAcquirePromise;
  }

  async start(options = {}) {
    if (this._startPromise) {
      return this._startPromise;
    }
    this._startPromise = this._doStart(options).finally(() => {
      this._startPromise = null;
    });
    return this._startPromise;
  }

  async _doStart(options = {}) {
    const nextInputId = options.inputDeviceId || this.inputDeviceId || 'default';
    const canKeepStream = this._hasLiveStream() && this._activeStreamDeviceId === nextInputId;

    await this.initAudioContext();
    this.cleanupStreamsAndGraph(canKeepStream);

    this.inputDeviceId = nextInputId;
    this.outputDeviceId = options.outputDeviceId !== undefined ? options.outputDeviceId : this.outputDeviceId;
    this.monitorDeviceId = options.monitorDeviceId || this.monitorDeviceId || 'default';

    if (options.monitorEnabled !== undefined) {
      this.params.monitorEnabled = Boolean(options.monitorEnabled);
    } else {
      this.params.monitorEnabled = true;
    }
    this.params.monitorVolume = options.monitorVolume !== undefined
      ? Math.max(20, Math.min(200, Number(options.monitorVolume)))
      : (this.params.monitorVolume || 100);

    // 1. Build DSP Audio Graph first so demo preview & effects are immediately operational
    this.buildAudioGraph();

    if (this.ctx && this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }

    this.isActive = true;

    // 2. Attach cached live mic stream immediately OR acquire mic in background/foreground
    if (canKeepStream && this.stream) {
      this._attachStreamToInputBus(this.stream, 1.0);
    } else if (options.nonBlockingMic) {
      this._acquireMicrophoneInBackground(this.inputDeviceId).catch(() => {});
    } else {
      await this._acquireMicrophoneInBackground(this.inputDeviceId);
    }

    // Connect outputs safely
    await this.updateMonitorSink().catch(() => {});
    await this.updateDiscordSink().catch(() => {});

    // Watchdog only to resume suspended AudioContext
    this._watchdogInterval = setInterval(() => {
      if (!this.isActive) return;
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }, 1500);

    return { ok: true, hasMic: this._hasLiveStream() };
  }

  buildAudioGraph() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Central Input Bus (receives all active microphones + Demo preview audio)
    this.inputBus = this.ctx.createGain();
    this.inputBus.gain.setValueAtTime(1.0, now);

    // Input VU-Meter Analyser
    this.inputAnalyser = this.ctx.createAnalyser();
    this.inputAnalyser.fftSize = 256;
    this.inputBus.connect(this.inputAnalyser);

    // 2. High-Pass Pre-Filter (removes low rumbling below 80Hz)
    this.preFilter = this.ctx.createBiquadFilter();
    this.preFilter.type = 'highpass';
    this.preFilter.frequency.setValueAtTime(80, now);

    // 2b. Studio Vocal Pre-Amp (+9.5 dB boost = 3.0x so every microphone is loud, clear & present)
    this.preAmpGain = this.ctx.createGain();
    this.preAmpGain.gain.setValueAtTime(3.0, now);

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
    this.trebleNode.frequency.setValueAtTime(4200, now);
    this.trebleNode.gain.setValueAtTime(this.params.eqTreble || 0, now);

    // 4. Low-Latency Doppler Pitch Shifter (1024 samples = ~21ms latency)
    this.shifter = new GranularPitchShifter(this.ctx, 1024);
    this.shifter.setPitch(this.params.pitch || 0);
    this.shifter.setGateThreshold(this.params.noiseGate ?? -55);

    // 5. Dual Formant Filters (Natural vocal resonance)
    this.formantFilter1 = this.ctx.createBiquadFilter();
    this.formantFilter1.type = 'peaking';
    this.formantFilter1.Q.setValueAtTime(1.1, now);

    this.formantFilter2 = this.ctx.createBiquadFilter();
    this.formantFilter2.type = 'peaking';
    this.formantFilter2.Q.setValueAtTime(1.2, now);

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
    this.distortionWet.gain.setValueAtTime(dMix * 0.65, now);

    // 8. Echo / Delay
    this.delayNode = this.ctx.createDelay(1.0);
    this.delayNode.delayTime.setValueAtTime(0.22, now);
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.setValueAtTime(0.22, now);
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
    const mVol = Math.max(0.2, Math.min(1.5, (this.params.masterVolume ?? 100) / 100));
    this.masterGain.gain.setValueAtTime(mVol, now);

    // 11. Brickwall Peak Limiter (-1 dB threshold)
    this.limiterNode = this.ctx.createDynamicsCompressor();
    this.limiterNode.threshold.setValueAtTime(-1.0, now);
    this.limiterNode.knee.setValueAtTime(0, now);
    this.limiterNode.ratio.setValueAtTime(20, now);
    this.limiterNode.attack.setValueAtTime(0.002, now);
    this.limiterNode.release.setValueAtTime(0.05, now);

    // --- AUDIO PIPELINE WIRING ---
    this.inputBus.connect(this.preFilter);
    this.preFilter.connect(this.preAmpGain);
    this.preAmpGain.connect(this.bassNode);
    this.bassNode.connect(this.midNode);
    this.midNode.connect(this.trebleNode);

    // EQ -> Doppler Pitch Shifter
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

    // --- DUAL/TRIPLE OUTPUT ROUTING ---
    // A. MONITOR (Headphones / Speakers)
    this.monitorGain = this.ctx.createGain();
    const isMonOn = Boolean(this.params.monitorEnabled);
    const monVol = Math.max(0, Math.min(2.0, (this.params.monitorVolume ?? 100) / 100));
    this.monitorGain.gain.setValueAtTime(isMonOn ? monVol : 0, now);

    this.limiterNode.connect(this.monitorGain);

    // Keep WebAudio ScriptProcessorNode graph alive via silent pull to ctx.destination
    this.keepAliveGain = this.ctx.createGain();
    this.keepAliveGain.gain.setValueAtTime(0.00001, now);
    this.limiterNode.connect(this.keepAliveGain);
    this.keepAliveGain.connect(this.ctx.destination);

    // Direct destination connection (ALWAYS active when monitoring is enabled for zero latency!)
    this.directMonitorGain = this.ctx.createGain();
    this.directMonitorGain.gain.setValueAtTime(1.0, now);
    this.monitorGain.connect(this.directMonitorGain);
    this.directMonitorGain.connect(this.ctx.destination);

    // Secondary Monitor MediaStream + <audio> element if user selected a specific extra headphone device
    this.monitorDest = this.ctx.createMediaStreamDestination();
    this.monitorGain.connect(this.monitorDest);
    this.monitorAudio = document.getElementById('vcMonitorAudioElement');
    if (!this.monitorAudio) {
      this.monitorAudio = document.createElement('audio');
      this.monitorAudio.id = 'vcMonitorAudioElement';
      this.monitorAudio.autoplay = true;
      this.monitorAudio.muted = false;
      this.monitorAudio.style.display = 'none';
      document.body.appendChild(this.monitorAudio);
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
      this.discordAudio.autoplay = true;
      this.discordAudio.muted = false;
      this.discordAudio.style.display = 'none';
      document.body.appendChild(this.discordAudio);
    }

    // Pin references globally so V8 Garbage Collector never collects active WebAudio nodes
    if (typeof window !== 'undefined') {
      window._activePitchShifterNode = this.shifter.node;
      window._vcActiveNodes = [
        this.inputBus,
        this.preFilter,
        this.preAmpGain,
        this.shifter.node,
        this.limiterNode,
        this.monitorGain,
        this.directMonitorGain,
        this.discordGain
      ];
    }

    this.updateDiscordSink();
    this.updateMonitorSink();
  }

  updateFormantFrequencies() {
    if (!this.ctx || !this.formantFilter1 || !this.formantFilter2) return;
    const now = this.ctx.currentTime;
    const fVal = Math.max(-100, Math.min(100, Number(this.params.formant) || 0));
    const pitchVal = Math.max(-12, Math.min(12, Number(this.params.pitch) || 0));

    const shiftMultiplier = Math.pow(2, (fVal * 0.22 + pitchVal * 0.14) / 12);
    const targetF1 = Math.max(250, Math.min(2200, 650 * shiftMultiplier));
    const targetF2 = Math.max(700, Math.min(3800, 1950 * shiftMultiplier));

    const gainBoost = Math.abs(fVal) > 5 ? 3.5 : 0;
    this.formantFilter1.frequency.setTargetAtTime(targetF1, now, 0.05);
    this.formantFilter1.gain.setTargetAtTime(gainBoost, now, 0.05);

    this.formantFilter2.frequency.setTargetAtTime(targetF2, now, 0.05);
    this.formantFilter2.gain.setTargetAtTime(gainBoost * 0.75, now, 0.05);
  }

  async updateDiscordSink() {
    if (!this.ctx || !this.discordGain || !this.discordAudio) return;
    const now = this.ctx.currentTime;
    const sink = String(this.outputDeviceId || '').trim();
    const isVirtual = Boolean(sink && sink !== 'default' && this.isValidOutputDevice(sink));
    this.discordGain.gain.setTargetAtTime(isVirtual ? 1.2 : 0, now, 0.05);

    if (isVirtual && this.discordDest) {
      try {
        if (this.discordAudio.srcObject !== this.discordDest.stream) {
          this.discordAudio.srcObject = this.discordDest.stream;
        }
        this.discordAudio.volume = 1.0;
        this.discordAudio.muted = false;
        try {
          const p = this.discordAudio.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}

        if (typeof this.discordAudio.setSinkId === 'function') {
          await Promise.race([
            this.discordAudio.setSinkId(sink),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Discord setSinkId timeout')), 1200))
          ]).catch((err) => {
            console.warn('[VoiceChanger] Discord setSinkId warning (non-fatal):', err.message);
          });
        }
      } catch (e) {}
    } else {
      try {
        this.discordAudio.pause();
        this.discordAudio.srcObject = null;
      } catch (e) {}
    }
  }

  async updateMonitorSink() {
    if (!this.ctx || !this.monitorGain) return;
    const now = this.ctx.currentTime;
    const isMonEnabled = Boolean(this.params.monitorEnabled);
    const monVol = Math.max(0, Math.min(2.0, (this.params.monitorVolume ?? 100) / 100));

    this.monitorGain.gain.setTargetAtTime(isMonEnabled ? monVol : 0, now, 0.04);

    // ALWAYS keep directMonitorGain active so default headset/speakers hear live monitor
    if (this.directMonitorGain) {
      this.directMonitorGain.gain.setTargetAtTime(isMonEnabled ? 1.0 : 0, now, 0.02);
    }

    let monSink = (this.monitorDeviceId && this.monitorDeviceId !== 'default' && this.isValidOutputDevice(this.monitorDeviceId))
      ? this.monitorDeviceId
      : '';
    // LOOP PROTECTION: Never send monitor audio to the Discord virtual cable!
    if (monSink && (monSink === this.outputDeviceId || (window.settings && monSink === window.settings.discordAudioDeviceId))) {
      monSink = '';
    }

    if (isMonEnabled && monSink && this.monitorAudio && this.monitorDest) {
      try {
        if (this.monitorAudio.srcObject !== this.monitorDest.stream) {
          this.monitorAudio.srcObject = this.monitorDest.stream;
        }
        this.monitorAudio.volume = 1.0;
        this.monitorAudio.muted = false;
        try {
          const p = this.monitorAudio.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}

        if (typeof this.monitorAudio.setSinkId === 'function') {
          await Promise.race([
            this.monitorAudio.setSinkId(monSink),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Monitor setSinkId timeout')), 1200))
          ]).catch(() => {});
        }
      } catch (e) {}
    } else if (this.monitorAudio) {
      try {
        this.monitorAudio.pause();
        this.monitorAudio.srcObject = null;
      } catch (e) {}
    }
  }

  setParameters(newParams = {}) {
    this.params = { ...this.params, ...newParams };
    if (!this.ctx || !this.isActive) return;
    const now = this.ctx.currentTime;

    if (this.shifter && newParams.pitch !== undefined) {
      this.shifter.setPitch(newParams.pitch);
    }

    this.updateFormantFrequencies();

    if (this.shifter && newParams.noiseGate !== undefined) {
      this.shifter.setGateThreshold(newParams.noiseGate);
    }

    if (this.bassNode && newParams.eqBass !== undefined) {
      this.bassNode.gain.setTargetAtTime(Number(newParams.eqBass) || 0, now, 0.05);
    }
    if (this.midNode && newParams.eqMid !== undefined) {
      this.midNode.gain.setTargetAtTime(Number(newParams.eqMid) || 0, now, 0.05);
    }
    if (this.trebleNode && newParams.eqTreble !== undefined) {
      this.trebleNode.gain.setTargetAtTime(Number(newParams.eqTreble) || 0, now, 0.05);
    }

    if (this.ringDryGain && this.ringWetGain && newParams.robot !== undefined) {
      const r = Math.max(0, Math.min(1, Number(newParams.robot) / 100));
      this.ringDryGain.gain.setTargetAtTime(1 - r, now, 0.05);
      this.ringWetGain.gain.setTargetAtTime(r, now, 0.05);
    }

    if (this.shaperNode && newParams.distortion !== undefined) {
      const d = Math.max(0, Math.min(100, Number(newParams.distortion)));
      this.shaperNode.curve = this.createDistortionCurve(d);
      const distMix = d / 100;
      if (this.distortionDry) this.distortionDry.gain.setTargetAtTime(1 - distMix * 0.5, now, 0.05);
      if (this.distortionWet) this.distortionWet.gain.setTargetAtTime(distMix * 0.65, now, 0.05);
    }

    if (this.delayWet && newParams.echo !== undefined) {
      const e = Math.max(0, Math.min(1, Number(newParams.echo) / 100));
      this.delayWet.gain.setTargetAtTime(e * 0.5, now, 0.05);
    }

    if (this.reverbWet && newParams.reverb !== undefined) {
      const rev = Math.max(0, Math.min(1, Number(newParams.reverb) / 100));
      this.reverbWet.gain.setTargetAtTime(rev * 0.5, now, 0.05);
    }

    if (this.masterGain && newParams.masterVolume !== undefined) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.2, Math.min(1.5, Number(newParams.masterVolume) / 100)), now, 0.05);
    }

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
      noiseGate: preset.noiseGate ?? -55,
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
        monitorEnabled: this.params.monitorEnabled,
        monitorVolume: this.params.monitorVolume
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
      input: Math.min(1.0, inRms * 4.5),
      output: Math.min(1.0, outRms * 4.5)
    };
  }

  /**
   * Spielt eine gesprochene deutsche Demo-Stimme als nativen WebAudio Buffer direkt durch die aktive DSP-Effektkette ab,
   * damit man jede Stimme sofort mit 1 Klick vorhören kann (selbst ohne ins Mikrofon zu sprechen!).
   */
  async playVoicePreview(presetName = '') {
    if (!this.isActive || !this.ctx || !this.inputBus) {
      await this.start({
        inputDeviceId: this.inputDeviceId,
        outputDeviceId: this.outputDeviceId,
        monitorDeviceId: this.monitorDeviceId,
        monitorEnabled: true,
        monitorVolume: Math.max(90, this.params.monitorVolume || 100),
        nonBlockingMic: true
      });
    } else {
      // Ensure monitor is enabled so user hears the demo
      this.params.monitorEnabled = true;
      this.updateMonitorSink();
    }

    if (!this.ctx || !this.inputBus) return;
    if (this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }

    try {
      if (this._activeDemoSource) {
        try { this._activeDemoSource.stop(); } catch (e) {}
        this._activeDemoSource = null;
      }

      if (!this._cachedDemoBuffer) {
        let resp = await fetch('/sounds/voice_demo_sample.mp3');
        if (!resp.ok) {
          resp = await fetch('/sounds/marcel_davis.mp3');
        }
        const arrBuf = await resp.arrayBuffer();
        this._cachedDemoBuffer = await this.ctx.decodeAudioData(arrBuf);
      }

      const bufSource = this.ctx.createBufferSource();
      bufSource.buffer = this._cachedDemoBuffer;
      const demoGain = this.ctx.createGain();
      demoGain.gain.setValueAtTime(0.85, this.ctx.currentTime);

      bufSource.connect(demoGain);
      demoGain.connect(this.inputBus);

      this._activeDemoSource = bufSource;
      bufSource.onended = () => {
        if (this._activeDemoSource === bufSource) {
          this._activeDemoSource = null;
        }
      };
      bufSource.start(0);
    } catch (err) {
      console.warn('[VoiceChanger] Demo preview error:', err);
    }
  }

  stop(releaseMic = false) {
    this.isActive = false;
    this.cleanupStreamsAndGraph(!releaseMic);
    if (this.discordAudio) {
      try {
        this.discordAudio.pause();
        this.discordAudio.srcObject = null;
      } catch (e) {}
    }
    if (this.monitorAudio) {
      try {
        this.monitorAudio.pause();
        this.monitorAudio.srcObject = null;
      } catch (e) {}
    }
  }
}

// Global Singleton Instance
window.voiceChanger = new StreamPulseVoiceChanger();
