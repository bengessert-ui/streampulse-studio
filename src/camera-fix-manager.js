// StreamPulse Studio - Reversible Windows & Ome.tv Camera Access Fix Manager
// Safely manages the current user's HKCU Windows Camera & Microphone ConsentStore privacy keys
// (no admin / UAC required) and detects webcam lock conflicts for Ome.tv & WebRTC apps.

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const CONSENT_KEYS = [
  { id: 'webcam', label: 'Windows Kamera-Zugriff', regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\webcam' },
  { id: 'webcamNonPackaged', label: 'Desktop-Apps Kamera (Browser / Ome.tv)', regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\webcam\\NonPackaged' },
  { id: 'microphone', label: 'Windows Mikrofon-Zugriff', regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone' },
  { id: 'microphoneNonPackaged', label: 'Desktop-Apps Mikrofon (Browser / Ome.tv)', regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged' }
];

const CAMERA_CONFLICT_APPS = [
  { pattern: /^windowscamera\.exe$/i, label: 'Windows Kamera-App' },
  { pattern: /^obs(64|32)?\.exe$/i, label: 'OBS Studio' },
  { pattern: /^snap camera\.exe$/i, label: 'Snap Camera' },
  { pattern: /^nvidia broadcast\.exe$/i, label: 'NVIDIA Broadcast' },
  { pattern: /^zoom\.exe$/i, label: 'Zoom' },
  { pattern: /^ms-teams\.exe$|^teams\.exe$/i, label: 'Microsoft Teams' }
];

function execPromise(cmd, args, execFn = execFile) {
  return new Promise((resolve) => {
    try {
      execFn(cmd, args, { windowsHide: true, timeout: 4000, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
        resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), err });
      });
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: err.message, err });
    }
  });
}

function parseRegQueryValue(output = '') {
  const match = String(output || '').match(/\bValue\s+REG_SZ\s+([^\r\n]+)/i);
  return match ? match[1].trim() : null;
}

class CameraFixManager {
  constructor({ userData, execFn = execFile, platform = process.platform } = {}) {
    this.userData = userData || path.join(process.env.APPDATA || '.', 'StreamPulse Studio');
    this.backupFile = path.join(this.userData, 'camera-fix-backup.json');
    this.execFn = execFn;
    this.platform = platform;
  }

  async readKey(regPath) {
    if (this.platform !== 'win32') return 'Allow';
    const res = await execPromise('reg', ['query', regPath, '/v', 'Value'], this.execFn);
    if (!res.ok) return null;
    return parseRegQueryValue(res.stdout);
  }

  async writeKey(regPath, value) {
    if (this.platform !== 'win32') return true;
    const cleanVal = value === 'Deny' ? 'Deny' : 'Allow';
    const res = await execPromise('reg', ['add', regPath, '/v', 'Value', '/t', 'REG_SZ', '/d', cleanVal, '/f'], this.execFn);
    return res.ok;
  }

  async detectCameraConflictApps() {
    if (this.platform !== 'win32') return [];
    const res = await execPromise('tasklist', ['/FO', 'CSV', '/NH'], this.execFn);
    if (!res.ok) return [];
    const procs = res.stdout.split(/\r?\n/).map((line) => {
      const m = line.trim().match(/^"([^"]+)"/);
      return m ? m[1] : '';
    }).filter(Boolean);
    const hits = [];
    for (const sig of CAMERA_CONFLICT_APPS) {
      if (procs.some((p) => sig.pattern.test(p))) hits.push(sig.label);
    }
    return hits;
  }

  loadBackup() {
    try {
      if (fs.existsSync(this.backupFile)) {
        return JSON.parse(fs.readFileSync(this.backupFile, 'utf8'));
      }
    } catch (_) {}
    return null;
  }

  saveBackup(data) {
    try {
      fs.mkdirSync(path.dirname(this.backupFile), { recursive: true });
      fs.writeFileSync(this.backupFile, JSON.stringify(data, null, 2), 'utf8');
    } catch (_) {}
  }

  clearBackup() {
    try {
      if (fs.existsSync(this.backupFile)) fs.unlinkSync(this.backupFile);
    } catch (_) {}
  }

  async getStatus(savedToggleEnabled = false) {
    const keys = {};
    for (const item of CONSENT_KEYS) {
      const val = await this.readKey(item.regPath);
      keys[item.id] = {
        label: item.label,
        value: val || 'Unbekannt',
        allowed: val === 'Allow'
      };
    }
    const allAllowed = Object.values(keys).every((k) => k.allowed);
    const conflictApps = await this.detectCameraConflictApps();
    const hasBackup = Boolean(this.loadBackup());

    return {
      ok: true,
      platform: this.platform,
      enabled: Boolean(savedToggleEnabled),
      allAllowed,
      hasBackup,
      keys,
      conflictApps,
      summary: allAllowed
        ? 'Windows Kamera- & Desktop-App-Freigabe ist AKTIV (Ome.tv bereit)'
        : 'Windows blockiert Kamera/Mikrofon für Desktop-Apps — Kamera-Fix aktivieren!'
    };
  }

  async setEnabled(enable) {
    const target = Boolean(enable);
    if (target) {
      // Save original values once before modifying so toggling OFF can cleanly restore them
      if (!this.loadBackup()) {
        const snapshot = {};
        for (const item of CONSENT_KEYS) {
          snapshot[item.id] = await this.readKey(item.regPath);
        }
        this.saveBackup({ savedAt: new Date().toISOString(), values: snapshot });
      }
      const results = [];
      for (const item of CONSENT_KEYS) {
        const ok = await this.writeKey(item.regPath, 'Allow');
        results.push({ id: item.id, ok });
      }
      const status = await this.getStatus(true);
      return { ...status, applied: results };
    } else {
      const backup = this.loadBackup();
      if (backup && backup.values) {
        for (const item of CONSENT_KEYS) {
          const orig = backup.values[item.id];
          if (orig === 'Allow' || orig === 'Deny') {
            await this.writeKey(item.regPath, orig);
          }
        }
        this.clearBackup();
      }
      const status = await this.getStatus(false);
      return { ...status, restored: Boolean(backup) };
    }
  }
}

module.exports = {
  CONSENT_KEYS,
  parseRegQueryValue,
  CameraFixManager
};
