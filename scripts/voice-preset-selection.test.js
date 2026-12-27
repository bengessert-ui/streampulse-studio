const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const begin = source.indexOf('const activateThisPreset = async');
const end = source.indexOf('\n    const actBtn = card.querySelector', begin);
function harness(fail) {
  const calls = [], toasts = [];
  const elements = { vcAiEnabledToggle: { checked: true }, vcStartError: { hidden: true }, vcStatusIndicatorChip: { textContent: 'Bereit' } };
  const settings = { voiceChangerAiEnabled: true };
  const voice = { _usingAi: true, isActive: true,
    async stop() { calls.push('stop'); this._usingAi = false; this.isActive = false; },
    applyPreset() { assert.equal(this._usingAi, false); calls.push('preset'); },
    async start() { assert.equal(elements.vcAiEnabledToggle.checked, false); assert.equal(settings.voiceChangerAiEnabled, false); if (fail) throw new Error('Mikrofon nicht verfügbar'); calls.push('start'); this.isActive = true; }
  };
  const context = { window: { voiceChanger: voice }, settings, p: { id: 'radio', name: 'Radio', pitch: -2 }, grid: { querySelectorAll: () => [] },
    document: { getElementById: id => elements[id] || null },
    saveSettingsPatch: async patch => Object.assign(settings, patch), updateVoiceMasterButtonUI() {}, startVcLevelMeter() {}, updateCustomFxSliders() {}, showToast: message => toasts.push(message), console };
  vm.createContext(context);
  vm.runInContext(source.slice(begin, end) + '\nglobalThis.activate = activateThisPreset;', context);
  return { context, calls, toasts, elements };
}
test('Effekt-Karte schaltet aktive KI vor dem Start ausdrücklich aus', async () => {
  const h = harness(false); await h.context.activate();
  assert.deepEqual(h.calls, ['stop', 'preset', 'start', 'preset']);
  assert.match(h.elements.vcStatusIndicatorChip.textContent, /Radio/);
});
test('fehlgeschlagener Preset-Start zeigt keine falsche Aktivierungsbestätigung', async () => {
  const h = harness(true); await h.context.activate();
  assert.equal(h.toasts.length, 0);
  assert.equal(h.elements.vcStartError.hidden, false);
  assert.match(h.elements.vcStartError.textContent, /Mikrofon/);
  assert.equal(h.context.settings.voiceChangerEnabled, false);
});
