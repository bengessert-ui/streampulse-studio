const { test } = require('node:test');
const assert = require('node:assert/strict');
const yt = require('../src/youtube-audio');
const { loadModule, memorySettings } = require('./lite-fixture');

test('YouTube URL parser extracts video IDs from watch, short, youtu.be, music and raw IDs', () => {
  assert.equal(yt.extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractVideoId('https://youtu.be/6yrdS4tIP9U?t=12'), '6yrdS4tIP9U');
  assert.equal(yt.extractVideoId('https://www.youtube.com/shorts/Oc7Cin_87H4?feature=share'), 'Oc7Cin_87H4');
  assert.equal(yt.extractVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(yt.extractVideoId('https://example.com/not-youtube'), null);
  assert.equal(yt.extractVideoId(''), null);
});

test('YouTube duration parser and formatter work cleanly', () => {
  assert.equal(yt.parseDurationSeconds('0:04'), 4);
  assert.equal(yt.parseDurationSeconds('3:42'), 222);
  assert.equal(yt.parseDurationSeconds('1:02:05'), 3725);
  assert.equal(yt.formatDuration(222), '3:42');
  assert.equal(yt.formatDuration(4), '0:04');
});

test('SoundboardManager stores, updates, trims and deletes custom sounds with metadata', () => {
  const settings = memorySettings({ customSounds: [], soundboardVolume: 80 });
  settings.set = (patch) => settings.save(patch);
  const manager = loadModule('src/soundboard-manager.js', {
    './settings-manager': settings,
    './sound-library': { BUILTIN_SOUNDS: [] }
  });

  const created = manager.addCustomSound({
    name: 'Mein Vine Boom',
    icon: '💥',
    color: '#00f5d4',
    trigger: 'boom',
    audioSrc: '/api/custom-sounds/test.mp3',
    fileName: 'test.mp3',
    sourceType: 'upload',
    startSec: 1.5,
    endSec: 4.2,
    volumeBoost: 1.3
  });

  assert.equal(created.name, 'Mein Vine Boom');
  assert.equal(created.color, '#00f5d4');
  assert.deepEqual(Array.from(created.triggers), ['!boom']);
  assert.equal(created.startSec, 1.5);
  assert.equal(created.endSec, 4.2);
  assert.equal(created.volumeBoost, 1.3);
  assert.equal(created.isCustom, true);

  let emitted = null;
  manager.once('playSound', (p) => { emitted = p; });
  const res = manager.triggerSound(created.id, 'Tester', true, 'trig_123');
  assert.equal(res.ok, true);
  assert.equal(emitted.startSec, 1.5);
  assert.equal(emitted.endSec, 4.2);
  assert.equal(emitted.volumeBoost, 1.3);
  assert.equal(emitted.triggerId, 'trig_123');

  const updated = manager.updateCustomSound(created.id, { name: 'Super Boom', startSec: 2, endSec: 5, volumeBoost: 1.4 });
  assert.equal(updated.name, 'Super Boom');
  assert.equal(updated.startSec, 2);
  assert.equal(updated.endSec, 5);
  assert.equal(updated.volumeBoost, 1.4);

  const removed = manager.deleteCustomSound(created.id);
  assert.equal(removed.id, created.id);
  assert.equal(manager.getAllSounds().length, 0);
});

test('SoundEngine anti-double-audio guard deduplicates VoiceMeeter, same-device, and monitor-off', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound-engine.js'), 'utf8');
  const win = { settings: {}, __validOutputDeviceIds: new Set(['vm_aux', 'vb_cable', 'headset_1']) };
  const ctx = vm.createContext({ window: win, console, Set, Map, Date, Math, Number, String, Boolean, Array, Promise, setTimeout });
  vm.runInContext(code, ctx);
  const engine = win.soundEngine;

  // 1. VoiceMeeter Aux in auto mode -> single path (no double sound!)
  engine.setOutputDevices([
    { deviceId: 'default', label: 'Standard - VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)', groupId: 'grp_vaio' },
    { deviceId: 'vm_aux', label: 'VoiceMeeter Aux Input (VB-Audio VoiceMeeter AUX VAIO)', groupId: 'grp_aux' },
    { deviceId: 'vb_cable', label: 'CABLE Input (VB-Audio Virtual Cable)', groupId: 'grp_cable' },
    { deviceId: 'headset_1', label: 'Headset Earphone', groupId: 'grp_headset' }
  ]);
  engine.setMainSinkId('default');
  engine.setLocalMonitorMode('auto');
  engine.setDiscordRouting(true, 'vm_aux', 0.8);
  const rVm = engine.analyzeRouting(false);
  assert.equal(rVm.playLocal, false);
  assert.equal(rVm.playDiscord, true);
  assert.equal(rVm.reason, 'mixer-auto-dedup');

  // 2. VB-Cable on a PC WITH VoiceMeeter installed in auto mode -> single path (prevents VoiceMeeter A1 echo!)
  engine.setDiscordRouting(true, 'vb_cable', 0.8);
  const rCableVm = engine.analyzeRouting(false);
  assert.equal(rCableVm.playLocal, false);
  assert.equal(rCableVm.playDiscord, true);
  assert.equal(rCableVm.reason, 'cable-via-mixer-dedup');

  // 2b. Separate non-mixer VB-Cable on a PC WITHOUT VoiceMeeter -> dual synced playback
  engine.setOutputDevices([
    { deviceId: 'default', label: 'Standard - Headset Earphone', groupId: 'grp_headset' },
    { deviceId: 'vb_cable', label: 'CABLE Input (VB-Audio Virtual Cable)', groupId: 'grp_cable' },
    { deviceId: 'headset_1', label: 'Headset Earphone', groupId: 'grp_headset' }
  ]);
  const rCable = engine.analyzeRouting(false);
  assert.equal(rCable.playLocal, true);
  assert.equal(rCable.playDiscord, true);
  assert.equal(rCable.reason, 'dual-synced');

  // 3. Explicit monitor-off on VB-Cable -> Discord only (no local duplicate)
  engine.setLocalMonitorMode('off');
  const rOff = engine.analyzeRouting(false);
  assert.equal(rOff.playLocal, false);
  assert.equal(rOff.playDiscord, true);
  assert.equal(rOff.reason, 'monitor-off');

  // 4. Same physical output (groupId match with default) -> never double even when monitor='on'
  engine.setLocalMonitorMode('on');
  engine.setOutputDevices([
    { deviceId: 'default', label: 'Standard - CABLE Input', groupId: 'grp_cable' },
    { deviceId: 'vb_cable', label: 'CABLE Input', groupId: 'grp_cable' }
  ]);
  const rSame = engine.analyzeRouting(false);
  assert.equal(rSame.playLocal, false);
  assert.equal(rSame.playDiscord, true);
  assert.equal(rSame.reason, 'same-device-dedup');

  // 5. System/preview sounds always play local only
  const rSys = engine.analyzeRouting(true);
  assert.equal(rSys.playLocal, true);
  assert.equal(rSys.playDiscord, false);
});

test('SoundEngine supports Live FX modes (slowed/deep/nightcore/chipmunk) and Single Playback Mode', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound-engine.js'), 'utf8');
  const win = { settings: {} };
  const ctx = vm.createContext({ window: win, console, Set, Map, Date, Math, Number, String, Boolean, Array, Promise, setTimeout });
  vm.runInContext(code, ctx);
  const engine = win.soundEngine;

  assert.equal(engine.fxMode, 'normal');
  assert.equal(engine.playbackRate, 1.0);
  assert.equal(engine.singlePlaybackMode, false);

  engine.setSoundFxMode('slowed');
  assert.equal(engine.fxMode, 'slowed');
  assert.equal(engine.playbackRate, 0.82);

  engine.setSoundFxMode('deep');
  assert.equal(engine.playbackRate, 0.70);

  engine.setSoundFxMode('nightcore');
  assert.equal(engine.playbackRate, 1.26);

  engine.setSoundFxMode('chipmunk');
  assert.equal(engine.playbackRate, 1.52);

  engine.setSoundFxMode('unknown_fallback');
  assert.equal(engine.fxMode, 'normal');
  assert.equal(engine.playbackRate, 1.0);

  engine.setSinglePlaybackMode(true);
  assert.equal(engine.singlePlaybackMode, true);
});

