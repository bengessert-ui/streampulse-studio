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
    this.micMuted = false;
    this.lastError = null;
    this.obsConfigDetected = false;
    this.obsNeedsRestart = false;
    this.manualDisconnect = false;
    this.autoConnectTimer = null;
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
      this.emit('status', this.getStatus());
    }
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

  /**
   * Aktiviert den OBS WebSocket-Server in %APPDATA%\obs-studio\plugin_config\obs-websocket\config.json,
   * übernimmt Passwort & Port, und startet OBS Studio bei Bedarf automatisch neu, damit Port 4455 sofort aktiv ist.
   */
  async autoSetupAndConnect(restartObsIfRunning = true) {
    this.manualDisconnect = false;
    const cfg = this.syncWithObsPluginConfig(true);
    settingsManager.save({ obsAutoConnect: true });

    if (process.platform === 'win32' && restartObsIfRunning) {
      await new Promise((resolve) => {
        const psCmd = `
          $portOpen = Get-NetTCPConnection -LocalPort 4455 -State Listen -ErrorAction SilentlyContinue;
          if (-not $portOpen) {
            $proc = Get-Process obs64 -ErrorAction SilentlyContinue | Select-Object -First 1;
            $exePath = 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe';
            if ($proc) {
              if ($proc.Path) { $exePath = $proc.Path; }
              Stop-Process -Name obs64 -Force -ErrorAction SilentlyContinue;
              Start-Sleep -Milliseconds 1200;
            }
            $cfgFile = Join-Path $env:APPDATA 'obs-studio\\plugin_config\\obs-websocket\\config.json';
            if (Test-Path $cfgFile) {
              $json = Get-Content $cfgFile -Raw | ConvertFrom-Json;
              $json.server_enabled = $true;
              $json.first_load = $false;
              $json | ConvertTo-Json -Depth 5 | Set-Content $cfgFile -Encoding UTF8;
            }
            if ($exePath -and (Test-Path $exePath)) {
              $workDir = Split-Path -Parent $exePath;
              try { Start-Process -FilePath $exePath -WorkingDirectory $workDir -ErrorAction Stop; } catch {}
            }
          }
        `.replace(/\r?\n/g, ' ');
        exec(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${psCmd.replace(/"/g, '\\"')}"`, () => {
          resolve();
        });
      });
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
      micMuted: this.micMuted,
      lastError: this.lastError,
      autoConnect: s.obsAutoConnect !== false,
      obsConfigDetected: this.obsConfigDetected,
      obsNeedsRestart: this.obsNeedsRestart
    };
  }
}

module.exports = new ObsManager();
