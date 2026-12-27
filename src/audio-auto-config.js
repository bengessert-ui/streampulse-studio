// StreamPulse Studio - Intelligent PC Audio Environment Detector & Auto-Router
// Detects active apps (VoiceMeeter, Discord, OBS, Wave Link, SteelSeries Sonar, GoXLR, TeamSpeak, NVIDIA Broadcast)
// and computes optimal zero-double-audio routing for Soundboard & Voice Changer.

const { execFile } = require('child_process');

const APP_SIGNATURES = [
  { id: 'voicemeeter', label: 'VoiceMeeter', icon: '🎚️', kind: 'mixer', patterns: [/^voicemeeter/i] },
  { id: 'discord', label: 'Discord', icon: '💬', kind: 'voip', patterns: [/^discord(ptb|canary)?\.exe$/i] },
  { id: 'teamspeak', label: 'TeamSpeak', icon: '🎧', kind: 'voip', patterns: [/^ts[35]client/i, /^teamspeak/i] },
  { id: 'obs', label: 'OBS Studio', icon: '🎬', kind: 'stream', patterns: [/^obs(64|32)?\.exe$/i, /^streamlabs/i] },
  { id: 'wavelink', label: 'Elgato Wave Link', icon: '🌊', kind: 'mixer', patterns: [/^wavelink\.exe$/i] },
  { id: 'sonar', label: 'SteelSeries Sonar', icon: '🔊', kind: 'mixer', patterns: [/^steelseries(gg|sonar)/i] },
  { id: 'goxlr', label: 'GoXLR', icon: '🎛️', kind: 'mixer', patterns: [/^goxlr/i] },
  { id: 'nvidiaBroadcast', label: 'NVIDIA Broadcast', icon: '🟢', kind: 'micfx', patterns: [/^nvidia broadcast/i] }
];

function parseProcessList(csvText = '') {
  const names = [];
  for (const rawLine of String(csvText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^"([^"]+)"/);
    names.push(match ? match[1] : line.split(',')[0].trim());
  }
  return names;
}

function detectRunningAudioAppsFromNames(processNames = []) {
  const found = {};
  const list = [];
  for (const sig of APP_SIGNATURES) {
    const active = processNames.some((proc) => sig.patterns.some((re) => re.test(proc)));
    found[sig.id] = active;
    if (active) {
      list.push({ id: sig.id, label: sig.label, icon: sig.icon, kind: sig.kind });
    }
  }
  return { flags: found, apps: list };
}

function detectRunningAudioApps(execFn = execFile) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(detectRunningAudioAppsFromNames([]));
      return;
    }
    try {
      execFn('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 2500, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err) {
          resolve(detectRunningAudioAppsFromNames([]));
          return;
        }
        resolve(detectRunningAudioAppsFromNames(parseProcessList(stdout)));
      });
    } catch (_) {
      resolve(detectRunningAudioAppsFromNames([]));
    }
  });
}

function isVirtualDeviceLabel(label = '') {
  return /cable|voicemeeter|vaio|virtual|wave link|sonar|broadcast|stereo mix|stereomix|line \d/i.test(String(label || ''));
}

function isPhysicalHeadphoneLabel(label = '') {
  const l = String(label || '');
  if (!l || isVirtualDeviceLabel(l)) return false;
  return /headset|headphone|kopfhörer|earphone|stealth|hyperx|logitech|razer|corsair|arctis|beyerdynamic|sennheiser|dt \d|airpods|buds|realtek|speakers|lautsprecher|usb audio|dac/i.test(l);
}

function isPhysicalMicLabel(label = '') {
  const l = String(label || '');
  if (!l || isVirtualDeviceLabel(l)) return false;
  return true;
}