test('VoiceChanger library includes the 10 new Pro Studio & Creator presets (v4.10.0)', () => {
  const vcLib = require('../src/voice-changer-library');
  const presets = vcLib.getAllPresets();
  assert.ok(presets.length >= 65, `Expected >= 65 presets, got ${presets.length}`);
  const expectedIds = [
    'studio_broadcast_pro',
    'discord_clarity',
    'walkie_talkie',
    'stadium_megaphone',
    'ultra_helium',
    'final_boss',
    'whisper_ghost',
    'glitch_cyborg',
    'astral_god',
    'concert_autotune'
  ];
  for (const id of expectedIds) {
    const p = vcLib.getPresetById(id);
    assert.ok(p, `Missing preset ${id}`);
    assert.ok(p.name && p.description && Array.isArray(p.tags) && p.tags.length > 0);
  }
});

test('v6.5.0 settings defaults and Windows tray/click-through safety in src/main.js', () => {
  const pkg = require('../package.json');
  assert.equal(pkg.version, '6.6.0');
  assert.equal(pkg.build?.nsis?.allowElevation, false);
  assert.equal(pkg.build?.nsis?.packElevateHelper, false);
  assert.equal(pkg.build?.win?.requestedExecutionLevel, 'asInvoker');
  assert.ok(Array.isArray(pkg.build?.files) && pkg.build.files.includes('!src/native/*.exe'));
  const fs = require('node:fs');
  const path = require('node:path');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.doesNotMatch(mainSrc, /setIgnoreMouseEvents\([^)]*forward\s*:\s*true/, 'Must never pass { forward: true } to setIgnoreMouseEvents on Windows (installs global WH_MOUSE_LL hook blocking System Tray!)');
  assert.doesNotMatch(mainSrc, /setAlwaysOnTop\([^)]*['"]screen-saver['"]/, 'Must use floating instead of screen-saver Z-order so Windows Taskbar & System Tray stay clickable!');

  const emotesManager = require('../src/emotes-manager');
  const info = emotesManager.extractEmotes('Hello PogChamp world <script>', 'testchan', { '305954156': ['6-13'] }, false);
  assert.equal(info.hasEmotes, true);
  assert.equal(info.isOnlyEmotes, false);
  assert.equal(info.emotes.length, 1);
  assert.equal(info.emotes[0].code, 'PogChamp');
  assert.ok(info.textForTranslate.includes('EMOTE0X') && !info.textForTranslate.includes('PogChamp'));

  const restored = emotesManager.restoreEmotes('Hallo EMOTE0X Welt <script>', info.emoteMap);
  assert.equal(restored.plainText, 'Hallo PogChamp Welt <script>');
  assert.equal(restored.spokenText, 'Hallo Welt <script>');
  assert.ok(restored.html.includes('<img class="chat-emote" src="https://static-cdn.jtvnw.net/emoticons/v2/305954156/default/dark/2.0"'));
  assert.ok(restored.html.includes('&lt;script&gt;') && !restored.html.includes('<script>'));

  const onlyEm = emotesManager.extractEmotes('PogChamp', 'testchan', { '305954156': ['0-7'] }, false);
  assert.equal(onlyEm.isOnlyEmotes, true);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'settings-manager.js'), 'utf8');
  assert.match(src, /chatMessageSoundEnabled:\s*false/);
  assert.match(src, /chatHighlightWords:\s*\[\]/);
  assert.match(src, /chatHighlightSound:\s*false/);
  assert.match(src, /soundboardFavorites:\s*\[\]/);
  assert.match(src, /voiceChangerFavorites:\s*\[\]/);
  assert.match(src, /faceFilterEnabled:\s*false/);
  assert.match(src, /faceFilterId:\s*'rainbow_puke'/);
  assert.match(src, /faceFilterReactivity:\s*100/);
  assert.match(src, /faceFilterVoiceReactive:\s*true/);
  assert.match(src, /faceFilterAutoRelease:\s*true/);
  assert.match(src, /faceFilterBgBlurEnabled:\s*false/);
  assert.match(src, /faceFilterContrast:\s*100/);
  assert.match(src, /faceFilterSaturation:\s*100/);
  assert.match(src, /faceFilterWarmth:\s*0/);
  assert.match(src, /faceFilterZoom:\s*100/);
  assert.match(src, /faceFilterLookPreset:\s*'standard'/);
  assert.match(src, /cameraFixEnabled:\s*false/);
  assert.match(src, /activeWebAppId:\s*'ytmusic'/);
  assert.match(src, /customWebApps:\s*\[\]/);
});

test('v6.4.2 Ome.tv preload forces OBS Virtual Camera even with empty initial labels and never tears down live 3D-Cam on filter clicks', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'apps-webview-preload.js'), 'utf8');

  let permissionGranted = false;
  let gumCalls = 0;
  const makeTrack = (label, id) => ({
    kind: 'video',
    label,
    readyState: 'live',
    stopped: false,
    getSettings: () => ({ deviceId: id, width: 1280, height: 720 }),
    applyConstraints: async () => {},
    addEventListener: () => {},
    stop() { this.stopped = true; this.readyState = 'ended'; }
  });
  class FakeStream {
    constructor(tracks = []) { this._tracks = tracks.slice(); }
    getVideoTracks() { return this._tracks.filter((t) => t.kind === 'video'); }
    getAudioTracks() { return this._tracks.filter((t) => t.kind === 'audio'); }
    getTracks() { return this._tracks.slice(); }
    addTrack(t) { this._tracks.push(t); }
    removeTrack(t) { this._tracks = this._tracks.filter((x) => x !== t); }
  }
  const fakeNav = {
    mediaDevices: {
      enumerateDevices: async () => [
        { kind: 'videoinput', deviceId: 'nvidia_id', label: permissionGranted ? 'Camera (NVIDIA Broadcast)' : '' },
        { kind: 'videoinput', deviceId: 'obs_id', label: permissionGranted ? 'OBS Virtual Camera' : '' }
      ],
      getUserMedia: async (c) => {
        gumCalls++;
        permissionGranted = true;
        const reqId = c?.video?.deviceId?.exact || c?.video?.deviceId?.ideal || '';
        if (reqId === 'obs_id') return new FakeStream([makeTrack('OBS Virtual Camera', 'obs_id')]);
        return new FakeStream([makeTrack('Camera (NVIDIA Broadcast)', 'nvidia_id')]);
      }
    }
  };
  const fakeWin = {
    location: { hostname: 'ome.tv' },
    addEventListener: () => {}
  };
  const fakeDoc = {
    createElement: (tag) => {
      if (tag === 'video') return { muted: false, playsInline: false, srcObject: null, readyState: 4, videoWidth: 1280, videoHeight: 720, play: async () => {}, pause: () => {} };
      return {
        width: 1280, height: 720,
        getContext: () => ({ clearRect: () => {}, drawImage: () => {}, fillRect: () => {} }),
        captureStream: () => new FakeStream([makeTrack('canvas-out', 'canvas')])
      };
    }
  };
  const ctx = vm.createContext({
    window: fakeWin, navigator: fakeNav, document: fakeDoc, MediaStream: FakeStream,
    console, setInterval: () => 1, clearInterval: () => {}, cancelAnimationFrame: () => {},
    Set, Map, Array, Object, String, Number, Boolean, Math, Date, Promise
  });
  vm.runInContext(code, ctx);

  // Studio activates 3D-Cam BEFORE Ome.tv calls getUserMedia (while labels are still empty!)
  fakeWin.__spSetFaceFilterState({ studioDirectFeed: true, cameraLabel: 'OBS Virtual Camera', cameraId: '' });
  await fakeNav.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });

  // Post-open verification MUST have swapped NVIDIA Broadcast -> OBS Virtual Camera!
  const st = fakeWin.__spGetWebviewCameraStatus();
  assert.equal(st.active, true);
  assert.equal(st.isStudio3dCam, true);
  assert.equal(st.label, 'OBS Virtual Camera');

  // Clicking another filter calls __spSwitchWebviewCamera('', 'OBS Virtual Camera') -> MUST be a zero-cost no-op (no extra getUserMedia)!
  const beforeCalls = gumCalls;
  const sw = await fakeWin.__spSwitchWebviewCamera('', 'OBS Virtual Camera');
  assert.equal(sw.ok, true);
  assert.equal(sw.alreadyActive, true);
  assert.equal(gumCalls, beforeCalls);

  // enumerateDevices() MUST place OBS Virtual Camera at index 0!
  const listed = await fakeNav.mediaDevices.enumerateDevices();
  assert.equal(listed[0].label, 'OBS Virtual Camera');
});

