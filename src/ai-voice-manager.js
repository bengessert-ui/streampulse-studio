const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const readline = require('readline');
const { SEED, installSeed, recoverSeedTemp } = require('./seed-installer');

const MODEL = {
  id: 'llvc-f8312', name: 'LLVC – helle Sprechstimme', bytes: 39489146,
  description: 'Echte lokale Stimmumwandlung auf der CPU. Ein Startermodell mit 16-kHz-Ausgabe; kein Ersatz für einen großen Voicemod-Katalog.',
  credit: 'Koe AI · LLVC · Zielstimme LibriSpeech 8312', license: 'MIT',
  source: 'https://huggingface.co/KoeAI/llvc',
  licenseUrl: 'https://github.com/KoeAI/LLVC/blob/1627c5d358cf9bb2b92b0ccc513d8b36807c923d/LICENSE',
  url: 'https://huggingface.co/KoeAI/llvc/resolve/ebfe8c0fdeb974a7eeb463b3abbc8ce42a0e3851/models/checkpoints/llvc/G_500000.pth',
  sha256: 'cceb7ab9621f84d62d283725ae3281cacb04f762d6a088fe3e97c1a29d4b8c0e'
};
const PYTHON = { url: 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip', sha256: '009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b' };
const PIP = { url: 'https://files.pythonhosted.org/packages/c9/bc/b7db44f5f39f9d0494071bddae6880eb645970366d0a200022a1a93d57f5/pip-25.0.1-py3-none-any.whl', sha256: 'c46efd13b6aa8279f33f2864459c8ce587ea6a1a59ee20de055868d8f7688f7f' };
const beatriceFiles = require('./ai-voice-engine/beatrice-jvs-files.json');
const MODELS = [SEED, MODEL, {
  id: 'beatrice-jvs', kind: 'beatrice', name: 'JVS – 100 KI-Zielstimmen',
  description: '100 unterschiedliche gelernte Sprecherstimmen in einem gemeinsam genutzten Paket. Nur für nichtkommerzielle Nutzung; nicht für monetarisierte Streams.',
  bytes: beatriceFiles.reduce((sum, file) => sum + file.bytes, 0), files: beatriceFiles,
  voices: require('./ai-voice-engine/beatrice-jvs-voices.json'),
  nonCommercial: true, license: 'JVS / Beatrice – nur nichtkommerziell', credit: 'JVS Corpus · Shinnosuke Takamichi et al. · Project Beatrice',
  source: 'https://github.com/prj-beatrice/beatrice-vst',
  licenseUrl: 'https://sites.google.com/site/shinnosuketakamichi/research-topics/jvs_corpus'
}];
const resources = path.join(__dirname, 'ai-voice-engine').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

class AiVoiceManager {
  constructor(root) {
    this.root = path.resolve(root);
    this.job = null; this.worker = null; this.pending = null; this.sequence = 0;
    this.state = { phase: 'idle', message: 'Noch keine KI-Dateien installiert.', downloaded: 0, total: 0 };
  }
  location(...parts) {
    const resolved = path.resolve(this.root, ...parts);
    if (resolved !== this.root && !resolved.startsWith(this.root + path.sep)) throw new Error('Ungültiger KI-Pfad.');
    return resolved;
  }
  runtimeSupports(model) {
    if (model?.kind === 'seed') return fs.existsSync(this.location('models',model.id,'ready.json')) && fs.existsSync(this.location('models',model.id,'runtime','python.exe'));
    try {
      const ready = JSON.parse(fs.readFileSync(this.location('runtime', 'ready.json'), 'utf8'));
      return !model || model.kind === 'beatrice' || !ready.capabilities || ready.capabilities.includes('llvc');
    } catch { return false; }
  }
  async assertOwned(target) {
    const resolved = this.location(path.relative(this.root, target));
    if (this.root === path.parse(this.root).root) throw new Error('Ungültiges KI-Verzeichnis.');
    // Reject junctions rather than following them into unrelated data.
    for (let current = resolved; current.startsWith(this.root); current = path.dirname(current)) {
      const stat = await fsp.lstat(current).catch(() => null);
      if (stat?.isSymbolicLink()) throw new Error('Verknüpfte KI-Verzeichnisse werden nicht gelöscht.');
      if (current === this.root) break;
    }
    return resolved;
  }
  async removeOwned(target) {
    const resolved=await this.assertOwned(target);
    await fsp.rm(resolved, { recursive: true, force: true });
  }
  status() {
    const runtimeInstalled = fs.existsSync(this.location('runtime','ready.json')) || this.runtimeSupports(SEED);
    return { ...this.state, busy: Boolean(this.job), active: Boolean(this.worker),
      activeModel: this.worker && this.loaded?.ready ? this.loaded : null,
      message: this.state.message === 'Noch keine KI-Dateien installiert.' && runtimeInstalled ? 'KI-Grundausstattung installiert. Wähle eine Stimme oder starte den Voice Changer.' : this.state.message,
      runtimeInstalled,
      models: MODELS.map(model => ({ ...model, installed: model.kind === 'seed' ? this.runtimeSupports(model) : fs.existsSync(this.location('models', model.id, 'ready.json')) })),
      hardware: { platform: process.platform, arch: process.arch, supported: process.platform === 'win32' && process.arch === 'x64' },
      storagePath: this.root };
  }
  async download(spec, destination, signal) {
    const ranged = Number.isInteger(spec.rangeStart) && Number.isInteger(spec.rangeEnd);
    const response = await fetch(spec.url, { signal, ...(ranged ? { headers: { Range: `bytes=${spec.rangeStart}-${spec.rangeEnd}` } } : {}) });
    if (!response.ok || !response.body) throw new Error(`Download fehlgeschlagen (${response.status}).`);
    if (ranged && (response.status !== 206 || !response.headers.get('content-range')?.startsWith(`bytes ${spec.rangeStart}-${spec.rangeEnd}/`))) { await response.body.cancel(); throw new Error('Der Sprachserver unterstützt den gezielten Download nicht.'); }
    this.state.total = Number(response.headers.get('content-length')) || spec.bytes || 0;
    this.state.downloaded = 0;
    const hash = crypto.createHash('sha256');
    const partial = destination + '.part';
    const progress = new Transform({ transform: (chunk, _, done) => {
      hash.update(chunk); this.state.downloaded += chunk.length;
      if (ranged && this.state.downloaded > spec.rangeEnd-spec.rangeStart+1) return done(new Error('Sprachreferenz überschreitet die erwartete Länge.'));
      done(null, chunk);
    } });
    try {
      await pipeline(Readable.fromWeb(response.body), progress, fs.createWriteStream(partial), { signal });
      if (hash.digest('hex') !== spec.sha256) throw new Error('Prüfsumme stimmt nicht. Download wird verworfen.');
      await fsp.rename(partial, destination);
    } finally { await fsp.rm(partial, { force: true }); }
  }
  async command(exe, args, signal) {
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, { windowsHide: true, signal, env: { ...process.env, PIP_CACHE_DIR: this.location('cache'), PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let tail = '';
      let failure = null;
      const log = data => { tail = (tail + data.toString()).slice(-2500); this.state.detail = tail.split(/\r?\n/).filter(Boolean).at(-1) || ''; };
      child.stdout.on('data', log); child.stderr.on('data', log);
      child.on('error', error => { failure = error; }); child.on('close', code => failure ? reject(failure) : code ? reject(new Error(tail || `Installation beendet (${code}).`)) : resolve());
    });
  }
  async extract(archive, destination, signal) {
    await this.command(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(resources, 'extract.ps1'), '-Archive', archive, '-Destination', destination], signal);
  }
  install(id, acceptedTerms = false) {
    if (id !== 'runtime' && !MODELS.some(model => model.id === id)) throw new Error('Unbekanntes KI-Paket.');
    if (MODELS.find(model => model.id === id)?.nonCommercial && acceptedTerms !== true) throw new Error('Nutzung ausschließlich nichtkommerziell bestätigen und die Modellbedingungen lesen.');
    if (this.job || this.worker || this.removing) throw new Error('KI zuerst stoppen bzw. laufende Installation abwarten.');
    if (!this.status().hardware.supported) throw new Error('Die lokale KI unterstützt derzeit Windows x64.');
    const controller = new AbortController();
    const job = { controller };
    this.job = job;
    this.state = { phase: 'preparing', message: 'Installation wird vorbereitet …', downloaded: 0, total: 0, detail: '' };
    job.done = this.performInstall(id, controller.signal, acceptedTerms).then(() => {
      this.state = { phase: 'ready', message: 'Installation abgeschlossen.', downloaded: 0, total: 0 };
    }).catch(error => {
      this.state = { phase: controller.signal.aborted ? 'cancelled' : 'error', message: controller.signal.aborted ? 'Installation abgebrochen. Erneuter Versuch ist möglich.' : error.message, downloaded: 0, total: 0 };
    }).finally(() => { if (this.job === job) this.job = null; });
  }
  async performInstall(id, signal, acceptedTerms) {
    const model = MODELS.find(model => model.id === id);
    await fsp.mkdir(this.root, { recursive: true });
    await recoverSeedTemp(this);
    const stat = await fsp.statfs(this.root);
    const fullRuntime = Boolean(model && model.kind !== 'beatrice');
    const required = model?.kind === 'seed' ? 14 * 1024**3 : this.runtimeSupports(model) ? (model?.bytes || 0) * 2 + 100 * 1024 ** 2 : fullRuntime ? 3 * 1024 ** 3 : 300 * 1024 ** 2;
    if (Number(stat.bavail) * Number(stat.bsize) < required) throw new Error(model?.kind === 'seed' ? 'Für die Studio-KI werden mindestens 14 GB freier Speicher benötigt.' : this.status().runtimeInstalled ? 'Nicht genug freier Speicher für dieses Modell.' : 'Mindestens 3 GB freier Speicher für die Installation nötig.');
    const staging = this.location('staging');
    await this.removeOwned(staging); await fsp.mkdir(staging, { recursive: true });
    try {
      if (model?.kind === 'seed') { await installSeed(this,staging,resources,signal,PYTHON,PIP); return; }
      if (!this.runtimeSupports(model)) {
        this.state.phase = 'download'; this.state.message = 'Lokale Python-Laufzeit laden …';
        const zip = path.join(staging, 'python.zip');
        await this.download(PYTHON, zip, signal);
        const runtime = path.join(staging, 'runtime');
        await this.extract(zip, runtime, signal);
        const pth = path.join(runtime, 'python311._pth');
        await fsp.appendFile(pth, '\nLib/site-packages\nimport site\n');
        const python = path.join(runtime, 'python.exe');
        if (fullRuntime) {
        const pip = path.join(staging, 'pip.whl');
        this.state.message = 'Paketverwaltung laden …';
        await this.download(PIP, pip, signal);
        await this.extract(pip, path.join(runtime, 'Lib', 'site-packages'), signal);
        this.state.phase = 'install'; this.state.message = 'CPU-KI installieren – einmalig bis zu etwa 1 GB Download …';
        const pipArgs = ['-m', 'pip', '--isolated', 'install', '--disable-pip-version-check', '--no-warn-script-location', '--only-binary=:all:', '--cache-dir', this.location('cache'), '--constraint', path.join(resources, 'constraints.txt'), '--timeout', '30', '--retries', '2'];
        await this.command(python, [...pipArgs, '--index-url', 'https://download.pytorch.org/whl/cpu', 'torch==2.5.1+cpu', 'torchaudio==2.5.1+cpu'], signal);
        await this.command(python, [...pipArgs, '--index-url', 'https://pypi.org/simple', 'numpy==1.26.4', 'speechbrain==1.0.2', 'huggingface-hub==0.28.1', 'scipy==1.14.1'], signal);
        this.state.message = 'Installation prüfen …';
        await this.command(python, ['-c', 'import torch, torchaudio, numpy, speechbrain; print("OK")'], signal);
        } else {
          this.state.phase = 'install'; this.state.message = 'Leichte KI-Grundausstattung prüfen …';
          await this.command(python, ['-c', 'import ctypes, array, json; print("OK")'], signal);
        }
        signal.throwIfAborted();
        await fsp.writeFile(path.join(runtime, 'ready.json'), JSON.stringify({ version: 1, capabilities: fullRuntime ? ['llvc', 'beatrice'] : ['beatrice'], installedAt: new Date().toISOString() }));
        await this.removeOwned(this.location('runtime'));
        await fsp.rename(runtime, this.location('runtime'));
      }
      if (model && !this.status().models.find(item => item.id === id)?.installed) {
        const folder = path.join(staging, 'model'); await fsp.mkdir(folder, { recursive: true });
        this.state.phase = 'download'; this.state.message = 'KI-Stimmmodell laden …';
        if (model.files) {
          for (const file of model.files) { this.state.message = `KI-Paket laden: ${file.name} …`; await this.download(file, path.join(folder, file.name), signal); }
          await fsp.copyFile(path.join(resources, 'beatrice-NOTICE.txt'), path.join(folder, 'NOTICE.txt'));
        } else {
          await this.download(model, path.join(folder, 'model.pth'), signal);
          await fsp.copyFile(path.join(resources, 'llvc-config.json'), path.join(folder, 'config.json'));
          await fsp.copyFile(path.join(resources, 'LICENSE'), path.join(folder, 'LICENSE'));
        }
        await fsp.writeFile(path.join(folder, 'ready.json'), JSON.stringify({ id: model.id, sha256: model.sha256, acceptedNonCommercialTerms: acceptedTerms === true }));
        signal.throwIfAborted();
        await fsp.mkdir(this.location('models'), { recursive: true });
        await this.removeOwned(this.location('models', id));
        await fsp.rename(folder, this.location('models', id));
      }
    } finally { await this.removeOwned(staging); }
  }
  async cancel() { const job = this.job; if (job) { job.controller.abort(); await job.done; } }
  async remove(id) {
    if (!['all', 'runtime'].includes(id) && !MODELS.some(model => model.id === id)) throw new Error('Unbekanntes KI-Paket.');
    if (this.removing) throw new Error('Entfernen läuft bereits.');
    this.removing = true;
    try {
    await this.cancel(); await this.stop();
    await recoverSeedTemp(this);
    if(id === 'seed-vctk' || id === 'runtime') await this.removeOwned(this.location('seed-install-staging'));
    await this.removeOwned(id === 'all' ? this.root : id === 'runtime' ? this.location('runtime') : this.location('models', id));
    this.state = { phase: 'idle', message: 'KI-Dateien entfernt.', downloaded: 0, total: 0 };
    } finally { this.removing = false; }
  }
  async start(id, speaker = 0, pitchMatch = true) {
    if (this.job || this.removing) throw new Error('Installation oder Entfernen läuft noch.');
    const model = MODELS.find(model => model.id === id);
    if (!model || !this.runtimeSupports(model) || !this.status().models.find(item => item.id === id)?.installed) throw new Error('KI-Stimme zuerst installieren. Alternativ ein Effekt-Preset aktivieren, um ohne KI zu sprechen.');
    if (!Number.isInteger(speaker) || speaker < 0 || speaker >= (model.voices?.length || 1)) throw new Error('Unbekannte KI-Zielstimme.');
    if (typeof pitchMatch !== 'boolean') throw new Error('Ungültige Tonlagen-Einstellung.');
    if (model.nonCommercial && !JSON.parse(await fsp.readFile(this.location('models', id, 'ready.json'), 'utf8')).acceptedNonCommercialTerms) throw new Error('Modellbedingungen wurden nicht bestätigt.');
    if (this.worker && this.loaded?.id === id && this.loaded?.speaker === speaker && this.loaded?.pitchMatch === pitchMatch) return this.starting;
    if (model.kind === 'seed' && this.worker && this.loaded?.id === id && this.loaded.ready) {
      const worker=this.worker, deadline=Date.now()+5000;
      while(this.pending && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,20));
      if(this.worker!==worker) throw new Error('KI wurde während des Stimmenwechsels gestoppt.');
      const result=await this.request({action:'select',speaker},30000);
      if(result.selected!==true||result.speaker!==speaker)throw new Error('KI-Zielstimme wurde nicht bestätigt.');
      Object.assign(this.loaded,{speaker,pitchMatch});
      this.state.message=`KI bereit: ${model.voices[speaker].name}`;
      return;
    }
    if (this.worker) await this.stop();
    this.loaded = { id, speaker, pitchMatch };
    const python = model.kind === 'seed' ? path.toNamespacedPath(this.location('models',id,'runtime','python.exe')) : this.location('runtime', 'python.exe');
    const worker = spawn(python, ['-u', path.join(resources, model.kind === 'seed' ? 'seed-worker.py' : model.kind === 'beatrice' ? 'beatrice-worker.py' : 'worker.py'), this.location('models', id), String(speaker), pitchMatch ? '1' : '0'], {
      windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }, stdio: ['pipe', 'pipe', 'pipe']
    });
    this.worker = worker; this.state.message = 'KI-Stimme wird geladen …';
    let errors = '', startupError = '';
    worker.stdin.on('error', () => {});
    worker.stderr.on('data', data => { errors = (errors + data).slice(-2500); });
    const lines = readline.createInterface({ input: worker.stdout });
    this.starting = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { worker.kill(); reject(new Error('KI-Start dauert zu lange.')); }, model.kind === 'seed' ? 120000 : 60000);
      worker.once('error', error => { clearTimeout(timer); reject(error); });
      worker.once('close', () => {
        clearTimeout(timer); if (this.worker === worker) this.worker = null;
        if (this.pending?.worker === worker) { this.pending.reject(new Error(errors || 'KI beendet.')); this.pending = null; }
        reject(new Error(startupError || errors || 'KI konnte nicht gestartet werden.'));
      });
      lines.on('line', line => {
        let data; try { data = JSON.parse(line); } catch { return; }
        if(data.error && data.id === undefined){startupError=String(data.error);this.state.message=`KI-Start fehlgeschlagen: ${startupError}`;}
        if (data.ready) {
          if (model.kind === 'beatrice' && (data.speaker !== speaker || data.speakers !== model.voices.length || data.pitchMatch !== pitchMatch)) { worker.kill(); clearTimeout(timer); reject(new Error('Die KI hat eine andere Zielstimme geladen.')); return; }
          if (model.kind === 'seed') {
            if (data.speaker !== speaker || data.speakers !== 100 || data.inputSamples !== 3840 || data.outputSamples !== 5292 || data.rate !== 22050) { worker.kill(); clearTimeout(timer); reject(new Error('Die GPU-Engine hat ein ungültiges Audioformat gemeldet.')); return; }
            Object.assign(this.loaded,{inputSamples:data.inputSamples,outputSamples:data.outputSamples,rate:data.rate});
          }
          this.loaded.ready = true;
          clearTimeout(timer); this.state.message = `KI bereit: ${model.voices?.[speaker]?.name || model.name}`; resolve();
        }
        if (this.pending && data.id === this.pending.id) {
          const pending = this.pending; this.pending = null;
          if (data.error) pending.reject(new Error(data.error)); else pending.resolve(data);
        }
      });
    });
    await this.starting;
  }
  async convert(audio) {
    if (!this.worker || this.pending) throw new Error('KI nicht bereit oder ausgelastet.');
    if (typeof audio !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || Buffer.from(audio, 'base64').length !== (this.loaded?.inputSamples || 1664)*2) throw new Error('Ungültiger Audioblock.');
    return this.request({audio});
  }
  request(body, timeout=4000) {
    if (!this.worker || this.pending) return Promise.reject(new Error('KI nicht bereit oder ausgelastet.'));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.stop(); reject(new Error('KI zu langsam oder nicht erreichbar.')); }, timeout);
      this.pending = { id, worker: this.worker, resolve: data => { clearTimeout(timer); resolve(data); }, reject: error => { clearTimeout(timer); reject(error); } };
      this.worker.stdin.write(JSON.stringify({ id, ...body }) + '\n');
    });
  }
  async stop() {
    const worker = this.worker; if (!worker) return;
    this.worker = null;
    if (this.pending) { this.pending.reject(new Error('KI gestoppt.')); this.pending = null; }
    await new Promise(resolve => { worker.once('close', resolve); worker.kill(); });
    this.state.message = 'KI-Engine gestoppt. Installierte Stimmen bleiben verfügbar.';
  }
}
module.exports = { AiVoiceManager, MODEL, MODELS, PYTHON, PIP };
