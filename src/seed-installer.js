const fs = require('node:fs/promises');
const {createReadStream} = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const os = require('node:os');
const { promisify } = require('node:util');
const inflate = promisify(zlib.inflateRaw);
const files = require('./ai-voice-engine/seed-files.json');
const references = require('./ai-voice-engine/seed-references.json');
async function exists(file){try{await fs.stat(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
async function cachedDownload(manager,spec,destination,signal){
  if(await exists(destination)){
    const hash=crypto.createHash('sha256');
    for await(const chunk of createReadStream(destination)){signal.throwIfAborted();hash.update(chunk);}
    if(hash.digest('hex')===spec.sha256)return;
  }
  await manager.download(spec,destination,signal);
}
async function cleanupTemporaryRuntime(directory) {
  const resolved=path.resolve(directory), parent=path.resolve(os.tmpdir());
  if(path.dirname(resolved)!==parent||!/^spai-[a-zA-Z0-9]+$/.test(path.basename(resolved)))throw new Error('Ungültiger temporärer KI-Pfad.');
  const stat=await fs.lstat(resolved).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(stat?.isSymbolicLink())throw new Error('Temporärer KI-Pfad wurde durch eine Verknüpfung ersetzt.');
  if(stat)await fs.rm(resolved,{recursive:true,force:true,maxRetries:2,retryDelay:500});
}
async function recoverSeedTemp(manager) {
  const journal=manager.location('seed-temp-runtime.json');
  const value=await fs.readFile(journal,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(!value)return;
  const record=JSON.parse(value);
  if(typeof record.directory!=='string')throw new Error('Ungültige KI-Installationsdatei.');
  await cleanupTemporaryRuntime(record.directory);
  await fs.unlink(journal);
}
const SEED = { id: 'seed-vctk', kind: 'seed', name: 'Studio KI – 100 natürliche Stimmen',
  description: 'Die neue lokale GPU-Engine mit 100 echten Sprecherprofilen. Benötigt eine NVIDIA-Grafikkarte und rund 6 GB Download. Die Einrichtung prüft die GPU vor dem ersten Start.',
  bytes: files.files.reduce((sum,file)=>sum+file.bytes,0)+references.voices.reduce((sum,file)=>sum+file.bytes,0)+3500000000,
  voices: references.voices.map(({index,name,speaker,averagePitch})=>({index,name,speaker,averagePitch})),
  license: 'GPL-3.0 · Referenzen CC BY 4.0', credit: 'Seed-VC · Whisper · BigVGAN · CAMPPlus · CSTR VCTK',
  source: 'https://github.com/Plachtaa/seed-vc', licenseUrl: 'https://github.com/Plachtaa/seed-vc/blob/51383efd921027683c89e5348211d93ff12ac2a8/LICENSE'
};

async function installSeed(manager, staging, resources, signal, pythonSpec, pipSpec) {
  // Keep verified components after cancellation/failure so a retry does not
  // reinstall several gigabytes. No READY marker is published until complete.
  const model = manager.location('seed-install-staging');
  await manager.assertOwned(model);
  await fs.mkdir(model,{recursive:true});
  manager.state.message = 'NVIDIA-Grafikkarte prüfen …';
  await manager.command('nvidia-smi',['--query-gpu=name','--format=csv,noheader'],signal)
    .catch(()=>{throw new Error('Die Studio-KI benötigt eine NVIDIA-Grafikkarte mit aktuellem Treiber.');});
  const pythonZip=path.join(staging,'python.zip'), runtime=path.join(model,'runtime');
  if(!await exists(path.join(runtime,'ready.json'))||!await exists(path.join(runtime,'python.exe'))){
  await manager.removeOwned(runtime);
  manager.state.phase='download';manager.state.message='Eigene GPU-Laufzeit laden …';
  await manager.download(pythonSpec,pythonZip,signal);
  // pip writes relative console-script paths. Install in a short, disposable
  // directory rather than altering Windows policy or passing pip a \\?\ prefix.
  const tempParent=path.resolve(os.tmpdir());
  const shortRuntime=await fs.mkdtemp(path.join(tempParent,'spai-'));
  try {
    await fs.writeFile(manager.location('seed-temp-runtime.json'),JSON.stringify({directory:shortRuntime}));
    await manager.extract(pythonZip,shortRuntime,signal);
    await fs.appendFile(path.join(shortRuntime,'python311._pth'),'\nLib/site-packages\nimport site\n');
    const pip=path.join(staging,'pip.whl');await manager.download(pipSpec,pip,signal);
    await manager.extract(pip,path.join(shortRuntime,'Lib/site-packages'),signal);
    const installerPython=path.join(shortRuntime,'python.exe');
    manager.state.phase='install';manager.state.message='GPU-Unterstützung installieren – einmalig mehrere GB …';
    const pipArgs=['-m','pip','--isolated','install','--disable-pip-version-check','--no-warn-script-location','--only-binary=:all:',
      '--cache-dir',manager.location('cache'),'--constraint',path.join(resources,'seed-constraints.txt'),'--timeout','45','--retries','2'];
    await manager.command(installerPython,[...pipArgs,'--index-url','https://download.pytorch.org/whl/cu128','torch==2.8.0+cu128','torchaudio==2.8.0+cu128'],signal);
    await manager.command(installerPython,[...pipArgs,'--index-url','https://pypi.org/simple','--requirement',path.join(resources,'seed-requirements.txt')],signal);
    await manager.command(installerPython,['-c','import torch; assert torch.cuda.is_available(), "NVIDIA CUDA nicht verfügbar"; print(torch.ones(8,device="cuda").sum().item())'],signal);
    await fs.rename(shortRuntime,runtime).catch(async error=>{if(error.code!=='EXDEV')throw error;await fs.cp(shortRuntime,runtime,{recursive:true});});
    await fs.writeFile(path.join(runtime,'ready.json'),JSON.stringify({version:1,torch:'2.8.0+cu128'}));
  } finally {
    await cleanupTemporaryRuntime(shortRuntime);
    await fs.rm(manager.location('seed-temp-runtime.json'),{force:true});
  }
  }
  const python=path.toNamespacedPath(path.join(runtime,'python.exe'));
  manager.state.phase='download';manager.state.message='Offenen Engine-Quellcode laden …';
  await cachedDownload(manager,files.source,path.join(model,'source.zip'),signal);
  if(!await exists(path.join(model,'source-ready.json'))){
    await manager.removeOwned(path.join(model,'source'));
    await manager.command(python,['-u',path.join(resources,'seed-extract-source.py'),path.join(model,'source.zip'),path.join(model,'source')],signal);
    await fs.writeFile(path.join(model,'source-ready.json'),JSON.stringify({revision:files.source.revision}));
  }
  for (const file of files.files) {
    manager.state.message=`KI-Komponente laden: ${file.name} …`;
    const destination=path.join(model,'components',file.name);await fs.mkdir(path.dirname(destination),{recursive:true});
    await cachedDownload(manager,file,destination,signal);
  }
  await fs.mkdir(path.join(model,'references'),{recursive:true});
  for (const voice of references.voices) {
    manager.state.message=`Echte Zielstimme ${voice.index+1} von 100 laden …`;
    const compressed=manager.location('cache',`seed-reference-${voice.sha256}.bin`);
    await fs.mkdir(path.dirname(compressed),{recursive:true});
    await cachedDownload(manager,voice,compressed,signal);
    const data=await fs.readFile(compressed);
    const raw=voice.method===8?await inflate(data,{maxOutputLength:voice.rawBytes}):data;
    if(raw.length!==voice.rawBytes||crypto.createHash('sha256').update(raw).digest('hex')!==voice.rawSha256)throw new Error('Sprachreferenz ist beschädigt.');
    await fs.writeFile(path.join(model,'references',voice.file),raw);
  }
  await fs.copyFile(path.join(resources,'seed-references.json'),path.join(model,'references.json'));
  await fs.copyFile(path.join(resources,'seed-NOTICE.txt'),path.join(model,'NOTICE.txt'));
  await fs.cp(path.join(resources,'seed-licenses'),path.join(model,'licenses'),{recursive:true});
  manager.state.phase='install';manager.state.message='100 Sprachreferenzen prüfen und vorbereiten …';
  await manager.command(python,['-c',
    'import sys,json,pathlib,numpy as np,soundfile as sf;root=pathlib.Path(sys.argv[1]);voices=json.loads((root/"references.json").read_text(encoding="utf-8"))["voices"];assert len(voices)==100\nfor voice in voices:\n p=root/"references"/voice["file"];a,r=sf.read(p,dtype="float32");assert r==22050 and len(a)>=r*5 and np.isfinite(a).all();a=a.mean(axis=1) if a.ndim>1 else a;sf.write(p,a[:r*8],r,subtype="PCM_16")',model],signal);
  await fs.writeFile(path.join(model,'ready.json'),JSON.stringify({id:SEED.id,version:1,voices:100}));
  signal.throwIfAborted();
  await fs.mkdir(manager.location('models'),{recursive:true});
  await manager.removeOwned(manager.location('models',SEED.id));
  await fs.rename(model,manager.location('models',SEED.id));
}
module.exports={SEED,installSeed,recoverSeedTemp};