test('v6.4.3 Discord Split-Cam captures loopback with restrictOwnAudio + no browser AEC/AGC and persists Co-Host audio across Ome.tv Next/Skip', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'apps-webview-preload.js'), 'utf8');

  let capturedDisplayConstraints = null;
  let audioCtxCreated = 0;
  let audioCtxClosed = 0;
  let audioPumpAppended = false;
  const makeTrack = (kind, label, id, settings = {}) => ({
    kind,
    label,
    readyState: 'live',
    stopped: false,
    getSettings: () => ({ deviceId: id, width: 1280, height: 720, ...settings }),
    applyConstraints: async () => {},
    addEventListener: () => {},
    clone() { return makeTrack(kind, label, id + '_clone', settings); },
    stop() { this.stopped = true; this.readyState = 'ended'; }
  });
  class FakeStream {
    constructor(tracks = []) { this._tracks = tracks.slice(); }
    getVideoTracks() { return this._tracks.filter((t) => t.kind === 'video'); }
    getAudioTracks() { return this._tracks.filter((t) => t.kind === 'audio'); }
    getTracks() { return this._tracks.slice(); }
    addTrack(t) { this._tracks.push(t); }
    removeTrack(t) { this._tracks = this._tracks.filter((x) => x !== t); }
  }
  class FakeAudioContext {
    constructor() {
      audioCtxCreated++;
      this.state = 'running';
      this.destTrack = makeTrack('audio', 'mixed-out', 'mix');
    }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; audioCtxClosed++; }
    createMediaStreamDestination() { return { stream: new FakeStream([this.destTrack]) }; }
    createDynamicsCompressor() { return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect: () => {} }; }
    createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect: () => {} }; }
    createGain() { return { gain: { value: 1 }, connect: () => {} }; }
    createAnalyser() { return { fftSize: 256, frequencyBinCount: 128, getByteTimeDomainData: (b) => b.fill(128) }; }
    createMediaStreamSource() { return { connect: () => {}, disconnect: () => {} }; }
  }

  const fakeNav = {
    mediaDevices: {
      enumerateDevices: async () => [
        { kind: 'videoinput', deviceId: 'obs_id', label: 'OBS Virtual Camera' },
        { kind: 'audioinput', deviceId: 'mic_id', label: 'CABLE Output' }
      ],
      getUserMedia: async () => new FakeStream([
        makeTrack('video', 'OBS Virtual Camera', 'obs_id'),
        makeTrack('audio', 'CABLE Output', 'mic_id')
      ]),
      getDisplayMedia: async (c) => {
        capturedDisplayConstraints = c;
        return new FakeStream([
          makeTrack('video', 'Discord', 'window:1:0'),
          makeTrack('audio', 'System audio', 'loopbackWithoutChrome', { restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false })
        ]);
      }
    }
  };
  const fakeDoc = {
    body: {
      appendChild: (el) => { if (el._tag === 'audio') audioPumpAppended = true; }
    },
    createElement: (tag) => {
      if (tag === 'video' || tag === 'audio') {
        return { _tag: tag, muted: false, playsInline: false, autoplay: false, style: {}, srcObject: null, readyState: 4, videoWidth: 1920, videoHeight: 1080, play: async () => {}, pause: () => {}, remove: () => {} };
      }
      return {
        width: 1280, height: 720,
        getContext: () => ({ clearRect: () => {}, drawImage: () => {}, fillRect: () => {}, save: () => {}, restore: () => {}, beginPath: () => {}, roundRect: () => {}, clip: () => {}, stroke: () => {} }),
        captureStream: () => new FakeStream([makeTrack('video', 'canvas-out', 'canvas')])
      };
    }
  };
  const fakeWin = {
    location: { hostname: 'ome.tv' },
    AudioContext: FakeAudioContext,
    addEventListener: () => {}
  };
  const ctx = vm.createContext({
    window: fakeWin, navigator: fakeNav, document: fakeDoc, MediaStream: FakeStream,
    console, setInterval: () => 1, clearInterval: () => {}, cancelAnimationFrame: () => {},
    Set, Map, Array, Object, String, Number, Boolean, Math, Date, Promise
  });
  vm.runInContext(code, ctx);

  // 1. Start Ome.tv call #1 -> opens persistent AudioContext mixer
  const s1 = await fakeNav.mediaDevices.getUserMedia({ video: true, audio: true });
  assert.equal(s1.getAudioTracks().length, 1);
  assert.equal(audioCtxCreated, 1);

  // 2. Start Discord Split-Cam -> MUST pass restrictOwnAudio:true & disable AEC/NS/AGC & attach hidden audio pump!
  const startRes = await fakeWin.__spStartSplitCam({ includeAudio: true, cohostVolume: 140 });
  assert.equal(startRes.ok, true);
  assert.equal(startRes.hasAudio, true);
  assert.equal(startRes.restrictOwnAudio, true);
  assert.equal(capturedDisplayConstraints.audio.restrictOwnAudio, true);
  assert.equal(capturedDisplayConstraints.audio.echoCancellation, false);
  assert.equal(capturedDisplayConstraints.audio.noiseSuppression, false);
  assert.equal(capturedDisplayConstraints.audio.autoGainControl, false);
  assert.equal(audioPumpAppended, true);

  // 3. Simulate Ome.tv Next/Skip (stops old stream track + calls getUserMedia again) -> AudioContext MUST persist (not close/recreate)!
  s1.getAudioTracks()[0].stop();
  const s2 = await fakeNav.mediaDevices.getUserMedia({ video: true, audio: true });
  assert.equal(s2.getAudioTracks().length, 1);
  assert.equal(audioCtxCreated, 1);
  assert.equal(audioCtxClosed, 0);

  const st = fakeWin.__spGetSplitCamAudioStatus();
  assert.equal(st.active, true);
  assert.equal(st.mixerReady, true);
  assert.equal(st.hasCohostAudio, true);
  assert.equal(st.restrictOwnAudio, true);
  assert.equal(st.videoWidth, 1920);
});

test('SoundEngine playAudioSrc plays cleanly to Discord + Local without opts ReferenceError and respects live activeMixerState', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound-engine.js'), 'utf8');
  const createdAudios = [];
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.volume = 1;
      this.playbackRate = 1;
      this.preservesPitch = true;
      this.loop = false;
      this.currentTime = 0;
      this.duration = 12;
      this.readyState = 2;
      this.paused = true;
      this.listeners = new Map();
      createdAudios.push(this);
    }
    addEventListener(ev, fn) { this.listeners.set(ev, fn); }
    async setSinkId(id) { this.sinkId = id; }
    async play() { this.paused = false; this.played = true; }
    pause() { this.paused = true; }
  }
  const win = { settings: {}, __validOutputDeviceIds: new Set(['vb_cable', 'headset_1']) };
  const ctx = vm.createContext({ window: win, Audio: FakeAudio, console, Set, Map, Date, Math, Number, String, Boolean, Array, Promise, setTimeout, setInterval, clearInterval });
  vm.runInContext(code, ctx);
  const engine = win.soundEngine;

  engine.setOutputDevices([
    { deviceId: 'default', label: 'Standard - Headset Earphone', groupId: 'grp_headset' },
    { deviceId: 'vm_vaio', label: 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)', groupId: 'grp_vm' },
    { deviceId: 'vb_cable', label: 'CABLE Input (VB-Audio Virtual Cable)', groupId: 'grp_cable' },
    { deviceId: 'headset_1', label: 'Headset Earphone', groupId: 'grp_headset' }
  ]);
  engine.setMainSinkId('headset_1');
  engine.setLocalMonitorMode('auto');
  engine.setDiscordRouting(true, 'vb_cable', 0.9);
  engine.setSoundFxMode('nightcore');

  // VoiceMeeter driver installed, but NOT running -> must play BOTH local headset & Discord cable!
  engine.setActiveMixerState({ running: false, voicemeeterRunning: false, cableMonitoredByMixer: null });
  const rStoppedVm = engine.analyzeRouting(false);
  assert.equal(rStoppedVm.playLocal, true);
  assert.equal(rStoppedVm.playDiscord, true);
  assert.equal(rStoppedVm.reason, 'dual-synced');

  // VoiceMeeter running AND monitoring CABLE Output on A1 -> dedup local to prevent double sound!
  engine.setActiveMixerState({ running: true, voicemeeterRunning: true, cableMonitoredByMixer: true });
  const rRunningVmMon = engine.analyzeRouting(false);
  assert.equal(rRunningVmMon.playLocal, false);
  assert.equal(rRunningVmMon.playDiscord, true);
  assert.equal(rRunningVmMon.reason, 'cable-via-mixer-dedup');

  // VoiceMeeter running, but CABLE Output A1 is OFF -> play local + Discord cleanly!
  engine.setActiveMixerState({ running: true, voicemeeterRunning: true, cableMonitoredByMixer: false });
  const rRunningVmNoMon = engine.analyzeRouting(false);
  assert.equal(rRunningVmNoMon.playLocal, true);
  assert.equal(rRunningVmNoMon.playDiscord, true);
  assert.equal(rRunningVmNoMon.reason, 'dual-synced');

  // Actually invoke playAudioSrc (YouTube stream with startSec/endSec) and verify both players start with FX rate!
  const ctrl = engine.playAudioSrc('/api/soundboard/youtube/stream?v=6yrdS4tIP9U', 'yt_6yrdS4tIP9U', {
    sendToDiscord: true,
    startSec: 1.2,
    endSec: 3.4,
    volumeBoost: 1.0
  });
  assert.ok(ctrl, 'playAudioSrc must return playback controller (not null/fallback!)');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(createdAudios.length, 2, 'Expected both local and Discord audio elements');
  assert.equal(createdAudios[0].played, true);
  assert.equal(createdAudios[1].played, true);
  assert.equal(createdAudios[1].sinkId, 'vb_cable');
  assert.equal(createdAudios[0].playbackRate, 1.26);
  assert.equal(createdAudios[1].playbackRate, 1.26);
  ctrl.stop();
});

