const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {spawnSync}=require('node:child_process');
const python=path.join(process.env.APPDATA||'','StreamPulse Studio/ai-voices/runtime/python.exe');
for(const scenario of ['long-path','traversal','symlink'])test(`engine source extraction: ${scenario}`,{skip:!fs.existsSync(python)},()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'sp-seed-zip-'));
  const archive=path.join(root,'source.zip'),dest=path.join(root,'output');
  const member=scenario==='long-path'?`${'a'.repeat(85)}/${'b'.repeat(85)}/${'c'.repeat(85)}/module.py`:scenario==='traversal'?'../escape.txt':'link';
  try{
    const make=spawnSync(python,['-c','import sys,zipfile;z=zipfile.ZipFile(sys.argv[1],"w");i=zipfile.ZipInfo(sys.argv[2]);i.create_system=3;i.external_attr=(0o120777 if sys.argv[3]=="symlink" else 0o100644)<<16;z.writestr(i,b"verified-source");z.close()',archive,member,scenario],{windowsHide:true,encoding:'utf8'});
    assert.equal(make.status,0,make.stderr);
    const extract=spawnSync(python,[path.resolve(__dirname,'../src/ai-voice-engine/seed-extract-source.py'),archive,dest],{windowsHide:true,encoding:'utf8'});
    if(scenario==='long-path'){
      assert.equal(extract.status,0,extract.stderr);assert.equal(fs.readFileSync(path.join(dest,member),'utf8'),'verified-source');
    }else{assert.notEqual(extract.status,0);assert.equal(fs.existsSync(path.join(root,'escape.txt')),false);assert.match(extract.stderr,scenario==='traversal'?/Unsafe archive path/:/links are not allowed/);}
  }finally{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});}
});
