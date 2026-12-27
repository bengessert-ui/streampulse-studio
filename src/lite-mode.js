// A separate, reversible profile: entering Lite never overwrites Studio options.
const LITE_VOICES=[
  'de-DE-KatjaNeural','de-DE-ConradNeural','de-DE-AmalaNeural','de-DE-KillianNeural',
  'de-DE-FlorianMultilingualNeural','de-DE-SeraphinaMultilingualNeural',
  'de-DE-MajaNeural','de-DE-KasperNeural','de-DE-LouisaNeural','de-DE-RalfNeural',
  'de-AT-IngridNeural','de-AT-JonasNeural','de-CH-LeniNeural','de-CH-JanNeural'
];
const LITE_SOUND_TYPES=['pop','chime','arcade','click','ping','crystal','bubble','wooden','sonar','coin','softbell','sparkle'];
const LITE_DEFAULTS={
  channel:'',ttsEnabled:true,volume:75,voice:'de-DE-KatjaNeural',rate:0,readUsername:false,
  popupSoundEnabled:false,popupSoundType:'pop',popupSoundVolume:40,popupSoundAudioDeviceId:'',
  popupEnabled:true,popupDuration:7,popupPosition:'top-right',popupWidth:410,popupHeight:560,
  overlayWidth:440,overlayHeight:640,overlayAlwaysOnTop:true,
  overlayOuterBorderWidth:0,overlayBgOpacity:0,overlayOuterGlow:0
};
// Appearance belongs to the Lite profile too; Studio's design is never replaced.
const DESIGN_DEFAULTS={
  popupUseGradient:false,popupGlowStrength:0,popupBorderWidth:1,popupFontSize:18,popupMaxCount:3,
  popupBorderColor:'#34434e',popupUseUserColorBorder:false,popupBgColor:'#191e26',popupBgColor2:'#253c39',popupBgOpacity:96,
  popupTextColor:'#edf2f5',popupAccentColor:'#72e2c2',popupFontFamily:'Segoe UI',popupBorderRadius:12,
  popupShowOriginal:true,popupShowUsername:true,popupShowTime:true,popupShowTimerBar:true,popupClickThrough:true,
  overlayClickThrough:false,overlayTopbarMode:'hover',overlayBubbleUseUserColor:false,overlayBubbleBorderWidth:0,
  overlayBubbleBorderColor:'#34434e',overlayAccentColor:'#72e2c2',overlayBgColor:'#101318',overlayOuterBorderColor:'#72e2c2',
  overlayFontSize:18,overlayTextColor:'#f1f4fb',overlayBubbleBgColor:'#121622',overlayBubbleBgOpacity:88,
  overlayTextShadow:'soft',overlayFontFamily:'Segoe UI',overlayMessageGap:8,overlayBorderRadius:12,
  overlayShowOriginal:true,overlayShowUsername:true,overlayShowTimestamp:false,overlayAutoHide:0,
  overlayDirection:'bottom-up',overlayMaxMessages:25
};
Object.assign(LITE_DEFAULTS,DESIGN_DEFAULTS,{audioDeviceId:'default',popupSoundAudioDeviceId:''});
const PROFILE_KEYS=new Set([...Object.keys(LITE_DEFAULTS),'audioDeviceId','popupSoundAudioDeviceId','overlayX','overlayY','overlayWidth','overlayHeight','overlayAlwaysOnTop','overlayOuterBorderWidth','overlayBgOpacity','overlayOuterGlow','popupCustomX','popupCustomY','popupUseCustomPos','popupWidth','popupHeight','popupDisplayIndex']);
function effectiveSettings(raw){
  if(!raw.liteMode)return raw;
  const p={...LITE_DEFAULTS,...raw.liteSettings};
  return {...raw,...p,liteMode:true,joinedChannels:p.channel?[p.channel]:[],activeChatTab:p.channel,
    translateEnabled:true,targetLanguage:'de',translateMode:'auto_de',ignoredLanguages:[],readTranslatedOnly:true,
    ttsActiveChannelOnly:true,ttsDisabledChannels:[],ttsAllowedRoles:'all',ttsChannelPointsOnly:false,
    botEnabled:false,botTimersEnabled:false,soundboardEnabled:false,soundboardChatTriggersEnabled:false,
    obsEnabled:false,obsAutoConnect:false,hotkeysEnabled:false,activitySoundsEnabled:false,
    voiceChangerEnabled:false,voiceChangerAiEnabled:false,showStreamInApp:false,appUiSounds:false,
    authOAuthToken:'',authUsername:'',rate:Number(p.rate)||0,pitch:0,emotes7tv:false,emotesBttv:false,emotesFfz:false,emotesTwitch:false,
    audioDeviceId:p.audioDeviceId||'default',
    popupSoundAudioDeviceId:p.popupSoundAudioDeviceId||'',
    popupStyle:'minimal_pill',popupAnimation:'fade',popupShowTranslation:true,popupShowBadges:true,popupShowAvatar:false,
    overlayTheme:'dark_glass',overlayShowTranslation:true,overlayShowBadges:true,overlayAnimation:'fade'};
}
function routeProfilePatch(raw,patch){
  if(!raw.liteMode||Object.hasOwn(patch,'liteMode'))return patch;
  const rest={...patch},profile={...(raw.liteSettings||{}),...(patch.liteSettings||{})};
  let touched=Object.hasOwn(patch,'liteSettings');
  for(const key of PROFILE_KEYS)if(Object.hasOwn(rest,key)){profile[key]=rest[key];delete rest[key];touched=true;}
  return touched?{...rest,liteSettings:profile}:rest;
}
const THEME_PRESETS={
  mint:{bg:'#122126',bg2:'#1b3833',border:'#72e2c2',accent:'#72e2c2',text:'#edf7f5',opacity:94,borderWidth:1,glow:10,gradient:true},
  violet:{bg:'#17132a',bg2:'#281b48',border:'#a970ff',accent:'#c4b5fd',text:'#f5f0ff',opacity:94,borderWidth:1,glow:12,gradient:true},
  oled:{bg:'#000000',bg2:'#090b10',border:'#2a333e',accent:'#72e2c2',text:'#ffffff',opacity:100,borderWidth:1,glow:0,gradient:false},
  gold:{bg:'#1c1813',bg2:'#2d2215',border:'#f59e0b',accent:'#fbbf24',text:'#fffbeb',opacity:95,borderWidth:1,glow:8,gradient:true}
};
function sanitizeLiteProfile(input={}){
  const result={};
  if(Object.hasOwn(input,'designPreset')){
    const match=/^(popup|overlay)-(text|box|mint|violet|oled|gold|reset)$/.exec(String(input.designPreset));
    if(!match)throw Error('Unbekannte Designvorlage.');
    const [,target,preset]=match;
    if(preset==='reset'){
      for(const [key,value] of Object.entries(LITE_DEFAULTS))if(key.startsWith(target)&&!['popupEnabled','popupDuration','overlayAutoHide','popupSoundEnabled','popupSoundType','popupSoundVolume','popupSoundAudioDeviceId','popupCustomX','popupCustomY'].includes(key))result[key]=value;
    }else if(THEME_PRESETS[preset]){
      const t=THEME_PRESETS[preset];
      if(target==='popup')Object.assign(result,{popupBgColor:t.bg,popupBgColor2:t.bg2,popupBgOpacity:t.opacity,popupBorderColor:t.border,popupBorderWidth:t.borderWidth,popupGlowStrength:t.glow,popupTextColor:t.text,popupAccentColor:t.accent,popupUseGradient:t.gradient,popupShowTimerBar:true});
      else Object.assign(result,{overlayBgOpacity:0,overlayOuterBorderWidth:0,overlayOuterGlow:0,overlayBubbleBgColor:t.bg,overlayBubbleBgOpacity:t.opacity,overlayBubbleBorderColor:t.border,overlayBubbleBorderWidth:t.borderWidth,overlayTextColor:t.text,overlayAccentColor:t.accent});
    }else if(target==='popup')Object.assign(result,{popupBgOpacity:preset==='text'?0:96,popupBorderWidth:preset==='text'?0:1,popupGlowStrength:0,popupShowTimerBar:preset!=='text',popupUseGradient:false});
    else Object.assign(result,{overlayBgOpacity:0,overlayOuterBorderWidth:0,overlayOuterGlow:0,overlayBubbleBgOpacity:preset==='text'?0:88,overlayBubbleBorderWidth:preset==='text'?0:1});
  }
  if(Object.hasOwn(input,'channel')){
    const channel=String(input.channel).trim().toLowerCase().replace(/^(?:https?:\/\/)?(?:www\.)?twitch\.tv\//,'').replace(/^[#@]+/,'').split(/[/?#]/)[0];
    if(channel&&!/^[a-z0-9_]{1,25}$/.test(channel))throw Error('Bitte einen gültigen Twitch-Kanalnamen eingeben.');
    result.channel=channel;
  }
  const booleans=['ttsEnabled','popupEnabled','popupSoundEnabled','readUsername',...Object.keys(DESIGN_DEFAULTS).filter(key=>typeof DESIGN_DEFAULTS[key]==='boolean')];
  for(const key of booleans)if(Object.hasOwn(input,key)){if(typeof input[key]!=='boolean')throw Error('Ungültige Lite-Einstellung.');result[key]=input[key];}
  if(Object.hasOwn(input,'volume')){
    const value=Number(input.volume);
    if(!Number.isFinite(value))throw Error('Ungültige Lautstärke.');
    result.volume=Math.max(0,Math.min(100,value));
  }
  if(Object.hasOwn(input,'voice')){if(!LITE_VOICES.includes(input.voice))throw Error('Unbekannte Stimme.');result.voice=input.voice;}
  for(const key of Object.keys(DESIGN_DEFAULTS).filter(key=>/Color2?$/.test(key))){
    if(!Object.hasOwn(input,key))continue;
    if(typeof input[key]!=='string'||!/^#[\da-f]{6}$/i.test(input[key]))throw Error('Ungültige Farbe.');
    result[key]=input[key];
  }
  const ranges={rate:[-25,50],popupSoundVolume:[0,100],popupBgOpacity:[0,100],popupGlowStrength:[0,40],popupBorderWidth:[0,8],popupFontSize:[10,48],popupMaxCount:[1,8],popupBorderRadius:[0,40],popupDuration:[2,120],popupWidth:[260,1000],popupHeight:[180,1200],
    overlayBgOpacity:[0,100],overlayOuterBorderWidth:[0,8],overlayOuterGlow:[0,40],overlayFontSize:[10,48],overlayBubbleBgOpacity:[0,100],overlayBubbleBorderWidth:[0,8],overlayMessageGap:[0,32],overlayBorderRadius:[0,40],overlayAutoHide:[0,300],overlayMaxMessages:[1,100],overlayWidth:[240,1200],overlayHeight:[180,1400]};
  for(const [key,[min,max]] of Object.entries(ranges))if(Object.hasOwn(input,key)){
    if(!['number','string'].includes(typeof input[key])||!Number.isFinite(Number(input[key])))throw Error('Ungültiger Zahlenwert.');
    result[key]=Math.round(Math.max(min,Math.min(max,Number(input[key]))));
  }
  const fonts=['Segoe UI','Arial','Verdana','Georgia','Courier New','Inter'];
  const choices={popupSoundType:LITE_SOUND_TYPES,popupFontFamily:fonts,overlayFontFamily:fonts,popupPosition:['top-left','top-right','bottom-left','bottom-right','custom'],overlayTextShadow:['none','soft','strong'],overlayTopbarMode:['hover','hidden','visible'],overlayDirection:['bottom-up','top-down']};
  for(const [key,values] of Object.entries(choices))if(Object.hasOwn(input,key)){
    if(!values.includes(input[key]))throw Error('Unbekannte Darstellung.');result[key]=input[key];
  }
  if(Object.hasOwn(input,'audioDeviceId')){
    if(typeof input.audioDeviceId!=='string'||input.audioDeviceId.length>1024||/[\x00-\x1f]/.test(input.audioDeviceId))throw Error('Ungültige Audioausgabe.');
    result.audioDeviceId=input.audioDeviceId||'default';
  }
  if(Object.hasOwn(input,'popupSoundAudioDeviceId')){
    if(typeof input.popupSoundAudioDeviceId!=='string'||input.popupSoundAudioDeviceId.length>1024||/[\x00-\x1f]/.test(input.popupSoundAudioDeviceId))throw Error('Ungültige Ton-Audioausgabe.');
    result.popupSoundAudioDeviceId=input.popupSoundAudioDeviceId||'';
  }
  return result;
}
module.exports={LITE_DEFAULTS,LITE_VOICES,PROFILE_KEYS,effectiveSettings,routeProfilePatch,sanitizeLiteProfile};