test('audio-auto-config detects VoiceMeeter, Discord, Wave Link, Sonar and computes safe zero-loop routing', () => {
  const auto = require('../src/audio-auto-config');
  const parsed = auto.parseProcessList('"voicemeeterpro.exe","1234","Console","1","45,000 K"\r\n"Discord.exe","2345","Console","1","120,000 K"\r\n"obs64.exe","3456","Console","1","200,000 K"');
  const det = auto.detectRunningAudioAppsFromNames(parsed);
  assert.equal(det.flags.voicemeeter, true);
  assert.equal(det.flags.discord, true);
  assert.equal(det.flags.obs, true);
  assert.equal(det.flags.wavelink, false);

  const inputs = [
    { deviceId: 'default', label: 'Standard - Mikrofon (K66)' },
    { deviceId: 'mic_k66', label: 'Mikrofon (K66)' },
    { deviceId: 'cable_out', label: 'CABLE Output (VB-Audio Virtual Cable)' },
    { deviceId: 'vm_out_b1', label: 'Voicemeeter Out B1 (VB-Audio Voicemeeter VAIO)' }
  ];
  const outputs = [
    { deviceId: 'default', label: 'Standard - VoiceMeeter Input' },
    { deviceId: 'vm_vaio', label: 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)' },
    { deviceId: 'cable_in', label: 'CABLE Input (VB-Audio Virtual Cable)' },
    { deviceId: 'stealth_hp', label: 'Kopfhörer (Stealth 500PC Headset)' }
  ];

  // Scenario 1: VoiceMeeter running with mic on Strip 0 and CABLE Output on Strip 1 (B1=1, A1=1)
  const vmPlan = auto.computeAutoAudioPlan({
    runningApps: det.flags,
    vmSnapshot: {
      strips: [
        { index: 0, device: 'Mikrofon (K66)', B1: 1, A1: 0, A2: 0, A3: 0 },
        { index: 1, device: 'CABLE Output (VB-Audio Virtual Cable)', B1: 1, A1: 1, A2: 0, A3: 0 }
      ]
    },
    inputs,
    outputs
  });
  assert.equal(vmPlan.modeId, 'voicemeeter-b1');
  assert.equal(vmPlan.patch.discordAudioRouting, true);
  assert.equal(vmPlan.patch.discordAudioDeviceId, 'cable_in');
  assert.equal(vmPlan.patch.voiceChangerInputDeviceId, 'mic_k66');
  assert.equal(vmPlan.patch.voiceChangerOutputDeviceId, 'cable_in');
  assert.equal(vmPlan.patch.voiceChangerMonitorDeviceId, 'stealth_hp');
  assert.equal(vmPlan.patch.voiceChangerVoicemeeterMode, true);
  assert.equal(vmPlan.patch.voiceChangerVoicemeeterStrip, 0);
  assert.equal(vmPlan.activeMixerState.cableMonitoredByMixer, true);

  // Scenario 2: Without VoiceMeeter (Discord + VB-Cable only)
  const directPlan = auto.computeAutoAudioPlan({
    runningApps: { discord: true, voicemeeter: false },
    vmSnapshot: null,
    inputs,
    outputs
  });
  assert.equal(directPlan.modeId, 'virtual-cable-direct');
  assert.equal(directPlan.patch.discordAudioRouting, true);
  assert.equal(directPlan.patch.discordAudioDeviceId, 'cable_in');
  assert.equal(directPlan.patch.voiceChangerVoicemeeterMode, false);
  assert.equal(directPlan.activeMixerState.running, false);

  // Scenario 3: Elgato Wave Link active without VoiceMeeter
  const wlPlan = auto.computeAutoAudioPlan({
    runningApps: { discord: true, wavelink: true, voicemeeter: false },
    vmSnapshot: null,
    inputs,
    outputs: [
      { deviceId: 'wl_sfx', label: 'Wave Link SFX (Elgato Wave:3)' },
      { deviceId: 'stealth_hp', label: 'Kopfhörer (Stealth 500PC Headset)' }
    ]
  });
  assert.equal(wlPlan.modeId, 'wavelink');
  assert.equal(wlPlan.patch.discordAudioDeviceId, 'wl_sfx');
  assert.equal(wlPlan.patch.soundboardAudioDeviceId, 'stealth_hp');
});

