const {test}=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');
const {createMessageTone,MESSAGE_SOUNDS,MessageSoundPlayer}=require('../public/message-sound');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(overrides={}){
  const settings={popupSoundEnabled:true,popupSoundType:'pop',popupSoundVolume:35,audioDeviceId:'headphones'},audios=[],errors=[],revoked=[];
  const sound=new MessageSoundPlayer({settings:()=>settings,createUrl:()=> 'blob:tone',revokeUrl:url=>revoked.push(url),failed:error=>errors.push(error),createAudio:()=>{const audio={async setSinkId(sink){this.sink=sink;},async play(){this.played=true;},pause(){this.paused=true;}};audios.push(audio);return audio;},...overrides});return{sound,settings,audios,errors,revoked};
}
test('All twelve selectable sounds are distinct, short local WAV files with bounded samples',()=>{
  const hashes=new Set();for(const type of Object.keys(MESSAGE_SOUNDS)){
    const bytes=createMessageTone(type),buffer=Buffer.from(bytes);assert.equal(buffer.toString('ascii',0,4),'RIFF');assert.equal(buffer.toString('ascii',8,12),'WAVE');assert.equal(buffer.readUInt32LE(24),24000);assert.ok(bytes.length>1000&&bytes.length<24000);
    let peak=0;for(let i=44;i<bytes.length;i+=2)peak=Math.max(peak,Math.abs(buffer.readInt16LE(i)));assert.ok(peak>1000&&peak<12000);hashes.add(crypto.createHash('sha256').update(bytes).digest('hex'));
  }assert.equal(hashes.size,12);
});
test('Dedicated popupSoundAudioDeviceId routes message sound separately from TTS audioDeviceId',async()=>{
  const f=fixture();
  f.settings.audioDeviceId='tts-headset';
  f.settings.popupSoundAudioDeviceId='sound-speakers';
  const done=f.sound.play();await turn();
  assert.equal(f.audios[0].sink,'sound-speakers');
  assert.equal(f.audios[0].played,true);
  f.audios[0].onended();assert.equal(await done,true);
});
test('Live notification playback respects its switch, zero volume and explicit preview',async()=>{
  const f=fixture();f.settings.popupSoundEnabled=false;assert.equal(await f.sound.play(),false);assert.equal(f.audios.length,0);
  const preview=f.sound.play({preview:true});await turn();assert.equal(f.audios[0].sink,'headphones');assert.equal(f.audios[0].volume,.35);assert.equal(f.audios[0].played,true);f.audios[0].onended();assert.equal(await preview,true);assert.equal(f.settings.popupSoundEnabled,false);assert.equal(f.revoked.length,1);
  f.settings.popupSoundVolume=0;assert.equal(await f.sound.play({preview:true}),false);assert.equal(f.audios.length,1);
});
test('A missing selected output never falls back to the default speakers',async()=>{
  let played=false;const f=fixture({createAudio:()=>({async setSinkId(){throw Error('missing');},async play(){played=true;},pause(){}})});
  assert.equal(await f.sound.play(),false);assert.equal(played,false);assert.match(f.errors[0],/Audiogerät ist nicht verfügbar/);assert.equal(f.sound.current,null);
});
test('Disabling notifications or changing the output cancels late playback',async()=>{
  let release;const audio={async setSinkId(){await new Promise(resolve=>release=resolve);},async play(){this.played=true;},pause(){this.paused=true;}};
  const f=fixture({createAudio:()=>audio});const pending=f.sound.play();await turn();f.settings.popupSoundEnabled=false;f.sound.update();release();assert.equal(await pending,false);assert.equal(audio.played,undefined);assert.equal(audio.paused,true);
});
