const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { VoiceMeeterManager } = require('../src/voicemeeter-manager');

function harness(fail = false) {
  const calls = [];
  const restored = [];
  const manager = new VoiceMeeterManager({ userData: 'test-profile', exists: () => true, spawnProcess: (exe, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter();
    child.stdin.write = data => calls.push(data);
    child.stdin.end = () => { restored.push(true); queueMicrotask(() => child.emit('close', 0)); };
    calls.push({ exe, args, options });
    queueMicrotask(() => {
      if(args[args.indexOf('-Mode')+1]==='inspect'){
        child.stdout.emit('data','STATE:'+JSON.stringify({strips:[{index:0,deviceBase64:Buffer.from('Mikrofon (K66)').toString('base64'),B1:1,A1:0,A2:0,A3:0}]})+'\nREADY:INSPECT\n');
        queueMicrotask(()=>child.emit('close',0));
      }else child.stdout.emit('data', fail ? 'ERROR:Keine Mikrofonspur\n' : 'READY\n');
    });
    return child;
  } });
  return { manager, calls, restored };
}
test('opted-in session uses only selected strip and restores before stop completes', async () => {
  const h = harness();
  const token = await h.manager.start(0);
  h.manager.pulse(token);
  assert.equal(h.calls[0].options.windowsHide, true);
  assert.equal(h.calls[0].args[h.calls[0].args.indexOf('-Strip') + 1], '0');
  assert.equal(h.calls[1], 'pulse\n');
  await h.manager.stop(token);
  assert.equal(h.restored.length, 1);
  assert.equal(h.manager.session, null);
});
test('failed start waits for rollback and leaves no active session', async () => {
  const h = harness(true);
  await assert.rejects(h.manager.start(0), /Keine Mikrofonspur/);
  assert.equal(h.restored.length, 1);
  assert.equal(h.manager.session, null);
});
test('unrelated session cannot change or stop routing', async () => {
  const h = harness(); const token = await h.manager.start(0);
  assert.throws(() => h.manager.pulse('wrong'), /nicht mehr aktiv/);
  await assert.rejects(h.manager.stop('wrong'), /Ungültige/);
  assert.equal(h.restored.length, 0);
  await h.manager.stop(token);
});
test('duplicate start and invalid strips do not launch additional helpers', async () => {
  const h = harness();
  await assert.rejects(h.manager.start(3), /Mikrofonspur/);
  const token = await h.manager.start(0);
  await assert.rejects(h.manager.start(1), /bereits aktiv/);
  assert.equal(h.calls.length, 1);
  await h.manager.stop(token);
});
test('read-only inspection preserves an existing routing session',async()=>{
  const h=harness(),session={token:'existing-session'};h.manager.session=session;
  const snapshot=await h.manager.inspect();
  assert.equal(snapshot.strips[0].device,'Mikrofon (K66)');assert.equal(snapshot.strips[0].B1,1);
  assert.equal(snapshot.sessionActive,true);assert.equal(h.manager.session,session);
  assert.equal(h.calls.length,1);assert.equal(h.restored.length,0);
  assert.equal(h.calls[0].args[h.calls[0].args.indexOf('-Mode')+1],'inspect');
  h.manager.session=null;
});