test('CameraFixManager reads HKCU ConsentStore, backs up original Deny keys, toggles ON to Allow and restores Deny on OFF', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { CameraFixManager, parseRegQueryValue, CONSENT_KEYS } = require('../src/camera-fix-manager');

  assert.equal(parseRegQueryValue('\r\nHKEY_CURRENT_USER\\...\\webcam\r\n    Value    REG_SZ    Deny\r\n'), 'Deny');
  assert.equal(parseRegQueryValue('\r\n    Value    REG_SZ    Allow\r\n'), 'Allow');
  assert.equal(parseRegQueryValue('ERROR: not found'), null);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-camfix-'));
  const regState = new Map();
  regState.set(CONSENT_KEYS[0].regPath, 'Allow');
  regState.set(CONSENT_KEYS[1].regPath, 'Deny');
  regState.set(CONSENT_KEYS[2].regPath, 'Allow');
  regState.set(CONSENT_KEYS[3].regPath, 'Deny');

  const fakeExec = (cmd, args, _opts, cb) => {
    if (cmd === 'reg' && args[0] === 'query') {
      const val = regState.get(args[1]);
      return cb(null, `\r\n${args[1]}\r\n    Value    REG_SZ    ${val}\r\n`, '');
    }
    if (cmd === 'reg' && args[0] === 'add') {
      const idxD = args.indexOf('/d');
      regState.set(args[1], args[idxD + 1]);
      return cb(null, 'The operation completed successfully.\r\n', '');
    }
    if (cmd === 'tasklist') {
      return cb(null, '"obs64.exe","1234","Console","1","120,000 K"\r\n', '');
    }
    return cb(new Error('unexpected cmd'));
  };

  try {
    const mgr = new CameraFixManager({ userData: tmpDir, execFn: fakeExec, platform: 'win32' });

    const before = await mgr.getStatus(false);
    assert.equal(before.allAllowed, false);
    assert.equal(before.keys.webcamNonPackaged.allowed, false);
    assert.deepEqual(before.conflictApps, ['OBS Studio']);

    const enabledRes = await mgr.setEnabled(true);
    assert.equal(enabledRes.enabled, true);
    assert.equal(enabledRes.allAllowed, true);
    assert.equal(enabledRes.hasBackup, true);
    assert.equal(regState.get(CONSENT_KEYS[1].regPath), 'Allow');
    assert.equal(regState.get(CONSENT_KEYS[3].regPath), 'Allow');

    const disabledRes = await mgr.setEnabled(false);
    assert.equal(disabledRes.enabled, false);
    assert.equal(disabledRes.restored, true);
    assert.equal(disabledRes.hasBackup, false);
    assert.equal(regState.get(CONSENT_KEYS[1].regPath), 'Deny');
    assert.equal(regState.get(CONSENT_KEYS[3].regPath), 'Deny');
    assert.equal(regState.get(CONSENT_KEYS[0].regPath), 'Allow');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Interactive Face AR Core (face-ar-core.js) locks 31 filters onto 478 MediaPipe landmarks & 52 blendshapes', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'face-ar-core.js'), 'utf8');
  const noop = () => {};
  const fakeCtx = new Proxy({}, { get: (_t, prop) => (prop === 'createRadialGradient' || prop === 'createLinearGradient') ? () => ({ addColorStop: noop }) : noop });
  const fakeDoc = { createElement: () => ({ width: 64, height: 36, getContext: () => fakeCtx }) };
  const mockPt = (x, y) => ({ x, y, z: 0 });
  const mockMp = {
    detected: true,
    source: 'mediapipe-478',
    cx: 0.62,
    cy: 0.48,
    r: 0.22,
    faceW: 0.34,
    faceH: 0.42,
    eyeDist: 0.14,
    mouthW: 0.12,
    mouthGap: 0.08,
    roll: 0.22,
    yaw: 0.05,
    pts: {
      leftEye: mockPt(0.55, 0.42),
      rightEye: mockPt(0.69, 0.45),
      eyeCenter: mockPt(0.62, 0.435),
      noseTip: mockPt(0.62, 0.51),
      noseBridge: mockPt(0.62, 0.44),
      forehead: mockPt(0.62, 0.27),
      chin: mockPt(0.62, 0.69),
      leftTemple: mockPt(0.45, 0.44),
      rightTemple: mockPt(0.79, 0.48),
      leftEarTop: mockPt(0.48, 0.33),
      rightEarTop: mockPt(0.76, 0.36),
      leftCheek: mockPt(0.52, 0.53),
      rightCheek: mockPt(0.72, 0.55),
      mouthLeft: mockPt(0.56, 0.58),
      mouthRight: mockPt(0.68, 0.60),
      upperLip: mockPt(0.62, 0.57),
      lowerLip: mockPt(0.62, 0.63),
      mouthCenter: mockPt(0.62, 0.60),
      oval: [mockPt(0.62, 0.27), mockPt(0.79, 0.48), mockPt(0.62, 0.69), mockPt(0.45, 0.44), mockPt(0.5, 0.3), mockPt(0.74, 0.32), mockPt(0.7, 0.64)],
      leftEyeRing: [mockPt(0.52, 0.42), mockPt(0.58, 0.42)],
      rightEyeRing: [mockPt(0.66, 0.45), mockPt(0.72, 0.45)],
      lipsOuter: [mockPt(0.56, 0.58), mockPt(0.68, 0.60)],
      leftBrow: [mockPt(0.51, 0.37), mockPt(0.59, 0.37)],
      rightBrow: [mockPt(0.65, 0.40), mockPt(0.73, 0.40)]
    },
    blendshapes: { jawOpen: 0.78, blinkL: 0.85, blinkR: 0.05, blink: 0.85, wink: 'left', smile: 0.72, browUp: 0.65, pucker: 0.1, cheekPuff: 0.05 }
  };
  const win = {
    StreamPulseMediaPipeTracker: {
      isReady: () => true,
      detectFrame: () => mockMp
    }
  };
  const ctx = vm.createContext({ window: win, globalThis: win, document: fakeDoc, Math, Number, String, Boolean, Array, Uint8Array, Date, performance: { now: () => 100 } });
  vm.runInContext(code, ctx);

  const api = win.StreamPulseFaceAR;
  assert.ok(api && Array.isArray(api.FACE_FILTER_CATALOG));
  assert.equal(api.FACE_FILTER_CATALOG.length, 104);
  const mesh3dLenses = api.FACE_FILTER_CATALOG.filter((f) => f.category === 'mesh3d');
  assert.equal(mesh3dLenses.length, 32);
  const warpLenses = api.FACE_FILTER_CATALOG.filter((f) => f.category === 'warp');
  assert.equal(warpLenses.length, 20);
  const interactiveLenses = api.FACE_FILTER_CATALOG.filter((f) => f.category === 'interactive');
  assert.equal(interactiveLenses.length, 21);
  for (const lens of interactiveLenses) {
    assert.ok(Array.isArray(lens.triggers) && lens.triggers.length > 0, `Missing triggers on ${lens.id}`);
  }

  const sess = api.createSession();
  // Simulate live video frame -> verifies real 478-point landmark lock + 52 blendshape expression propagation!
  const fakeVideo = { videoWidth: 1280, videoHeight: 720, readyState: 4 };
  sess.render(fakeCtx, fakeVideo, 640, 360, { enabled: true, filterId: 'rainbow_puke', intensity: 100, reactivity: 100, mirror: true, interactive: true });
  assert.equal(sess.trackingMode, 'mediapipe-478');
  assert.equal(sess.face.detected, true);
  assert.ok(sess.sensors.mouthOpen > 0.4, 'jawOpen blendshape must drive mouthOpen sensor');
  assert.ok(sess.sensors.smile > 0.3, 'smile blendshape must drive smile sensor');
  assert.ok(sess.sensors.blinkL > 0.4 && sess.sensors.blinkR < 0.2, 'asymmetric wink must be tracked separately');
  assert.ok(sess.sensors.browUp > 0.3, 'browUp blendshape must drive browUp sensor');

  // Verify every single one of the 54 filters renders cleanly with live 478-point landmarks & aspect-preserving cover crop!
  const cover43 = sess.computeCoverCrop({ videoWidth: 640, videoHeight: 480 }, 1280, 720);
  assert.ok(Math.abs(cover43.cropH - 0.75) < 0.01, '4:3 into 16:9 cover cropH must be 0.75');
  assert.ok(Math.abs(cover43.cropY - 0.125) < 0.01, '4:3 into 16:9 cover cropY must be 0.125');
  const anc = sess.getAnchors(1280, 720, { scale: 100, offsetY: 0 }, cover43);
  assert.ok(anc.headTop.y < anc.forehead.y, 'headTop must sit anatomically above forehead hairline');
  for (const f of api.FACE_FILTER_CATALOG) {
    sess.render(fakeCtx, fakeVideo, 640, 360, { enabled: true, filterId: f.id, intensity: 100, reactivity: 100, mirror: true, interactive: true });
  }
});

test('VirtualCamBridge auto-hides conflicting OBS dshow_input cams, starts OBS VirtualCam and restores OBS cleanly on stop', async () => {
  const { VirtualCamBridge, VIRTUAL_SCENE_NAME, VIRTUAL_INPUT_NAME } = require('../src/virtual-cam-bridge');
  const calls = [];
  let vcamRunning = false;
  let currentScene = 'Main Gaming';
  const enabledState = new Map([['Main Gaming:11', true]]);

  const fakeObs = {
    connected: true,
    currentScene,
    isVirtualCam: false,
    syncWithObsPluginConfig() {},
    connect() {},
    async sendRequest(type, data = {}) {
      calls.push({ type, data });
      if (type === 'GetSceneList') {
        return { currentProgramSceneName: currentScene, scenes: [{ sceneName: 'Main Gaming' }] };
      }
      if (type === 'GetSceneItemList') {
        if (data.sceneName === 'Main Gaming') {
          return { sceneItems: [{ sceneItemId: 11, sourceName: 'Facecam', inputKind: 'dshow_input', sceneItemEnabled: enabledState.get('Main Gaming:11') }] };
        }
        return { sceneItems: [] };
      }
      if (type === 'SetSceneItemEnabled') {
        enabledState.set(`${data.sceneName}:${data.sceneItemId}`, data.sceneItemEnabled);
        return {};
      }
      if (type === 'GetInputSettings') return { inputSettings: { deactivate_when_not_showing: false } };
      if (type === 'SetInputSettings') return {};
      if (type === 'CreateScene') return {};
      if (type === 'GetVideoSettings') return { baseWidth: 1920, baseHeight: 1080 };
      if (type === 'CreateInput') return { sceneItemId: 42 };
      if (type === 'SetSceneItemTransform') return {};
      if (type === 'SetCurrentProgramScene') { currentScene = data.sceneName; return {}; }
      if (type === 'GetVirtualCamStatus') return { outputActive: vcamRunning };
      if (type === 'StartVirtualCam') { vcamRunning = true; return {}; }
      if (type === 'StopVirtualCam') { vcamRunning = false; return {}; }
      return {};
    }
  };

  const bridge = new VirtualCamBridge();
  const startRes = await bridge.start({ obsManager: fakeObs, port: 3333 });
  assert.equal(startRes.ok, true);
  assert.equal(startRes.active, true);
  assert.equal(startRes.cameraName, 'OBS Virtual Camera');
  assert.deepEqual(startRes.hiddenObsCams, ['Facecam']);
  assert.equal(enabledState.get('Main Gaming:11'), false, 'Conflicting OBS Facecam must be temporarily disabled');
  assert.ok(calls.some((c) => c.type === 'SetInputSettings' && c.data.inputName === 'Facecam' && c.data.inputSettings.deactivate_when_not_showing === true), 'Must force deactivate_when_not_showing=true to unlock DirectShow webcam');
  assert.equal(currentScene, VIRTUAL_SCENE_NAME);
  assert.equal(vcamRunning, true);
  const createInputCall = calls.find((c) => c.type === 'CreateInput');
  assert.equal(createInputCall.data.inputName, VIRTUAL_INPUT_NAME);
  assert.equal(createInputCall.data.inputSettings.url, 'http://127.0.0.1:3333/face-cam.html');

  const stopRes = await bridge.stop({ obsManager: fakeObs });
  assert.equal(stopRes.ok, true);
  assert.equal(stopRes.active, false);
  assert.equal(vcamRunning, false);
  assert.equal(currentScene, 'Main Gaming', 'Previous OBS scene must be restored');
  assert.equal(enabledState.get('Main Gaming:11'), true, 'Hidden OBS Facecam must be re-enabled on stop');
});

