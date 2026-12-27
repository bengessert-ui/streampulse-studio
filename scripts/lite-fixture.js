// Isolated app server: no user settings, Twitch account, audio devices or VoiceMeeter are touched.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { effectiveSettings, routeProfilePatch } = require('../src/lite-mode');
const { createRequire } = require('node:module');
function memorySettings(initial = {}) {
  let raw = { channel: 'studio_channel', joinedChannels: ['studio_channel', 'second_channel'],
    authOAuthToken: 'fixture-private-token', authUsername: 'studio_channel', volume: 39,
    botEnabled: true, obsAutoConnect: true, autoCheckUpdates: false, liteMode: false, liteSettings: {}, ...initial };
  return { get: () => effectiveSettings(raw), getRaw: () => raw,
    save(patch = {}) { raw = { ...raw, ...routeProfilePatch(raw, patch) }; return this.get(); } };
}
function loadModule(file, replacements = {}, globals = {}) {
  const filename = path.resolve(__dirname, '..', file);
  const nativeRequire = createRequire(filename);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    require: name => Object.hasOwn(replacements, name) ? replacements[name] : nativeRequire(name),
    module, exports: module.exports, __filename: filename, __dirname: path.dirname(filename),
    process, console, Buffer, URL, AbortController, AbortSignal, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate,
    ...globals
  }, { filename });
  return module.exports;
}
function fixture(initial = {}) {
  const settings = memorySettings(initial), calls = [], twitch = new EventEmitter();
  Object.assign(twitch, {
    currentChannel: '', state: 'disconnected', extractChannelName: input => String(input || '').replace(/^#/, ''),
    getStatus() { return { status: this.state, channel: this.currentChannel, connected: this.state === 'connected', connecting: this.state === 'connecting' }; },
    async connect(channel) { calls.push(['connect', channel, settings.get().authOAuthToken]); this.currentChannel = channel; this.state = 'connected'; this.emit('status', this.getStatus()); },
    async disconnect() { calls.push(['disconnect']); this.state = 'disconnected'; this.emit('status', this.getStatus()); }
  });
  const manager = (name, extra = {}) => Object.assign(new EventEmitter(), extra);
  const bot = manager('bot', { init: () => calls.push(['bot.init']), stopTimers: () => calls.push(['bot.stop']), getCommands: () => [], getTimers: () => [], checkMessage: () => calls.push(['bot.message']) });
  const obs = manager('obs', { init: () => calls.push(['obs.init']), suspend: () => calls.push(['obs.stop']), getStatus: () => ({ connected: false }) });
  const ai = { async cancel() { calls.push(['ai.cancel']); }, async stop() { calls.push(['ai.stop']); }, status: () => ({ active: false }) };
  const voiceMeeter = { session: null, async recover() {}, async stop(token) { calls.push(['vm.stop', token]); this.session = null; } };
  const server = loadModule('src/server.js', {
    './settings-manager': settings, './twitch-client': twitch,
    './emotes-manager': {}, './update-manager': { setBroadcast() {}, getStatus: () => ({}) },
    './soundboard-manager': manager('sounds', { getAllSounds: () => [], checkChatForTrigger: () => calls.push(['sound.trigger']) }),
    './bot-manager': bot, './obs-manager': obs, './stats-manager': manager('stats', { getStats: () => ({}), recordMessage: () => calls.push(['stats.message']) }),
    './chat-summarizer': {}, './voice-changer-library': {},
    './tts-engine': { GERMAN_VOICES: [], TtsEngine: class { async synthesizeToBuffer() { calls.push(['tts']); return Buffer.from('fixture'); } } },
    './voicemeeter-manager': { VoiceMeeterManager: class { constructor() { return voiceMeeter; } } },
    './ai-voice-manager': { AiVoiceManager: class { constructor() { return ai; } } }
  });
  let overlayOpen = false;
  server.registerWindowControllers({ openOverlay() { overlayOpen = true; server.notifyOverlayStatus(true); }, closeOverlay() { overlayOpen = false; server.notifyOverlayStatus(false); }, isOverlayOpen: () => overlayOpen,
    updateOverlayWindow: () => {}, updatePopupWindow: () => {}, setPopupDragMode: () => {} });
  return { ...server, settings, twitch, calls, ai, bot, obs, voiceMeeter };
}
module.exports = { memorySettings, loadModule, fixture };
