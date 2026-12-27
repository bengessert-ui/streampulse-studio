const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LiteAudioQueue } = require('../public/lite-audio');
const turn = () => new Promise(resolve => setImmediate(resolve));
function fixture(overrides = {}) {
  const settings = { ttsEnabled: true, volume: 0, voice: 'de-DE-KatjaNeural' }, audios = [], requests = [], revoked = [], errors = [];
  const player = new LiteAudioQueue({ settings: () => settings,
    fetchAudio: async (url, options) => { requests.push(JSON.parse(options.body)); return { ok: true, blob: async () => ({}) }; },
    createAudio: url => { const audio = { volume: -1, play: async () => {}, pause() { this.paused = true; } }; audios.push(audio); return audio; },
    createUrl: () => 'blob:fixture-' + audios.length, revokeUrl: url => revoked.push(url), failed: error => errors.push(error), ...overrides });
  return { player, settings, audios, requests, revoked, errors };
}
const message = id => ({ id, sourceLang: 'en', translatedText: `Deutsche Nachricht ${id}`, originalText: 'English message' });
test('One voice reads translations in order; zero volume is respected and audio URLs are released', async () => {
  const { player, audios, requests, revoked } = fixture();
  player.enqueue(message('one')); player.enqueue(message('two'));
  await turn(); assert.equal(audios.length, 1); assert.equal(audios[0].volume, 0);
  assert.equal(requests[0].text, 'Deutsche Nachricht one');
  audios[0].onended(); await turn(); assert.equal(audios.length, 2);
  audios[1].onended(); await turn(); assert.equal(player.current, null); assert.equal(revoked.length, 2);
});
test('Disabling or clearing TTS cancels pending synthesis and prevents late playback', async () => {
  let resolveFetch;
  const { player, audios } = fixture({ fetchAudio: () => new Promise(resolve => { resolveFetch = resolve; }) });
  player.enqueue(message('late')); player.enqueue(message('queued'));
  player.stop(); resolveFetch({ ok: true, blob: async () => ({}) });
  await turn(); assert.equal(audios.length, 0); assert.equal(player.queue.length, 0); assert.equal(player.current, null);
});
test('Skipping and deleted messages cannot leave an old voice playing', async () => {
  const { player, audios } = fixture();
  player.enqueue(message('one')); player.enqueue(message('two')); player.enqueue(message('three'));
  await turn(); player.remove('two'); player.skip(); await turn();
  assert.equal(audios[0].paused, true); assert.equal(player.current.id, 'three');
  player.remove('three'); await turn(); assert.equal(player.current, null);
});
test('Busy chats have a visible bounded queue and failed translations are not read as German', async () => {
  const { player } = fixture();
  player.enqueue({ id: 'failed', sourceLang: 'unknown', originalText: 'bonjour' }); assert.equal(player.current, null);
  for (let i = 0; i < 30; i++) player.enqueue(message(i));
  assert.equal(player.queue.length, 12); assert.equal(player.skipped, 17);
  player.stop(); await turn(); assert.equal(player.current, null);
});
test('Speech waits for the chosen output before playing and uses the latest selection after synthesis',async()=>{
  let ready;const audios=[];
  const f=fixture({fetchAudio:()=>new Promise(resolve=>ready=resolve),createAudio:()=>{const audio={volume:0,async setSinkId(value){this.sink=value;},async play(){assert.equal(this.sink,'headphones');this.started=true;},pause(){}};audios.push(audio);return audio;}});
  f.settings.audioDeviceId='old-device';f.player.enqueue(message('one'));f.settings.audioDeviceId='headphones';
  ready({ok:true,blob:async()=>({})});await turn();assert.equal(audios[0].started,true);assert.equal(audios[0].sink,'headphones');
  f.player.stop();await turn();
});
test('An unavailable chosen output stays silent instead of playing through the default device',async()=>{
  let played=false;
  const f=fixture({createAudio:()=>({async setSinkId(){throw Error('not found');},async play(){played=true;},pause(){}})});
  f.settings.audioDeviceId='missing';f.player.enqueue(message('one'));await turn();
  assert.equal(played,false);assert.match(f.errors[0],/Audioausgabe ist nicht verfügbar/);assert.equal(f.player.current,null);
});
test('A preview can test the selected output with chat reading off, and changing routes cancels the old voice',async()=>{
  let allowRoute;const audio={volume:0,paused:false,async setSinkId(){await new Promise(resolve=>allowRoute=resolve);},async play(){this.started=true;},pause(){this.paused=true;}};
  const f=fixture({createAudio:()=>audio});f.settings.ttsEnabled=false;f.settings.audioDeviceId='headphones';f.player.testOutput();await turn();
  assert.equal(f.player.state().preview,true);f.player.stop();allowRoute();await turn();
  assert.equal(audio.started,undefined);assert.equal(audio.paused,true);assert.equal(f.settings.ttsEnabled,false);assert.equal(f.player.current,null);
});
test('On-demand message reading, replay last and readUsername work cleanly even with auto-TTS off', async () => {
  const f = fixture();
  f.settings.ttsEnabled = false;
  f.settings.rate = 15;
  assert.equal(f.player.replayLast(), false);
  assert.equal(f.player.speakNow('Manuell vorgelesen', 'msg-1'), true);
  await turn();
  assert.equal(f.audios.length, 1);
  assert.equal(f.requests[0].text, 'Manuell vorgelesen');
  assert.equal(f.requests[0].rate, 15);
  assert.equal(f.player.state().hasLast, true);
  f.audios[0].onended();
  await turn();
  assert.equal(f.player.replayLast(), true);
  await turn();
  assert.equal(f.audios.length, 2);
  assert.equal(f.requests[1].text, 'Manuell vorgelesen');
  f.audios[1].onended();
  await turn();
  f.settings.ttsEnabled = true;
  f.settings.readUsername = true;
  f.player.enqueue({ id: 'u1', username: 'Alex', sourceLang: 'en', translatedText: 'Hallo Welt' });
  await turn();
  assert.equal(f.requests[2].text, 'Alex sagt: Hallo Welt');
  f.player.stop();
  await turn();
});
