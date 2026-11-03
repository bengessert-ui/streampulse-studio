const express = require('express');
const http = require('http');
const net = require('net');
const { WebSocketServer, WebSocket } = require('ws');
const path = require('path');
const fs = require('fs');
const pkg = require('../package.json');
const twitchManager = require('./twitch-client');
const settingsManager = require('./settings-manager');
const emotesManager = require('./emotes-manager');
const updateManager = require('./update-manager');
const soundboardManager = require('./soundboard-manager');
const botManager = require('./bot-manager');
const statsManager = require('./stats-manager');
const obsManager = require('./obs-manager');
const chatSummarizer = require('./chat-summarizer');
const voiceChangerLibrary = require('./voice-changer-library');
const { TtsEngine, GERMAN_VOICES } = require('./tts-engine');

const DEFAULT_PORT = Number(process.env.PORT) || 3333;

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
const ttsEngine = new TtsEngine();

const recentMessages = [];
const MAX_RECENT = 45;

let windowControllers = {
  openOverlay: null,
  closeOverlay: null,
  toggleOverlay: null,
  toggleStreamPiP: null,
  updateOverlayWindow: null,
  updatePopupWindow: null,
  setPopupDragMode: null,
  getDisplays: null,
  openExternalUrl: null,
  openAuthWindow: null,
  closeAuthWindow: null,
  updateTray: null,
  updateAutostart: null,
  appQuit: null
};

function registerWindowControllers(controllers) {
  windowControllers = { ...windowControllers, ...controllers };
  if (windowControllers.appQuit) {
    updateManager.setQuitCallback(windowControllers.appQuit);
  }
}

app.use(express.json());

// Sound file resolver: supports both .mp3 and .wav interchangeably and inspects magic bytes for exact MIME type
function sendSoundFileWithDetectedMime(res, filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(12);
    fs.readSync(fd, hdr, 0, 12, 0);
    fs.closeSync(fd);
    const ascii4 = hdr.toString('ascii', 0, 4);
    const wave4 = hdr.toString('ascii', 8, 12);
    if (ascii4 === 'RIFF' && wave4 === 'WAVE') {
      res.setHeader('Content-Type', 'audio/wav');
    } else if (ascii4 === 'OggS') {
      res.setHeader('Content-Type', 'audio/ogg');
    } else {
      res.setHeader('Content-Type', 'audio/mpeg');
    }
  } catch (e) {
    if (filePath.endsWith('.wav')) res.setHeader('Content-Type', 'audio/wav');
    else res.setHeader('Content-Type', 'audio/mpeg');
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(filePath);
}

app.get('/sounds/:filename', (req, res, next) => {
  const filename = req.params.filename;
  const soundsDir = path.join(__dirname, '..', 'public', 'sounds');
  const directPath = path.join(soundsDir, filename);
  if (fs.existsSync(directPath)) {
    return sendSoundFileWithDetectedMime(res, directPath);
  }
  const altFile = filename.endsWith('.mp3')
    ? filename.replace(/\.mp3$/, '.wav')
    : filename.replace(/\.wav$/, '.mp3');
  const altPath = path.join(soundsDir, altFile);
  if (fs.existsSync(altPath)) {
    return sendSoundFileWithDetectedMime(res, altPath);
  }
  next();
});

app.use(express.static(path.join(__dirname, '..', 'public')));

function broadcast(type, data) {
  const msg = JSON.stringify({ type, data });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}
updateManager.setBroadcast(broadcast);

twitchManager.on('status', (status) => {
  broadcast('status', status);
});

twitchManager.on('authSuccess', (authData) => {
  if (windowControllers.closeAuthWindow) {
    windowControllers.closeAuthWindow();
  }
  const updatedSettings = settingsManager.get();
  broadcast('authSuccess', {
    username: authData.login,
    displayName: authData.displayName,
    avatarUrl: authData.avatarUrl,
    settings: updatedSettings
  });
  broadcast('settingsUpdated', updatedSettings);
  broadcast('status', twitchManager.getStatus());
});

// Hook up Soundboard, Bot, Stats & OBS event broadcasts
soundboardManager.on('playSound', (soundData) => broadcast('playSound', soundData));
botManager.on('botReply', (replyData) => broadcast('botReply', replyData));
botManager.on('timerFired', (timerData) => broadcast('timerFired', timerData));
statsManager.on('statsUpdated', (statsData) => broadcast('statsUpdated', statsData));
obsManager.on('status', (obsStatus) => broadcast('obsStatus', obsStatus));

// Start bot background interval timers & OBS auto-connect
botManager.init();
obsManager.init();

function notifyOverlayStatus(isOpen) {
  broadcast('overlayStatus', { open: Boolean(isOpen) });
}

