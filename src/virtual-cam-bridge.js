// ==========================================================================
// STREAMPULSE STUDIO - 1-CLICK VIRTUAL-CAM BRIDGE (ZERO OBS NEEDED + OBS MODE!)
// Mode A (Default when OBS is closed or WS disabled): Direct Native Shared-Memory
//   Writer (streampulse-vcam-helper.exe) writes 1280x720 30 FPS NV12 directly into
//   Windows "OBSVirtualCamVideo" in <50ms — Discord & Ome.tv receive crystal-clear
//   filtered video WITHOUT OBS Studio even running!
// Mode B (When OBS Studio is already running & WebSocket connected): Automatically
//   yields conflicting OBS dshow webcam sources (restored cleanly on stop!), sets
//   up "StreamPulse Face-Cam", and runs OBS Virtual Camera seamlessly!
// ==========================================================================
const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VIRTUAL_SCENE_NAME = 'StreamPulse Face-Cam';
const VIRTUAL_INPUT_NAME = 'StreamPulse Face-Cam Source';
const DEFAULT_OBS_EXE = 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe';

function resolveWindowsCscPath() {
  if (process.platform !== 'win32') return '';
  const winDir = process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function resolveNativeHelperSourcePath() {
  const candidates = [
    path.join(__dirname, 'native', 'streampulse-vcam-helper.cs').replace('app.asar', 'app.asar.unpacked'),
    path.join(__dirname, 'native', 'streampulse-vcam-helper.cs'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'src', 'native', 'streampulse-vcam-helper.cs')
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

function getCachedHelperExePath(srcPath) {
  const baseDir = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'StreamPulse Studio', 'vcam-cache')
    : path.join(os.tmpdir(), 'streampulse-vcam-cache');
  let hash = 'v1';
  try {
    hash = crypto.createHash('sha256').update(fs.readFileSync(srcPath)).digest('hex').slice(0, 12);
  } catch (_) {}
  return path.join(baseDir, `streampulse-vcam-helper-${hash}.exe`);
}

function resolveNativeHelperPath() {
  const srcPath = resolveNativeHelperSourcePath();
  if (srcPath) {
    const cached = getCachedHelperExePath(srcPath);
    if (fs.existsSync(cached)) return cached;
  }
  const candidates = [
    path.join(__dirname, 'native', 'streampulse-vcam-helper.exe').replace('app.asar', 'app.asar.unpacked'),
    path.join(__dirname, 'native', 'streampulse-vcam-helper.exe'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'src', 'native', 'streampulse-vcam-helper.exe')
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

function isDirectHelperAvailable() {
  if (resolveNativeHelperPath()) return true;
  return Boolean(resolveNativeHelperSourcePath() && resolveWindowsCscPath());
}

// Compile the C# Virtual-Cam writer on demand in LOCALAPPDATA so NO unsigned extra .exe or unpacked .cs sits in the installer!
function ensureNativeHelperCompiled() {
  const existing = resolveNativeHelperPath();
  if (existing) return Promise.resolve(existing);
  const srcPath = resolveNativeHelperSourcePath();
  const cscPath = resolveWindowsCscPath();
  if (!srcPath || !cscPath) {
    return Promise.resolve('');
  }
  const outExe = getCachedHelperExePath(srcPath);
  const cacheDir = path.dirname(outExe);
  const stageCs = outExe.replace(/\.exe$/i, '.cs');
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    // Copy out of app.asar (Electron virtual fs) to a real path so csc.exe can read it cleanly
    fs.writeFileSync(stageCs, fs.readFileSync(srcPath, 'utf8'), 'utf8');
  } catch (_) {
    return Promise.resolve('');
  }
  return new Promise((resolve) => {
    const args = [
      '/nologo',
      '/optimize+',
      '/unsafe+',
      '/target:exe',
      '/platform:x64',
      '/r:System.Drawing.dll',
      `/out:${outExe}`,
      stageCs
    ];
    execFile(cscPath, args, { windowsHide: true, timeout: 15000 }, (err) => {
      try { fs.unlinkSync(stageCs); } catch (_) {}
      if (!err && fs.existsSync(outExe)) {
        resolve(outExe);
      } else {
        resolve('');
      }
    });
  });
}

function checkObsProcessRunning() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    execFile('tasklist', ['/FI', 'IMAGENAME eq obs64.exe', '/NH'], { windowsHide: true, timeout: 3000 }, (err, stdout) => {
      if (err) return resolve(false);
      resolve(/obs64\.exe/i.test(String(stdout || '')));
    });
  });
}

class VirtualCamBridge {
  constructor() {
    this.active = false;
    this.mode = 'none'; // 'direct-shm' | 'obs' | 'none'
    this.helperProc = null;
    this.framesPushed = 0;
    this.previousScene = '';
    this.disabledCameraItems = []; // [{ sceneName, sceneItemId, sourceName }]
    this.modifiedDshowInputs = []; // [{ inputName, prevDeactivate }]
    this.sceneItemId = null;
  }

