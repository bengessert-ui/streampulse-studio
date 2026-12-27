const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class VoiceMeeterManager {
  constructor({ userData, spawnProcess = spawn, exists = fs.existsSync } = {}) {
    this.spawnProcess = spawnProcess;
    this.exists = exists;
    this.journal = path.join(userData || process.env.APPDATA || '.', 'voicemeeter-restore.txt');
    this.session = null;
    this.queue = Promise.resolve();
  }
  serialize(task) {
    const pending = this.queue.then(task);
    this.queue = pending.catch(() => {});
    return pending;
  }
  launch(mode, strip = 0) {
    const dll = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
      .filter(Boolean).map(root => path.join(root, 'VB', 'Voicemeeter', 'VoicemeeterRemote64.dll'))
      .find(file => this.exists(file));
    if (!dll) throw new Error('VoiceMeeter Remote API nicht installiert.');
    const child = this.spawnProcess(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'voicemeeter-bridge.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
        '-DllPath', dll, '-JournalPath', this.journal, '-Strip', String(strip), '-Mode', mode],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let failure = '';
    child.stdin.on('error', () => {});
    const done = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', code => failure || code ? reject(new Error(failure || `VoiceMeeter-Helfer beendet (${code})`)) : resolve());
    });
    done.catch(() => {});
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.stdin.end(); reject(new Error('VoiceMeeter antwortet nicht.')); }, 15000);
      child.stdout.on('data', data => {
        output += data.toString();
        const error = output.match(/ERROR:([^\r\n]+)/);
        if (error) { failure = error[1]; clearTimeout(timer); reject(new Error(failure)); }
        if (/(^|\n)READY/.test(output)) { clearTimeout(timer); resolve(); }
      });
      child.stderr.on('data', data => { failure += data.toString(); });
      done.then(() => { clearTimeout(timer); if (!output.includes('READY')) reject(new Error('VoiceMeeter nicht bereit.')); }, error => { clearTimeout(timer); reject(error); });
    });
    ready.catch(() => {});
    return { child, ready, done, output: () => output };
  }
  async inspect() {
    const probe=this.launch('inspect');
    try { await probe.ready;await probe.done; }
    catch(error){if(probe.child.exitCode === null)probe.child.kill();throw error;}
    const line=probe.output().match(/(?:^|\n)STATE:([^\r\n]+)/);
    if(!line)throw new Error('VoiceMeeter-Status konnte nicht gelesen werden.');
    const snapshot=JSON.parse(line[1]);
    if(!Array.isArray(snapshot.strips))throw new Error('Ungültiger VoiceMeeter-Status.');
    return {strips:snapshot.strips.map(({deviceBase64,...strip})=>({...strip,device:Buffer.from(deviceBase64||'','base64').toString('utf8')})),sessionActive:Boolean(this.session)};
  }
  start(strip) {
    return this.serialize(async () => {
      if (this.session) throw new Error('VoiceMeeter-Modus ist bereits aktiv.');
      if (!Number.isInteger(strip) || strip < 0 || strip > 2) throw new Error('Bitte Mikrofonspur 1 bis 3 wählen.');
      const session = this.launch('run', strip);
      session.token = crypto.randomBytes(24).toString('hex');
      this.session = session;
      session.done.finally(() => { if (this.session === session) this.session = null; }).catch(() => {});
      try { await session.ready; return session.token; }
      catch (error) { session.child.stdin.end(); await session.done.catch(() => {}); throw error; }
    });
  }
  pulse(token) {
    if (!this.session || token !== this.session.token) throw new Error('VoiceMeeter-Modus nicht mehr aktiv.');
    this.session.child.stdin.write('pulse\n');
  }
  stop(token) {
    return this.serialize(async () => {
      if (!this.session) return;
      if (token !== this.session.token) throw new Error('Ungültige VoiceMeeter-Sitzung.');
      const session = this.session;
      session.child.stdin.end('stop\n');
      await session.done;
    });
  }
  recover() {
    return this.serialize(async () => {
      if (this.exists(this.journal)) await this.launch('recover').done;
    });
  }
}
module.exports = { VoiceMeeterManager };
