const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const asar=require('@electron/asar');
const root=path.resolve(__dirname,'..');const pkg=require('../package.json');
const archive=path.join(root,'dist/win-unpacked/resources/app.asar');
const version=JSON.parse(asar.extractFile(archive,'package.json').toString()).version;
if(version!==pkg.version)throw Error('Wrong packaged version');
const checked=['public/voice-changer.js','public/ai-voice-worklet.js','public/ai-voices.js','public/voice-routing-ui.js',
  'public/lite.html','public/lite.css','public/lite.js','public/lite-audio.js','public/lite-controls.js','public/lite-controls.css','public/mode-switch.js',
  'public/popup.js','public/popup.css','public/overlay.js','public/overlay.css',
  'public/message-sound.js','public/message-timer.js','public/popup.html','public/overlay.html',
  'src/lite-mode.js','src/lite-controller.js','src/settings-manager.js','src/translator.js','src/twitch-client.js','src/main.js',
  'public/index.html','public/style.css','public/modern-ui.css','public/modern-studio.js','public/obs-widgets.html','public/mod-window.html','public/sound-engine.js','public/soundboard-pro.js','public/face-mediapipe-tracker.js','public/face-warp-gl.js','public/face-ar-core.js','public/face-filter-engine.js','public/face-cam.html','public/apps-hub.js','public/mediapipe/vision_bundle.mjs','public/mediapipe/face_landmarker.task','src/server.js','src/soundboard-manager.js','src/stats-manager.js','src/youtube-audio.js','src/voicemeeter-manager.js','src/audio-auto-config.js','src/camera-fix-manager.js','src/virtual-cam-bridge.js','src/apps-webview-preload.js',
  'src/ai-voice-manager.js','src/seed-installer.js','src/ai-voice-engine/seed_runtime.py','src/ai-voice-engine/seed-worker.py',
  'src/ai-voice-engine/seed-extract-source.py','src/ai-voice-engine/seed-files.json','src/ai-voice-engine/seed-references.json','src/voicemeeter-bridge.ps1'];
for(const file of checked)if(!asar.extractFile(archive,path.normalize(file)).equals(fs.readFileSync(path.join(root,file))))throw Error('Packaged file mismatch: '+file);
const members=asar.listPackage(archive).map(file=>file.replaceAll('\\','/'));
if(members.some(file=>file.includes('__pycache__')||file.startsWith('/research/')||file.endsWith('streampulse-vcam-helper.exe')))throw Error('Unexpected research/cache/helper-exe in release');
if(fs.existsSync(path.join(root,'dist/win-unpacked/resources/app.asar.unpacked/src/native/streampulse-vcam-helper.exe')))throw Error('Unexpected unpacked helper exe in release');
if(fs.existsSync(path.join(root,'dist/win-unpacked/resources/app.asar.unpacked/src/native/streampulse-vcam-helper.cs')))throw Error('Unexpected unpacked native cs in release');
const filename=`StreamPulse-Studio-Setup-${version}.exe`,data=fs.readFileSync(path.join(root,'dist',filename));
const sha512=crypto.createHash('sha512').update(data).digest('base64');
if(!fs.readFileSync(path.join(root,'dist/latest.yml'),'utf8').includes(sha512))throw Error('Update checksum mismatch');
const report={version,installerBytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex'),packagedFilesChecked:checked.length,verified:true};
fs.writeFileSync(path.join(root,'research/seed-vc/release-verification.json'),JSON.stringify(report,null,2));
console.log('RELEASE_OK',JSON.stringify(report));
