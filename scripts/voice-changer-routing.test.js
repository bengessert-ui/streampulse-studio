const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createHarness(outputLabel = 'VoiceMeeter Input') {
  const chip = { title: '', textContent: '', style: {} };
  const window = { settings: {}, __validOutputDeviceIds: new Set(['virtual-output', 'headphones']) };
  const document = { getElementById: () => chip };
  const navigator = { mediaDevices: { enumerateDevices: async () => [
    { kind: 'audiooutput', deviceId: 'virtual-output', label: outputLabel },
    { kind: 'audiooutput', deviceId: 'headphones', label: 'Headphones' }
  ] } };
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'voice-changer.js'), 'utf8');
  vm.runInNewContext(source, { window, document, navigator, console, setTimeout, clearTimeout, setInterval, clearInterval });
  const voice = window.voiceChanger;
  voice.ctx = { currentTime: 0 };
  const monitorValues = [];
  const directValues = [];
  const outputValues = [];
  voice.monitorGain = { gain: { setTargetAtTime: value => monitorValues.push(value) } };
  voice.directMonitorGain = { gain: { setTargetAtTime: value => directValues.push(value) } };
  voice.discordGain = { gain: { setTargetAtTime: value => outputValues.push(value) } };
  voice.monitorDest = { stream: {} };
  voice.discordDest = { stream: {} };
  const audio = () => ({ srcObject: null, pause() { this.paused = true; }, async play() { this.played = true; }, async setSinkId() {} });
  voice.monitorAudio = audio();
  voice.discordAudio = audio();
  return { voice, chip, document, navigator, monitorValues, directValues, outputValues };
}

function sessionHarness(enabled) {
  const h = createHarness('CABLE Input');
  h.voice.ctx.state = 'running';
  h.document.getElementById = id => id === 'vcVoiceMeeterModeToggle' ? { checked: enabled } : null;
  h.voice.initAudioContext = async () => {};
  h.voice.cleanupStreamsAndGraph = () => { clearInterval(h.voice._watchdogInterval); };
  h.voice.buildAudioGraph = () => {};
  h.voice._hasLiveStream = () => true;
  h.voice._acquireMicrophoneInBackground = async () => {};
  h.voice.updateMonitorSink = async () => {};
  h.voice.updateDiscordSink = async () => true;
  h.voice.outputDeviceId = 'virtual-output';
  h.calls = [];
  h.voice.voiceMeeterRequest = async (action, body) => { h.calls.push({ action, body }); return { token: 'session' }; };
  return h;
}
test('VoiceMeeter is untouched unless its option is explicitly enabled', async () => {
  const h = sessionHarness(false);
  await h.voice.start(); await h.voice.stop();
  assert.equal(h.calls.length, 0);
});
test('failed microphone acquisition never reports a live voice changer', async () => {
  const h = sessionHarness(false);
  h.voice._hasLiveStream = () => false;
  await assert.rejects(h.voice.start({ nonBlockingMic: true }), /Mikrofon konnte nicht/);
  assert.equal(h.voice.isActive, false);
  assert.equal(h.calls.length, 0);
});
test('enabled mode releases the saved session on voice changer stop', async () => {
  const h = sessionHarness(true);
  await h.voice.start(); await h.voice.stop();
  assert.deepEqual(h.calls.map(call => call.action), ['start', 'stop']);
  assert.equal(h.calls[1].body.token, 'session');
});
test('unavailable processed output never requests a VoiceMeeter change', async () => {
  const h = sessionHarness(true);
  h.voice.updateDiscordSink = async () => false;
  await assert.rejects(h.voice.start(), /funktionierenden/);
  assert.equal(h.calls.length, 0);
  assert.equal(h.voice.isActive, false);
});
test('stop during pending session start rolls back the late session', async () => {
  const h = sessionHarness(true);
  let respond;
  let requested;
  const waiting = new Promise(resolve => { requested = resolve; });
  h.voice.voiceMeeterRequest = async action => {
    h.calls.push(action);
    if (action === 'start') { requested(); return new Promise(resolve => { respond = resolve; }); }
    return {};
  };
  const starting = h.voice.start();
  await waiting; await h.voice.stop(); respond({ token: 'late' });
  await assert.rejects(starting, /abgebrochen/);
  assert.deepEqual(h.calls, ['start', 'stop']);
  assert.equal(h.voice.isActive, false);
});

