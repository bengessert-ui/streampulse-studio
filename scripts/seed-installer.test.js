const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs/promises');const path=require('node:path');const os=require('node:os');
const {installSeed}=require('../src/seed-installer');
for(const canceled of [false,true])test(`GPU installer cleans short temporary runtime after ${canceled?'cancellation':'pip failure'}`,async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sp-seed-test-'));
  const staging=path.join(root,'a-deliberately-long-managed-installation-directory','staging');await fs.mkdir(staging,{recursive:true});
  let temp,python;
  const manager={state:{},location:(...parts)=>path.join(root,...parts),
    assertOwned:async destination=>{assert.ok(destination.startsWith(root+path.sep));return destination;},
    removeOwned:async destination=>{assert.ok(destination.startsWith(root+path.sep));await fs.rm(destination,{recursive:true,force:true});},
    command:async(exe)=>{if(exe==='nvidia-smi')return;python=exe;throw canceled?new DOMException('Canceled','AbortError'):Error('pip failure');},
    download:async(spec,file)=>fs.writeFile(file,'fixture'),
    extract:async(archive,destination)=>{await fs.mkdir(destination,{recursive:true});if(archive.endsWith('python.zip')){temp=destination;await fs.writeFile(path.join(temp,'python311._pth'),'python311.zip\n.\n');}}
  };
  try{
    await assert.rejects(installSeed(manager,staging,root,new AbortController().signal,{},{}),canceled?/Canceled/:/pip failure/);
    assert.ok(temp);assert.equal(path.dirname(temp),path.resolve(os.tmpdir()));
    assert.ok(path.basename(temp).startsWith('spai-'));
    assert.ok(!python.startsWith('\\\\?\\'),'pip must receive a normal short executable path');
    await assert.rejects(fs.stat(temp),{code:'ENOENT'});
  }finally{
    const resolved=path.resolve(root);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));
    await fs.rm(resolved,{recursive:true,force:true});
  }
});