test('v6.0.0 canonical 468-vertex 3D UV topology, native Zero-OBS VirtualCam helper & online face-assets service', () => {
  const topo = require('../public/mediapipe/face-mesh-topology');
  assert.equal(topo.vertexCount, 468);
  assert.equal(topo.triangleCount, 898);
  assert.equal(topo.UVS.length, 468 * 2);
  assert.equal(topo.TRIANGLES.length, 898 * 3);
  assert.ok(Math.abs(topo.KEY_UVS.noseTip[0] - 0.5) < 0.02);
  assert.ok(topo.KEY_UVS.forehead[1] < topo.KEY_UVS.noseTip[1] && topo.KEY_UVS.noseTip[1] < topo.KEY_UVS.chin[1]);

  const { isDirectHelperAvailable, resolveNativeHelperSourcePath, ensureNativeHelperCompiled } = require('../src/virtual-cam-bridge');
  if (process.platform === 'win32') {
    assert.ok(resolveNativeHelperSourcePath().endsWith('streampulse-vcam-helper.cs'), 'Native Zero-OBS VirtualCam C# source must exist');
    assert.equal(isDirectHelperAvailable(), true, 'Native Zero-OBS VirtualCam helper must be buildable on demand');
  }

  const assets = require('../src/face-assets-service');
  assert.equal(assets.translateQuery('brille krone'), 'glasses crown');
  assert.equal(assets.guessAnchorForIcon('sunglasses-cool'), 'eyes');
  assert.equal(assets.guessAnchorForIcon('royal-crown'), 'headTop');
  assert.equal(assets.guessAnchorForIcon('mustache-big'), 'mouth');
  assert.ok(assets.CURATED_PACKS.length >= 6);
});

test('v6.2.0 Hype-Meter, BotManager role checks, SoundEngine.stopAllSounds & studioMacros defaults', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');

  const stats = require('../src/stats-manager');
  let lastHype = null;
  const onHype = (h) => { lastHype = h; };
  stats.on('hypeUpdated', onHype);
  stats.recordHypePulse(6);
  stats.recordHypePulse(6);
  stats.off('hypeUpdated', onHype);
  assert.ok(lastHype && lastHype.score >= 55, 'Hype score must accumulate sliding pulses');
  assert.ok(lastHype.tier >= 2, 'Hype tier must rise with pulses');

  const bot = require('../src/bot-manager');
  const origGetSettings = bot.getSettings;
  const origGetCommands = bot.getCommands;
  try {
    bot.getSettings = () => ({ botEnabled: true, channel: 'mychan' });
    bot.getCommands = () => [{ id: 'modonly_v620', trigger: '!secretv620', response: 'Mod OK', cooldown: 0, role: 'moderator', enabled: true }];
    assert.equal(bot.checkMessage('!secretv620', { username: 'viewer1', channel: 'mychan', isMod: false, isBroadcaster: false, isSubscriber: false }), null, 'Non-mod must be blocked from moderator command');
    const modRes = bot.checkMessage('!secretv620', { username: 'mod1', channel: 'mychan', isMod: true, isBroadcaster: false, isSub: false });
    assert.equal(modRes, 'Mod OK', 'Moderator must be allowed');
  } finally {
    bot.getSettings = origGetSettings;
    bot.getCommands = origGetCommands;
  }

  const smSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'settings-manager.js'), 'utf8');
  assert.match(smSrc, /studioMacros:\s*\[/);
  assert.match(smSrc, /faceFilterLayerStack:\s*false/);
  assert.match(smSrc, /faceFilterBgBlur:\s*0/);
  assert.match(smSrc, /faceChatControlEnabled:\s*false/);

  const soundCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound-engine.js'), 'utf8');
  const win = { settings: {} };
  vm.runInContext(soundCode, vm.createContext({ window: win, console, Set, Map, Date, Math, Number, String, Boolean, Array, Promise, setTimeout, setInterval, clearInterval }));
  assert.equal(typeof win.soundEngine.stopAllSounds, 'function', 'SoundEngine must expose stopAllSounds()');

  const faceCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'face-ar-core.js'), 'utf8');
  const fakeDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {}, clearRect() {}, getImageData: () => ({ data: new Uint8ClampedArray(64 * 36 * 4) }) }) }) };
  const fWin = {};
  vm.runInContext(faceCode, vm.createContext({ window: fWin, document: fakeDoc, console, Math, Date, Number, String, Boolean, Array, Set, Map }));
  const sess = fWin.StreamPulseFaceAR.createSession();
  assert.equal(typeof sess.calibrateNeutral, 'function');
  assert.equal(typeof sess.setChatBanner, 'function');
  sess.sensors.mouthOpen = 0.2;
  const cal = sess.calibrateNeutral();
  assert.ok(cal.mouthOpen > 0.1, 'calibrateNeutral must capture resting baseline');
});