function findBestDevice(devices, predicates) {
  const list = Array.isArray(devices) ? devices.filter((d) => d && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications') : [];
  for (const pred of predicates) {
    const hit = list.find((d) => pred(String(d.label || ''), d));
    if (hit) return hit;
  }
  return null;
}

function computeAutoAudioPlan({ runningApps = {}, vmSnapshot = null, inputs = [], outputs = [] } = {}) {
  const vmRunning = Boolean(runningApps.voicemeeter);
  const wavelinkRunning = Boolean(runningApps.wavelink);
  const sonarRunning = Boolean(runningApps.sonar);
  const goxlrRunning = Boolean(runningApps.goxlr);
  const discordRunning = Boolean(runningApps.discord);
  const teamspeakRunning = Boolean(runningApps.teamspeak);
  const obsRunning = Boolean(runningApps.obs);
  const anyMixerRunning = vmRunning || wavelinkRunning || sonarRunning || goxlrRunning;

  // Analyze VoiceMeeter hardware strips when available
  const strips = Array.isArray(vmSnapshot?.strips) ? vmSnapshot.strips : [];
  const vmMicStrip = strips.find((s) => s && s.device && !isVirtualDeviceLabel(s.device));
  const vmCableStrip = strips.find((s) => s && /cable output/i.test(String(s.device || '')));
  const cableMonitoredByMixer = vmRunning && vmCableStrip
    ? ([vmCableStrip.A1, vmCableStrip.A2, vmCableStrip.A3].some((v) => Number(v) === 1))
    : null;
  const cableRoutedToB1 = Boolean(vmCableStrip && Number(vmCableStrip.B1) === 1);

  // 1. Best physical microphone (match VoiceMeeter hardware mic name first if known!)
  const bestMic = findBestDevice(inputs, [
    (lbl) => vmMicStrip && vmMicStrip.device && lbl.toLowerCase().includes(vmMicStrip.device.toLowerCase().slice(0, 14)),
    (lbl) => runningApps.nvidiaBroadcast && /nvidia broadcast/i.test(lbl),
    (lbl) => isPhysicalMicLabel(lbl) && /mikrofon|microphone|mic|shure|rode|elgato|hyperx|yeti|fifine|k66|quadcast|wave/i.test(lbl),
    (lbl) => isPhysicalMicLabel(lbl)
  ]);

  // 2. Best virtual output for Soundboard & Voice Changer -> Discord / Games
  const bestVirtualOut = findBestDevice(outputs, [
    // With VoiceMeeter running: VB-Cable Input is cleanest (dedicated strip -> B1), fallback VoiceMeeter Aux Input
    (lbl) => vmRunning && /cable input/i.test(lbl),
    (lbl) => vmRunning && /voicemeeter aux input/i.test(lbl),
    // With Elgato Wave Link running (no VoiceMeeter): Wave Link SFX / Voice or VB-Cable
    (lbl) => !vmRunning && wavelinkRunning && /wave link.*(sfx|sound|voice|aux)/i.test(lbl),
    // With SteelSeries Sonar running (no VoiceMeeter): Sonar Aux / Media or VB-Cable
    (lbl) => !vmRunning && sonarRunning && /sonar.*(aux|media|chat)/i.test(lbl),
    // Universal VB-Cable Input (works cleanly with Discord/TeamSpeak/Games with or without mixer)
    (lbl) => /cable input/i.test(lbl),
    (lbl) => /vb-audio.*cable/i.test(lbl),
    // Secondary virtual mixer inputs
    (lbl) => /voicemeeter aux input/i.test(lbl),
    (lbl) => /voicemeeter vaio3 input/i.test(lbl),
    (lbl) => /virtual.*input|virtual cable/i.test(lbl)
  ]);

  // 3. Best physical headphones/speakers for local monitoring (NEVER a virtual cable/mixer!)
  const bestHeadphones = findBestDevice(outputs, [
    (lbl) => isPhysicalHeadphoneLabel(lbl) && /headset|headphone|kopfhörer|stealth|arctis|hyperx|logitech|razer|corsair|sennheiser|beyerdynamic/i.test(lbl),
    (lbl) => isPhysicalHeadphoneLabel(lbl),
    (lbl) => !isVirtualDeviceLabel(lbl)
  ]);

  const hasVirtualOut = Boolean(bestVirtualOut);
  const useVoicemeeterB1 = Boolean(vmRunning && vmMicStrip && vmCableStrip && cableRoutedToB1 && bestVirtualOut && /cable input/i.test(bestVirtualOut.label || ''));

  const patch = {
    discordAudioRouting: hasVirtualOut,
    discordAudioDeviceId: bestVirtualOut ? bestVirtualOut.deviceId : '',
    soundboardLocalMonitor: 'auto',
    soundboardAudioDeviceId: bestHeadphones ? bestHeadphones.deviceId : 'default',
    voiceChangerInputDeviceId: bestMic ? bestMic.deviceId : 'default',
    voiceChangerOutputDeviceId: bestVirtualOut ? bestVirtualOut.deviceId : '',
    voiceChangerMonitorDeviceId: bestHeadphones ? bestHeadphones.deviceId : 'default',
    voiceChangerVoicemeeterMode: useVoicemeeterB1,
    voiceChangerVoicemeeterStrip: vmMicStrip ? Number(vmMicStrip.index) || 0 : 0
  };

  // Build crisp, user-friendly explanation
  const targetVoip = discordRunning && teamspeakRunning ? 'Discord & TeamSpeak'
    : discordRunning ? 'Discord'
    : teamspeakRunning ? 'TeamSpeak'
    : 'Discord / Games';

  let modeId = 'local-only';
  let headline = 'Kein virtuelles Audiokabel erkannt (nur lokal)';
  let detail = 'Installiere das kostenlose VB-CABLE (oder starte VoiceMeeter), damit Freunde im Sprachchat deine Sounds & Voice Changer hören.';
  let discordInputHint = 'Für Discord-Wiedergabe wird VB-CABLE oder VoiceMeeter benötigt.';

  if (vmRunning && hasVirtualOut) {
    modeId = useVoicemeeterB1 ? 'voicemeeter-b1' : 'voicemeeter-direct';
    headline = useVoicemeeterB1
      ? `VoiceMeeter + ${targetVoip} automatisch eingerichtet`
      : `VoiceMeeter erkannt · Soundboard über ${bestVirtualOut.label}`;
    detail = useVoicemeeterB1
      ? `Mikrofon (${bestMic ? bestMic.label : 'Spur ' + (patch.voiceChangerVoicemeeterStrip + 1)}) → ${bestVirtualOut.label} → VoiceMeeter B1 → ${targetVoip}. ${cableMonitoredByMixer ? 'Anti-Doppelton aktiv (VoiceMeeter hört Kabel bereits ab).' : 'Synchrones Kopfhörer-Monitoring aktiv.'}`
      : `Sounds & Effekte gehen über ${bestVirtualOut.label}. ${vmCableStrip && !cableRoutedToB1 ? 'Tipp: In VoiceMeeter bei CABLE Output noch B1 einschalten, damit Freunde es auf B1 hören.' : 'Anti-Doppelton-Schutz aktiv.'}`;
    discordInputHint = `In ${targetVoip} als Eingabegerät: Voicemeeter Out B1`;
  } else if (hasVirtualOut) {
    modeId = wavelinkRunning ? 'wavelink' : (sonarRunning ? 'sonar' : 'virtual-cable-direct');
    const mixerName = wavelinkRunning ? 'Wave Link' : (sonarRunning ? 'SteelSeries Sonar' : 'VB-CABLE (ohne VoiceMeeter)');
    headline = `${mixerName} + ${targetVoip} automatisch eingerichtet`;
    detail = `Sounds laufen synchron über ${bestHeadphones ? bestHeadphones.label : 'dein Headset'} + ${bestVirtualOut.label} — glasklar für dich & ${targetVoip} ohne Doppelton.`;
    discordInputHint = /cable input/i.test(bestVirtualOut.label || '')
      ? `In ${targetVoip} als Eingabegerät: CABLE Output (VB-Audio Virtual Cable)`
      : `In ${targetVoip} als Eingabegerät: Ausgang von ${bestVirtualOut.label}`;
  }

  return {
    modeId,
    headline,
    detail,
    discordInputHint,
    hasVirtualOut,
    activeMixerState: {
      running: anyMixerRunning,
      voicemeeterRunning: vmRunning,
      cableMonitoredByMixer,
      cableRoutedToB1
    },
    detected: {
      voicemeeter: vmRunning,
      discord: discordRunning,
      teamspeak: teamspeakRunning,
      obs: obsRunning,
      wavelink: wavelinkRunning,
      sonar: sonarRunning,
      goxlr: goxlrRunning,
      nvidiaBroadcast: Boolean(runningApps.nvidiaBroadcast)
    },
    chosenDevices: {
      mic: bestMic ? bestMic.label : 'Standard-Mikrofon',
      virtualOut: bestVirtualOut ? bestVirtualOut.label : '',
      headphones: bestHeadphones ? bestHeadphones.label : 'Standard-Ausgang'
    },
    patch
  };
}

module.exports = {
  APP_SIGNATURES,
  parseProcessList,
  detectRunningAudioAppsFromNames,
  detectRunningAudioApps,
  computeAutoAudioPlan
};
