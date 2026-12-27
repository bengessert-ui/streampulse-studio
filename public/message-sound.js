/* Short local notification sounds. No downloads, microphone or system mixer changes. */
const MESSAGE_SOUNDS = Object.freeze({
  pop: 'Sanfter Hinweis',
  chime: 'Glocke',
  arcade: 'Spielkonsole',
  click: 'Kurzer Klick',
  ping: 'Discord-Ping',
  crystal: 'Kristall-Klang',
  bubble: 'Wasser-Blase',
  wooden: 'Holz-Klopf',
  sonar: 'Sonar-Echo',
  coin: 'Münze / Level-Up',
  softbell: 'Sanfte Klingel',
  sparkle: 'Funken-Akkord'
});
const toneCache = new Map();
function createMessageTone(type='pop') {
  if(!Object.hasOwn(MESSAGE_SOUNDS,type))type='pop';
  if(toneCache.has(type))return toneCache.get(type);
  const rate=24000;
  const durations={
    pop:.13,chime:.36,arcade:.21,click:.065,
    ping:.24,crystal:.32,bubble:.17,wooden:.09,
    sonar:.34,coin:.26,softbell:.30,sparkle:.33
  };
  const duration=durations[type]||.13,count=Math.ceil(rate*duration);
  const bytes=new Uint8Array(44+count*2),view=new DataView(bytes.buffer);
  const text=(offset,value)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
  text(0,'RIFF');view.setUint32(4,bytes.length-8,true);text(8,'WAVE');text(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  text(36,'data');view.setUint32(40,count*2,true);
  let phase=0,phase2=0;
  for(let i=0;i<count;i++){
    const t=i/rate,progress=t/duration;
    let frequency=360+260*progress,freq2=0,wave=0,envelope=Math.min(1,t/.008)*Math.pow(1-progress,2);
    if(type==='chime'){frequency=t<.15?587.33:880;}
    else if(type==='arcade'){frequency=t<.075?440:t<.14?660:880;}
    else if(type==='click'){frequency=1500;}
    else if(type==='ping'){
      const hit=t<.10?t:t-.10;
      frequency=t<.10?698.46:1046.5;
      envelope=Math.min(1,hit/.005)*Math.pow(Math.max(0,1-hit/.14),2.2);
    }else if(type==='crystal'){
      frequency=t<.10?1046.5:t<.20?1318.5:1568;
      freq2=frequency*2;
      envelope=Math.min(1,t/.006)*Math.pow(1-progress,1.7);
    }else if(type==='bubble'){
      frequency=280+580*Math.pow(progress,1.4);
      envelope=Math.sin(Math.PI*Math.min(1,progress))*Math.pow(1-progress,.6);
    }else if(type==='wooden'){
      frequency=480-160*progress;
      freq2=960-240*progress;
      envelope=Math.min(1,t/.003)*Math.pow(1-progress,3.2);
    }else if(type==='sonar'){
      frequency=420;
      freq2=840;
      envelope=Math.min(1,t/.012)*Math.pow(1-progress,1.6);
    }else if(type==='coin'){
      frequency=t<.075?987.77:1318.51;
      envelope=Math.min(1,t/.004)*Math.pow(1-progress,1.8);
    }else if(type==='softbell'){
      frequency=523.25;
      freq2=783.99;
      envelope=Math.min(1,t/.01)*Math.pow(1-progress,1.9);
    }else if(type==='sparkle'){
      frequency=t<.11?783.99:t<.22?987.77:1174.66;
      freq2=frequency*1.5;
      envelope=Math.min(1,t/.007)*Math.pow(1-progress,1.65);
    }
    phase+=2*Math.PI*frequency/rate;
    if(freq2)phase2+=2*Math.PI*freq2/rate;
    if(type==='arcade')wave=2/Math.PI*Math.asin(Math.sin(phase));
    else if(freq2)wave=Math.sin(phase)*.72+Math.sin(phase2)*.28;
    else wave=Math.sin(phase);
    view.setInt16(44+i*2,Math.round(wave*envelope*.28*32767),true);
  }
  toneCache.set(type,bytes);return bytes;
}
function resolveMessageSoundSink(settings){
  return (settings&&settings.popupSoundAudioDeviceId)||((settings&&settings.audioDeviceId)||'default');
}
class MessageSoundPlayer {
  constructor({settings,createAudio=url=>new Audio(url),createUrl=blob=>URL.createObjectURL(blob),revokeUrl=url=>URL.revokeObjectURL(url),failed=()=>{}}){
    Object.assign(this,{settings,createAudio,createUrl,revokeUrl,failed});this.current=null;
  }
  stop(){const token=this.current;if(!token)return;token.cancelled=true;token.audio?.pause();token.finish?.();}
  update(){
    const token=this.current;if(!token)return;const settings=this.settings();
    if((!settings.popupSoundEnabled&&!token.preview)||resolveMessageSoundSink(settings)!==token.sink){this.stop();return;}
    if(token.audio)token.audio.volume=Math.max(0,Math.min(1,Number(settings.popupSoundVolume??40)/100));
  }
  async play({preview=false}={}){
    const settings=this.settings();
    if(!preview&&!settings.popupSoundEnabled)return false;
    const volume=Math.max(0,Math.min(1,Number(settings.popupSoundVolume??40)/100));
    if(volume===0)return false;
    this.stop();
    const token={cancelled:false,preview,sink:resolveMessageSoundSink(settings)};this.current=token;
    try{
      token.url=this.createUrl(new Blob([createMessageTone(settings.popupSoundType)],{type:'audio/wav'}));
      token.audio=this.createAudio(token.url);token.audio.volume=0;
      const finished=new Promise(resolve=>{token.finish=resolve;token.audio.onended=resolve;token.audio.onerror=()=>{this.failed('Der Nachrichtenton konnte nicht abgespielt werden.');resolve();};});
      if(token.sink!=='default'&&!token.audio.setSinkId)throw Error('Bitte die StreamPulse-App öffnen, um das gewählte Audiogerät zu verwenden.');
      try{if(token.audio.setSinkId)await token.audio.setSinkId(token.sink);}catch{throw Error('Das gewählte Audiogerät ist nicht verfügbar. Bitte ein angeschlossenes Gerät auswählen.');}
      if(token.cancelled)return false;
      token.audio.volume=volume;await token.audio.play();
      token.timeout=setTimeout(()=>token.finish(),2000);await finished;return !token.cancelled;
    }catch(error){if(!token.cancelled)this.failed(error.message);return false;}
    finally{
      clearTimeout(token.timeout);if(token.audio){token.audio.pause();token.audio.onended=null;token.audio.onerror=null;}
      if(token.url)this.revokeUrl(token.url);if(this.current===token)this.current=null;
    }
  }
}
if(typeof module!=='undefined')module.exports={MESSAGE_SOUNDS,createMessageTone,resolveMessageSoundSink,MessageSoundPlayer};
else Object.assign(window,{MESSAGE_SOUNDS,createMessageTone,resolveMessageSoundSink,MessageSoundPlayer});
