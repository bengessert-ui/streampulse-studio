// Read-only smoke test of the packaged VoiceMeeter helper. Never starts a session.
const {app}=require('electron');const fs=require('node:fs');const path=require('node:path');
app.setName('StreamPulse Routing Inspection Verification');
app.whenReady().then(async()=>{
  try{
    const archive=path.resolve(__dirname,'../dist/win-unpacked/resources/app.asar');
    const {VoiceMeeterManager}=require(path.join(archive,'src/voicemeeter-manager.js'));
    const profile=path.join(process.env.APPDATA,'StreamPulse Studio'),journal=path.join(profile,'voicemeeter-restore.txt');
    const readJournal=()=>fs.existsSync(journal)?fs.readFileSync(journal,'utf8'):null;
    const before=readJournal();const manager=new VoiceMeeterManager({userData:profile});
    const snapshot=await manager.inspect();
    if(readJournal()!==before)throw Error('Routing journal changed during the read-only check or by concurrent user activity');
    if(manager.session!==null||snapshot.strips.length!==3)throw Error('Unexpected routing inspection state');
    const report={version:JSON.parse(fs.readFileSync(path.join(archive,'package.json'),'utf8')).version,readOnly:true,journalUnchanged:true,strips:snapshot.strips};
    fs.writeFileSync(path.join(__dirname,'../research/seed-vc/routing-inspection-release.json'),JSON.stringify(report,null,2));
    console.log('PACKAGED_ROUTING_INSPECTION_OK',JSON.stringify(report));
  }catch(error){console.error(error);process.exitCode=1;}
  finally{app.exit(process.exitCode||0);}
});