twitchManager.on('chatMessage', (msg) => {
  if (!msg) return;
  if (msg.id && recentMessages.some((m) => m && m.id === msg.id)) {
    return;
  }
  recentMessages.push(msg);
  if (recentMessages.length > MAX_RECENT) {
    recentMessages.shift();
  }

  // Update live stream statistics
  statsManager.recordMessage(msg);

  const msgText = msg.originalText || msg.rawMessage || msg.message || '';

  // Soundboard-Trigger & Auto-Befehle dürfen NUR im eigenen Kanal ausgelöst werden (niemals in fremden beobachteten Streams!)
  const s = settingsManager.get();
  const ownChannel = String(s.authUsername || s.channel || '').trim().toLowerCase();
  const msgChannel = String(msg.channel || '').replace(/^#/, '').trim().toLowerCase();
  const isOwnChannelMessage = !msgChannel || (ownChannel && msgChannel === ownChannel);

  if (isOwnChannelMessage) {
    // Check Soundboard triggers
    soundboardManager.checkChatForTrigger(msgText, msg);

    // Check Bot commands
    botManager.checkMessage(msgText, msg);
  }

  broadcast('chatMessage', msg);
});

const activityFeed = [];

function addActivityEvent(event) {
  const item = {
    id: 'act_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    timestamp: Date.now(),
    ...event
  };
  activityFeed.unshift(item);
  if (activityFeed.length > 80) activityFeed.pop();
  broadcast('activityEvent', item);
  return item;
}

twitchManager.on('activity', (data) => {
  addActivityEvent(data);
});

twitchManager.on('messageDeleted', (info) => {
  broadcast('messageDeleted', { id: info.id, messageId: info.messageId || info.id });
});

twitchManager.on('chatCleared', (info) => {
  recentMessages.length = 0;
  broadcast('chatCleared', info);
});

// Twitch Activity Feed API
app.get('/api/activity/feed', (req, res) => {
  res.json({ ok: true, feed: activityFeed });
});

app.post('/api/activity/clear', (req, res) => {
  activityFeed.length = 0;
  broadcast('activityCleared', {});
  res.json({ ok: true });
});

app.post('/api/activity/test', (req, res) => {
  const type = (req.body && req.body.type) || 'follow';
  const username = (req.body && req.body.username) || 'TwitchFan42';
  const displayName = (req.body && req.body.displayName) || username;
  const count = (req.body && req.body.count) || 1;
  const message = (req.body && req.body.message) || '';
  const tier = (req.body && req.body.tier) || 'Tier 1';
  const bits = (req.body && req.body.bits) || 100;
  const viewers = (req.body && req.body.viewers) || 35;
  const reward = (req.body && req.body.reward) || 'TTS Vorlesen';

  const evt = addActivityEvent({
    type,
    username,
    displayName,
    count,
    message,
    tier,
    bits,
    viewers,
    reward,
    isTest: true
  });
  res.json({ ok: true, event: evt });
});

app.get('/api/status', (req, res) => {
  res.json({
    version: pkg.version || '3.2.0',
    ...twitchManager.getStatus(),
    overlayOpen: windowControllers.isOverlayOpen ? windowControllers.isOverlayOpen() : false,
    clientsCount: wss.clients.size
  });
});

app.get('/api/settings', (req, res) => {
  res.json(settingsManager.get());
});

app.post('/api/settings', async (req, res) => {
  const prevAuthToken = settingsManager.get().authOAuthToken;
  const updated = settingsManager.save(req.body || {});
  broadcast('settingsUpdated', updated);

  if (windowControllers.updateOverlayWindow) {
    windowControllers.updateOverlayWindow(updated);
  }
  if (windowControllers.updatePopupWindow) {
    windowControllers.updatePopupWindow(updated);
  }
  if (windowControllers.updateStreamPiP) {
    windowControllers.updateStreamPiP(updated);
  }
  if (windowControllers.updateTray) {
    windowControllers.updateTray();
  }
  if (windowControllers.updateAutostart) {
    windowControllers.updateAutostart(updated);
  }
  if (windowControllers.updateHotkeys) {
    windowControllers.updateHotkeys(updated);
  }

  // If manual token was updated, validate & reconnect
  if (req.body && req.body.authOAuthToken !== undefined && req.body.authOAuthToken !== prevAuthToken) {
    if (req.body.authOAuthToken) {
      await twitchManager.validateToken(req.body.authOAuthToken).catch(() => {});
      if (twitchManager.currentChannel) {
        await twitchManager.connect(twitchManager.currentChannel, true).catch(() => {});
      }
    }
  }

  res.json({ ok: true, success: true, settings: updated });
});

app.get('/api/settings/info', (req, res) => {
  res.json({
    ok: true,
    settingsFile: settingsManager.getSettingsFilePath(),
    settingsDir: settingsManager.getSettingsDir(),
    settings: settingsManager.get()
  });
});

app.post('/api/settings/open-folder', (req, res) => {
  try {
    const electron = require('electron');
    const shell = electron.shell;
    if (shell && typeof shell.openPath === 'function') {
      shell.openPath(settingsManager.getSettingsDir());
      return res.json({ ok: true });
    }
  } catch (e) {}
  try {
    const { exec } = require('child_process');
    exec(`explorer.exe "${settingsManager.getSettingsDir()}"`);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/settings/reset', (req, res) => {
  const resetSettings = settingsManager.reset();
  broadcast('settingsUpdated', resetSettings);
  res.json({ ok: true, settings: resetSettings });
});

// ==========================================================================
// STREAMPULSE - NEW API ENDPOINTS: SOUNDBOARD, BOT, STATS, OBS, AI SUMMARY
// ==========================================================================

// Soundboard API
app.get('/api/soundboard/sounds', (req, res) => {
  res.json(soundboardManager.getAllSounds());
});

app.post('/api/soundboard/play', (req, res) => {
  const { soundId, isManual } = req.body || {};
  const result = soundboardManager.triggerSound(soundId, 'Streamer', isManual !== false);
  res.json(result);
});

app.post('/api/soundboard/stop', (req, res) => {
  const { soundId } = req.body || {};
  if (soundId) {
    broadcast('stopSound', { soundId });
  } else {
    broadcast('stopAllSounds', {});
  }
  res.json({ ok: true });
});

app.post('/api/soundboard/custom', (req, res) => {
  const created = soundboardManager.addCustomSound(req.body || {});
  broadcast('soundboardUpdated', soundboardManager.getAllSounds());
  res.json({ ok: true, sound: created });
});

app.delete('/api/soundboard/custom/:id', (req, res) => {
  soundboardManager.deleteCustomSound(req.params.id);
  broadcast('soundboardUpdated', soundboardManager.getAllSounds());
  res.json({ ok: true });
});

// --- ONLINE SOUNDBOARD API (100.000+ ECHTE SOUNDS AUS DEM INTERNET) ---
app.get('/api/soundboard/online/trending', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const url = `https://www.myinstants.com/api/v1/instants/?format=json&page=${page}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error(`Myinstants API HTTP ${response.status}`);
    const data = await response.json();
    const sounds = (data.results || []).map((s) => ({
      id: `online_${s.slug || Math.random().toString(36).slice(2, 8)}`,
      name: s.name,
      slug: s.slug,
      audioSrc: s.sound,
      color: s.color || '9146ff',
      triggers: ['!' + (s.slug || s.name).replace(/[^a-z0-9]/gi, '').slice(0, 15).toLowerCase()]
    }));
    res.json({
      ok: true,
      count: data.count,
      page,
      hasNext: Boolean(data.next),
      sounds
    });
  } catch (err) {
    console.warn('[OnlineSoundboard] Trending Error:', err.message);
    res.status(500).json({ ok: false, error: err.message, sounds: [] });
  }
});

app.get('/api/soundboard/online/search', async (req, res) => {
  try {
    const q = (req.query.q || req.query.name || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    if (!q) {
      return res.redirect(`/api/soundboard/online/trending?page=${page}`);
    }
    const url = `https://www.myinstants.com/api/v1/instants/?format=json&name=${encodeURIComponent(q)}&page=${page}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error(`Myinstants API HTTP ${response.status}`);
    const data = await response.json();
    const sounds = (data.results || []).map((s) => ({
      id: `online_${s.slug || Math.random().toString(36).slice(2, 8)}`,
      name: s.name,
      slug: s.slug,
      audioSrc: s.sound,
      color: s.color || '9146ff',
      triggers: ['!' + (s.slug || s.name).replace(/[^a-z0-9]/gi, '').slice(0, 15).toLowerCase()]
    }));
    res.json({
      ok: true,
      count: data.count,
      page,
      hasNext: Boolean(data.next),
      sounds
    });
  } catch (err) {
    console.warn('[OnlineSoundboard] Search Error:', err.message);
    res.status(500).json({ ok: false, error: err.message, sounds: [] });
  }
});

