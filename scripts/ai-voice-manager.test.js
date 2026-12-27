const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { AiVoiceManager, MODEL } = require('../src/ai-voice-manager');

async function fixture(run) {
  const folder = await fsp.mkdtemp(path.join(os.tmpdir(), 'streampulse-ai-test-'));
  const root = path.join(folder, 'ai'); await fsp.mkdir(root);
  const manager = new AiVoiceManager(root);
  try { await run(manager, folder); }
  finally { await manager.cancel(); await manager.stop(); await manager.removeOwned(root); await fsp.rmdir(folder); }
}
test('KI-Dateien werden ausschließlich im eigenen Verzeichnis entfernt', () => fixture(async (m, folder) => {
  const other = path.join(folder, 'settings.json'); await fsp.writeFile(other, 'preserve');
  await fsp.mkdir(m.location('models', MODEL.id), { recursive: true });
  await fsp.writeFile(m.location('models', MODEL.id, 'ready.json'), '{}');
  await m.remove(MODEL.id);
  assert.equal(await fsp.readFile(other, 'utf8'), 'preserve');
  assert.equal(m.status().models.find(model=>model.id===MODEL.id).installed, false);
  await assert.rejects(m.remove('../settings.json'), /Unbekannt/);
  assert.throws(() => m.location('..', 'settings.json'), /Ungültiger/);
  await fsp.unlink(other);
}));
test('Unbekannte Modelle und parallele Installationen werden abgewiesen', () => fixture(async m => {
  assert.throws(() => m.install('https://example.org/model'), /Unbekannt/);
  m.job = {};
  assert.throws(() => m.install(MODEL.id), /abwarten/);
  m.job = null;
}));
test('100 Stimmen sind echte auswählbare Ziel-IDs und benötigen bestätigte Bedingungen', () => fixture(async m => {
  const pack = m.status().models.find(model => model.id === 'beatrice-jvs');
  assert.equal(pack.voices.length, 100);
  assert.equal(new Set(pack.voices.map(voice => voice.index)).size, 100);
  assert.equal(pack.nonCommercial, true);
  assert.ok(Math.max(...pack.voices.map(voice => voice.averagePitch)) - Math.min(...pack.voices.map(voice => voice.averagePitch)) > 12);
  assert.throws(() => m.install(pack.id), /nichtkommerziell/);
  assert.equal(m.job, null);
}));
test('Alle KI-Dateien entfernen erhält Einstellungen außerhalb des KI-Ordners', () => fixture(async (m, folder) => {
  const settings = path.join(folder, 'normal-settings.json'); await fsp.writeFile(settings, 'keep');
  for (const name of ['runtime', 'cache', 'models']) { await fsp.mkdir(m.location(name)); await fsp.writeFile(m.location(name, 'owned.bin'), 'ai-data'); }
  await m.remove('all');
  assert.equal(fs.existsSync(m.root), false);
  assert.equal(await fsp.readFile(settings, 'utf8'), 'keep');
  await fsp.unlink(settings);
}));
test('Audio ohne gestartete KI wird nicht verarbeitet', () => fixture(async m => {
  await assert.rejects(m.convert(Buffer.alloc(3328).toString('base64')), /nicht bereit/);
  await assert.rejects(m.start('not-installed'), /zuerst installieren/);
}));
test('Downloads werden vor Installation mit SHA-256 geprüft', () => fixture(async m => {
  const data = Buffer.from('model-test');
  const server = http.createServer((req, res) => res.end(data));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const destination = m.location('model.bin');
  try {
    const spec = { url: `http://127.0.0.1:${server.address().port}`, sha256: '0'.repeat(64) };
    await assert.rejects(m.download(spec, destination, new AbortController().signal), /Prüfsumme/);
    assert.equal(fs.existsSync(destination), false); assert.equal(fs.existsSync(destination + '.part'), false);
    spec.sha256 = crypto.createHash('sha256').update(data).digest('hex');
    await m.download(spec, destination, new AbortController().signal);
    assert.deepEqual(await fsp.readFile(destination), data);
  } finally { await new Promise(resolve => server.close(resolve)); }
}));
test('Abgebrochene Downloads hinterlassen kein installiertes Modell', () => fixture(async m => {
  const server = http.createServer((req, res) => { res.write('partial'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const controller = new AbortController();
  const destination = m.location('cancel.bin');
  try {
    const pending = m.download({ url: `http://127.0.0.1:${server.address().port}`, sha256: '0'.repeat(64) }, destination, controller.signal);
    setTimeout(() => controller.abort(), 40);
    await assert.rejects(pending);
    assert.equal(fs.existsSync(destination), false); assert.equal(fs.existsSync(destination + '.part'), false);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}));

test('Studio-Paket hat 100 eindeutige echte Referenzen und eine getrennte GPU-Laufzeit',()=>fixture(async m=>{
  const pack=m.status().models.find(model=>model.id==='seed-vctk');
  const refs=require('../src/ai-voice-engine/seed-references.json').voices;
  assert.equal(pack.kind,'seed');assert.equal(pack.voices.length,100);
  assert.ok(pack.voices.every(voice=>Number.isFinite(voice.averagePitch)));
  assert.ok(Math.max(...pack.voices.map(voice=>voice.averagePitch))-Math.min(...pack.voices.map(voice=>voice.averagePitch))>12);
  assert.equal(new Set(refs.map(voice=>voice.speaker)).size,100);
  assert.equal(new Set(refs.map(voice=>voice.rawSha256)).size,100);
  assert.ok(refs.every(voice=>voice.rangeEnd-voice.rangeStart+1===voice.bytes));
  assert.equal(m.runtimeSupports(pack),false);
  await fsp.mkdir(m.location('runtime'),{recursive:true});await fsp.writeFile(m.location('runtime','ready.json'),'{}');
  assert.equal(m.runtimeSupports(pack),false,'CPU runtime must not satisfy the GPU requirement');
}));

test('Gezielte Sprachdownloads akzeptieren nur den bestätigten HTTP-Bereich',()=>fixture(async m=>{
  const data=Buffer.from('reference-data');let correct=false,seenRange='';
  const server=http.createServer((req,res)=>{seenRange=req.headers.range;if(correct){res.statusCode=206;res.setHeader('Content-Range',`bytes 100-${99+data.length}/1000`);}res.end(data);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const target=m.location('reference.bin');
  const spec={url:`http://127.0.0.1:${server.address().port}`,rangeStart:100,rangeEnd:99+data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')};
  try{
    await assert.rejects(m.download(spec,target,new AbortController().signal),/gezielten Download/);
    assert.equal(fs.existsSync(target),false);
    correct=true;await m.download(spec,target,new AbortController().signal);
    assert.equal(seenRange,`bytes=100-${99+data.length}`);assert.deepEqual(await fsp.readFile(target),data);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}));

test('Alle KI-Dateien entfernen räumt auch die aufgezeichnete abgebrochene Laufzeit auf',()=>fixture(async m=>{
  const temp=await fsp.mkdtemp(path.join(os.tmpdir(),'spai-'));
  await fsp.writeFile(path.join(temp,'owned-runtime.bin'),'ai');
  await fsp.writeFile(m.location('seed-temp-runtime.json'),JSON.stringify({directory:temp}));
  await m.remove('all');
  assert.equal(fs.existsSync(temp),false);assert.equal(fs.existsSync(m.root),false);
}));

test('Eine manipulierte Wiederherstellungsdatei kann keine fremden Ordner löschen',()=>fixture(async m=>{
  const other=await fsp.mkdtemp(path.join(os.tmpdir(),'unrelated-data-'));
  await fsp.writeFile(path.join(other,'keep.txt'),'keep');
  try{
    await fsp.writeFile(m.location('seed-temp-runtime.json'),JSON.stringify({directory:other}));
    await assert.rejects(m.remove('all'),/Ungültiger temporärer/);
    assert.equal(await fsp.readFile(path.join(other,'keep.txt'),'utf8'),'keep');
    await fsp.unlink(m.location('seed-temp-runtime.json'));
  }finally{await fsp.unlink(path.join(other,'keep.txt'));await fsp.rmdir(other);}
}));
