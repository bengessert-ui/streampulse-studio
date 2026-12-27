const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./lite-fixture');
app.setName('StreamPulse Lite UI Verification');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  const f = fixture({ liteMode: true, liteSettings: { channel: 'lite_channel', ttsEnabled: false } });
  const windows = [];
  const out = path.resolve(__dirname, '../dist');
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ show: false, width: 1280, height: 1000, webPreferences: { backgroundThrottling: false } }); windows.push(win);
  win.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !/^(http|ws):\/\/127\.0\.0\.1:/.test(details.url) && !details.url.startsWith('devtools:') }));
  async function waitFor(window, expression) {
    for (let i = 0; i < 150; i++) { if (await window.webContents.executeJavaScript(`Boolean(${expression})`)) return; await delay(30); }
    throw Error('UI timeout: ' + expression);
  }
  async function capture(window, name) {
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    await delay(100);
    fs.writeFileSync(path.join(out, name), (await window.webContents.capturePage()).toPNG());
  }
  try {
    const port = await f.startServer(0), base = `http://127.0.0.1:${port}`;
    const pkgVersion = require('../package.json').version;
    await win.loadURL(base + '/lite.html');
    await waitFor(win, `document.getElementById('version').textContent.includes(${JSON.stringify(pkgVersion)})`);
    for (const [page, width, height] of [['overlay.html', 480, 640], ['popup.html', 480, 640]]) {
      const extra = new BrowserWindow({ show: false, width, height, webPreferences: { backgroundThrottling: false } }); windows.push(extra);
      await extra.loadURL(base + '/' + page); await delay(200);
    }
    const samples = [
      ['Sakura', 'ja', 'こんばんは！今日はどんなゲームをしますか？', 'Guten Abend! Welches Spiel spielst du heute?'],
      ['Alex', 'en', 'The stream looks amazing. Greetings from London!', 'Der Stream sieht toll aus. Grüße aus London!'],
      ['Lucía', 'es', 'Es increíble lo bien que se ve todo.', 'Es ist unglaublich, wie gut alles aussieht.'],
      ['Noura', 'ar', 'مرحباً بالجميع! استمتعوا بالبث', 'Hallo zusammen! Viel Spaß beim Stream.']
    ];
    const emit = (id, username, sourceLang, originalText, translatedText) => f.twitch.emit('chatMessage', { id, channel: f.settings.get().channel, username, originalText, translatedText, sourceLang, detectedLang: sourceLang, isTranslated: true, wasTranslated: true, timestamp: new Date().toISOString() });
    samples.forEach((sample, index) => emit('demo-' + index, ...sample));
    await waitFor(win, `document.querySelectorAll('.chat-message').length === 4`);
    await waitFor(windows[1], `document.querySelectorAll('[data-msg-id]').length >= 4`);
    await waitFor(windows[2], `document.querySelectorAll('.popup-card').length === 3 && document.getElementById('popupStack').textContent.includes('Noura')`);
    const popupText = await windows[2].webContents.executeJavaScript(`document.getElementById('popupStack').textContent`);
    if (!popupText.includes('Lucía') || popupText.includes('Sakura')) throw Error('Popup limit removed a newer message');
    const overview = await win.webContents.executeJavaScript(`({ scripts: [...document.scripts].map(s=>s.src), text: document.getElementById('messages').textContent, scrollWidth:document.documentElement.scrollWidth, width:innerWidth })`);
    if (overview.scripts.some(src => /voice-changer|app\.js|ai-voices/.test(src))) throw Error('Studio renderer loaded in Lite');
    if (!overview.text.includes('Es ist unglaublich') || overview.scrollWidth > overview.width) throw Error('Translation/layout failed');
    await capture(win, 'qa-lite-desktop.png');
    await capture(windows[1], 'qa-lite-overlay.png');
    await capture(windows[2], 'qa-lite-popup.png');
    await win.webContents.executeJavaScript(`window.qaAudios=[];window.Audio=class{constructor(){qaAudios.push(this)} async play(){this.started=true} pause(){this.paused=true}}; document.getElementById('ttsEnabled').click();`);
    await waitFor(win, `document.getElementById('ttsEnabled').checked`); await delay(100);
    emit('speech', 'VoiceTest', 'en', 'Only one voice should read this.', 'Diese Nachricht wird genau einmal vorgelesen.');
    await waitFor(win, `window.qaAudios?.[0]?.started`);
    await win.webContents.executeJavaScript(`document.getElementById('ttsEnabled').click()`);
    await waitFor(win, `window.qaAudios[0].paused && document.getElementById('queueStatus').textContent.includes('ausgeschaltet')`);
    await win.webContents.executeJavaScript(`document.getElementById('channel').value='https://twitch.tv/another_channel'; document.getElementById('connectForm').requestSubmit()`);
    await waitFor(win, `document.getElementById('chatHeading').textContent === '#another_channel'`);
    if (await win.webContents.executeJavaScript(`document.querySelectorAll('.chat-message').length`)) throw Error('Channel change kept old chat');
    emit('injection', 'Safe', 'de', '<img src=x onerror=alert(1)>', '<img src=x onerror=alert(1)>');
    await waitFor(win, `document.querySelectorAll('.chat-message').length === 1`);
    if (await win.webContents.executeJavaScript(`document.querySelectorAll('.chat-message img').length`)) throw Error('Chat interpreted HTML');
    await win.webContents.executeJavaScript(`document.getElementById('overlayBtn').click()`);
    await waitFor(win, `document.getElementById('overlayBtn').textContent === 'Overlay schließen'`);
    await win.webContents.executeJavaScript(`document.getElementById('positionBtn').click()`);
    await waitFor(win, `!document.getElementById('positionDoneBtn').hidden`);
    await win.webContents.executeJavaScript(`document.getElementById('positionDoneBtn').click()`);
    await waitFor(win, `document.getElementById('positionDoneBtn').hidden`);
    await win.webContents.executeJavaScript(`document.getElementById('positionBtn').click()`);
    await waitFor(win, `!document.getElementById('positionDoneBtn').hidden`);
    await win.webContents.executeJavaScript(`document.getElementById('popupEnabled').click()`);
    await waitFor(win, `!document.getElementById('popupEnabled').checked && document.getElementById('positionDoneBtn').hidden`);
    win.setSize(680, 1000); await delay(100); await capture(win, 'qa-lite-compact.png');
    if (await win.webContents.executeJavaScript(`document.documentElement.scrollWidth > innerWidth`)) throw Error('Compact view overflows');
    // Verify the actual Studio settings button without starting unrelated Studio tools.
    win.webContents.on('will-navigate', (event, url) => { if (new URL(url).pathname === '/index.html') event.preventDefault(); });
    await fetch(base + '/api/lite/mode', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ enabled: false }) });
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
      .replace('</body>', '<script src="/mode-switch.js"></script></body>');
    f.app.get('/fixture-studio', (req, res) => res.type('html').send(html));
    await win.loadURL(base + '/fixture-studio');
    await win.webContents.executeJavaScript(`document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));document.getElementById('tab-appsettings').classList.add('active');document.getElementById('enableLiteModeBtn').click()`);
    await waitFor(win, `location.pathname === '/lite.html' && document.getElementById('version').textContent.includes(${JSON.stringify(pkgVersion)})`);
    if (f.settings.getRaw().channel !== 'studio_channel' || f.settings.getRaw().volume !== 39) throw Error('Studio settings changed');
    const report = { views: 3, responsive: true, channelSwitch: true, ttsOffStopsAudio: true, htmlSafe: true, settingsButton: true, studioPreserved: true };
    fs.writeFileSync(path.join(out, 'qa-lite-ui.json'), JSON.stringify(report, null, 2));
    console.log('LITE_UI_OK', JSON.stringify(report));
  } catch (error) { fs.writeFileSync(path.join(out, 'qa-lite-ui-error.txt'), error.stack || String(error)); console.error(error); process.exitCode = 1; }
  finally { for (const window of windows) if (!window.isDestroyed()) window.destroy(); f.server.close(); app.exit(process.exitCode || 0); }
});
