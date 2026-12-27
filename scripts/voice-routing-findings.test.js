const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const window={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/voice-routing-ui.js'),'utf8'),{window,document:{getElementById:()=>null,addEventListener(){}},setInterval(){}});
const analyze=window.analyzeVoiceMeeterRoutes;
const snapshot={strips:[{index:0,device:'Mikrofon (K66)',B1:1,A1:0,A2:0,A3:0},{index:1,device:'CABLE Output (VB-Audio Virtual Cable)',B1:1,A1:1,A2:0,A3:0}]};
test('detects the observed parallel raw/processed Discord route and duplicate monitor',()=>{
  const findings=analyze(snapshot,{strip:0,monitor:true,mixer:false});
  assert.deepEqual(Array.from(findings,x=>x.code),['parallel-b1','cable-monitor']);
  assert.match(findings[0].text,/normale UND die veränderte Stimme/);
  assert.match(findings[1].text,/zweimal/);
});
test('monitor off still explains a live external cable monitor',()=>{
  const findings=analyze(snapshot,{strip:0,monitor:false,mixer:false});
  assert.match(findings.find(x=>x.code==='cable-monitor').text,/obwohl das Abhören in StreamPulse aus ist/);
});
test('confirmed temporary B1 routing has no parallel-voice findings',()=>{
  const routed=JSON.parse(JSON.stringify(snapshot));routed.strips[0].B1=0;routed.strips[1].A1=0;
  assert.equal(analyze(routed,{strip:0,monitor:false,mixer:true}).length,0);
});
test('missing cable route is not reported as a working B1 configuration',()=>{
  const changed=JSON.parse(JSON.stringify(snapshot));changed.strips[0].B1=0;changed.strips[1].B1=0;changed.strips[1].A1=0;
  assert.ok(analyze(changed,{strip:0,monitor:false,mixer:true}).some(x=>x.code==='cable-b1'));
});
test('restored default routes while stopped are informational when B1 mode is already selected',()=>{
  const findings=analyze(snapshot,{strip:0,monitor:true,mixer:true,active:false});
  assert.ok(findings.every(item=>item.level==='info'));
  assert.match(findings[0].text,/bereits ausgewählt/);
  const live=analyze(snapshot,{strip:0,monitor:true,mixer:true,active:true});
  assert.ok(live.every(item=>item.level!=='info'));
});