test('VoiceMeeter input cannot feed a VoiceMeeter output or live monitor', async () => {
  const h = createHarness();
  h.voice.isVirtualInput = true;
  h.voice.inputLabel = 'VoiceMeeter Output';
  h.voice.outputDeviceId = 'virtual-output';
  h.voice.params.monitorEnabled = true;
  const monitorResult = await h.voice.updateMonitorSink();
  await h.voice.updateDiscordSink();
  assert.equal(monitorResult.ok, false);
  assert.equal(h.monitorValues.at(-1), 0);
  assert.equal(h.directValues.at(-1), 0);
  assert.equal(h.outputValues.at(-1), 0);
  assert.equal(h.voice.discordAudio.played, undefined);
  assert.match(h.chip.textContent, /Audio-Kreis/);
});

test('VoiceMeeter input can be monitored through separate headphones', async () => {
  const h = createHarness();
  h.voice.isVirtualInput = true;
  h.voice.inputLabel = 'VoiceMeeter Output';
  h.voice.monitorDeviceId = 'headphones';
  h.voice.params.monitorEnabled = true;
  const result = await h.voice.updateMonitorSink();
  assert.equal(result.ok, true);
  assert.equal(h.monitorValues.at(-1), 1);
  assert.equal(h.directValues.at(-1), 0);
  assert.equal(h.voice.monitorAudio.played, true);
});

test('physical microphone can route to a selected virtual output', async () => {
  const h = createHarness('CABLE Input');
  h.voice.isVirtualInput = false;
  h.voice.inputLabel = 'USB Microphone';
  h.voice.outputDeviceId = 'virtual-output';
  await h.voice.updateDiscordSink();
  assert.equal(h.outputValues.at(-1), 1);
  assert.equal(h.voice.discordAudio.played, true);
});

test('monitor uses only the selected headphones, not a duplicate default path', async () => {
  const h = createHarness();
  h.voice.params.monitorEnabled = true;
  h.voice.monitorDeviceId = 'headphones';
  h.voice.monitorAudio.setSinkId = async () => {
    assert.equal(h.monitorValues.at(-1), 0);
  };
  await h.voice.updateMonitorSink();
  assert.equal(h.monitorValues.at(-1), 1);
  assert.equal(h.directValues.at(-1), 0);
  assert.equal(h.voice.monitorAudio.played, true);
});

test('VoiceMeeter mode never falls back to Windows default monitoring with a physical mic', async () => {
  const h = createHarness('CABLE Input');
  h.voice._vmToken = 'active-session';
  h.voice.isVirtualInput = false;
  h.voice.params.monitorEnabled = true;
  h.voice.monitorDeviceId = 'default';
  const result = await h.voice.updateMonitorSink();
  assert.equal(result.ok, false);
  assert.equal(h.monitorValues.at(-1), 0);
  assert.equal(h.directValues.at(-1), 0);
  h.voice.monitorDeviceId = 'headphones';
  h.voice.monitorAudio.setSinkId = async () => { throw new Error('headphones disconnected'); };
  await h.voice.updateMonitorSink();
  assert.equal(h.monitorValues.at(-1), 0);
  assert.equal(h.directValues.at(-1), 0);
});

