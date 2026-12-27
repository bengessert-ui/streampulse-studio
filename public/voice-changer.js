/**
 * StreamPulse Studio - Professional Real-Time DSP Voice Changer (v3.7.3)
 * Multi-Microphone Smart Capture, Low-Latency Doppler Pitch Shifter, Vocal Formants,
 * Robot Vocoder, WaveShaper Distortion, Echo, Studio Reverb & Race-Free Hardware Routing.
 */

class WorkletPitchShifter {
  constructor(ctx) {
    this.node = new AudioWorkletNode(ctx, 'studio-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
  }
  setPitch(pitch) { this.node.port.postMessage({ pitch: Number(pitch) || 0 }); }
  setGateThreshold(gate) { this.node.port.postMessage({ gate: Number.isFinite(Number(gate)) ? Number(gate) : -55 }); }
}

class AiVoiceShifter {
  constructor(ctx, onError, format = {}) {
    this.node = new AudioWorkletNode(ctx, 'studio-ai-voice', { outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit', processorOptions: format });
    this.closed = false; this.busy = false; this.skipped = 0; this.waiting = [];
    this.controller = new AbortController();
    this.node.port.onmessage = async ({ data }) => {
      if (data.error) { onError(new Error(data.error)); return; }
      if (this.closed || !data.audio) return;
      this.waiting.push(data.audio);
      // Drop oldest queued frames on minor GPU jitter instead of aborting the whole live session!
      if (this.waiting.length > 4) {
        this.waiting.splice(0, this.waiting.length - 2);
      }
      this.drain(onError);
    };
  }
  async drain(onError) {
      if(this.busy || this.closed || !this.waiting.length)return;
      const capture=this.waiting.shift();
      this.busy = true;
      try {
        const pcm = new Int16Array(capture.length);
        for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, capture[i])) * 32767);
        const bytes = new Uint8Array(pcm.buffer); let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        const response = await fetch('/api/ai-voices/convert', { method: 'POST', signal: this.controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: btoa(binary) }) });
        const result = await response.json(); if (!response.ok) throw new Error(result.error || 'KI-Verarbeitung fehlgeschlagen.');
        if (this.closed) return;
        const decoded = atob(result.audio); const buffer = new Uint8Array(decoded.length);
        for (let i = 0; i < decoded.length; i++) buffer[i] = decoded.charCodeAt(i);
        const samples = new Int16Array(buffer.buffer); const audio = Float32Array.from(samples, value => value / 32768);
        this.node.port.postMessage({ audio }, [audio.buffer]); this.skipped = 0;
      } catch (error) { if (!this.closed) onError(error); }
      finally { this.busy = false; if(!this.closed)this.drain(onError); }
  }
  close() { this.closed = true; this.controller.abort(); this.node.port.close(); }
  setPitch() {}
  setGateThreshold() {}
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
      monitorEnabled: false
    };

    this.inputDeviceId = 'default';
    this.outputDeviceId = '';
    this.monitorDeviceId = 'default';
    this.isVirtualInput = false;
    this.inputLabel = '';
    this.noiseSuppressionEnabled = true;
    this.routingWarning = '';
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
    if (this._workletContext !== this.ctx) {
      await this.ctx.audioWorklet.addModule('/voice-pitch-worklet.js');
      await this.ctx.audioWorklet.addModule('/ai-voice-worklet.js');
      this._workletContext = this.ctx;
    }
  }

  createDistortionCurve(amount = 0) {
    const k = Math.max(0, Math.min(100, amount)) * 0.75;
    const nSamples = 1024;
    const curve = new Float32Array(nSamples);
    for (let i = 0; i < nSamples; ++i) {
      const x = (i * 2) / (nSamples - 1) - 1;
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
        this.shifter.close?.();
        this.shifter.node.onaudioprocess = null;
        this.shifter.node.disconnect();
        this.shifter.node.port?.close();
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
        return new Promise((resolve, reject) => {
          let expired = false;
          const timer = setTimeout(() => {
            expired = true;
            reject(new Error('Mic device request timed out'));
          }, ms);
          navigator.mediaDevices.getUserMedia(constraints).then(stream => {
            if (expired) {
              stream.getTracks().forEach(track => track.stop());
              return;
            }
            clearTimeout(timer);
            resolve(stream);
          }, error => {
            clearTimeout(timer);
            if (!expired) reject(error);
          });
        });
      };

      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const selected = devices.find(device => device.kind === 'audioinput' && device.deviceId === requestedDeviceId)
        || (requestedDeviceId === 'default' ? devices.find(device => device.kind === 'audioinput' && device.deviceId === 'default') : null);
      const virtualInput = StreamPulseVoiceChanger.isVirtualOrLoopbackInput(selected?.label || '');
      this.isVirtualInput = virtualInput;
      const micProcessing = {
        echoCancellation: false,
        noiseSuppression: !virtualInput && this.noiseSuppressionEnabled,
        autoGainControl: false
      };
      let micStream = null;
      try {
        // A. Try requested device if specific AND verified to exist in connected inputs
        if (requestedDeviceId && requestedDeviceId !== 'default' && this.isValidInputDevice(requestedDeviceId)) {
          try {
            micStream = await openWithTimeout({
              audio: {
                deviceId: { exact: requestedDeviceId },
                ...micProcessing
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
              ...micProcessing
            }
          }, 10000);
        }
      } catch (micErr) {
        console.warn('[VoiceChanger] Microphone capture error:', micErr.message);
      }

      if (micStream && micStream.getAudioTracks().length > 0) {
        const detectedLabel = micStream.getAudioTracks()[0].label || selected?.label || '';
        if (!virtualInput && StreamPulseVoiceChanger.isVirtualOrLoopbackInput(detectedLabel)) {
          try {
            const audio = {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false
            };
            if (requestedDeviceId && requestedDeviceId !== 'default') audio.deviceId = { exact: requestedDeviceId };
            const unprocessedStream = await openWithTimeout({ audio }, 8000);
            if (unprocessedStream.getAudioTracks().length > 0) {
              micStream.getTracks().forEach(track => track.stop());
              micStream = unprocessedStream;
            } else {
              unprocessedStream.getTracks().forEach(track => track.stop());
            }
          } catch (error) {
            console.warn('[VoiceChanger] Could not reopen virtual input without browser processing:', error);
          }
        }
        this.inputLabel = micStream.getAudioTracks()[0].label || selected?.label || '';
        this.isVirtualInput = StreamPulseVoiceChanger.isVirtualOrLoopbackInput(this.inputLabel) || virtualInput;
        await this.updateMonitorSink();
        await this.updateDiscordSink();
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
    this._startPromise = this._doStart(options).catch(async error => {
      await this.stop(true).catch(() => {});
      throw error;
    }).finally(() => {
      this._startPromise = null;
    });
    return this._startPromise;
  }

  async _doStart(options = {}) {
    const generation = this._runGeneration || 0;
    await this.releaseVoiceMeeter();
    this._usingAi = Boolean(document.getElementById('vcAiEnabledToggle')?.checked);
    if (this._usingAi) {
      const selection = { id: document.getElementById('vcAiModelId')?.value || 'beatrice-jvs', speaker: Number(document.getElementById('vcAiSpeakerId')?.value || 0), pitchMatch: document.getElementById('vcAiPitchMatchToggle')?.checked !== false };
      const response = await fetch('/api/ai-voices/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(selection) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'KI konnte nicht gestartet werden.');
      if (result.activeModel?.id !== selection.id || result.activeModel?.speaker !== selection.speaker) throw new Error('Die gewählte KI-Zielstimme konnte nicht bestätigt werden.');
      this._aiFormat = { inputSamples: result.activeModel.inputSamples || 1664, outputRate: result.activeModel.rate || 16000 };
      Object.assign(this.params, { pitch: 0, formant: 0, robot: 0, distortion: 0, reverb: 0, echo: 0, eqBass: 0, eqMid: 0, eqTreble: 0 });
    }
    const nextInputId = options.inputDeviceId || this.inputDeviceId || 'default';
    const canKeepStream = this._hasLiveStream() && this._activeStreamDeviceId === nextInputId;

    await this.initAudioContext();
    this.cleanupStreamsAndGraph(canKeepStream);

    this.inputDeviceId = nextInputId;
    this.outputDeviceId = options.outputDeviceId !== undefined ? options.outputDeviceId : this.outputDeviceId;
    this.monitorDeviceId = options.monitorDeviceId || this.monitorDeviceId || 'default';

    if (options.monitorEnabled !== undefined) {
      this.params.monitorEnabled = Boolean(options.monitorEnabled);
    }
    this.params.monitorVolume = options.monitorVolume !== undefined
      ? Math.max(0, Math.min(150, Number(options.monitorVolume) || 0))
      : (this.params.monitorVolume || 100);

    // Acquisition refreshes sinks too; keep the cable silent until the optional
    // mixer session confirms that the raw microphone has been replaced.
    this._vmPreparing = Boolean(document.getElementById('vcVoiceMeeterModeToggle')?.checked);

    // 1. Build DSP Audio Graph first so demo preview & effects are immediately operational
    this.buildAudioGraph();

    if (this.ctx && this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }

    this.isActive = true;

    const wantVoiceMeeter = !options.skipVoiceMeeter && Boolean(document.getElementById('vcVoiceMeeterModeToggle')?.checked);
    // 2. Attach cached live mic stream immediately OR acquire mic in background/foreground
    if (canKeepStream && this.stream) {
      this._attachStreamToInputBus(this.stream, 1.0);
    } else if (options.nonBlockingMic && options.allowNoMic && !wantVoiceMeeter) {
      this._acquireMicrophoneInBackground(this.inputDeviceId).catch(() => {});
    } else {
      await this._acquireMicrophoneInBackground(this.inputDeviceId);
    }
    if (!options.allowNoMic && !this._hasLiveStream()) throw new Error('Mikrofon konnte nicht gestartet werden. Prüfe den gewählten Eingang und ob Windows das Mikrofon bereitstellt.');

    // Connect outputs safely
    this._vmPreparing = wantVoiceMeeter;
    await this.updateMonitorSink().catch(() => {});
    const outputReady = await this.updateDiscordSink().catch(() => false);
    if (generation !== (this._runGeneration || 0)) { await this.stop(); throw new Error('Start abgebrochen.'); }
    if (wantVoiceMeeter) {
      try {
        if (!this._hasLiveStream() || this.isVirtualInput || !outputReady) throw new Error('Für den B1-Modus ein echtes Mikrofon und einen funktionierenden separaten Kabel-Ausgang wählen.');
        const devices = await navigator.mediaDevices.enumerateDevices();
        const output = devices.find(device => device.kind === 'audiooutput' && device.deviceId === this.outputDeviceId);
        if (!/cable input/i.test(output?.label || '')) throw new Error('Für diesen B1-Modus CABLE Input als Ausgang wählen.');
        const response = await this.voiceMeeterRequest('start', {});
        this._vmToken = response.token;
        if (generation !== (this._runGeneration || 0)) { await this.stop(); throw new Error('Start abgebrochen.'); }
        const token = this._vmToken;
        this._vmPreparing = false;
        this.discordGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.02);
        this._vmPulse = setInterval(() => {
          if (!this._hasLiveStream() || this.discordAudio?.paused) {
            this.stop().catch(error => console.warn('[VoiceMeeter]', error));
            return;
          }
          this.voiceMeeterRequest('pulse', { token }).catch(() => {
            if (this._vmToken !== token) return;
            this.stop().catch(error => console.warn('[VoiceMeeter]', error));
            window.updateVoiceMasterButtonUI?.(false);
            const errorBox = document.getElementById('vcStartError');
            if (errorBox) { errorBox.textContent = 'VoiceMeeter-Verbindung oder Audioweg wurde unterbrochen. Der Voice Changer ist aus; die vorherigen Wege werden wiederhergestellt. Prüfe Mikrofonspur und CABLE Output auf B1 und starte erneut.'; errorBox.hidden = false; }
            const chip = document.getElementById('vcStatusIndicatorChip');
            if (chip) chip.textContent = 'VoiceMeeter getrennt – Voice Changer gestoppt';
          });
        }, 2000);
      } catch (error) { await this.stop(); throw error; }
    }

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

    // Keep the input at unity. Virtual mixers already supply their own level.
    this.preAmpGain = this.ctx.createGain();
    this.preAmpGain.gain.setValueAtTime(1.0, now);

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
    this.shifter = this._usingAi ? new AiVoiceShifter(this.ctx, error => {
      this.stop().catch(console.warn);
      const chip = document.getElementById('vcStatusIndicatorChip'); if (chip) chip.textContent = error.message;
      window.updateVoiceMasterButtonUI?.(false);
      const errorBox = document.getElementById('vcStartError');
      if (errorBox) { errorBox.textContent = error.message; errorBox.hidden = false; }
    }, this._aiFormat) : new WorkletPitchShifter(this.ctx);
    this.shifter.setPitch(this.params.pitch || 0);
    this.shifter.setGateThreshold(this.params.noiseGate ?? -55);

    // 5. Dual Formant Filters (True resonant vocal-tract resonance!)
    this.formantFilter1 = this.ctx.createBiquadFilter();
    this.formantFilter1.type = 'peaking';
    this.formantFilter1.Q.setValueAtTime(1.5, now);

    this.formantFilter2 = this.ctx.createBiquadFilter();
    this.formantFilter2.type = 'peaking';
    this.formantFilter2.Q.setValueAtTime(1.7, now);

    // 5b. Studio Vocal Compressor (keeps speech punchy, smooth & broadcast-loud before FX!)
    this.vocalComp = this.ctx.createDynamicsCompressor();
    this.vocalComp.threshold.setValueAtTime(-18.0, now);
    this.vocalComp.knee.setValueAtTime(12.0, now);
    this.vocalComp.ratio.setValueAtTime(3.2, now);
    this.vocalComp.attack.setValueAtTime(0.006, now);
    this.vocalComp.release.setValueAtTime(0.14, now);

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
    this.distortionDry.gain.setValueAtTime(1 - dMix, now);
    this.distortionWet.gain.setValueAtTime(dMix, now);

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

    // 9. Reverb Convolver (silky 1.35s studio hall tail instead of tinny 0.7s box!)
    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = this.createReverbBuffer(1.35, 2.8);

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
    // Noise Gate & Pitch Shifter run PRE-EQ (after gentle vocal compressor) so EQ cuts NEVER chop speech!
    this.inputBus.connect(this.preFilter);
    this.preFilter.connect(this.preAmpGain);
    this.preAmpGain.connect(this.vocalComp);
    this.vocalComp.connect(this.shifter.node);

    // Pitch Shifter -> 3-Band EQ -> Formant Filters
    this.shifter.node.connect(this.bassNode);
    this.bassNode.connect(this.midNode);
    this.midNode.connect(this.trebleNode);
    this.trebleNode.connect(this.formantFilter1);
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
    this.keepAliveGain.gain.setValueAtTime(0, now);
    this.limiterNode.connect(this.keepAliveGain);
    this.keepAliveGain.connect(this.ctx.destination);

    // Direct destination connection (ALWAYS active when monitoring is enabled for zero latency!)
    this.directMonitorGain = this.ctx.createGain();
    this.directMonitorGain.gain.setValueAtTime(0, now);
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

  }

  updateFormantFrequencies() {
    if (!this.ctx || !this.formantFilter1 || !this.formantFilter2) return;
    const now = this.ctx.currentTime;
    const fVal = Math.max(-100, Math.min(100, Number(this.params.formant) || 0));
    const pitchVal = Math.max(-12, Math.min(12, Number(this.params.pitch) || 0));

    const shiftMultiplier = Math.pow(2, (fVal * 0.28 + pitchVal * 0.16) / 12);
    const targetF1 = Math.max(240, Math.min(1800, 560 * shiftMultiplier));
    const targetF2 = Math.max(850, Math.min(3600, 1850 * shiftMultiplier));

    // Real audible vocal-tract shaping (up to +8.5 dB instead of inaudible +2 dB!)
    const gainBoost = Math.min(8.5, Math.abs(fVal) * 0.085);
    this.formantFilter1.frequency.setTargetAtTime(targetF1, now, 0.04);
    this.formantFilter1.gain.setTargetAtTime(gainBoost, now, 0.04);

    this.formantFilter2.frequency.setTargetAtTime(targetF2, now, 0.04);
    this.formantFilter2.gain.setTargetAtTime(gainBoost * 0.78, now, 0.04);
  }

  async updateDiscordSink() {
    if (!this.ctx || !this.discordGain || !this.discordAudio) return;
    const now = this.ctx.currentTime;
    const sink = String(this.outputDeviceId || '').trim();
    let isVirtual = Boolean(sink && sink !== 'default' && this.isValidOutputDevice(sink));
    this.routingWarning = '';
    const statusChip = document.getElementById('vcStatusIndicatorChip');
    if (statusChip?.title?.includes('Audio-Kreis')) {
      statusChip.title = '';
      statusChip.textContent = this.isActive ? 'Voice Changer aktiv' : 'Bereit';
      statusChip.style.color = '';
    }
    if (isVirtual && this.isVirtualInput) {
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const outputLabel = devices.find(device => device.kind === 'audiooutput' && device.deviceId === sink)?.label || '';
      const sameMixer = (/voicemeeter/i.test(this.inputLabel) && /voicemeeter/i.test(outputLabel))
        || (/cable output/i.test(this.inputLabel) && /cable input/i.test(outputLabel))
        || (/vb-audio virtual cable/i.test(this.inputLabel) && /vb-audio virtual cable/i.test(outputLabel));
      if (sameMixer) {
        isVirtual = false;
        this.routingWarning = 'Virtueller Eingang und Ausgang bilden einen Audio-Kreis (Feedback). Ausgang stummgeschaltet.';
        const chip = document.getElementById('vcStatusIndicatorChip');
        if (chip) {
          chip.textContent = 'Audio-Kreis verhindert';
          chip.title = this.routingWarning;
          chip.style.color = '#f59e0b';
        }
        console.warn('[VoiceChanger] Virtual input and output share an audio bus; output muted to prevent feedback.');
      }
    }
    this.discordGain.gain.setTargetAtTime(0, now, 0.02);

    if (isVirtual && this.discordDest) {
      try {
        if (this.discordAudio.srcObject !== this.discordDest.stream) {
          this.discordAudio.srcObject = this.discordDest.stream;
        }
        this.discordAudio.volume = 1.0;
        this.discordAudio.muted = false;
        if (typeof this.discordAudio.setSinkId !== 'function') throw new Error('Audio output selection unavailable');
        await Promise.race([
          this.discordAudio.setSinkId(sink),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Discord setSinkId timeout')), 1200))
        ]);
        await this.discordAudio.play();
        this.discordGain.gain.setTargetAtTime(this._vmPreparing ? 0 : 1.0, this.ctx.currentTime, 0.05);
        return true;
      } catch (e) {
        this.discordAudio.pause();
        this.discordAudio.srcObject = null;
        this.discordGain.gain.setTargetAtTime(0, now, 0.05);
        console.warn('[VoiceChanger] Virtual output unavailable:', e);
      }
    } else {
      try {
        this.discordAudio.pause();
        this.discordAudio.srcObject = null;
      } catch (e) {}
    }
    return false;
  }

  async updateMonitorSink() {
    if (!this.ctx || !this.monitorGain) return { ok: false, reason: 'not_running' };
    const now = this.ctx.currentTime;
    const isMonEnabled = Boolean(this.params.monitorEnabled);
    const monVol = Math.max(0, Math.min(2.0, (this.params.monitorVolume ?? 100) / 100));

    let monSink = (this.monitorDeviceId && this.monitorDeviceId !== 'default' && this.isValidOutputDevice(this.monitorDeviceId))
      ? this.monitorDeviceId
      : '';
    // LOOP PROTECTION: Never send monitor audio to the Discord virtual cable!
    if (monSink && (monSink === this.outputDeviceId || (window.settings && monSink === window.settings.discordAudioDeviceId))) {
      monSink = '';
    }

    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    if (monSink) {
      const label = devices.find(device => device.kind === 'audiooutput' && device.deviceId === monSink)?.label || '';
      if (StreamPulseVoiceChanger.isVirtualOrLoopbackInput(label)) monSink = '';
    }
    const mixerMode = Boolean(this._vmToken || this._vmPreparing || document.getElementById('vcVoiceMeeterModeToggle')?.checked);
    const defaultOutput = devices.find(device => device.kind === 'audiooutput' && device.deviceId === 'default');
    const defaultIsVirtual = StreamPulseVoiceChanger.isVirtualOrLoopbackInput(defaultOutput?.label || '');
    const allowDefaultMonitor = !this.isVirtualInput && !mixerMode && !defaultIsVirtual;
    const directMonitor = isMonEnabled && !monSink && allowDefaultMonitor;
    const selectedMonitor = isMonEnabled && Boolean(monSink);

    this.monitorGain.gain.setTargetAtTime(directMonitor ? monVol : 0, now, 0.02);

    // Route monitoring to exactly one sink. Playing both paths doubles the sound.
    if (this.directMonitorGain) {
      this.directMonitorGain.gain.setTargetAtTime(directMonitor ? 1.0 : 0, now, 0.02);
    }

    if (selectedMonitor && this.monitorAudio && this.monitorDest) {
      try {
        if (this.monitorAudio.srcObject !== this.monitorDest.stream) {
          this.monitorAudio.srcObject = this.monitorDest.stream;
        }
        this.monitorAudio.volume = 1.0;
        this.monitorAudio.muted = false;
        if (typeof this.monitorAudio.setSinkId !== 'function') throw new Error('Audio output selection unavailable');
        await Promise.race([
          this.monitorAudio.setSinkId(monSink),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Monitor setSinkId timeout')), 1200))
        ]);
        await this.monitorAudio.play();
        this.monitorGain.gain.setTargetAtTime(monVol, this.ctx.currentTime, 0.04);
        return { ok: true };
      } catch (e) {
        this.monitorAudio.pause();
        this.monitorAudio.srcObject = null;
        const fallbackDirect = isMonEnabled && allowDefaultMonitor;
        this.monitorGain.gain.setTargetAtTime(fallbackDirect ? monVol : 0, now, 0.04);
        if (this.directMonitorGain) this.directMonitorGain.gain.setTargetAtTime(fallbackDirect ? 1.0 : 0, now, 0.02);
        console.warn('[VoiceChanger] Selected monitor output unavailable:', e);
        return { ok: fallbackDirect, reason: 'device_unavailable' };
      }
    } else if (this.monitorAudio) {
      try {
        this.monitorAudio.pause();
        this.monitorAudio.srcObject = null;
      } catch (e) {}
    }
    return { ok: !isMonEnabled || directMonitor, reason: isMonEnabled ? 'select_headphones' : null };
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
      if (this.distortionDry) this.distortionDry.gain.setTargetAtTime(1 - distMix, now, 0.05);
      if (this.distortionWet) this.distortionWet.gain.setTargetAtTime(distMix, now, 0.05);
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
    if (this._usingAi) {
      this.setParameters({ pitch: 0, formant: 0, robot: 0, distortion: 0, reverb: 0, echo: 0, noiseGate: -55, eqBass: 0, eqMid: 0, eqTreble: 0 });
      return;
    }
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

  async setNoiseSuppression(enabled) {
    const next = Boolean(enabled);
    if (this.noiseSuppressionEnabled === next) return;
    this.noiseSuppressionEnabled = next;
    if (!this.isActive) return;
    const options = {
      inputDeviceId: this.inputDeviceId,
      outputDeviceId: this.outputDeviceId,
      monitorDeviceId: this.monitorDeviceId,
      monitorEnabled: this.params.monitorEnabled,
      monitorVolume: this.params.monitorVolume
    };
    await this.stop(true);
    await this.start(options);
  }

  setOutputDevice(deviceId) {
    this.outputDeviceId = deviceId || '';
    this.updateDiscordSink();
  }

  setMonitorDevice(deviceId, enabled = null, volume = null) {
    if (deviceId !== undefined) this.monitorDeviceId = deviceId || 'default';
    if (enabled !== null) this.params.monitorEnabled = Boolean(enabled);
    if (volume !== null) this.params.monitorVolume = Number(volume);

    return this.updateMonitorSink();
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
        monitorEnabled: this.params.monitorEnabled,
        monitorVolume: Math.max(90, this.params.monitorVolume || 100),
        nonBlockingMic: true,
        allowNoMic: true,
        skipVoiceMeeter: true
      });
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

      // Isolate demo preview: NEVER leak demo speech to Discord/VoiceMeeter output,
      // and ALWAYS make the demo audible locally even when Monitor is currently OFF!
      const now = this.ctx.currentTime;
      const savedDiscordGain = this._demoRestoreDiscordGain !== undefined
        ? this._demoRestoreDiscordGain
        : (this.discordGain ? this.discordGain.gain.value : 1);
      const savedMonitorGain = this._demoRestoreMonitorGain !== undefined
        ? this._demoRestoreMonitorGain
        : (this.monitorGain ? this.monitorGain.gain.value : 0);
      const savedDirectMonGain = this._demoRestoreDirectMonGain !== undefined
        ? this._demoRestoreDirectMonGain
        : (this.directMonitorGain ? this.directMonitorGain.gain.value : 0);
      this._demoRestoreDiscordGain = savedDiscordGain;
      this._demoRestoreMonitorGain = savedMonitorGain;
      this._demoRestoreDirectMonGain = savedDirectMonGain;

      if (this.discordGain) {
        try { this.discordGain.gain.setTargetAtTime(0, now, 0.01); } catch (_) {}
      }
      if (this.monitorGain) {
        const previewMon = Math.max(0.9, savedMonitorGain);
        try { this.monitorGain.gain.setTargetAtTime(previewMon, now, 0.01); } catch (_) {}
      }
      // CRITICAL FIX: Unmute directMonitorGain when monitorAudio isn't playing, and fix monitorAudioEl -> monitorAudio typo!
      const useAudioEl = Boolean(this.monitorAudio && this.monitorAudio.srcObject && this.monitorDeviceId && this.monitorDeviceId !== 'default');
      if (useAudioEl) {
        try { this.monitorAudio.play().catch(() => {}); } catch (_) {}
      } else if (this.directMonitorGain) {
        try { this.directMonitorGain.gain.setTargetAtTime(Math.max(0.95, savedDirectMonGain), now, 0.01); } catch (_) {}
      }

      const bufSource = this.ctx.createBufferSource();
      bufSource.buffer = this._cachedDemoBuffer;
      const demoGain = this.ctx.createGain();
      demoGain.gain.setValueAtTime(0.9, now);

      bufSource.connect(demoGain);
      demoGain.connect(this.inputBus);

      const restoreGains = () => {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        if (this.discordGain && this._demoRestoreDiscordGain !== undefined) {
          try { this.discordGain.gain.setTargetAtTime(this._demoRestoreDiscordGain, t, 0.02); } catch (_) {}
        }
        if (this.monitorGain && this._demoRestoreMonitorGain !== undefined) {
          try { this.monitorGain.gain.setTargetAtTime(this._demoRestoreMonitorGain, t, 0.02); } catch (_) {}
        }
        if (this.directMonitorGain && this._demoRestoreDirectMonGain !== undefined) {
          try { this.directMonitorGain.gain.setTargetAtTime(this._demoRestoreDirectMonGain, t, 0.02); } catch (_) {}
        }
        this._demoRestoreDiscordGain = undefined;
        this._demoRestoreMonitorGain = undefined;
        this._demoRestoreDirectMonGain = undefined;
      };

      this._activeDemoSource = bufSource;
      bufSource.onended = () => {
        if (this._activeDemoSource === bufSource) {
          this._activeDemoSource = null;
          restoreGains();
        }
      };
      bufSource.start(0);
    } catch (err) {
      console.warn('[VoiceChanger] Demo preview error:', err);
    }
  }

  async voiceMeeterRequest(action, body) {
    const response = await fetch(`/api/voicemeeter/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'VoiceMeeter nicht erreichbar.');
    return data;
  }

  async releaseVoiceMeeter() {
    clearInterval(this._vmPulse);
    const token = this._vmToken;
    this._vmToken = null;
    if (token) {
      const pending = this.voiceMeeterRequest('stop', { token });
      this._vmReleasePromise = pending;
      try { await pending; }
      finally { if (this._vmReleasePromise === pending) this._vmReleasePromise = null; }
    } else if (this._vmReleasePromise) await this._vmReleasePromise;
  }

  async stop(releaseMic = false, options = {}) {
    const wasAi = this._usingAi;
    this._usingAi = false;
    this._vmPreparing = false;
    this._runGeneration = (this._runGeneration || 0) + 1;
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
    await this.releaseVoiceMeeter();
    if (wasAi && !options.keepAi) await fetch('/api/ai-voices/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  }
}

// Global Singleton Instance
window.voiceChanger = new StreamPulseVoiceChanger();
window.addEventListener?.('beforeunload', () => {
  const token = window.voiceChanger?._vmToken;
  if (token) navigator.sendBeacon('/api/voicemeeter/stop', new Blob([JSON.stringify({ token })], { type: 'application/json' }));
});