  pushJpegFrame(jpegBuf) {
    if (this.mode !== 'direct-shm' || !this.helperProc || !this.helperProc.stdin || this.helperProc.killed) {
      return false;
    }
    const buf = Buffer.isBuffer(jpegBuf) ? jpegBuf : Buffer.from(jpegBuf);
    if (!buf.length || buf.length > 6 * 1024 * 1024) return false;
    // Drop-on-busy: only push when stdin pipe is completely drained (strict <1 frame latency!)
    if (this.helperProc.stdin.writableLength > 0) return false;
    try {
      const packet = Buffer.allocUnsafe(4 + buf.length);
      packet.writeInt32LE(buf.length, 0);
      buf.copy(packet, 4);
      this.helperProc.stdin.write(packet);
      this.framesPushed++;
      return true;
    } catch (_) {
      return false;
    }
  }

  async startDirectNativeHelper(width = 1280, height = 720, fps = 30) {
    const helperExe = await ensureNativeHelperCompiled();
    if (!helperExe) {
      throw new Error('Nativer Virtual-Cam Helper konnte nicht vorbereitet werden (OBS-Modus als Fallback verfügbar).');
    }
    await this.stopDirectNativeHelper();

    const proc = spawn(helperExe, [String(width), String(height), String(fps)], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    if (proc.stdin) proc.stdin.on('error', () => {});
    this.helperProc = proc;
    this.framesPushed = 0;

    let stdoutBuf = '';
    let stderrBuf = '';
    proc.stderr.on('data', (d) => { stderrBuf += d.toString(); });
    proc.on('exit', () => {
      if (this.helperProc === proc) {
        this.helperProc = null;
        if (this.mode === 'direct-shm') {
          this.active = false;
          this.mode = 'none';
        }
      }
    });

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stopDirectNativeHelper();
        reject(new Error(`Direct Virtual-Cam Timeout${stderrBuf ? ` (${stderrBuf.trim()})` : ''}`));
      }, 4500);

      proc.stdout.on('data', (d) => {
        stdoutBuf += d.toString();
        if (stdoutBuf.includes('VCAM_READY')) {
          clearTimeout(timer);
          resolve();
        }
      });

