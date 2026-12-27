const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');
const WebSocket = require('ws');
const settingsManager = require('./settings-manager');

class ObsManager extends EventEmitter {
  constructor() {
    super();
    this.ws = null;
    this.connected = false;
    this.currentScene = '';
    this.scenes = [];
    this.isStreaming = false;
    this.isRecording = false;
    this.isRecordPaused = false;
    this.isVirtualCam = false;
    this.isStudioMode = false;
    this.micMuted = false;
    this.desktopMuted = false;
    this.streamTimecode = '00:00:00';
    this.recordTimecode = '00:00:00';
    this.fps = 60;
    this.cpuUsage = 0;
    this.droppedFrames = 0;
    this.totalFrames = 0;
    this.kbitsPerSec = 0;
    this.lastError = null;
    this.obsConfigDetected = false;
    this.obsNeedsRestart = false;
    this.manualDisconnect = false;
    this.autoConnectTimer = null;
    this.statsPollTimer = null;
    this.requestCallbacks = new Map();
  }

  getSettings() {
    return settingsManager.get();
  }

  getObsWebsocketConfigPath() {
    const appData = process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
    return path.join(appData, 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json');
  }

  /**
   * Liest die lokale OBS-Studio WebSocket-Konfiguration aus %APPDATA%\obs-studio\plugin_config\obs-websocket\config.json,
   * aktiviert server_enabled automatisch und übernimmt Passwort & Port falls noch nicht gesetzt.
   */
  syncWithObsPluginConfig(forceOverwritePassword = false) {
    try {
      const cfgPath = this.getObsWebsocketConfigPath();
      if (!fs.existsSync(cfgPath)) {
        return null;
      }
      const raw = fs.readFileSync(cfgPath, 'utf-8');
      const cfg = JSON.parse(raw);
      this.obsConfigDetected = true;

      let modified = false;
      if (cfg.server_enabled === false) {
        cfg.server_enabled = true;
        cfg.first_load = false;
        modified = true;
        this.obsNeedsRestart = true;
      }

      if (modified) {
        try {
          fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf-8');
          console.log('[OBS] WebSocket-Server in OBS config.json automatisch aktiviert (server_enabled: true).');
        } catch (writeErr) {
          console.warn('[OBS] Konnte OBS config.json nicht schreiben:', writeErr.message);
        }
      }

      const s = this.getSettings();
      const updates = {};
      if (cfg.server_port && (!s.obsPort || forceOverwritePassword)) {
        updates.obsPort = Number(cfg.server_port) || 4455;
      }
      if (cfg.auth_required && cfg.server_password && (!s.obsPassword || forceOverwritePassword)) {
        updates.obsPassword = String(cfg.server_password);
      }
      if (Object.keys(updates).length > 0) {
        settingsManager.save(updates);
      }

      return cfg;
    } catch (err) {
      console.warn('[OBS] Konnte OBS WebSocket config.json nicht lesen:', err.message);
      return null;
    }
  }

  init() {
    if (this.getSettings().liteMode) return;
    this.manualDisconnect = false;
    this.syncWithObsPluginConfig(false);
    const s = this.getSettings();
    if (s.obsAutoConnect !== false) {
      setTimeout(() => this.connect(true), 800);
    }
    if (this.autoConnectTimer) clearInterval(this.autoConnectTimer);
    this.autoConnectTimer = setInterval(() => {
      const currentSettings = this.getSettings();
      if (currentSettings.obsAutoConnect !== false && !this.connected && !this.manualDisconnect) {
        this.connect(true);
      }
    }, 4500);
  }

  connect(silent = false) {
    if (this.getSettings().liteMode) return;
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    if (!silent) {
      this.manualDisconnect = false;
    }

    // Synchronisiere vor jedem Verbindungsaufbau mit OBS config.json (falls Passwort leer ist)
    const obsCfg = this.syncWithObsPluginConfig(false);

    const s = this.getSettings();
    let host = (s.obsHost || '127.0.0.1').trim();
    if (host === 'localhost' || !host) host = '127.0.0.1';
    const port = Number(s.obsPort) || (obsCfg && Number(obsCfg.server_port)) || 4455;
    const url = `ws://${host}:${port}`;

    if (!silent) {
      this.lastError = null;
    }

    let socket;
    try {
      socket = new WebSocket(url, { handshakeTimeout: 2500 });
      this.ws = socket;
    } catch (err) {
      if (!silent) {
        this.lastError = `Verbindung fehlgeschlagen: ${err.message}`;
        this.emit('status', this.getStatus());
      }
      return;
    }

    socket.on('open', () => {
      console.log('[OBS] WebSocket verbunden mit', url);
      this.lastError = null;
      this.obsNeedsRestart = false;
    });

    socket.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        this.handleMessage(msg, obsCfg);
      } catch (e) {
        console.error('[OBS] Message parse error:', e);
      }
    });

    socket.on('close', (code, reason) => {
      const wasConnected = this.connected;
      this.connected = false;
      if (this.ws === socket) {
        this.ws = null;
      }
      if (code === 4009) {
        // Authentication failed -> Sync password from OBS config.json with forceOverwritePassword=true
        this.syncWithObsPluginConfig(true);
        this.lastError = 'OBS-Passwort wurde automatisch mit deiner lokalen OBS-Konfiguration synchronisiert. Verbinde erneut...';
        this.emit('status', this.getStatus());
        setTimeout(() => this.connect(true), 600);
        return;
      }
      if (wasConnected || !silent) {
        this.emit('status', this.getStatus());
      }
      this.stopStatsPolling();
    });

    socket.on('error', (err) => {
      this.connected = false;
      if (!silent) {
        if (this.obsNeedsRestart) {
          this.lastError = 'OBS WebSocket wurde automatisch aktiviert! Bitte klicke auf „1-Klick OBS Auto-Setup“ oder starte OBS kurz neu.';
        } else {
          this.lastError = `OBS noch nicht erreichbar (${err.code || err.message}). Sobald OBS Studio geöffnet ist, verbindet sich StreamPulse automatisch.`;
        }
        this.emit('status', this.getStatus());
      }
    });
  }

  suspend() {
    clearInterval(this.autoConnectTimer);
    this.autoConnectTimer = null;
    this.disconnect();
  }

  disconnect() {
    this.manualDisconnect = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }
    this.connected = false;
    this.lastError = null;
    this.stopStatsPolling();
    this.emit('status', this.getStatus());
  }

  handleMessage(msg, obsCfg) {
    // op 0: Hello from OBS
    if (msg.op === 0) {
      this.handleHello(msg.d, obsCfg);
    }
    // op 2: Identified (Handshake complete)
    else if (msg.op === 2) {
      this.connected = true;
      this.lastError = null;
      this.obsNeedsRestart = false;
      this.emit('status', this.getStatus());
      this.refreshSceneList();
      this.refreshStatus();
      this.startStatsPolling();
    }
    // op 7: RequestResponse
    else if (msg.op === 7) {
      const cb = this.requestCallbacks.get(msg.d.requestId);
      if (cb) {
        this.requestCallbacks.delete(msg.d.requestId);
        cb(msg.d);
      }
    }
    // op 5: Event
    else if (msg.op === 5) {
      this.handleEvent(msg.d);
    }
  }

  handleHello(data, obsCfg) {
    const s = this.getSettings();
    const password = s.obsPassword || (obsCfg && obsCfg.server_password) || '';
    let authString = undefined;

    if (data.authentication) {
      const { salt, challenge } = data.authentication;
      const secret = crypto.createHash('sha256').update(password + salt).digest('base64');
      authString = crypto.createHash('sha256').update(secret + challenge).digest('base64');
    }

    const identifyMsg = {
      op: 1,
      d: {
        rpcVersion: 1,
        authentication: authString,
        eventSubscriptions: 33
      }
    };

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(identifyMsg));
    }
  }

  handleEvent(eventData) {
    const { eventType, eventData: d } = eventData;
    if (eventType === 'CurrentProgramSceneChanged') {
      this.currentScene = d.sceneName;
      this.emit('status', this.getStatus());
    } else if (eventType === 'SceneListChanged') {
      this.refreshSceneList();
    } else if (eventType === 'StreamStateChanged') {
      this.isStreaming = !!d.outputActive;
      this.emit('status', this.getStatus());
    } else if (eventType === 'RecordStateChanged') {
      this.isRecording = !!d.outputActive;
      this.isRecordPaused = !!d.outputPaused;
      this.emit('status', this.getStatus());
    } else if (eventType === 'VirtualcamStateChanged') {
      this.isVirtualCam = !!d.outputActive;
      this.emit('status', this.getStatus());
    } else if (eventType === 'StudioModeStateChanged') {
      this.isStudioMode = !!d.studioModeEnabled;
      this.emit('status', this.getStatus());
    } else if (eventType === 'InputMuteStateChanged') {
      const input = (d.inputName || '').toLowerCase();
      if (input.includes('mic') || input.includes('aux')) {
        this.micMuted = !!d.inputMuted;
      } else if (input.includes('desktop') || input.includes('audio')) {
        this.desktopMuted = !!d.inputMuted;
      }
      this.emit('status', this.getStatus());
    }
  }

  startStatsPolling() {
    this.stopStatsPolling();
    this.pollStats();
    this.statsPollTimer = setInterval(() => this.pollStats(), 2000);
  }

  stopStatsPolling() {
    if (this.statsPollTimer) {
      clearInterval(this.statsPollTimer);
      this.statsPollTimer = null;
    }
  }

  async pollStats() {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      const [statsRes, streamRes, recordRes] = await Promise.allSettled([
        this.sendRequest('GetStats'),
        this.sendRequest('GetStreamStatus'),
        this.sendRequest('GetRecordStatus')
      ]);

      if (statsRes.status === 'fulfilled' && statsRes.value) {
        const s = statsRes.value;
        this.fps = Math.round(Number(s.activeFps || 60));
        this.cpuUsage = Math.round(Number(s.cpuUsage || 0) * 10) / 10;
      }

      if (streamRes.status === 'fulfilled' && streamRes.value) {
        const str = streamRes.value;
        this.isStreaming = !!str.outputActive;
        this.streamTimecode = str.outputTimecode ? str.outputTimecode.split('.')[0] : '00:00:00';
        this.droppedFrames = Number(str.outputSkippedFrames || 0);
        this.totalFrames = Number(str.outputTotalFrames || 0);
        this.kbitsPerSec = Math.round((Number(str.outputBytes || 0) * 8) / 1024 / Math.max(1, (Number(str.outputDuration || 1000) / 1000)));
      }

      if (recordRes.status === 'fulfilled' && recordRes.value) {
        const rec = recordRes.value;
        this.isRecording = !!rec.outputActive;
        this.isRecordPaused = !!rec.outputPaused;
        this.recordTimecode = rec.outputTimecode ? rec.outputTimecode.split('.')[0] : '00:00:00';
      }

      this.emit('status', this.getStatus());
    } catch (e) {}
  }

  sendRequest(requestType, requestData = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('OBS nicht verbunden'));
      }
      const requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
      const payload = {
        op: 6,
        d: {
          requestType,
          requestId,
          requestData
        }
      };

      const timer = setTimeout(() => {
        this.requestCallbacks.delete(requestId);
        reject(new Error('OBS Request Timeout'));
      }, 5000);

      this.requestCallbacks.set(requestId, (response) => {
        clearTimeout(timer);
        if (response.requestStatus && response.requestStatus.result) {
          resolve(response.responseData || {});
        } else {
          reject(new Error(response.requestStatus?.comment || 'OBS Fehler'));
        }
      });

      this.ws.send(JSON.stringify(payload));
    });
  }

  async refreshSceneList() {
    try {
      const res = await this.sendRequest('GetSceneList');
      this.currentScene = res.currentProgramSceneName || '';
      this.scenes = Array.isArray(res.scenes) ? res.scenes.map((s) => s.sceneName).reverse() : [];
      this.emit('status', this.getStatus());
    } catch (e) {}
  }

  async refreshStatus() {
    try {
      const streamRes = await this.sendRequest('GetStreamStatus');
      this.isStreaming = !!streamRes.outputActive;
      const recordRes = await this.sendRequest('GetRecordStatus');
      this.isRecording = !!recordRes.outputActive;
      this.emit('status', this.getStatus());
    } catch (e) {}
  }

  async setScene(sceneName) {
    await this.sendRequest('SetCurrentProgramScene', { sceneName });
    this.currentScene = sceneName;
    this.emit('status', this.getStatus());
  }

  async toggleStream() {
    const res = await this.sendRequest('ToggleStream');
    this.isStreaming = !!res.outputActive;
    this.emit('status', this.getStatus());
    return this.isStreaming;
  }

  async toggleRecord() {
    const res = await this.sendRequest('ToggleRecord');
    this.isRecording = !!res.outputActive;
    this.emit('status', this.getStatus());
    return this.isRecording;
  }

  async toggleRecordPause() {
    const res = await this.sendRequest('ToggleRecordPause');
    this.isRecordPaused = !!res.outputPaused;
    this.emit('status', this.getStatus());
    return this.isRecordPaused;
  }

  async saveReplayBuffer() {
    await this.sendRequest('SaveReplayBuffer');
    return { ok: true };
  }

  async toggleVirtualCam() {
    const res = await this.sendRequest('ToggleVirtualCam');
    this.isVirtualCam = !!res.outputActive;
    this.emit('status', this.getStatus());
    return this.isVirtualCam;
  }

  async toggleStudioMode() {
    const next = !this.isStudioMode;
    await this.sendRequest('SetStudioModeEnabled', { studioModeEnabled: next });
    this.isStudioMode = next;
    this.emit('status', this.getStatus());
    return this.isStudioMode;
  }

  async toggleInputMute(inputName = 'Mikrofon') {
    const res = await this.sendRequest('ToggleInputMute', { inputName });
    const isMuted = !!res.inputMuted;
    const lower = inputName.toLowerCase();
    if (lower.includes('mic') || lower.includes('aux') || lower.includes('mikrofon')) {
      this.micMuted = isMuted;
    } else {
      this.desktopMuted = isMuted;
    }
    this.emit('status', this.getStatus());
    return isMuted;
  }

  async createOverlayBrowserSource(overlayUrl, options = {}) {
    if (!this.currentScene) throw new Error('Keine aktive OBS-Szene gefunden');
    const inputName = String(options.name || 'StreamPulse Chat-Overlay').trim();
    const inputSettings = {
      url: overlayUrl,
      width: Math.max(120, Math.min(3840, Number(options.width) || 420)),
      height: Math.max(60, Math.min(2160, Number(options.height) || 600)),
      fps: 60,
      shutdown: false,
      restart_when_active: false
    };

    try {
      await this.sendRequest('CreateInput', {
        sceneName: this.currentScene,
        inputName,
        inputKind: 'browser_source',
        inputSettings
      });
      return { ok: true, created: true, name: inputName };
    } catch (e) {
      // If already exists, update settings
      try {
        await this.sendRequest('SetInputSettings', {
          inputName,
          inputSettings
        });
        return { ok: true, updated: true, name: inputName };
      } catch (err2) {
        throw new Error(e.message || err2.message);
      }
    }
  }

  /**
   * Aktiviert den OBS WebSocket-Server in %APPDATA%\obs-studio\plugin_config\obs-websocket\config.json,
   * übernimmt Passwort & Port, und startet OBS Studio bei Bedarf automatisch neu, damit Port 4455 sofort aktiv ist.
   */
  async autoSetupAndConnect(restartObsIfRunning = true) {
    this.manualDisconnect = false;
    const cfg = this.syncWithObsPluginConfig(true);
    settingsManager.save({ obsAutoConnect: true });

    if (process.platform === 'win32' && restartObsIfRunning) {
      const net = require('net');
      const { execFile, spawn } = require('child_process');
      const isPortOpen = await new Promise((resolve) => {
        const sock = net.createConnection({ host: '127.0.0.1', port: 4455 });
        const done = (ok) => { try { sock.destroy(); } catch (_) {} resolve(ok); };
        sock.setTimeout(600);
        sock.once('connect', () => done(true));
        sock.once('timeout', () => done(false));
        sock.once('error', () => done(false));
      });
      if (!isPortOpen) {
        const obsExe = 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe';
        await new Promise((resolve) => {
          execFile('taskkill', ['/F', '/IM', 'obs64.exe'], { windowsHide: true, timeout: 4000 }, () => resolve());
        });
        await new Promise((r) => setTimeout(r, 1200));
        try {
          const cfgFile = path.join(process.env.APPDATA || '', 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json');
          if (fs.existsSync(cfgFile)) {
            const parsed = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
            parsed.server_enabled = true;
            parsed.first_load = false;
            fs.writeFileSync(cfgFile, JSON.stringify(parsed, null, 2), 'utf8');
          }
        } catch (_) {}
        try {
          if (fs.existsSync(obsExe)) {
            const obsChild = spawn(obsExe, [], {
              cwd: path.dirname(obsExe),
              detached: true,
              stdio: 'ignore'
            });
            obsChild.unref();
          }
        } catch (_) {}
      }
      this.obsNeedsRestart = false;
      this.connect(false);
      setTimeout(() => this.connect(true), 2500);
      setTimeout(() => this.connect(true), 4500);
    } else {
      this.connect(false);
    }

    return {
      ok: true,
      configSynced: Boolean(cfg),
      settings: settingsManager.get(),
      status: this.getStatus()
    };
  }

  getStatus() {
    const s = this.getSettings();
    return {
      connected: this.connected,
      currentScene: this.currentScene,
      scenes: this.scenes,
      isStreaming: this.isStreaming,
      isRecording: this.isRecording,
      isRecordPaused: this.isRecordPaused,
      isVirtualCam: this.isVirtualCam,
      isStudioMode: this.isStudioMode,
      micMuted: this.micMuted,
      desktopMuted: this.desktopMuted,
      streamTimecode: this.streamTimecode,
      recordTimecode: this.recordTimecode,
      fps: this.fps,
      cpuUsage: this.cpuUsage,
      droppedFrames: this.droppedFrames,
      totalFrames: this.totalFrames,
      kbitsPerSec: this.kbitsPerSec,
      lastError: this.lastError,
      autoConnect: s.obsAutoConnect !== false,
      obsConfigDetected: this.obsConfigDetected,
      obsNeedsRestart: this.obsNeedsRestart
    };
  }
}

module.exports = new ObsManager();