test('physical microphone never monitors into a virtual Windows default output',async()=>{
  const h=createHarness('CABLE Input');
  h.navigator.mediaDevices.enumerateDevices=async()=>[{kind:'audiooutput',deviceId:'default',label:'Default - Voicemeeter Input'}];
  h.voice.isVirtualInput=false;h.voice.params.monitorEnabled=true;h.voice.monitorDeviceId='default';
  const result=await h.voice.updateMonitorSink();
  assert.equal(result.ok,false);assert.equal(h.monitorValues.at(-1),0);assert.equal(h.directValues.at(-1),0);
});

test('VoiceMeeter preparation mutes output before microphone acquisition refreshes sinks', async () => {
  const h = sessionHarness(true);
  h.voice._acquireMicrophoneInBackground = async () => { assert.equal(h.voice._vmPreparing, true); };
  await h.voice.start();
  await h.voice.stop();
});

test('turning monitoring off silences both local paths while Discord stays routed', async () => {
  const h = createHarness('CABLE Input');
  h.voice.outputDeviceId = 'virtual-output';
  h.voice.monitorDeviceId = 'headphones';
  h.voice.params.monitorEnabled = true;
  await h.voice.updateDiscordSink();
  await h.voice.updateMonitorSink();
  h.voice.params.monitorEnabled = false;
  await h.voice.updateMonitorSink();
  assert.equal(h.monitorValues.at(-1), 0);
  assert.equal(h.directValues.at(-1), 0);
  assert.equal(h.voice.monitorAudio.srcObject, null);
  assert.equal(h.outputValues.at(-1), 1);
});

test('routing stays muted until the selected output accepts audio', async () => {
  const h = createHarness('CABLE Input');
  h.voice.outputDeviceId = 'virtual-output';
  h.voice.discordAudio.setSinkId = async () => {
    assert.equal(h.outputValues.at(-1), 0);
  };
  await h.voice.updateDiscordSink();
  assert.equal(h.outputValues.at(-1), 1);
});

test('failed virtual output stays silent on the default speakers', async () => {
  const h = createHarness('CABLE Input');
  h.voice.outputDeviceId = 'virtual-output';
  h.voice.discordAudio.setSinkId = async () => { throw new Error('device unavailable'); };
  await h.voice.updateDiscordSink();
  assert.equal(h.outputValues.at(-1), 0);
  assert.equal(h.voice.discordAudio.played, undefined);
  assert.equal(h.voice.discordAudio.srcObject, null);
});

test('changing microphone filtering restarts active capture with the same routing', async () => {
  const h = createHarness();
  h.voice.isActive = true;
  h.voice.inputDeviceId = 'microphone';
  h.voice.outputDeviceId = 'virtual-output';
  h.voice.monitorDeviceId = 'headphones';
  h.voice.params.monitorEnabled = false;
  let released = false;
  let restarted;
  h.voice.stop = release => { released = release; h.voice.isActive = false; };
  h.voice.start = async options => { restarted = options; };
  await h.voice.setNoiseSuppression(false);
  assert.equal(released, true);
  assert.equal(h.voice.noiseSuppressionEnabled, false);
  assert.equal(restarted.inputDeviceId, 'microphone');
  assert.equal(restarted.outputDeviceId, 'virtual-output');
  assert.equal(restarted.monitorEnabled, false);
});

test('virtual input discovered after permission is reopened without browser filtering', async () => {
  const h = createHarness();
  const constraints = [];
  let stopped = false;
  h.navigator.mediaDevices.getUserMedia = async request => {
    constraints.push(request.audio);
    return {
      getAudioTracks: () => [{ label: 'VoiceMeeter Output', readyState: 'live' }],
      getTracks: () => [{ stop: () => { stopped = true; } }]
    };
  };
  await h.voice._acquireMicrophoneInBackground('default');
  assert.equal(constraints.length, 2);
  assert.equal(constraints[0].noiseSuppression, true);
  assert.equal(constraints[1].noiseSuppression, false);
  assert.equal(stopped, true);
  assert.equal(h.voice.isVirtualInput, true);
});
