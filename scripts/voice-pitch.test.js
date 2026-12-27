const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function render(pitch, invalid = false) {
  let Processor;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/voice-pitch-worklet.js'), 'utf8'), {
    AudioWorkletProcessor: class { constructor() { this.port = {}; } },
    sampleRate: 48000, registerProcessor: (_, type) => { Processor = type; }
  });
  const processor = new Processor();
  processor.port.onmessage({ data: { pitch, gate: 0 } });
  const result = new Float32Array(96000);
  for (let start = 0; start < result.length; start += 128) {
    const input = Float32Array.from({ length: 128 }, (_, i) => invalid ? NaN : 0.25 * Math.sin(2 * Math.PI * 220 * (start + i) / 48000));
    processor.process([[input]], [[result.subarray(start, start + 128)]]);
  }
  return result;
}
test('neutral preset preserves the waveform without pitch coloration', () => {
  const output = render(0);
  for (let i = 0; i < output.length; i++) assert.ok(Math.abs(output[i] - 0.25 * Math.sin(2 * Math.PI * 220 * i / 48000)) < 0.000001);
});
test('pitch shift changes frequency while staying finite and within input peak', () => {
  const output = render(3);
  assert.ok(output.every(value => Number.isFinite(value) && Math.abs(value) <= 0.251));
  let best = 0, frequency = 0;
  for (let hz = 230; hz <= 300; hz++) {
    let real = 0, imaginary = 0;
    for (let i = 48000; i < 96000; i++) { real += output[i] * Math.cos(2 * Math.PI * hz * i / 48000); imaginary += output[i] * Math.sin(2 * Math.PI * hz * i / 48000); }
    const power = real * real + imaginary * imaginary;
    if (power > best) { best = power; frequency = hz; }
  }
  assert.ok(Math.abs(frequency - 220 * Math.pow(2, 3 / 12)) < 15, `dominant frequency ${frequency}`);
});
test('invalid input cannot produce nonfinite output', () => {
  assert.ok(render(-12, true).every(value => value === 0));
});