test('v6.4.7 Ome.tv Anti-Echo Killer, Double-Voice Guard, VoiceMeeter Routing Fix & Multi-Cam (1-3 Partner) Split-Cam', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');

  // 1. Verify VoiceMeeter routing typo fix & Voice Deck double-voice fix in renderer sources
  const appsHubSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'apps-hub.js'), 'utf8');
  assert.doesNotMatch(appsHubSrc, /voiceChangerUseVoiceMeeter/, 'Legacy typo voiceChangerUseVoiceMeeter must never appear in apps-hub.js!');
  assert.match(appsHubSrc, /voiceChangerVoicemeeterMode/, 'apps-hub.js must check voiceChangerVoicemeeterMode for Voicemeeter Out B1 routing!');
  assert.match(appsHubSrc, /voicemeeter out b1/i, 'apps-hub.js must guard against selecting Voicemeeter Out B1 as colliding cohost bus!');

  const appJsSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const activateIdx = appJsSrc.indexOf('window.activateVoicePresetById');
  assert.ok(activateIdx > 0);
  const activateSlice = appJsSrc.slice(activateIdx, activateIdx + 2200);
  assert.doesNotMatch(activateSlice, /skipVoiceMeeter\s*:\s*true/, 'activateVoicePresetById must NOT pass skipVoiceMeeter:true (causes raw mic + delayed Voice Changer double-voice!)');

  // 2. Behavioral Sandbox Test of src/apps-webview-preload.js (Anti-Echo Ducking + Mute-Slider Fix + Multi-Cam 1/2/3 + Auto-Tile Detector)
  const preloadCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'apps-webview-preload.js'), 'utf8');
  let remoteSignalAmp = 0;
  let micSignalAmp = 0;
  let duckTickFn = null;
  let fakeNow = 1000;
  const drawCalls = [];

  const makeAudioTrack = (id, label = 'Track') => ({
    id, kind: 'audio', label, readyState: 'live',
    getSettings: () => ({ deviceId: id === 'cohost_loop' ? 'loopbackWithoutChrome' : id, restrictOwnAudio: id === 'cohost_loop' }),
    addEventListener: () => {},
    clone() { return makeAudioTrack(`${id}_clone`, label); },
    stop() { this.readyState = 'ended'; }
  });
  const makeVideoTrack = (id, label = 'OBS Virtual Camera') => ({
    id, kind: 'video', label, readyState: 'live',
    getSettings: () => ({ deviceId: id, width: 1280, height: 720 }),
    applyConstraints: async () => {},
    addEventListener: () => {},
    stop() { this.readyState = 'ended'; }
  });
  class FakeStream {
    constructor(tracks = []) { this._tracks = tracks.slice(); }
    getVideoTracks() { return this._tracks.filter((t) => t.kind === 'video'); }
    getAudioTracks() { return this._tracks.filter((t) => t.kind === 'audio'); }
    getTracks() { return this._tracks.slice(); }
    addTrack(t) { this._tracks.push(t); }
    removeTrack(t) { this._tracks = this._tracks.filter((x) => x !== t); }
  }
  let createdMixNodes = {};
  let analyserIdx = 0;
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1.0; this.destination = { kind: 'dest' }; }
    resume() { return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createMediaStreamDestination() { return { stream: new FakeStream([makeAudioTrack('dest_out', 'Mixed')]) }; }
    createDynamicsCompressor() { return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() {} }; }
    createDelay() { const d = { delayTime: { value: 0 }, connect() {} }; createdMixNodes.delay = d; return d; }
    createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect() {} }; }
    createGain() {
      const g = {
        gain: {
          value: 1,
          cancelAndHoldAtTime() {},
          cancelScheduledValues() {},
          setValueAtTime(v) { this.value = v; },
          setTargetAtTime(v) { this.value = v; }
        },
        connect() {}
      };
      createdMixNodes.gains = createdMixNodes.gains || [];
      createdMixNodes.gains.push(g);
      return g;
    }
    createAnalyser() {
      const myIdx = analyserIdx++; // 0=cohost, 1=mic, 2=remote
      return {
        fftSize: 256,
        frequencyBinCount: 128,
        smoothingTimeConstant: 0,
        connect() {},
        getByteTimeDomainData(buf) { buf.fill(128); },
        getFloatTimeDomainData(buf) {
          const amp = myIdx === 2 ? remoteSignalAmp : (myIdx === 1 ? micSignalAmp : 0);
          buf.fill(amp);
        }
      };
    }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  }
  class FakeRTC {
    constructor() { this._ls = {}; this.signalingState = 'stable'; this.connectionState = 'connected'; this.iceConnectionState = 'connected'; }
    addEventListener(ev, fn) { (this._ls[ev] = this._ls[ev] || []).push(fn); }
    emit(ev, payload) { (this._ls[ev] || []).forEach((fn) => fn(payload)); }
    getReceivers() { return []; }
  }

  // Synthetic 160x90 Discord frame with 2 bright partner cam tiles (left + right inside stage!)
  const detBuf = new Uint8ClampedArray(160 * 90 * 4);
  for (let y = 0; y < 90; y++) {
    for (let x = 0; x < 160; x++) {
      const p = (y * 160 + x) * 4;
      const inTile1 = x >= 32 && x <= 88 && y >= 18 && y <= 66;
      const inTile2 = x >= 98 && x <= 154 && y >= 18 && y <= 66;
      if (inTile1) { detBuf[p] = 190; detBuf[p + 1] = 110; detBuf[p + 2] = 90; detBuf[p + 3] = 255; }
      else if (inTile2) { detBuf[p] = 80; detBuf[p + 1] = 150; detBuf[p + 2] = 210; detBuf[p + 3] = 255; }
      else { detBuf[p] = 8; detBuf[p + 1] = 8; detBuf[p + 2] = 10; detBuf[p + 3] = 255; }
    }
  }

  const fakeWin = {
    location: { hostname: 'ome.tv' },
    AudioContext: FakeAudioContext,
    RTCPeerConnection: FakeRTC,
    addEventListener: () => {}
  };
  const fakeNav = {
    mediaDevices: {
      enumerateDevices: async () => [
        { kind: 'videoinput', deviceId: 'obs_id', label: 'OBS Virtual Camera' },
        { kind: 'audioinput', deviceId: 'vm_b1', label: 'Voicemeeter Out B1' }
      ],
      getUserMedia: async () => new FakeStream([makeVideoTrack('obs_id', 'OBS Virtual Camera'), makeAudioTrack('mic_in', 'Voicemeeter Out B1')]),
      getDisplayMedia: async () => new FakeStream([makeVideoTrack('dc_win', 'Discord'), makeAudioTrack('cohost_loop', 'Loopback')])
    }
  };
  let renderTickFn = null;
  const fakeDoc = {
    body: { appendChild: () => {} },
    addEventListener: () => {},
    querySelectorAll: () => [],
    createElement: (tag) => {
      if (tag === 'video' || tag === 'audio') {
        return { muted: false, playsInline: false, autoplay: false, style: {}, srcObject: null, readyState: 4, videoWidth: 1280, videoHeight: 720, play: async () => {}, pause: () => {}, remove: () => {} };
      }
      return {
        width: 1280, height: 720,
        getContext: () => ({
          clearRect: () => {},
          fillRect: () => {},
          save: () => {},
          restore: () => {},
          beginPath: () => {},
          roundRect: () => {},
          clip: () => {},
          stroke: () => {},
          drawImage: (...args) => { drawCalls.push(args); },
          getImageData: () => ({ data: detBuf })
        }),
        captureStream: () => new FakeStream([makeVideoTrack('canvas_out', 'Canvas')])
      };
    }
  };
  const ctx = vm.createContext({
    window: fakeWin, navigator: fakeNav, document: fakeDoc, MediaStream: FakeStream,
    performance: { now: () => fakeNow },
    console,
    setInterval: (fn, ms) => { if (ms === 12) duckTickFn = fn; if (ms === 33) renderTickFn = fn; return 1; },
    clearInterval: () => {},
    cancelAnimationFrame: () => {},
    Set, Map, WeakSet, Array, Object, String, Number, Boolean, Math, Date, Promise, Proxy, Reflect,
    Uint8Array, Int16Array, Float32Array, Uint8ClampedArray
  });
  vm.runInContext(preloadCode, ctx);

  // Start Ome.tv call + Split-Cam (Loopback with Anti-Echo & Double-Voice Guard)
  await fakeNav.mediaDevices.getUserMedia({ video: true, audio: true });
  assert.equal(createdMixNodes.delay.delayTime.value, 0.012, 'Co-Host must have 12ms lookahead delay!');

  const startRes = await fakeWin.__spStartSplitCam({ camCount: 2, layout: 'trio-hero', includeAudio: true, antiEcho: true, doubleVoiceGuard: true });
  assert.equal(startRes.ok, true);
  assert.ok(typeof duckTickFn === 'function', 'Anti-Echo DSP ducker timer must start when Split-Cam audio is live!');

  // Verify Mute-Slider Fix (0% must NOT snap back to 100%/125%!)
  fakeWin.__spUpdateSplitCam({ micVolume: 0, cohostVolume: 0 });
  assert.equal(createdMixNodes.gains[2].gain.value, 0, 'micGain must allow 0% mute!');
  assert.equal(createdMixNodes.gains[0].gain.value, 0, 'cohostGain must allow 0% mute!');
  fakeWin.__spUpdateSplitCam({ micVolume: 100, cohostVolume: 125 });

  // Simulate Ome.tv WebRTC Remote Stranger speaking -> cohostDuckGain MUST drop to 0.025 (-32 dB)!
  const pc = new fakeWin.RTCPeerConnection();
  pc.emit('track', { track: makeAudioTrack('stranger_audio_1', 'Remote Stranger') });
  remoteSignalAmp = 0.08;
  micSignalAmp = 0;
  duckTickFn();
  let st = fakeWin.__spGetSplitCamAudioStatus();
  assert.equal(st.duckReason, 'remote');
  assert.equal(st.duckGain, 0.025, 'Stranger speaking MUST duck loopback by -32dB (gain 0.025)!');
  assert.ok(st.echoDuckingDb <= -30, 'Telemetry must report <= -30dB echo suppression!');

  // After stranger stops + 200ms hold elapses, user speaks -> Double-Voice Guard ducks loopback to 0.12 (-18 dB)!
  remoteSignalAmp = 0;
  fakeNow += 250;
  micSignalAmp = 0.09;
  duckTickFn();
  st = fakeWin.__spGetSplitCamAudioStatus();
  assert.equal(st.duckReason, 'mic');
  assert.equal(st.duckGain, 0.12, 'User mic speaking MUST duck loopback to 0.12 (-18.4 dB) to kill double-voice!');

  // Silence both + hold expires -> full 1.0 volume restored for Discord friend!
  micSignalAmp = 0;
  fakeNow += 250;
  duckTickFn();
  st = fakeWin.__spGetSplitCamAudioStatus();
  assert.equal(st.duckReason, 'none');
  assert.equal(st.duckGain, 1);

  // Test 160x90 Multi-Cam Auto-Tile Detector detects BOTH synthetic Discord partner cams!
  const detRes = fakeWin.__spDetectSplitCamTiles(true);
  assert.equal(detRes.ok, true);
  assert.equal(detRes.count, 2, 'Auto-tile detector must find both synthetic Discord partner camera tiles!');

  // Test 3-Partner Quad 2x2 Compositor draws all 4 panels (Self + 3 Discord Partners)!
  drawCalls.length = 0;
  fakeWin.__spUpdateSplitCam({ camCount: 3, layout: 'quad-2x2', autoDetect: false });
  renderTickFn();
  assert.equal(drawCalls.length, 4, 'quad-2x2 layout must draw 4 camera panels (You + 3 Discord partners)!');
});

