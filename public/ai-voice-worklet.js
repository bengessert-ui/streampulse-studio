class AiVoiceProcessor extends AudioWorkletProcessor {
  constructor(options = {}) {
    super();
    const format = options.processorOptions || {};
    this.captureLength = format.inputSamples === 3840 ? 3840 : 1664;
    this.outputRate = format.outputRate === 22050 ? 22050 : 16000;
    this.capture = new Float32Array(this.captureLength); this.captured = 0; this.inputPhase = 0;
    this.queue = new Float32Array(32768); this.read = 0; this.write = 0; this.available = 0; this.outputPhase = 0;
    this.filter1 = 0; this.filter2 = 0; this.playing = false; this.waitSamples = 0; this.started = false;
    this.port.onmessage = ({ data }) => {
      if (!(data.audio instanceof Float32Array)) return;
      if (this.available + data.audio.length >= this.queue.length) { this.port.postMessage({error:'KI-Ausgabepuffer überlastet. Voice Changer erneut starten.'}); return; }
      for (const value of data.audio) { this.queue[this.write] = Number.isFinite(value) ? value : 0; this.write = (this.write + 1) & 32767; this.available++; }
      if (!this.started && this.available > 1) { this.started = true; this.waitSamples = this.outputRate === 22050 ? Math.round(sampleRate*0.06) : 0; }
      if (this.available > 1) this.playing = true;
    };
  }
  process(inputs, outputs) {
    const input = inputs[0]?.[0]; const output = outputs[0]?.[0]; if (!output) return true;
    const step = 16000 / sampleRate;
    const outputStep = this.outputRate / sampleRate;
    const alpha = 1 - Math.exp(-2 * Math.PI * 6500 / sampleRate);
    for (let i = 0; i < output.length; i++) {
      const value = Number.isFinite(input?.[i]) ? input[i] : 0;
      this.filter1 += alpha * (value - this.filter1); this.filter2 += alpha * (this.filter1 - this.filter2);
      this.inputPhase += step;
      if (this.inputPhase >= 1) {
        this.inputPhase -= 1; this.capture[this.captured++] = this.filter2;
        if (this.captured === this.capture.length) {
          this.port.postMessage({ audio: this.capture }, [this.capture.buffer]);
          this.capture = new Float32Array(this.captureLength); this.captured = 0;
        }
      }
      output[i] = 0;
      if (this.waitSamples > 0) { this.waitSamples--; continue; }
      if (this.playing && this.available >= 2) {
        output[i] = this.queue[this.read] * (1 - this.outputPhase) + this.queue[(this.read + 1) & 32767] * this.outputPhase;
        this.outputPhase += outputStep;
        if (this.outputPhase >= 1) { this.outputPhase -= 1; this.read = (this.read + 1) & 32767; this.available--; }
      } else this.playing = false;
    }
    return true;
  }
}
registerProcessor('studio-ai-voice', AiVoiceProcessor);
