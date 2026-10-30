const EventEmitter = require('events');
const crypto = require('crypto');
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
    this.requestCallbacks = new Map();
  }

  getSettings() {
    return settingsManager.get();
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    const s = this.getSettings();
    let host = s.obsHost || '127.0.0.1';
    if (host === 'localhost') host = '127.0.0.1';
    const port = Number(s.obsPort) || 4455;
    const url = `ws://${host}:${port}`;

    this.lastError = null;

    try {
      this.ws = new WebSocket(url);
    } catch (err) {
      console.warn('[OBS] Connection init error:', err.message);
      this.lastError = `Verbindung fehlgeschlagen: ${err.message}`;
      this.emit('status', this.getStatus());
      return;
    }

    this.ws.on('open', () => {
      console.log('[OBS] WebSocket connection opened to', url);
      this.lastError = null;
    });

    this.ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        this.handleMessage(msg);
      } catch (e) {
        console.error('[OBS] Message parse error:', e);
      }
    });

    this.ws.on('close', () => {
      this.connected = false;
      this.emit('status', this.getStatus());
    });

    this.ws.on('error', (err) => {
      console.warn('[OBS] Socket error:', err.message);
      this.lastError = `OBS nicht erreichbar (${err.message}). Bitte prüfe in OBS unter 'Werkzeuge' > 'WebSocket-Servereinstellungen', ob der Server aktiviert ist (Port 4455).`;
      this.connected = false;
      this.emit('status', this.getStatus());
    });
  }

  disconnect() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }
    this.connected = false;
    this.emit('status', this.getStatus());
  }

  handleMessage(msg) {
    // op 0: Hello from OBS
    if (msg.op === 0) {
      this.handleHello(msg.d);
    }
    // op 2: Identified (Handshake complete)
    else if (msg.op === 2) {
      this.connected = true;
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

  handleHello(data) {
    const s = this.getSettings();
    const password = s.obsPassword || '';
    let authString = undefined;

    if (data.authentication) {
      const { salt, challenge } = data.authentication;
      // Step 1: sha256(password + salt) -> base64
      const secret = crypto.createHash('sha256').update(password + salt).digest('base64');
      // Step 2: sha256(secret + challenge) -> base64
      authString = crypto.createHash('sha256').update(secret + challenge).digest('base64');
    }

    const identifyMsg = {
      op: 1,
      d: {
        rpcVersion: 1,
        authentication: authString,
        eventSubscriptions: 33 // General + Scenes + Inputs + Stream/Record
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

  getStatus() {
    return {
      connected: this.connected,
      currentScene: this.currentScene,
      scenes: this.scenes,
      isStreaming: this.isStreaming,
      isRecording: this.isRecording,
      micMuted: this.micMuted,
      lastError: this.lastError
    };
  }
}

module.exports = new ObsManager();
