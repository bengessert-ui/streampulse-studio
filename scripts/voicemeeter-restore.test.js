const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

// Execute the shipped C# lease/restore logic with a fake mixer, never the user's mixer.
async function exercise(original, timeout, scenario = 'normal') {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-vm-test-'));
  const script = path.join(folder, 'bridge.ps1');
  const journal = path.join(folder, 'restore.txt');
  let source = fs.readFileSync(path.join(__dirname, '../src/voicemeeter-bridge.ps1'), 'utf8');
  source = source.replace(/ \[DllImport[^\n]+\n/g, '');
  source = source.replace('public static class StudioVoiceMeeter {', `public static class StudioVoiceMeeter {
 static float current=${original}; static float a1=1,a2=0,a3=1,m1=1,m2=0,m3=1; static string writes="";
 static int VBVMR_Login(){return 0;}
 static int VBVMR_Logout(){Console.WriteLine("STATE:"+current+" MONITOR:"+a1+","+a2+","+a3+" MICMON:"+m1+","+m2+","+m3+" WRITES:"+writes);return 0;}
 static int VBVMR_IsParametersDirty(){return 0;}
 static int VBVMR_GetParameterFloat(string name,out float value){switch(name){case "Strip[0].B1":value=current;break;case "Strip[1].B1":value=${scenario === 'missingCable' ? 0 : 1};break;case "Strip[0].A1":value=m1;break;case "Strip[0].A2":value=m2;break;case "Strip[0].A3":value=m3;break;case "Strip[1].A1":value=a1;break;case "Strip[1].A2":value=a2;break;case "Strip[1].A3":value=a3;break;default:throw new Exception("Unexpected parameter");}return 0;}
 static int VBVMR_SetParameterFloat(string name,float value){switch(name){case "Strip[0].B1":current=value;break;case "Strip[0].A1":m1=value;break;case "Strip[0].A2":m2=value;break;case "Strip[0].A3":m3=value;break;case "Strip[1].A1":a1=value;break;case "Strip[1].A2":a2=value;break;case "Strip[1].A3":a3=value;break;default:throw new Exception("Unexpected mutation");}writes+=name+":"+value+",";return 0;}
 static int VBVMR_GetParameterStringA(string name,StringBuilder value){value.Append(name=="Strip[0].device.name"?"Mikrofon K66":"CABLE Output");return 0;}
 `);
  fs.writeFileSync(script, source);
  source = source.replace('Console.WriteLine("READY");', 'Console.WriteLine("ACTIVE:"+current+","+a1+","+a2+","+a3+","+m1+","+m2+","+m3); Console.WriteLine("READY");');
  if (scenario === 'routeChanged') source = source.replace('if(line.Result!="pulse") break;', 'if(line.Result!="pulse") break; current=1;');
  if(scenario==='inspect'){
    source=source.replace('default:throw new Exception("Unexpected parameter");','default:value=0;return -1;');
    source=source.replace('static int VBVMR_SetParameterFloat(string name,float value){','static int VBVMR_SetParameterFloat(string name,float value){throw new Exception("Read-only inspection attempted a write");}\n static int UnusedSetter(string name,float value){');
    fs.writeFileSync(journal,'Strip[0].B1=0');
  }
  fs.writeFileSync(script, source);
  let output = '';
  try {
    const child = spawn('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DllPath', 'unused', '-JournalPath', journal, '-Strip', '0','-Mode',scenario==='inspect'?'inspect':'run'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let responded = false;
    child.stdout.on('data', data => { output += data; if (!timeout && !responded && output.includes('READY')) { responded = true; child.stdin.end(scenario === 'routeChanged' ? 'pulse\n' : 'stop\n'); } });
    child.stderr.on('data', data => { output += data; });
    await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => code ? reject(new Error(output)) : resolve()); });
    if(scenario==='inspect'){
      assert.match(output,/READY:INSPECT/);assert.doesNotMatch(output,/ERROR:|RESTORED/);
      const snapshot=JSON.parse(output.match(/STATE:(\{[^\r\n]+\})/)[1]);
      assert.equal(snapshot.strips[0].B1,1);assert.equal(snapshot.strips[1].A1,1);
      assert.equal(fs.readFileSync(journal,'utf8'),'Strip[0].B1=0');
      assert.match(output,/WRITES:\r?\n/);return output;
    }
    if (scenario === 'missingCable') { assert.match(output, /ERROR:CABLE Output liegt nicht auf B1/); assert.doesNotMatch(output, /WRITES:Strip/); return output; }
    assert.match(output, /READY/);
    assert.match(output, /ACTIVE:0,0,0,0,0,0,0/);
    if (scenario === 'routeChanged') assert.match(output, /ERROR:VoiceMeeter-Route waehrend der Sitzung geaendert/);
    else assert.doesNotMatch(output, /ERROR:/);
    assert.match(output, new RegExp('STATE:' + original));
    assert.match(output, /MONITOR:1,0,1/);
    assert.match(output, /MICMON:1,0,1/);
    assert.equal(fs.existsSync(journal), false);
    return output;
  } finally {
    for (const file of [script, journal]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
  }
}
test('native helper restores original B1 after normal stop', { skip: process.platform !== 'win32' }, async () => {
  assert.match(await exercise(1, false), /Strip\[0\]\.B1:1,/);
});
test('native helper preserves an originally disabled B1', { skip: process.platform !== 'win32' }, async () => {
  assert.doesNotMatch(await exercise(0, false), /Strip\[0\]\.B1:1,/);
});
test('native helper restores B1 when renderer lease expires', { skip: process.platform !== 'win32' }, async () => {
  assert.match(await exercise(1, true), /Strip\[0\]\.B1:1,/);
});
test('native helper rejects missing processed cable route without mutating the mixer', { skip: process.platform !== 'win32' }, async () => {
  await exercise(1, false, 'missingCable');
});
test('native helper ends session and restores monitoring when a raw route reappears', { skip: process.platform !== 'win32' }, async () => {
  await exercise(1, false, 'routeChanged');
});
test('inspection never writes routes or recovers/deletes an existing journal',{skip:process.platform!=='win32'},async()=>{
  await exercise(1,false,'inspect');
});
