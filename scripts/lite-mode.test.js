const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');
const { WebSocket } = require('ws');
const { effectiveSettings, sanitizeLiteProfile } = require('../src/lite-mode');
const { LiteController } = require('../src/lite-controller');
const { memorySettings, fixture, loadModule } = require('./lite-fixture');

function controller(initial = {}) {
  const settings = memorySettings(initial), calls = [];
  const result = { settings, calls, twitch: { async disconnect() { calls.push('disconnect'); }, async connect(channel) { calls.push('connect:' + channel); } },
    ai: { async cancel() { calls.push('ai.cancel'); }, async stop() { calls.push('ai.stop'); } },
    voiceMeeter: { session: { token: 'owned-session' }, async stop(token) { assert.equal(token, 'owned-session'); calls.push('vm.restore'); this.session = null; } },
    bot: { stopTimers() { calls.push('bot.stop'); }, init() { calls.push('bot.start'); } },
    obs: { suspend() { calls.push('obs.stop'); }, init() { calls.push('obs.start'); } },
    notify(type) { calls.push(type); }, async changed(settings, switched) { calls.push(switched ? 'view.changed' : 'settings.changed'); } };
  return { ...result, mode: new LiteController(result) };
}
test('Lite settings are reversible and never overwrite Studio channels, sound, layout or login', () => {
  const settings = memorySettings({ voice: 'studio-voice', overlayWidth: 650 });
  const before = structuredClone(settings.getRaw());
  settings.save({ liteMode: true });
  const lite = settings.get();
  assert.equal(lite.channel, ''); assert.equal(lite.authOAuthToken, '');
  assert.equal(lite.botEnabled, false); assert.equal(lite.obsAutoConnect, false);
  assert.equal(lite.translateEnabled, true); assert.equal(lite.targetLanguage, 'de');
  settings.save({ channel: 'another_channel', volume: 0, voice: 'de-DE-ConradNeural', overlayWidth: 400 });
  assert.equal(settings.get().volume, 0);
  settings.save({ liteMode: false });
  const { liteSettings, ...after } = settings.getRaw();
  const { liteSettings: oldProfile, ...original } = before;
  assert.deepEqual(after, original);
  assert.equal(liteSettings.channel, 'another_channel'); assert.equal(liteSettings.overlayWidth, 400);
  settings.save({ liteMode: true }); assert.equal(settings.get().channel, 'another_channel');
});
test('The real settings manager saves the raw Studio profile and restores Lite after a reload', () => {
  const files = new Map(), directories = new Set(); let clock = 0;
  const fakeFs = {
    existsSync: file => files.has(file) || directories.has(file),
    mkdirSync: file => directories.add(file),
    writeFileSync: (file, text) => files.set(file, { text: String(text), mtimeMs: ++clock }),
    readFileSync: file => files.get(file).text,
    statSync: file => ({ size: files.get(file).text.length, mtimeMs: files.get(file).mtimeMs }),
    copyFileSync: (from, to) => files.set(to, { ...files.get(from), mtimeMs: ++clock }),
    renameSync: (from, to) => { files.set(to, { ...files.get(from), mtimeMs: ++clock }); files.delete(from); },
    unlinkSync: file => files.delete(file),
    readdirSync: dir => [...files.keys()].filter(file => path.dirname(file) === dir).map(file => path.basename(file))
  };
  const settings = loadModule('src/settings-manager.js', { fs: fakeFs, electron: { app: { getPath: () => path.resolve('fixture-user-data') } } });
  settings.save({ channel: 'my_studio', voice: 'my_voice', volume: 34, botEnabled: true, authOAuthToken: 'saved-login' });
  settings.save({ liteMode: true });
  const effective = settings.save({ channel: 'my_lite', volume: 91, popupBgOpacity:0,overlayTextColor:'#ffeedd',audioDeviceId:'headphones',popupSoundEnabled:true,popupSoundType:'chime',popupSoundVolume:22,popupDuration:45,overlayAutoHide:30 });
  assert.equal(effective.channel, 'my_lite'); assert.equal(effective.authOAuthToken, '');
  const saved = JSON.parse(files.get(settings.getSettingsFilePath()).text);
  assert.equal(saved.channel, 'my_studio'); assert.equal(saved.authOAuthToken, 'saved-login');
  assert.equal(saved.liteSettings.channel, 'my_lite');
  settings.load(); assert.equal(settings.get().channel, 'my_lite'); assert.equal(settings.get().botEnabled, false);
  assert.equal(settings.get().popupBgOpacity,0);assert.equal(settings.get().overlayTextColor,'#ffeedd');assert.equal(settings.get().audioDeviceId,'headphones');
  assert.equal(settings.get().popupSoundEnabled,true);assert.equal(settings.get().popupSoundType,'chime');assert.equal(settings.get().popupSoundVolume,22);assert.equal(settings.get().popupDuration,45);assert.equal(settings.get().overlayAutoHide,30);
  settings.save({ liteMode: false }); assert.equal(settings.get().channel, 'my_studio');
  assert.equal(settings.get().volume, 34); assert.equal(settings.get().voice, 'my_voice');
});
test('Lite appearance, transparent presets and audio output remain independent of Studio',()=>{
  const settings=memorySettings({popupBgColor:'#123456',popupBgOpacity:45,overlayTextColor:'#abcdef',audioDeviceId:'studio-speakers'});
  settings.save({liteMode:true});
  settings.save(sanitizeLiteProfile({designPreset:'popup-text'}));
  assert.equal(settings.get().popupBgOpacity,0);assert.equal(settings.get().popupBorderWidth,0);assert.equal(settings.get().popupShowTimerBar,false);
  settings.save(sanitizeLiteProfile({designPreset:'overlay-text'}));
  for(const key of ['overlayBgOpacity','overlayOuterBorderWidth','overlayOuterGlow','overlayBubbleBgOpacity','overlayBubbleBorderWidth'])assert.equal(settings.get()[key],0);
  settings.save(sanitizeLiteProfile({popupBgColor:'#ffeedd',popupFontSize:26,popupBorderRadius:0,overlayTextColor:'#ffccaa',overlayShowOriginal:false,audioDeviceId:'headphones'}));
  assert.equal(settings.get().popupBgColor,'#ffeedd');assert.equal(settings.get().popupFontSize,26);assert.equal(settings.get().popupBorderRadius,0);
  assert.equal(settings.get().overlayTextColor,'#ffccaa');assert.equal(settings.get().overlayShowOriginal,false);
  settings.save({liteMode:false});
  assert.equal(settings.get().popupBgColor,'#123456');assert.equal(settings.get().popupBgOpacity,45);assert.equal(settings.get().overlayTextColor,'#abcdef');assert.equal(settings.get().audioDeviceId,'studio-speakers');
  settings.save({liteMode:true});settings.save(sanitizeLiteProfile({designPreset:'popup-reset'}));
  assert.equal(settings.get().popupBgOpacity,96);assert.equal(settings.get().popupFontSize,18);
  assert.equal(settings.get().overlayShowOriginal,false);assert.equal(settings.get().audioDeviceId,'headphones');
});
test('Lite rejects invalid appearance and audio fields while accepting zero opacity and bounded values',()=>{
  for(const input of [{popupBgColor:'red'},{overlayTextColor:'var(--x)'},{popupFontSize:'NaN'},{popupShowOriginal:1},{overlayFontFamily:'injected'},{audioDeviceId:{}},{audioDeviceId:'bad\noutput'},{designPreset:'bad'}])assert.throws(()=>sanitizeLiteProfile(input));
  assert.deepEqual(sanitizeLiteProfile({popupBgOpacity:0,overlayBubbleBgOpacity:0,popupFontSize:500,overlayOuterBorderWidth:-3,audioDeviceId:''}),{popupBgOpacity:0,overlayBubbleBgOpacity:0,popupFontSize:48,overlayOuterBorderWidth:0,audioDeviceId:'default'});
});
test('Notification sounds and message timers are saved independently and survive design reset',()=>{
  const settings=memorySettings({popupSoundEnabled:true,popupSoundType:'arcade',popupSoundVolume:75,popupDuration:17,overlayAutoHide:45});
  settings.save({liteMode:true});settings.save(sanitizeLiteProfile({popupSoundEnabled:true,popupSoundType:'chime',popupSoundVolume:0,popupDuration:60,overlayAutoHide:240}));
  assert.equal(settings.get().popupSoundEnabled,true);assert.equal(settings.get().popupSoundType,'chime');assert.equal(settings.get().popupSoundVolume,0);assert.equal(settings.get().popupDuration,60);assert.equal(settings.get().overlayAutoHide,240);
  settings.save(sanitizeLiteProfile({designPreset:'popup-reset'}));settings.save(sanitizeLiteProfile({designPreset:'overlay-reset'}));assert.equal(settings.get().popupSoundType,'chime');assert.equal(settings.get().popupDuration,60);assert.equal(settings.get().overlayAutoHide,240);
  settings.save({liteMode:false});assert.equal(settings.get().popupSoundType,'arcade');assert.equal(settings.get().popupSoundVolume,75);assert.equal(settings.get().popupDuration,17);assert.equal(settings.get().overlayAutoHide,45);
  for(const patch of [{popupSoundType:'unknown'},{popupSoundEnabled:'true'},{popupSoundVolume:'NaN'},{overlayAutoHide:Infinity}])assert.throws(()=>sanitizeLiteProfile(patch));
});
test('Mode switch restores the temporary microphone route, stops heavy work and does not join a default Lite channel', async () => {
  const { mode, calls, settings } = controller();
  await mode.setMode(true);
  assert.deepEqual(calls, ['modeChanging', 'vm.restore', 'ai.cancel', 'ai.stop', 'bot.stop', 'obs.stop', 'disconnect', 'chatCleared', 'view.changed']);
  assert.equal(settings.getRaw().authOAuthToken, 'fixture-private-token');
  await mode.connect('https://www.twitch.tv/Example_123?ref=chat');
  assert.equal(settings.get().channel, 'example_123');
  assert.deepEqual(settings.get().joinedChannels, ['example_123']);
  await mode.update({ volume: 20, ttsEnabled: false });
  await mode.setMode(false);
  assert.equal(settings.get().channel, 'studio_channel');
  assert.equal(settings.get().volume, 39);
  assert.equal(settings.get().voiceChangerEnabled, false);
  assert.deepEqual(calls.slice(-3), ['bot.start', 'obs.start', 'connect:studio_channel']);
});
test('A failed audio-route restore leaves Studio selected and permits a later retry', async () => {
  const { mode, voiceMeeter, settings, calls } = controller();
  voiceMeeter.stop = async () => { throw Error('restore failed'); };
  await assert.rejects(mode.setMode(true), /restore failed/);
  assert.equal(settings.get().liteMode, false); assert.equal(mode.switching, false);
  assert.deepEqual(calls, ['modeChanging']);
  voiceMeeter.session = null;
  await mode.setMode(true); assert.equal(settings.get().liteMode, true);
});
test('Mode and channel changes serialize and invalid settings cannot enable extra features', async () => {
  const { mode, settings } = controller();
  await Promise.all([mode.setMode(true), mode.connect('abc'), mode.setMode(false)]);
  assert.equal(settings.get().liteMode, false); assert.equal(settings.getRaw().liteSettings.channel, 'abc');
  await assert.rejects(mode.update({ volume: 50 }), /Lite-Modus/);
  for (const input of ['https://evil.example/path', 'x y', '<script>']) assert.throws(() => sanitizeLiteProfile({ channel: input }));
  assert.throws(() => sanitizeLiteProfile({ ttsEnabled: 'yes' }));
  assert.throws(() => sanitizeLiteProfile({ voice: 'arbitrary' }));
  assert.deepEqual(sanitizeLiteProfile({ volume: 200, botEnabled: true }), { volume: 100 });
});
test('Remote language detection is used for ambiguous Spanish and Swedish; German stays unchanged', async () => {
  const requests = [];
  const translator = loadModule('src/translator.js', {}, { fetch: async url => {
    const text = new URL(url).searchParams.get('q'); requests.push(text);
    const responses = { 'Es increíble': ['Das ist unglaublich', 'es'], 'Det är väldigt bra': ['Das ist sehr gut', 'sv'], 'Hallo zusammen': ['Hallo zusammen', 'de'] };
    const [translated, lang] = responses[text];
    return { ok: true, json: async () => new URL(url).hostname === 'clients5.google.com' ? [[translated, lang]] : [[[translated]], null, lang] };
  } });
  for (const text of ['Es increíble', 'Det är väldigt bra', 'Hallo zusammen']) {
    const result = await translator.translateToGerman(text, 'de', { detectRemotely: true });
    assert.equal(result.isTranslated, text !== 'Hallo zusammen');
  }
  assert.equal(requests.length, 3);
});
test('Translation failure is explicit, and source text remains available', async () => {
  const translator = loadModule('src/translator.js', {}, { fetch: async () => ({ ok: false, status: 503 }) });
  const result = await translator.translateToGerman('Bonjour tout le monde', 'de', { detectRemotely: true });
  assert.equal(result.sourceLang, 'unknown'); assert.equal(result.translated, 'Bonjour tout le monde');
});
test('Translation uses a working fallback, respects provider cooldowns and shares repeated requests', async () => {
  const calls = [];
  const translator = loadModule('src/translator.js', {}, { fetch: async url => {
    calls.push(url);
    if (new URL(url).hostname === 'clients5.google.com') return { ok: false, status: 429 };
    return { ok: true, json: async () => [[['Guten Abend']], null, 'en'] };
  } });
  const [first, duplicate] = await Promise.all([
    translator.translateToGerman('Good evening', 'de', { detectRemotely: true }),
    translator.translateToGerman('Good evening', 'de', { detectRemotely: true })
  ]);
  assert.equal(first.translated, 'Guten Abend'); assert.equal(duplicate.translated, 'Guten Abend');
  assert.equal(calls.length, 2);
  await translator.translateToGerman('Good night', 'de', { detectRemotely: true });
  assert.equal(calls.length, 3); assert.equal(new URL(calls[2]).hostname, 'translate.googleapis.com');
});
test('Real API and WebSocket use one anonymous Lite channel, block Studio actions and preserve the Studio profile', async t => {
  const f = fixture({ liteMode: true, liteSettings: {} });
  assert.equal(f.calls.length, 0, 'Lite boot must not initialize OBS, bot or a default channel');
  const port = await f.startServer(0), base = `http://127.0.0.1:${port}`;
  let socket;
  t.after(async () => { socket?.terminate(); await new Promise(resolve => f.server.close(resolve)); });
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body || {}) });
  const root = await fetch(base + '/', { redirect: 'manual' }); assert.equal(root.headers.get('location'), '/lite.html');
  const page = await fetch(base + '/lite.html').then(r => r.text()); assert.ok(page.includes('lite-audio.js')); assert.ok(!page.includes('src="app.js"'));
  socket = new WebSocket(base); const [data] = await once(socket, 'message'); const init = JSON.parse(data);
  assert.equal(init.data.settings.authOAuthToken, ''); assert.equal(init.data.soundboardSounds, undefined);
  assert.equal((await post('/api/chat/send', { message: 'never send' })).status, 409);
  assert.equal((await post('/api/ai-voices/start', {})).status, 409);
  assert.equal((await post('/api/voicemeeter/start', {})).status, 409);
  assert.equal((await post('/api/settings', { liteMode: false })).status, 400);
  assert.equal((await post('/api/settings', { botEnabled: true })).status, 400);
  assert.equal((await post('/api/lite/connect', { channel: 'https://twitch.tv/test_channel' })).status, 200);
  assert.deepEqual(f.calls.at(-1), ['connect', 'test_channel', '']);
  f.twitch.emit('chatMessage', { id: 'test-1', channel: 'test_channel', originalText: 'hello', translatedText: 'Hallo' });
  assert.ok(!f.calls.some(([action]) => ['bot.message', 'stats.message', 'sound.trigger'].includes(action)));
  assert.equal((await post('/api/lite/settings', { volume: 0, ttsEnabled: false })).status, 200);
  assert.equal(f.settings.get().volume, 0); assert.equal(f.settings.getRaw().volume, 39);
  assert.equal((await post('/api/lite/mode', { enabled: false })).status, 200);
  assert.equal(f.settings.get().channel, 'studio_channel'); assert.equal(f.settings.get().authOAuthToken, 'fixture-private-token');
  assert.equal((await post('/api/settings', { liteMode: false, liteSettings: { channel: 'restored_lite', volume: 40 } })).status, 200, 'A Studio backup must remain importable');
  assert.equal(f.settings.getRaw().liteSettings.channel, 'restored_lite');
  assert.equal((await post('/api/settings', { liteMode: true })).status, 400, 'Backups must not bypass mode cleanup');
});
test('Expanded German voices, speech rate and theme presets work independently of Studio', () => {
  const settings = memorySettings({ voice: 'studio-voice', rate: 5, popupBgColor: '#123456' });
  settings.save({ liteMode: true });
  for (const v of ['de-DE-KatjaNeural', 'de-DE-ConradNeural', 'de-DE-AmalaNeural', 'de-DE-KillianNeural', 'de-AT-IngridNeural', 'de-CH-LeniNeural']) {
    settings.save(sanitizeLiteProfile({ voice: v, rate: 15 }));
    assert.equal(settings.get().voice, v);
    assert.equal(settings.get().rate, 15);
  }
  for (const preset of ['mint', 'violet', 'oled', 'gold']) {
    const popupPatch = sanitizeLiteProfile({ designPreset: `popup-${preset}` });
    assert.ok(popupPatch.popupBgColor && popupPatch.popupAccentColor);
    const overlayPatch = sanitizeLiteProfile({ designPreset: `overlay-${preset}` });
    assert.ok(overlayPatch.overlayBubbleBgColor && overlayPatch.overlayAccentColor);
  }
  settings.save({ liteMode: false });
  assert.equal(settings.get().voice, 'studio-voice');
  assert.equal(settings.get().rate, 5);
  assert.equal(settings.get().popupBgColor, '#123456');
});