test('v6.4.8 YouTube Music media bridge, topbar MP3 player bar & Lite Popup/Overlay permanently hide Twitch badges', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');

  // 1. Verify YouTube Music is a built-in app with persistent background webview in apps-hub.js
  const appsHubSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'apps-hub.js'), 'utf8');
  assert.match(appsHubSrc, /id:\s*'ytmusic'/, 'YouTube Music must be a built-in app in Apps Hub');
  assert.match(appsHubSrc, /https:\/\/music\.youtube\.com/, 'YouTube Music URL must be music.youtube.com');
  assert.match(appsHubSrc, /appsMusicWebview/, 'YouTube Music must use a persistent background webview');

  // 2. Verify topbar Music & MP3 bar markup (with 0-200% Boost slider!) and script exist in index.html
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(indexHtml, /id="spMusicBar"/, 'Topbar music/MP3 bar must exist above workspace');
  assert.match(indexHtml, /id="spMusicVolSlider"[^>]*max="200"/, 'Topbar volume slider must support 0-200% Boost mode');
  assert.match(indexHtml, /src="music-player-bar\.js"/, 'music-player-bar.js must be loaded');
  const musicBarJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'music-player-bar.js'), 'utf8');
  assert.doesNotMatch(musicBarJs, /state\.volume\s*=\s*chosen\.volume/, 'music-player-bar.js must NEVER overwrite topbar volume with the web app volume!');
  assert.match(musicBarJs, /syncAmp/, 'music-player-bar.js must sync its own separate volume into the webview Boost Amp');

  // 3. Verify Lite mode permanently hides Twitch badges (Mod, VIP, Broadcaster, Sub) in popup & overlay JS + CSS
  const popupJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'popup.js'), 'utf8');
  const overlayJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'overlay.js'), 'utf8');
  const popupCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'popup.css'), 'utf8');
  const overlayCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'overlay.css'), 'utf8');
  assert.match(popupJs, /!settings\.liteMode\s*&&\s*settings\.popupShowBadges/, 'Popup JS must never render badges in Lite mode');
  assert.match(overlayJs, /!settings\.liteMode\s*&&\s*settings\.overlayShowBadges/, 'Overlay JS must never render badges in Lite mode');
  assert.match(popupCss, /body\.lite-mode\s+\.popup-badge\s*\{[^}]*display:\s*none\s*!important/s, 'Popup CSS must force-hide badges in Lite mode');
  assert.match(overlayCss, /body\.lite-mode\s+\.ov-badge\s*\{[^}]*display:\s*none\s*!important/s, 'Overlay CSS must force-hide badges in Lite mode');

  // 4. Behavioral check of __spMediaGetState / __spMediaControl on music.youtube.com with SEPARATE 0-200% WebAudio Boost Amp!
  const preloadCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'apps-webview-preload.js'), 'utf8');
  let ampGainNode = null;
  class FakeAmpAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1.0; this.destination = { kind: 'dest' }; }
    resume() { return Promise.resolve(); }
    createMediaElementSource() { return { connect() {} }; }
    createGain() {
      const g = { gain: { value: 1, setTargetAtTime(v) { this.value = v; } }, connect() {} };
      ampGainNode = g;
      return g;
    }
    createDynamicsCompressor() { return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() {} }; }
  }
  const fakeMedia = {
    paused: false, ended: false, readyState: 4, currentTime: 42, duration: 185, volume: 0.72, muted: false, currentSrc: 'blob:ytm', tagName: 'VIDEO',
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; }
  };
  let nextClicked = false;
  const fakeWin = {
    location: { hostname: 'music.youtube.com' },
    AudioContext: FakeAmpAudioContext,
    addEventListener: () => {}
  };
  const fakeNav = {
    mediaSession: { metadata: { title: 'Test Track', artist: 'StreamPulse Artist', artwork: [{ src: 'https://example.com/art.jpg' }] } }
  };
  const fakeDoc = {
    title: 'Test Track - YouTube Music',
    addEventListener: () => {},
    querySelectorAll: (sel) => (sel === 'video, audio' ? [fakeMedia] : []),
    querySelector: (sel) => (sel.includes('next-button') ? { click: () => { nextClicked = true; } } : null)
  };
  vm.runInContext(preloadCode, vm.createContext({
    window: fakeWin, navigator: fakeNav, document: fakeDoc, console,
    performance: { now: () => 1000 }, setInterval: () => 1, clearInterval: () => {}, cancelAnimationFrame: () => {},
    Set, Map, WeakSet, Array, Object, String, Number, Boolean, Math, Date, Promise, Proxy, Reflect,
    Uint8Array, Int16Array, Float32Array, Uint8ClampedArray, CustomEvent: class {}, Event: class {}
  }));
  const st = fakeWin.__spMediaGetState();
  assert.equal(st.source, 'ytmusic');
  assert.equal(st.playing, true);
  assert.equal(st.title, 'Test Track');
  assert.equal(st.artist, 'StreamPulse Artist');
  assert.equal(st.ampAttached, true, 'WebAudio Boost Amp must attach to YouTube Music media element');

  // 175% Boost MUST boost our separate GainNode to 1.75 while leaving fakeMedia.volume (0.72) COMPLETELY UNTOUCHED!
  const boostRes = fakeWin.__spMediaControl('volume', 175);
  assert.equal(boostRes.boostActive, true);
  assert.equal(ampGainNode.gain.value, 1.75, 'Boost Amp GainNode must be 1.75 at 175%!');
  assert.equal(fakeMedia.volume, 0.72, 'App own media.volume MUST stay completely separate and untouched!');

  // Studio Mute MUST silence our GainNode (0) while leaving fakeMedia.muted (false) COMPLETELY UNTOUCHED!
  fakeWin.__spMediaControl('mute', true);
  assert.equal(ampGainNode.gain.value, 0, 'Studio mute must silence GainNode to 0');
  assert.equal(fakeMedia.muted, false, 'App own media.muted MUST stay completely separate and untouched!');
  fakeWin.__spMediaControl('mute', false);
  assert.equal(ampGainNode.gain.value, 1.75, 'Unmute must restore exact 175% Boost gain');

  fakeWin.__spMediaControl('pause');
  assert.equal(fakeMedia.paused, true);
  fakeWin.__spMediaControl('play');
  assert.equal(fakeMedia.paused, false);
  fakeWin.__spMediaControl('next');
  assert.equal(nextClicked, true);
  fakeWin.__spMediaControl('seek', 90);
  // 5. Verify Ome.tv background auto-stop protection (prevents hidden AFK/black-screen bans!)
  assert.match(appsHubSrc, /function stopOmeTvInBackground/, 'apps-hub.js must define stopOmeTvInBackground');
  assert.match(appsHubSrc, /visibilitychange/, 'apps-hub.js must disconnect Ome.tv on minimize/tray hide');
  assert.match(appsHubSrc, /activeAppId !== 'ometv' && isOmeTvLoaded\(\)/, 'Switching away from Ome.tv must immediately stop it instead of hiding with display:none');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(mainSrc, /stopOmeTvInBackground\("Tray"\)/, 'src/main.js must stop Ome.tv before hiding to Windows tray');
  assert.match(preloadCode, /state\.studioDirectFeed \|\| !\/obs virtual camera\/i\.test/, 'Preload camera fallback must NEVER pick inactive OBS Virtual Camera logo when studioDirectFeed is false!');
});