app.post('/api/soundboard/online/play-live', (req, res) => {
  const { soundId, name, audioSrc, isManual } = req.body || {};
  if (!audioSrc) return res.status(400).json({ ok: false, error: 'audioSrc fehlt' });
  const payload = {
    soundId: soundId || ('online_' + Date.now()),
    name: name || 'Online Sound',
    audioSrc,
    isManual: isManual !== false,
    timestamp: Date.now()
  };
  broadcast('playSound', payload);
  res.json({ ok: true, sound: payload });
});

app.post('/api/soundboard/online/add', async (req, res) => {
  try {
    const { name, audioSrc, trigger } = req.body || {};
    if (!name || !audioSrc) {
      return res.status(400).json({ ok: false, error: 'Name und Audio-URL erforderlich' });
    }
    const cleanTrigger = (trigger || ('!' + name.replace(/[^a-z0-9]/gi, '').slice(0, 15).toLowerCase()))
      .replace(/^!+/, '')
      .toLowerCase();

    const newSound = soundboardManager.addCustomSound({
      name: String(name).slice(0, 50),
      icon: '🌐',
      category: 'custom',
      triggers: [`!${cleanTrigger}`, cleanTrigger],
      audioSrc: audioSrc
    });

    broadcast('soundboardUpdated', soundboardManager.getAllSounds());
    res.json({ ok: true, sound: newSound });
  } catch (err) {
    console.error('[OnlineSoundboard Add Error]:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// --- VOICE CHANGER API & ONLINE VOICES BIBLIOTHEK ---
app.get('/api/voice-changer/presets', (req, res) => {
  const builtin = voiceChangerLibrary.getAllPresets();
  const s = settingsManager.get();
  const custom = Array.isArray(s.voiceChangerCustomPresets) ? s.voiceChangerCustomPresets : [];
  const all = [...custom, ...builtin];
  res.json({
    ok: true,
    presets: all,
    voices: all
  });
});

app.get('/api/voice-changer/online', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const category = String(req.query.category || 'all').trim().toLowerCase();
  let list = voiceChangerLibrary.getAllPresets();

  if (category && category !== 'all') {
    list = list.filter((p) => (p.category || '').toLowerCase() === category);
  }

  if (q) {
    list = list.filter((p) => {
      const matchName = (p.name || '').toLowerCase().includes(q);
      const matchDesc = (p.description || '').toLowerCase().includes(q);
      const matchTags = Array.isArray(p.tags) && p.tags.some((t) => t.toLowerCase().includes(q));
      return matchName || matchDesc || matchTags;
    });
  }

  res.json({
    ok: true,
    count: list.length,
    voices: list
  });
});

app.post('/api/voice-changer/custom-preset', (req, res) => {
  try {
    const { name, icon, category, pitch, formant, robot, distortion, reverb, echo, noiseGate, eqBass, eqMid, eqTreble } = req.body || {};
    if (!name) return res.status(400).json({ ok: false, error: 'Name ist erforderlich' });

    const s = settingsManager.get();
    const customList = Array.isArray(s.voiceChangerCustomPresets) ? [...s.voiceChangerCustomPresets] : [];
    const newPreset = {
      id: 'custom_voice_' + Date.now(),
      name: String(name).slice(0, 40),
      icon: icon || '✨',
      category: category || 'custom',
      description: 'Eigene erstellte Stimme',
      isCustom: true,
      pitch: Number(pitch) || 0,
      formant: Number(formant) || 0,
      robot: Math.max(0, Math.min(100, Number(robot) || 0)),
      distortion: Math.max(0, Math.min(100, Number(distortion) || 0)),
      reverb: Math.max(0, Math.min(100, Number(reverb) || 0)),
      echo: Math.max(0, Math.min(100, Number(echo) || 0)),
      noiseGate: Number(noiseGate) || -45,
      eqBass: Number(eqBass) || 0,
      eqMid: Number(eqMid) || 0,
      eqTreble: Number(eqTreble) || 0,
      createdAt: Date.now()
    };

    customList.unshift(newPreset);
    settingsManager.save({ voiceChangerCustomPresets: customList });
    res.json({ ok: true, preset: newPreset });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete('/api/voice-changer/custom-preset/:id', (req, res) => {
  const { id } = req.params;
  const s = settingsManager.get();
  const customList = Array.isArray(s.voiceChangerCustomPresets)
    ? s.voiceChangerCustomPresets.filter((p) => p.id !== id)
    : [];
  settingsManager.save({ voiceChangerCustomPresets: customList });
  res.json({ ok: true });
});

// Chat-Bot & Befehle API
app.get('/api/bot/commands', (req, res) => {
  res.json(botManager.getCommands());
});

app.post('/api/bot/commands', (req, res) => {
  const saved = botManager.saveCommands(req.body.commands || []);
  res.json({ ok: true, commands: saved });
});

app.post('/api/bot/command/toggle', (req, res) => {
  try {
    const { id, enabled } = req.body || {};
    const commands = botManager.toggleCommand(id, enabled);
    res.json({ ok: true, commands });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/command/test', (req, res) => {
  try {
    const { id } = req.body || {};
    const payload = botManager.testCommand(id);
    res.json({ ok: true, payload });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/command/save', (req, res) => {
  try {
    const commands = botManager.saveCommand(req.body || {});
    res.json({ ok: true, commands });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/command/delete', (req, res) => {
  try {
    const commands = botManager.deleteCommand(req.body.id);
    res.json({ ok: true, commands });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/bot/timers', (req, res) => {
  res.json(botManager.getTimers());
});

app.post('/api/bot/timers', (req, res) => {
  const saved = botManager.saveTimers(req.body.timers || []);
  res.json({ ok: true, timers: saved });
});

app.post('/api/bot/timer/toggle', (req, res) => {
  try {
    const { id, enabled } = req.body || {};
    const timers = botManager.toggleTimer(id, enabled);
    res.json({ ok: true, timers });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/timer/test', (req, res) => {
  try {
    const { id } = req.body || {};
    const payload = botManager.testTimer(id);
    res.json({ ok: true, payload });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/timer/save', (req, res) => {
  try {
    const timers = botManager.saveTimer(req.body || {});
    res.json({ ok: true, timers });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bot/timer/delete', (req, res) => {
  try {
    const timers = botManager.deleteTimer(req.body.id);
    res.json({ ok: true, timers });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Twitch Kategorien & Browse API
app.get('/api/twitch/categories', async (req, res) => {
  try {
    const query = req.query.q || '';
    const genre = req.query.genre || '';
    let list = [];
    if (query) {
      list = await twitchManager.searchCategories(query);
    } else {
      list = await twitchManager.getTopCategories(100);
    }
    if (genre && genre !== 'all') {
      const gLow = String(genre).toLowerCase();
      list = list.filter((c) => {
        const cGenre = String(c.genre || '').toLowerCase();
        if (cGenre === gLow) return true;
        if (Array.isArray(c.tags) && c.tags.some((t) => String(t).toLowerCase() === gLow)) return true;
        return false;
      });
    }
    res.json({ ok: true, categories: list });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, categories: [] });
  }
});

app.get('/api/twitch/category-streams/:gameId', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 100;
    const streams = await twitchManager.getCategoryStreams(req.params.gameId, limit);
    res.json({ ok: true, streams });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, streams: [] });
  }
});

// Live-Stream Statistiken API
app.get('/api/stats', (req, res) => {
  res.json(statsManager.getStats());
});

app.post('/api/stats/reset', (req, res) => {
  statsManager.reset();
  broadcast('statsUpdated', statsManager.getStats());
  res.json({ ok: true });
});

// OBS Studio WebSocket Integration API
app.get('/api/obs/status', (req, res) => {
  res.json(obsManager.getStatus());
});

app.post('/api/obs/connect', (req, res) => {
  obsManager.connect(false);
  res.json({ ok: true, status: obsManager.getStatus(), settings: settingsManager.get() });
});

app.post('/api/obs/disconnect', (req, res) => {
  obsManager.disconnect();
  res.json({ ok: true, status: obsManager.getStatus() });
});

app.post('/api/obs/auto-setup', async (req, res) => {
  try {
    const restartObs = req.body && req.body.restartObs !== undefined ? Boolean(req.body.restartObs) : true;
    const result = await obsManager.autoSetupAndConnect(restartObs);
    broadcast('settingsUpdated', settingsManager.get());
    broadcast('obsStatus', obsManager.getStatus());
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/obs/scene', async (req, res) => {
  try {
    await obsManager.setScene(req.body.sceneName);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/stream', async (req, res) => {
  try {
    const active = await obsManager.toggleStream();
    res.json({ ok: true, active });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/record', async (req, res) => {
  try {
    const active = await obsManager.toggleRecord();
    res.json({ ok: true, active });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/record-pause', async (req, res) => {
  try {
    const paused = await obsManager.toggleRecordPause();
    res.json({ ok: true, paused });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/replay-buffer', async (req, res) => {
  try {
    await obsManager.saveReplayBuffer();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/virtual-cam', async (req, res) => {
  try {
    const active = await obsManager.toggleVirtualCam();
    res.json({ ok: true, active });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/studio-mode', async (req, res) => {
  try {
    const active = await obsManager.toggleStudioMode();
    res.json({ ok: true, active });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/input-mute', async (req, res) => {
  try {
    const inputName = (req.body && req.body.inputName) || 'Mikrofon';
    const muted = await obsManager.toggleInputMute(inputName);
    res.json({ ok: true, muted });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/create-overlay-source', async (req, res) => {
  try {
    const port = server.address() ? server.address().port : 3333;
    const url = `http://127.0.0.1:${port}/overlay.html`;
    const result = await obsManager.createOverlayBrowserSource(url);
    res.json({ ok: true, result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// KI-Chat-Zusammenfassung API
app.post('/api/chat/summarize', (req, res) => {
  const channel = settingsManager.get().channel || 'Streamer';
  const summary = chatSummarizer.summarize(recentMessages, channel);
  res.json({ ok: true, summary });
});

// Emergency Stop API
function triggerEmergencyStop() {
  broadcast('emergencyStop', { timestamp: Date.now() });
}

app.post('/api/tts/emergency-stop', (req, res) => {
  triggerEmergencyStop();
  res.json({ ok: true });
});

// Multi-Channel Tabs API
app.post('/api/channels/join', async (req, res) => {
  try {
    const raw = req.body && req.body.channel;
    const clean = twitchManager.extractChannelName(raw);
    if (!clean) return res.status(400).json({ ok: false, error: 'Ungültiger Kanalname' });

    const current = settingsManager.get().joinedChannels || [];
    const set = new Set(current);
    set.add(clean);
    const updatedChannels = Array.from(set);

    const updated = settingsManager.save({ joinedChannels: updatedChannels, activeChatTab: clean });
    await twitchManager.joinChannel(clean);
    broadcast('settingsUpdated', updated);
    broadcast('status', twitchManager.getStatus());
    res.json({ ok: true, channels: updatedChannels, joinedChannels: updatedChannels, activeChatTab: clean });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/channels/part', async (req, res) => {
  try {
    const raw = req.body && req.body.channel;
    const clean = twitchManager.extractChannelName(raw);
    if (!clean) return res.status(400).json({ ok: false, error: 'Ungültiger Kanalname' });

    const current = settingsManager.get().joinedChannels || [];
    const next = current.filter((c) => c !== clean);
    const finalChannels = next.length > 0 ? next : ['crew_sun79'];
    let activeTab = settingsManager.get().activeChatTab;
    if (activeTab === clean) activeTab = finalChannels[0];

    const patch = { joinedChannels: finalChannels, activeChatTab: activeTab };
    if (settingsManager.get().channel === clean || !finalChannels.includes(settingsManager.get().channel)) {
      patch.channel = finalChannels[0];
    }
    const updated = settingsManager.save(patch);
    await twitchManager.partChannel(clean);
    broadcast('settingsUpdated', updated);
    broadcast('status', twitchManager.getStatus());
    res.json({
      ok: true,
      channels: finalChannels,
      joinedChannels: finalChannels,
      activeChatTab: activeTab,
      currentChannel: patch.channel || settingsManager.get().channel
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/channels/switch', (req, res) => {
  const clean = twitchManager.extractChannelName(req.body && req.body.channel);
  if (clean) {
    const updated = settingsManager.save({ activeChatTab: clean });
    broadcast('settingsUpdated', updated);
  }
  res.json({ ok: true, activeChatTab: clean });
});

// Reorder Chat Tabs (Über dem Chat und in der Topbar)
app.post('/api/channels/reorder', (req, res) => {
  try {
    const rawChannels = req.body && req.body.channels;
    if (Array.isArray(rawChannels) && rawChannels.length > 0) {
      const cleaned = rawChannels.map((c) => twitchManager.extractChannelName(c)).filter(Boolean);
      const dedupped = Array.from(new Set(cleaned));
      if (dedupped.length > 0) {
        const updated = settingsManager.save({ joinedChannels: dedupped });
        broadcast('settingsUpdated', updated);
        return res.json({ ok: true, channels: dedupped, joinedChannels: dedupped });
      }
    }
    res.status(400).json({ ok: false, error: 'Ungültige Kanalliste' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reorder Stream-Schnellzugriff Tabs (Twitch Live Tab & Oben)
app.post('/api/stream-quick-channels/reorder', (req, res) => {
  try {
    const rawChannels = req.body && req.body.channels;
    if (Array.isArray(rawChannels)) {
      const cleaned = rawChannels.map((c) => twitchManager.extractChannelName(c)).filter(Boolean);
      const dedupped = Array.from(new Set(cleaned));
      const updated = settingsManager.save({ streamQuickChannels: dedupped });
      broadcast('settingsUpdated', updated);
      return res.json({ ok: true, channels: dedupped, streamQuickChannels: dedupped });
    }
    res.status(400).json({ ok: false, error: 'Ungültige Kanalliste' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Emotes API (FrankerFaceZ, BetterTTV, 7TV)
app.get('/api/emotes', (req, res) => {
  const channel = req.query.channel || twitchManager.currentChannel || '';
  res.json({ ok: true, emotes: emotesManager.getAllEmotesForClient(channel) });
});

// Stream PiP Floating Window
app.get('/api/stream/pip-status', (req, res) => {
  const isOpen = windowControllers.isStreamPiPOpen ? windowControllers.isStreamPiPOpen() : false;
  res.json({ ok: true, open: isOpen });
});

app.post('/api/stream/toggle-pip', (req, res) => {
  const channel = (req.body && req.body.channel) || twitchManager.currentChannel || 'crew_sun79';
  if (windowControllers.toggleStreamPiP) {
    const isOpen = windowControllers.toggleStreamPiP(channel);
    broadcast('streamPipStatus', { isOpen, channel });
    return res.json({ ok: true, open: isOpen, channel });
  }
  res.json({ ok: false });
});

app.post('/api/stream/pip-control', (req, res) => {
  const patch = req.body || {};
  const current = settingsManager.get();
  const nextSettings = {};

  if (patch.alwaysOnTop !== undefined) nextSettings.streamPipAlwaysOnTop = Boolean(patch.alwaysOnTop);
  if (patch.opacity !== undefined) nextSettings.streamPipOpacity = Number(patch.opacity);
  if (patch.clickThrough !== undefined) nextSettings.streamPipClickThrough = Boolean(patch.clickThrough);
  if (patch.muted !== undefined) nextSettings.streamPipMuted = Boolean(patch.muted);
  if (patch.width !== undefined) nextSettings.streamPipWidth = Number(patch.width);
  if (patch.height !== undefined) nextSettings.streamPipHeight = Number(patch.height);

  const updated = settingsManager.save(nextSettings);
  if (windowControllers.updateStreamPiP) {
    windowControllers.updateStreamPiP(updated);
  }
  broadcast('settingsUpdated', updated);
  res.json({ ok: true, settings: updated });
});

app.post('/api/overlay/pin', (req, res) => {
  const current = settingsManager.get().overlayAlwaysOnTop !== false;
  const next = req.body && req.body.alwaysOnTop !== undefined ? Boolean(req.body.alwaysOnTop) : !current;
  const updated = settingsManager.save({ overlayAlwaysOnTop: next });
  if (windowControllers.updateOverlayWindow) {
    windowControllers.updateOverlayWindow(updated);
  }
  broadcast('settingsUpdated', updated);
  res.json({ ok: true, overlayAlwaysOnTop: next });
});

app.post('/api/auth/open-twitch-login', (req, res) => {
  if (windowControllers.openAuthWindow) {
    windowControllers.openAuthWindow('https://www.twitch.tv/login');
    return res.json({ ok: true });
  }
  res.json({ ok: false, error: 'AuthWindow controller nicht verfügbar' });
});

app.post('/api/open-external', (req, res) => {
  const targetUrl = req.body && req.body.url;
  if (!targetUrl) return res.status(400).json({ ok: false, error: 'URL missing' });
  if (windowControllers.openExternalUrl) {
    windowControllers.openExternalUrl(targetUrl);
    return res.json({ ok: true });
  }
  res.json({ ok: false, error: 'openExternal controller nicht verfügbar' });
});

// AUTO-UPDATE & VERSION API
app.get('/api/update/status', (req, res) => {
  res.json({ ok: true, ...updateManager.getStatus() });
});

app.get('/api/update/check', async (req, res) => {
  try {
    const result = await updateManager.checkForUpdates(true);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/update/download', async (req, res) => {
  try {
    const downloadUrl = req.body && req.body.downloadUrl;
    updateManager.downloadUpdate(downloadUrl).catch((err) => {
      console.error('Update download failed:', err.message);
    });
    res.json({ ok: true, started: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/update/install', (req, res) => {
  try {
    const filePath = req.body && req.body.filePath;
    const silent = Boolean(req.body && req.body.silent);
    updateManager.applyUpdate(filePath, silent);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// STREAMER DASHBOARD & CREATOR SUITE API
app.get('/api/streamer/channel-info', async (req, res) => {
  try {
    const info = await twitchManager.getChannelInformation();
    res.json({ ok: true, info, data: info });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.patch('/api/streamer/channel-info', async (req, res) => {
  try {
    await twitchManager.modifyChannelInformation(null, req.body || {});
    const updated = await twitchManager.getChannelInformation();
    res.json({ ok: true, success: true, info: updated, data: updated });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/streamer/live-info', async (req, res) => {
  try {
    const live = await twitchManager.getLiveStreamInfo();
    res.json({ ok: true, live, data: live, isLive: Boolean(live) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/twitch/channel-status/:channel', async (req, res) => {
  try {
    const ch = req.params.channel;
    const status = await twitchManager.getChannelStatus(ch);
    res.json({ ok: true, data: status });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/streamer/categories', async (req, res) => {
  try {
    const query = req.query.query || '';
    const categories = await twitchManager.searchCategories(query);
    res.json({ ok: true, categories });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/streamer/clip', async (req, res) => {
  try {
    const clip = await twitchManager.createClip();
    res.json({ ok: true, clip });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/streamer/marker', async (req, res) => {
  try {
    const marker = await twitchManager.createStreamMarker(null, req.body && req.body.description);
    res.json({ ok: true, marker });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/streamer/commercial', async (req, res) => {
  try {
    const length = (req.body && req.body.length) || 30;
    const commercial = await twitchManager.startCommercial(null, length);
    res.json({ ok: true, commercial });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/streamer/raid', async (req, res) => {
  try {
    const target = req.body && req.body.targetUsername;
    const raid = await twitchManager.startRaid(target);
    res.json({ ok: true, raid });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/streamer/cancel-raid', async (req, res) => {
  try {
    await twitchManager.cancelRaid();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Connect to a Twitch channel via REST API
app.post('/api/channel', async (req, res) => {
  try {
    const rawChannel = req.body && req.body.channel;
    const clean = twitchManager.extractChannelName(rawChannel);
    if (!clean) {
      return res.status(400).json({ ok: false, error: 'Bitte einen gültigen Kanalnamen eingeben.' });
    }

    const currentFavs = settingsManager.get().favoriteChannels || [];
    if (!currentFavs.includes(clean)) {
      currentFavs.unshift(clean);
      if (currentFavs.length > 12) currentFavs.pop();
    }

    const curJoined = settingsManager.get().joinedChannels || [];
    const joinedSet = new Set(curJoined.map((c) => c.toLowerCase()));
    joinedSet.add(clean.toLowerCase());
    const newJoined = Array.from(joinedSet);

    const updated = settingsManager.save({
      channel: clean,
      favoriteChannels: currentFavs,
      joinedChannels: newJoined,
      activeChatTab: clean
    });
    broadcast('settingsUpdated', updated);

    await twitchManager.connect(clean, true);
    broadcast('status', twitchManager.getStatus());
    res.json({ ok: true, success: true, channel: clean, status: twitchManager.getStatus() });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.get('/api/channels/followed', async (req, res) => {
  try {
    const list = await twitchManager.getFollowedChannels();
    res.json({
      ok: true,
      channels: list,
      hasFollowsScope: twitchManager.hasFollowsScope !== false,
      isAuthenticated: Boolean(twitchManager.isAuthenticated)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, channels: [] });
  }
});

app.post('/api/channels/followed/import', (req, res) => {
  try {
    const raw = req.body && req.body.channels;
    let list = [];
    if (Array.isArray(raw)) {
      list = raw;
    } else if (typeof raw === 'string') {
      list = raw.split(/[\n,;]+/);
    }
    const currentFavs = settingsManager.get().favoriteChannels || [];
    const added = [];
    list.forEach((item) => {
      const clean = twitchManager.extractChannelName(item);
      if (clean && !currentFavs.includes(clean)) {
        currentFavs.unshift(clean);
        added.push(clean);
      }
    });
    const updated = settingsManager.save({ favoriteChannels: currentFavs });
    broadcast('settingsUpdated', updated);
    res.json({ ok: true, count: added.length, added, favoriteChannels: currentFavs });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/hotkeys/trigger', (req, res) => {
  try {
    const { action, key } = req.body || {};
    if (!action) return res.status(400).json({ ok: false, error: 'Keine Aktion übergeben' });
    broadcastHotkeyAction(action, key || '');
    res.json({ ok: true, action, key });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/channels/followed/add', (req, res) => {
  try {
    const raw = req.body && req.body.channel;
    const clean = twitchManager.extractChannelName(raw);
    if (!clean) return res.status(400).json({ ok: false, error: 'Ungültiger Kanalname' });
    const currentFavs = settingsManager.get().favoriteChannels || [];
    if (!currentFavs.includes(clean)) {
      currentFavs.unshift(clean);
    }
    const updated = settingsManager.save({ favoriteChannels: currentFavs });
    broadcast('settingsUpdated', updated);
    res.json({ ok: true, favoriteChannels: currentFavs });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/channels/followed/remove', (req, res) => {
  try {
    const raw = req.body && req.body.channel;
    const clean = twitchManager.extractChannelName(raw);
    if (!clean) return res.status(400).json({ ok: false, error: 'Ungültiger Kanalname' });
    const currentFavs = (settingsManager.get().favoriteChannels || []).filter((c) => c !== clean);
    const updated = settingsManager.save({ favoriteChannels: currentFavs });
    broadcast('settingsUpdated', updated);
    res.json({ ok: true, favoriteChannels: currentFavs });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/voices', (req, res) => {
  const formatted = GERMAN_VOICES.map((v) => ({
    ...v,
    label: v.name || v.label || v.id
  }));
  res.json({ voices: formatted });
});

app.get('/api/displays', (req, res) => {
  const list = windowControllers.getDisplays
    ? windowControllers.getDisplays()
    : [{ index: 0, label: 'Hauptbildschirm (Monitor 1)', width: 1920, height: 1080 }];
  res.json({ displays: list });
});

app.post('/api/overlay/toggle', (req, res) => {
  if (windowControllers.toggleOverlay) {
    const isOpen = windowControllers.toggleOverlay();
    return res.json({ ok: true, success: true, open: Boolean(isOpen) });
  }
  if (windowControllers.openOverlay) {
    windowControllers.openOverlay();
    return res.json({ ok: true, success: true, open: true });
  }
  res.json({ ok: false });
});

app.post('/api/overlay/open', (req, res) => {
  if (windowControllers.openOverlay) {
    windowControllers.openOverlay();
    return res.json({ ok: true, success: true, open: true });
  }
  res.json({ ok: false });
});

app.post('/api/overlay/close', (req, res) => {
  if (windowControllers.closeOverlay) {
    windowControllers.closeOverlay();
  }
  res.json({ ok: true, success: true, open: false });
});

app.post('/api/popup/drag-mode', (req, res) => {
  const enabled = Boolean(req.body && req.body.enabled);
  if (windowControllers.setPopupDragMode) {
    windowControllers.setPopupDragMode(enabled);
  }
  broadcast('popupDragMode', { enabled });
  res.json({ ok: true, success: true, enabled });
});

app.post('/api/popup/test', (req, res) => {
  const settings = settingsManager.get();
  if (windowControllers.updatePopupWindow) {
    windowControllers.updatePopupWindow({ ...settings, popupEnabled: true });
  }
  const sample = {
    id: `test-${Date.now()}`,
    username: 'StreamFan99',
    color: '#00f5d4',
    badges: ['VIP', 'SUB'],
    originalText: 'Mega geiler Stream heute! Die On-Screen Popups funktionieren perfekt! 🔥',
    translatedText: 'Mega geiler Stream heute! Die On-Screen Popups funktionieren perfekt! 🔥',
    wasTranslated: false,
    detectedLang: 'de',
    timestamp: new Date().toISOString()
  };
  broadcast('popupTest', sample);
  res.json({ ok: true, success: true });
});

// Twitch Official Device Code Flow + 1-Click In-App Window Flow
const handleDeviceStartRequest = async (req, res) => {
  try {
    const useInAppWindow = Boolean(req.body && (req.body.useInAppWindow || req.body.directOAuth || req.body.mode === 'window'));

    const deviceInfo = await twitchManager.startDeviceAuth();
    if (useInAppWindow && windowControllers.openAuthWindow) {
      windowControllers.openAuthWindow(deviceInfo.activateUrl, async (capturedToken) => {
        const val = await twitchManager.validateToken(capturedToken);
        if (val.valid) {
          twitchManager.emit('authSuccess', val);
          if (twitchManager.currentChannel) {
            await twitchManager.connect(twitchManager.currentChannel, true).catch(() => {});
          }
        }
      });
    } else if (windowControllers.openExternalUrl) {
      windowControllers.openExternalUrl(deviceInfo.activateUrl);
    }
    res.json({
      ok: true,
      success: true,
      directOAuth: useInAppWindow,
      userCode: deviceInfo.userCode,
      verificationUri: deviceInfo.activateUrl,
      activateUrl: deviceInfo.activateUrl
    });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
};
app.post('/api/auth/device-start', handleDeviceStartRequest);
app.post('/api/auth/device/start', handleDeviceStartRequest);

app.post('/api/auth/validate', async (req, res) => {
  try {
    const rawToken = req.body && req.body.token;
    const rawUsername = req.body && req.body.username;

    if (rawToken && String(rawToken).trim() && String(rawToken).trim() !== 'manual_user') {
      const result = await twitchManager.validateToken(rawToken);
      if (result.valid) {
        twitchManager.emit('authSuccess', result);
        const targetCh = twitchManager.currentChannel || result.login;
        if (targetCh) {
          await twitchManager.connect(targetCh, true).catch(() => {});
        }
      }
      return res.json(result);
    }

    // Fallback: Wenn nur ein Twitch-Benutzername im manuellen Feld eingegeben wurde, Profil via Twitch GQL laden
    const cleanUser = twitchManager.extractChannelName(rawUsername);
    if (cleanUser) {
      const gqlMap = await twitchManager.fetchGqlUsers([cleanUser]);
      const gUser = gqlMap.get(cleanUser.toLowerCase()) || {};
      const displayName = gUser.displayName || cleanUser;
      const avatarUrl = gUser.avatarUrl || '';
      const followerCount = gUser.followerCount || 0;
      const broadcasterType = gUser.isPartner ? 'partner' : (gUser.isAffiliate ? 'affiliate' : 'Streamer');

      twitchManager.isAuthenticated = true;
      twitchManager.authInfo = {
        login: cleanUser,
        displayName,
        avatarUrl,
        userId: gUser.id || '',
        clientId: '',
        broadcasterType,
        description: gUser.description || '',
        viewCount: 0,
        followerCount,
        scopes: [],
        hasFollowsScope: false
      };

      settingsManager.save({
        authUsername: cleanUser,
        authDisplayName: displayName,
        authAvatarUrl: avatarUrl,
        authOAuthToken: 'manual_user',
        authBroadcasterType: broadcasterType,
        authFollowerCount: followerCount
      });

      const authData = {
        valid: true,
        login: cleanUser,
        displayName,
        avatarUrl,
        followerCount,
        broadcasterType
      };
      twitchManager.emit('authSuccess', authData);
      await twitchManager.connect(twitchManager.currentChannel || cleanUser, true).catch(() => {});
      return res.json(authData);
    }

    res.json({ valid: false, error: 'Bitte OAuth-Token oder Twitch-Benutzernamen eingeben' });
  } catch (err) {
    res.status(400).json({ valid: false, error: err.message });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  await twitchManager.logout();
  broadcast('settingsUpdated', settingsManager.get());
  res.json({ ok: true, success: true });
});

// Twitch Chat & Moderation Endpoints
app.post('/api/chat/send', async (req, res) => {
  try {
    const text = (req.body && (req.body.message || req.body.text)) || '';
    await twitchManager.sendChatMessage(text);
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.post('/api/mod/delete', async (req, res) => {
  try {
    await twitchManager.deleteChatMessage(req.body && req.body.messageId);
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.post('/api/mod/timeout', async (req, res) => {
  try {
    await twitchManager.timeoutUser(req.body.username, req.body.duration || 600, req.body.reason);
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.post('/api/mod/ban', async (req, res) => {
  try {
    await twitchManager.banUser(req.body.username, req.body.reason);
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.post('/api/mod/unban', async (req, res) => {
  try {
    await twitchManager.unbanUser(req.body.username);
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.post('/api/mod/clear', async (req, res) => {
  try {
    await twitchManager.clearChat();
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

app.post('/api/mod/action', async (req, res) => {
  try {
    const action = req.body && req.body.action;
    const payload = (req.body && req.body.payload) || {};

    switch (action) {
      case 'slow':
        await twitchManager.updateChatSettings({ slow_mode: true, slow_mode_wait_time: Number(payload.seconds) || 10 });
        break;
      case 'slowoff':
        await twitchManager.updateChatSettings({ slow_mode: false });
        break;
      case 'followers':
        await twitchManager.updateChatSettings({ follower_mode: true, follower_mode_duration: 10 });
        break;
      case 'followersoff':
        await twitchManager.updateChatSettings({ follower_mode: false });
        break;
      case 'subscribers':
        await twitchManager.updateChatSettings({ subscriber_mode: true });
        break;
      case 'subscribersoff':
        await twitchManager.updateChatSettings({ subscriber_mode: false });
        break;
      case 'emoteonly':
        await twitchManager.updateChatSettings({ emote_mode: true });
        break;
      case 'emoteonlyoff':
        await twitchManager.updateChatSettings({ emote_mode: false });
        break;
      case 'announce':
        await twitchManager.sendAnnouncement(payload.message, payload.color || 'purple');
        break;
      case 'shoutout':
        await twitchManager.shoutoutUser(payload.username);
        break;
      default:
        throw new Error(`Unbekannte Mod-Aktion: ${action}`);
    }
    res.json({ ok: true, success: true });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

// TTS Synthesis Handler (supports both GET and POST!)
async function handleTtsRequest(req, res) {
  const source = req.method === 'POST' ? (req.body || {}) : (req.query || {});
  const text = source.text;
  if (!text) {
    return res.status(400).send('Missing text parameter');
  }

  const settings = settingsManager.get();
  const voice = source.voice || settings.voice || 'de-DE-KatjaNeural';
  const rate = source.rate !== undefined ? parseInt(source.rate, 10) : settings.rate;
  const pitch = source.pitch !== undefined ? parseInt(source.pitch, 10) : settings.pitch;

  try {
    const audioBuffer = await ttsEngine.synthesizeToBuffer(text, {
      voice,
      rate,
      pitch
    });

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', audioBuffer.length);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(audioBuffer);
  } catch (err) {
    console.error('[TTS Endpoint Error]:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'TTS Synthesis failed', details: err.message });
    }
  }
}

app.get('/api/tts', handleTtsRequest);
app.post('/api/tts', handleTtsRequest);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({
    type: 'init',
    data: {
      version: pkg.version || '3.2.0',
      productName: pkg.productName || 'StreamPulse Studio',
      settings: settingsManager.get(),
      status: twitchManager.getStatus(),
      overlayOpen: windowControllers.isOverlayOpen ? windowControllers.isOverlayOpen() : false,
      updateStatus: updateManager.getStatus(),
      soundboardSounds: soundboardManager.getAllSounds(),
      botCommands: botManager.getCommands(),
      botTimers: botManager.getTimers(),
      stats: statsManager.getStats(),
      obsStatus: obsManager.getStatus(),
      activityFeed: activityFeed,
      history: recentMessages,
      voices: GERMAN_VOICES
    }
  }));

  ws.on('message', async (message) => {
    try {
      const parsed = JSON.parse(message);
      if (parsed.action === 'connect' && parsed.channel) {
        const clean = twitchManager.extractChannelName(parsed.channel);
        settingsManager.save({ channel: clean });
        broadcast('settingsUpdated', settingsManager.get());
        await twitchManager.connect(clean, true);
      } else if (parsed.action === 'disconnect') {
        await twitchManager.disconnect();
      }
    } catch (err) {
      console.error('WS Error:', err);
    }
  });
});

// Automatically connect to saved channel on startup
const initialSettings = settingsManager.get();
const startChannel = twitchManager.extractChannelName(initialSettings.channel || 'crew_sun79') || 'crew_sun79';
settingsManager.save({ channel: startChannel });
twitchManager.connect(startChannel).catch((err) => {
  console.log('[Twitch] Automatische Verbindung beim Start verzögert:', err.message);
});

if (initialSettings.autoCheckUpdates !== false) {
  setTimeout(() => {
    updateManager.checkForUpdates().catch((err) => {
      console.log('[Updater] Hintergrund-Check:', err.message);
    });
  }, 3500);
}

function findFreePort(startPort) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.warn(`[Twitch TTS] Port ${startPort} ist belegt. Prüfe Port ${startPort + 1}...`);
        resolve(findFreePort(startPort + 1));
      } else {
        resolve(startPort);
      }
    });
    tester.once('listening', () => {
      tester.close(() => {
        resolve(startPort);
      });
    });
    tester.listen(startPort, '127.0.0.1');
  });
}

async function startServer(preferredPort = DEFAULT_PORT) {
  const freePort = await findFreePort(preferredPort);
  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      console.error('[Twitch TTS] Server Listen Fehler:', err);
      reject(err);
    });
    server.listen(freePort, '127.0.0.1', () => {
      const actualPort = server.address().port;
      console.log(`[Twitch TTS] Server läuft erfolgreich auf http://127.0.0.1:${actualPort}`);
      resolve(actualPort);
    });
  });
}

function notifyStreamPipStatus(isOpen, channel = '') {
  broadcast('streamPipStatus', { isOpen, channel });
}

function broadcastHotkeyAction(action, key = '') {
  broadcast('hotkeyAction', { action, key, timestamp: Date.now() });
}

module.exports = {
  app,
  server,
  startServer,
  registerWindowControllers,
  triggerEmergencyStop,
  notifyOverlayStatus,
  notifyStreamPipStatus,
  broadcastHotkeyAction
};

if (require.main === module) {
  startServer();
}
