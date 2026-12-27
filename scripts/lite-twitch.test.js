const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { memorySettings, loadModule } = require('./lite-fixture');
function fixture(translate) {
  const settings = memorySettings({ liteMode: true, liteSettings: { channel: 'lite_channel' } });
  const configs = [], translations = [];
  class Client extends EventEmitter {
    constructor(config) { super(); configs.push(config); }
    async connect() { this.emit('connected'); }
    async disconnect() {}
  }
  const twitch = loadModule('src/twitch-client.js', {
    './settings-manager': settings, 'tmi.js': { Client },
    './emotes-manager': { loadChannelEmotes() { throw Error('Lite must not download emotes'); } },
    './translator': { async translateToGerman(text, lang, options) {
      translations.push({ text, lang, options });
      return translate ? translate(text) : { translated: 'Hallo zusammen', sourceLang: 'en', isTranslated: true };
    } }
  });
  return { twitch, configs, translations, settings };
}
test('Twitch Lite connects anonymously to exactly one channel despite a saved Studio login and channel list', async () => {
  const { twitch, configs } = fixture();
  twitch.authInfo = { login: 'studio_channel' };
  await twitch.connect('lite_channel', true);
  assert.deepEqual(Array.from(configs[0].channels), ['lite_channel']);
  assert.equal(configs[0].identity, undefined); assert.equal(twitch.isAuthenticated, false);
  twitch.client.emit('roomstate', '#lite_channel', { 'room-id': '123' });
  await twitch.disconnect();
});
test('Every Lite message requests real language detection; wrong channels and stale translations are ignored', async () => {
  let finish;
  const { twitch, translations } = fixture(() => new Promise(resolve => { finish = resolve; }));
  await twitch.connect('lite_channel', true);
  const ignored = await twitch.handleIncomingMessage('#studio_channel', { id: 'wrong' }, 'hi'); assert.equal(ignored, null);
  const pending = twitch.handleIncomingMessage('#lite_channel', { id: 'pending' }, 'hello');
  assert.equal(translations[0].options.detectRemotely, true);
  await twitch.disconnect();
  finish({ translated: 'Hallo', sourceLang: 'en', isTranslated: true });
  assert.equal(await pending, null);
});
test('Moderation removes messages even when translation is still in flight, and Lite escapes HTML', async () => {
  let finish;
  const { twitch } = fixture(text => text === 'delete me' ? new Promise(resolve => { finish = resolve; }) : { translated: text, sourceLang: 'de', isTranslated: false });
  await twitch.connect('lite_channel', true);
  const pending = twitch.handleIncomingMessage('#lite_channel', { id: 'deleted' }, 'delete me');
  twitch.client.emit('messagedeleted', '#lite_channel', 'user', 'delete me', { 'target-msg-id': 'deleted' });
  finish({ translated: 'Lösche mich', sourceLang: 'en', isTranslated: true });
  assert.equal(await pending, null);
  const message = await twitch.handleIncomingMessage('#lite_channel', { id: 'safe' }, '<img src=x onerror=alert(1)>');
  assert.equal(message.messageHtml, '&lt;img src=x onerror=alert(1)&gt;');
  await twitch.disconnect();
});