      proc.once('exit', (code) => {
        clearTimeout(timer);
        if (!stdoutBuf.includes('VCAM_READY')) {
          if (stderrBuf.includes('ERR_IN_USE')) {
            reject(new Error('ERR_IN_USE'));
          } else {
            reject(new Error(`Virtual-Cam Helper beendet (Code ${code}): ${stderrBuf.trim() || 'unbekannt'}`));
          }
        }
      });
    });

    this.active = true;
    this.mode = 'direct-shm';
    return {
      ok: true,
      active: true,
      mode: 'direct-shm',
      needsObs: false,
      cameraName: 'OBS Virtual Camera',
      hiddenObsCams: this.disabledCameraItems.map((d) => d.sourceName)
    };
  }

  stopDirectNativeHelper() {
    const proc = this.helperProc;
    this.helperProc = null;
    if (!proc) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      proc.once('exit', finish);
      try {
        if (proc.stdin && !proc.stdin.destroyed) {
          const zero = Buffer.alloc(4, 0);
          proc.stdin.write(zero);
          proc.stdin.end();
        }
      } catch (_) {}
      setTimeout(() => {
        try { if (!proc.killed) proc.kill(); } catch (_) {}
      }, 220);
      setTimeout(finish, 600);
    });
  }

  async yieldObsWebcams(obsManager) {
    const newlyDisabled = [];
    if (!obsManager || !obsManager.connected) return newlyDisabled;
    const sceneList = await obsManager.sendRequest('GetSceneList');
    const scenes = Array.isArray(sceneList.scenes) ? sceneList.scenes : [];
    const currentScene = sceneList.currentProgramSceneName || obsManager.currentScene || '';
    if (currentScene && currentScene !== VIRTUAL_SCENE_NAME) {
      this.previousScene = currentScene;
    }

    const seenInputs = new Set();
    for (const sc of scenes) {
      const scName = sc.sceneName;
      if (!scName || scName === VIRTUAL_SCENE_NAME) continue;
      try {
        const itemsRes = await obsManager.sendRequest('GetSceneItemList', { sceneName: scName });
        const items = Array.isArray(itemsRes.sceneItems) ? itemsRes.sceneItems : [];
        for (const item of items) {
          if (item.inputKind === 'dshow_input') {
            if (item.sourceName && !seenInputs.has(item.sourceName)) {
              seenInputs.add(item.sourceName);
              try {
                const curCfg = await obsManager.sendRequest('GetInputSettings', { inputName: item.sourceName });
                const prevDeact = Boolean(curCfg?.inputSettings?.deactivate_when_not_showing);
                if (!prevDeact) {
                  await obsManager.sendRequest('SetInputSettings', {
                    inputName: item.sourceName,
                    inputSettings: { deactivate_when_not_showing: true },
                    overlay: true
                  });
                  this.modifiedDshowInputs.push({ inputName: item.sourceName, prevDeactivate: prevDeact });
                }
              } catch (_) {}
            }
            if (item.sceneItemEnabled === true) {
              await obsManager.sendRequest('SetSceneItemEnabled', {
                sceneName: scName,
                sceneItemId: item.sceneItemId,
                sceneItemEnabled: false
              });
              newlyDisabled.push({ sceneName: scName, sceneItemId: item.sceneItemId, sourceName: item.sourceName });
            }
          }
        }
      } catch (_) {}
    }
    if (newlyDisabled.length > 0) {
      this.disabledCameraItems.push(...newlyDisabled);
    }
    return { newlyDisabled, scenes };
  }

  async startObsSceneBridge({ obsManager, port = 3333 }) {
    const faceCamUrl = `http://127.0.0.1:${port}/face-cam.html`;
    const { newlyDisabled, scenes } = await this.yieldObsWebcams(obsManager);

    const sceneExists = scenes.some((s) => s.sceneName === VIRTUAL_SCENE_NAME);
    if (!sceneExists) {
      await obsManager.sendRequest('CreateScene', { sceneName: VIRTUAL_SCENE_NAME });
    }

    let baseW = 1280;
    let baseH = 720;
    try {
      const vidCfg = await obsManager.sendRequest('GetVideoSettings');
      if (vidCfg && vidCfg.baseWidth > 0 && vidCfg.baseHeight > 0) {
        baseW = Number(vidCfg.baseWidth);
        baseH = Number(vidCfg.baseHeight);
      }
    } catch (_) {}

    const inputSettings = {
      url: faceCamUrl,
      width: 1280,
      height: 720,
      fps: 60,
      fps_custom: true,
      shutdown: true,
      restart_when_active: true,
      reroute_audio: false
    };

    let itemId = null;
    try {
      const existingItems = await obsManager.sendRequest('GetSceneItemList', { sceneName: VIRTUAL_SCENE_NAME });
      const found = (existingItems.sceneItems || []).find((i) => i.sourceName === VIRTUAL_INPUT_NAME);
      if (found) {
        itemId = found.sceneItemId;
        await obsManager.sendRequest('SetInputSettings', { inputName: VIRTUAL_INPUT_NAME, inputSettings, overlay: true });
        await obsManager.sendRequest('SetSceneItemEnabled', { sceneName: VIRTUAL_SCENE_NAME, sceneItemId: itemId, sceneItemEnabled: true });
      }
    } catch (_) {}

    if (itemId === null) {
      try {
        const created = await obsManager.sendRequest('CreateInput', {
          sceneName: VIRTUAL_SCENE_NAME,
          inputName: VIRTUAL_INPUT_NAME,
          inputKind: 'browser_source',
          inputSettings,
          sceneItemEnabled: true
        });
        itemId = created.sceneItemId;
      } catch (_) {
        await obsManager.sendRequest('SetInputSettings', { inputName: VIRTUAL_INPUT_NAME, inputSettings, overlay: true }).catch(() => {});
        const attached = await obsManager.sendRequest('CreateSceneItem', {
          sceneName: VIRTUAL_SCENE_NAME,
          sourceName: VIRTUAL_INPUT_NAME,
          sceneItemEnabled: true
        });
        itemId = attached.sceneItemId;
      }
    }

    this.sceneItemId = itemId;

    if (itemId !== null) {
      try {
        await obsManager.sendRequest('SetSceneItemTransform', {
          sceneName: VIRTUAL_SCENE_NAME,
          sceneItemId: itemId,
          sceneItemTransform: {
            positionX: 0,
            positionY: 0,
            boundsType: 'OBS_BOUNDS_SCALE_INNER',
            boundsWidth: baseW,
            boundsHeight: baseH
          }
        });
      } catch (_) {}
    }

    await obsManager.sendRequest('SetCurrentProgramScene', { sceneName: VIRTUAL_SCENE_NAME });
    obsManager.currentScene = VIRTUAL_SCENE_NAME;

    let vcamActive = false;
    try {
      const st = await obsManager.sendRequest('GetVirtualCamStatus');
      vcamActive = Boolean(st && st.outputActive);
    } catch (_) {}
    if (!vcamActive) {
      await obsManager.sendRequest('StartVirtualCam');
    }
    obsManager.isVirtualCam = true;
    this.active = true;
    this.mode = 'obs';

    return {
      ok: true,
      active: true,
      mode: 'obs',
      needsObs: true,
      cameraName: 'OBS Virtual Camera',
      sceneName: VIRTUAL_SCENE_NAME,
      hiddenObsCams: newlyDisabled.map((d) => d.sourceName)
    };
  }

  async start({ obsManager, port = 3333, preferDirect = true } = {}) {
    // If OBS Studio is ALREADY connected via WebSocket (e.g. user is actively streaming in OBS),
    // yield conflicting OBS webcams & bridge seamlessly through OBS Virtual Cam!
    if (obsManager && obsManager.connected) {
      return this.startObsSceneBridge({ obsManager, port });
    }

    // Try a quick non-blocking connect if OBS is currently open
    const obsRunning = await checkObsProcessRunning();
    if (obsRunning && obsManager) {
      try {
        obsManager.syncWithObsPluginConfig(true);
        obsManager.connect(true);
        await new Promise((r) => setTimeout(r, 900));
        if (obsManager.connected) {
          return this.startObsSceneBridge({ obsManager, port });
        }
      } catch (_) {}
    }

    // ZERO-OBS DIRECT MODE (Fastest, 50ms startup, works WITHOUT OBS Studio open at all!)
    if (preferDirect && process.platform === 'win32') {
      try {
        return await this.startDirectNativeHelper(1280, 720, 30);
      } catch (directErr) {
        if (directErr.message !== 'ERR_IN_USE') {
          throw directErr;
        }
        throw new Error('OBS Virtual Camera wird bereits von OBS Studio benutzt — stoppe dort die virtuelle Kamera oder aktiviere OBS WebSocket.');
      }
    }

    throw new Error('Virtuelle Kamera konnte nicht gestartet werden.');
  }

  async stop({ obsManager } = {}) {
    this.stopDirectNativeHelper();

    if (obsManager && obsManager.connected) {
      if (this.mode === 'obs') {
        try {
          const st = await obsManager.sendRequest('GetVirtualCamStatus');
          if (st && st.outputActive) {
            await obsManager.sendRequest('StopVirtualCam');
          }
        } catch (_) {}
        obsManager.isVirtualCam = false;

        if (this.sceneItemId !== null) {
          try {
            await obsManager.sendRequest('SetSceneItemEnabled', {
              sceneName: VIRTUAL_SCENE_NAME,
              sceneItemId: this.sceneItemId,
              sceneItemEnabled: false
            });
          } catch (_) {}
        }

        if (this.previousScene && this.previousScene !== VIRTUAL_SCENE_NAME) {
          try {
            await obsManager.sendRequest('SetCurrentProgramScene', { sceneName: this.previousScene });
            obsManager.currentScene = this.previousScene;
          } catch (_) {}
        }
      }

      for (const item of this.disabledCameraItems) {
        try {
          await obsManager.sendRequest('SetSceneItemEnabled', {
            sceneName: item.sceneName,
            sceneItemId: item.sceneItemId,
            sceneItemEnabled: true
          });
        } catch (_) {}
      }
      for (const mod of this.modifiedDshowInputs) {
        try {
          await obsManager.sendRequest('SetInputSettings', {
            inputName: mod.inputName,
            inputSettings: { deactivate_when_not_showing: mod.prevDeactivate },
            overlay: true
          });
        } catch (_) {}
      }
    }

    this.disabledCameraItems = [];
    this.modifiedDshowInputs = [];
    this.active = false;
    this.mode = 'none';
    return { ok: true, active: false, restored: true };
  }

  async getStatus({ obsManager } = {}) {
    const obsRunning = await checkObsProcessRunning();
    if (this.mode === 'direct-shm') {
      const alive = Boolean(this.helperProc && !this.helperProc.killed && this.helperProc.exitCode === null);
      this.active = alive;
      if (!alive) this.mode = 'none';
    } else if (this.mode === 'obs' && obsManager && obsManager.connected) {
      try {
        const st = await obsManager.sendRequest('GetVirtualCamStatus');
        this.active = Boolean(st && st.outputActive) && obsManager.currentScene === VIRTUAL_SCENE_NAME;
      } catch (_) {}
    }
    return {
      ok: true,
      active: this.active,
      mode: this.mode,
      framesPushed: this.framesPushed,
      directHelperAvailable: isDirectHelperAvailable(),
      obsRunning,
      obsConnected: Boolean(obsManager && obsManager.connected),
      cameraName: 'OBS Virtual Camera',
      hiddenObsCamsCount: this.disabledCameraItems.length
    };
  }
}

module.exports = {
  VIRTUAL_SCENE_NAME,
  VIRTUAL_INPUT_NAME,
  VirtualCamBridge,
  resolveNativeHelperPath,
  resolveNativeHelperSourcePath,
  isDirectHelperAvailable,
  ensureNativeHelperCompiled
};
