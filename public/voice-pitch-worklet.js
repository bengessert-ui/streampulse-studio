// Audio-thread pitch processing with overshoot-clamped cubic interpolation & hysteresis hold gate.
class StudioPitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(32768);
    this.index = 0; this.phase = 0; this.ratio = 1; this.targetRatio = 1;
    this.pitch = 0; this.envelope = 0; this.gain = 1; this.threshold = 0;
    this.holdSamples = Math.round(sampleRate * 0.12); // 120ms speech hold prevents word chopping!
    this.holdCounter = 0;
    this.span = Math.round(sampleRate * 0.046);
    this.port.onmessage = ({ data }) => {
      if (Number.isFinite(data.pitch)) {
        this.pitch = Math.max(-12, Math.min(12, data.pitch));
        this.targetRatio = Math.pow(2, this.pitch / 12);
      }
      if (Number.isFinite(data.gate)) this.threshold = data.gate >= 0 ? 0 : Math.pow(10, data.gate / 20);
    };
  }
  read(delay) {
    const position = (this.index - delay + 32768) % 32768;
    const base = Math.floor(position);
    const f = position - base;
    // Overshoot-clamped 4-point Catmull-Rom cubic interpolation (eliminates metallic linear aliasing!)
    const s0 = this.buffer[(base - 1) & 32767];
    const s1 = this.buffer[base & 32767];
    const s2 = this.buffer[(base + 1) & 32767];
    const s3 = this.buffer[(base + 2) & 32767];
    const a0 = -0.5 * s0 + 1.5 * s1 - 1.5 * s2 + 0.5 * s3;
    const a1 = s0 - 2.5 * s1 + 2.0 * s2 - 0.5 * s3;
    const a2 = -0.5 * s0 + 0.5 * s2;
    const interp = ((a0 * f + a1) * f + a2) * f + s1;
    const lo = s1 < s2 ? s1 : s2;
    const hi = s1 > s2 ? s1 : s2;
    return interp < lo ? lo : (interp > hi ? hi : interp);
  }
  process(inputs, outputs) {
    const input = inputs[0]?.[0]; const output = outputs[0]?.[0];
    if (!output) return true;
    for (let i = 0; i < output.length; i++) {
      const value = Number.isFinite(input?.[i]) ? input[i] : 0;
      const absVal = Math.abs(value);
      this.envelope += (absVal - this.envelope) * (absVal > this.envelope ? 0.08 : 0.0004);
      let target = 1;
      if (this.threshold > 0) {
        if (this.envelope >= this.threshold) {
          this.holdCounter = this.holdSamples;
          target = 1;
        } else if (this.holdCounter > 0 && this.envelope >= this.threshold * 0.5) {
          this.holdCounter--;
          target = 1;
        } else if (this.holdCounter > 0) {
          this.holdCounter--;
          target = 1;
        } else {
          target = Math.max(0.02, this.envelope / this.threshold);
        }
      }
      this.gain += (target - this.gain) * (target > this.gain ? 0.045 : 0.00045);
      const clean = value * this.gain;
      this.buffer[this.index] = clean;
      this.ratio += (this.targetRatio - this.ratio) * 0.0012;
      if (Math.abs(this.pitch) < 0.01 && Math.abs(this.ratio - 1) < 0.001) output[i] = clean;
      else {
        const other = (this.phase + 0.5) % 1;
        const weight = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phase);
        output[i] = this.read(128 + this.phase * this.span) * weight + this.read(128 + other * this.span) * (1 - weight);
      }
      this.index = (this.index + 1) & 32767;
      this.phase = (this.phase + (1 - this.ratio) / this.span + 1) % 1;
    }
    return true;
  }
}
registerProcessor('studio-pitch', StudioPitchProcessor);
