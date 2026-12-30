const overlayMessages = document.getElementById('overlayMessages');
const statusDot = document.getElementById('statusDot');
const overlayChannelLabel = document.getElementById('overlayChannelLabel');
const toggleFrameBtn = document.getElementById('toggleFrameBtn');
const pinOverlayBtn = document.getElementById('pinOverlayBtn');
const overlayTimers=new MessageTimer({exitClass:'ov-fade-out',fadeMs:380});

const urlParams = new URLSearchParams(window.location.search);
const isObsMode = urlParams.get('obs') === '1';
if (isObsMode) {
  document.body.classList.add('obs-mode');
}

let settings = {
  overlayTheme: 'transparent',
  overlayTopbarMode: 'hover',
  overlayBgColor: '#0c0e14',
  overlayBgOpacity: 0,
  overlayOuterBorderWidth: 0,
  overlayOuterBorderColor: '#9146ff',
  overlayOuterGlow: 0,
  overlayBubbleBgColor: '#121622',
  overlayBubbleBgOpacity: 82,
  overlayBubbleBorderWidth: 0,
  overlayBubbleBorderColor: '#9146ff',
  overlayBubbleUseUserColor: false,
  overlayTextColor: '#f1f4fb',
  overlayAccentColor: '#9146ff',
  overlayTextShadow: 'strong',
  overlayFontFamily: 'Inter',
  overlayFontSize: 18,
  overlayMessageGap: 8,
  overlayBorderRadius: 10,
  overlayAutoHide: 0,
  overlayMaxMessages: 30,
  overlayShowBadges: true,
  overlayShowTimestamp: false,
  overlayShowTranslation: true,
  overlayAnimation: 'slide',
  overlayDirection: 'bottom-up'
};

function hexToRgba(hex, alphaPercent) {
  let c = (hex || '#0c0e14').replace('#', '');
  if (c.length === 3) c = c.split('').map((x) => x + x).join('');
  const num = parseInt(c, 16) || 0;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const a = Math.max(0, Math.min(1, Number(alphaPercent ?? 0) / 100));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function applyOverlaySettings(newSettings) {
  const previousAutoHide=settings.overlayAutoHide;
  settings = { ...settings, ...newSettings };
  document.body.classList.toggle('lite-mode', Boolean(settings.liteMode));
  for(const [name,key] of [['original','overlayShowOriginal'],['username','overlayShowUsername'],['time','overlayShowTimestamp']])document.body.classList.toggle(`lite-hide-${name}`,Boolean(settings.liteMode&&settings[key]===false));
  const root = document.documentElement;

  // Topbar mode ('hover' | 'hidden' | 'visible')
  document.body.classList.remove('topbar-mode-hover', 'topbar-mode-hidden', 'topbar-mode-visible');
  document.body.classList.add(`topbar-mode-${settings.overlayTopbarMode || 'hover'}`);

  // Outer Frame & Background (0 = 100% invisible!)
  const bgOpacity = isObsMode ? 0 : Number(settings.overlayBgOpacity ?? 0);
  const outerBorderW = isObsMode ? 0 : Number(settings.overlayOuterBorderWidth ?? 0);
  const outerGlow = isObsMode ? 0 : Number(settings.overlayOuterGlow ?? 0);
  const outerBorderColor = settings.overlayOuterBorderColor || '#9146ff';

  const invisibleThreshold=settings.liteMode?0:5;
  document.body.classList.toggle('ov-frame-transparent', bgOpacity <= invisibleThreshold);
  document.body.classList.toggle('ov-frame-no-shadow', outerGlow <= 0);
  document.body.classList.toggle('ov-frame-no-border', outerBorderW <= 0);

  root.style.setProperty('--ov-bg', bgOpacity <= invisibleThreshold ? 'transparent' : hexToRgba(settings.overlayBgColor || '#0c0e14', bgOpacity));
  root.style.setProperty('--ov-outer-border-w', `${outerBorderW}px`);
  root.style.setProperty('--ov-outer-border-color', outerBorderColor);
  root.style.setProperty('--ov-outer-glow', `${outerGlow}px`);
  root.style.setProperty('--ov-outer-glow-color', outerGlow > 0 ? hexToRgba(outerBorderColor, 55) : 'transparent');

  // Message Bubbles (0 = floating text without box or border!)
  const bubbleOpacity = Number(settings.overlayBubbleBgOpacity ?? 82);
  const bubbleBorderW = Number(settings.overlayBubbleBorderWidth ?? 0);
  const bubbleBorderColor = settings.overlayBubbleBorderColor || '#9146ff';

  root.style.setProperty('--ov-bubble-bg', bubbleOpacity <= invisibleThreshold ? 'transparent' : hexToRgba(settings.overlayBubbleBgColor || '#121622', bubbleOpacity));
  root.style.setProperty('--ov-bubble-border-w', `${bubbleBorderW}px`);
  root.style.setProperty('--ov-bubble-border-color', bubbleBorderColor);
  root.style.setProperty('--ov-bubble-radius', `${settings.overlayBorderRadius ?? 10}px`);

  // Text & Typography
  root.style.setProperty('--ov-text', settings.overlayTextColor || '#f1f4fb');
  root.style.setProperty('--ov-font-family', `'${settings.overlayFontFamily || 'Inter'}', system-ui, sans-serif`);
  root.style.setProperty('--ov-font-size', `${settings.overlayFontSize || 18}px`);
  root.style.setProperty('--ov-gap', `${settings.overlayMessageGap ?? 8}px`);

  let shadowVal = 'none';
  if (settings.overlayTextShadow === 'strong') {
    shadowVal = '0 2px 6px rgba(0, 0, 0, 0.98), 0 0 3px rgba(0, 0, 0, 1)';
  } else if (settings.overlayTextShadow === 'soft') {
    shadowVal = '0 1px 3px rgba(0, 0, 0, 0.75)';
  }
  root.style.setProperty('--ov-text-shadow', shadowVal);
  root.style.setProperty('--lite-overlay-accent',settings.overlayAccentColor||'#72e2c2');

  // Direction
  overlayMessages.className = `overlay-messages dir-${settings.overlayDirection || 'bottom-up'}`;

  updatePinButtonUI();
  if(settings.liteMode)for(const item of overlayMessages.querySelectorAll('.ov-msg'))applyOverlayMessageAppearance(item,item._message||{});
  if(previousAutoHide!==settings.overlayAutoHide)for(const item of overlayMessages.querySelectorAll('.ov-msg'))overlayTimers.set(item,settings.overlayAutoHide);
}

function updatePinButtonUI() {
  if (!pinOverlayBtn) return;
  const isPinned = settings.overlayAlwaysOnTop !== false;
  pinOverlayBtn.classList.toggle('active', isPinned);
  pinOverlayBtn.textContent = isPinned ? '📌 Gepinnt' : '🔓 Frei';
  pinOverlayBtn.title = isPinned ? 'Overlay ist immer im Vordergrund (Gepinnt)' : 'Overlay ist frei (Nicht im Vordergrund)';
}

if (pinOverlayBtn) {
  pinOverlayBtn.addEventListener('click', async () => {
    const isCurrentlyPinned = settings.overlayAlwaysOnTop !== false;
    const next = !isCurrentlyPinned;
    settings.overlayAlwaysOnTop = next;
    updatePinButtonUI();
    try {
      await fetch('/api/overlay/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alwaysOnTop: next })
      });
    } catch (e) {}
  });
}

if (toggleFrameBtn) {
  toggleFrameBtn.addEventListener('click', async () => {
    const isCurrentlyFramed = Number(settings.overlayOuterBorderWidth) > 0 || Number(settings.overlayBgOpacity) > 0;
    const patch = isCurrentlyFramed
      ? { overlayOuterBorderWidth: 0, overlayBgOpacity: 0, overlayOuterGlow: 0 }
      : { overlayOuterBorderWidth: 2, overlayBgOpacity: 65, overlayOuterGlow: 12 };
    applyOverlaySettings(patch);
    try {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    } catch (e) {}
  });
}

function appendOverlayMessage(msg) {
  if (!msg) return;
  if (msg.id) {
    try {
      const safeId = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(String(msg.id)) : String(msg.id).replace(/"/g, '\\"');
      if (overlayMessages.querySelector(`[data-msg-id="${safeId}"]`)) return;
    } catch (e) {}
  }

  // Strikte Filterung: Overlay NUR für den aktuell geöffneten Tab anzeigen!
  const activeTab = (settings.activeChatTab || '').toLowerCase().replace(/^#/, '');
  if (activeTab && activeTab !== 'all') {
    const msgChan = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');
    if (msgChan && msgChan !== activeTab) {
      return; // Ignoriere Nachrichten aus Hintergrund-Tabs!
    }
  }

  const maxMsgs = Math.max(1, Number(settings.overlayMaxMessages) || 30);
  while (overlayMessages.children.length >= maxMsgs) {
    if (settings.overlayDirection === 'top-down') {
      overlayMessages.removeChild(overlayMessages.lastElementChild);
    } else {
      overlayMessages.removeChild(overlayMessages.firstElementChild);
    }
  }

  const item = document.createElement('div');
  if (msg.id) item.dataset.msgId = msg.id;
  item._message=msg;
  item.className=`ov-msg anim-${settings.overlayAnimation||'slide'}`;
  applyOverlayMessageAppearance(item,msg);

  const header = document.createElement('span');
  header.className = 'ov-header';

  if (settings.overlayShowTimestamp || settings.liteMode) {
    const timeEl = document.createElement('span');
    timeEl.className = 'ov-time';
    const d = msg.timestamp ? new Date(msg.timestamp) : new Date();
    timeEl.textContent = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    header.appendChild(timeEl);
  }

  if (!settings.liteMode && settings.overlayShowBadges && Array.isArray(msg.badges)) {
    msg.badges.forEach((b) => {
      const badge = document.createElement('span');
      badge.className = `ov-badge ${b.toLowerCase()}`;
      badge.textContent = b;
      header.appendChild(badge);
    });
  }

  const userEl = document.createElement('span');
  userEl.className = 'ov-user';
  userEl.style.color = msg.color || settings.overlayAccentColor || '#a970ff';
  userEl.textContent = `${msg.username || 'User'}:`;
  header.appendChild(userEl);
  item.appendChild(header);

  const textEl = document.createElement('span');
  textEl.className = 'ov-text';
  const showTrans = Boolean(settings.overlayShowTranslation && msg.wasTranslated && msg.translatedText && msg.detectedLang !== 'de' && msg.sourceLang !== 'de');
  if (showTrans) {
    if (msg.translatedHtml) textEl.innerHTML = msg.translatedHtml;
    else textEl.textContent = msg.translatedText;
  } else if (msg.messageHtml) {
    textEl.innerHTML = msg.messageHtml;
  } else {
    textEl.textContent = msg.originalText;
  }
  item.appendChild(textEl);

  if (showTrans && msg.originalText) {
    const origEl = document.createElement('span');
    origEl.className = 'ov-orig';
    if (msg.messageHtml) {
      const lbl = document.createElement('span');
      lbl.textContent = `Original (${(msg.detectedLang || '').toUpperCase()}): `;
      const span = document.createElement('span');
      span.innerHTML = msg.messageHtml;
      origEl.append(lbl, span);
    } else {
      origEl.textContent = `Original (${(msg.detectedLang || '').toUpperCase()}): ${msg.originalText}`;
    }
    item.appendChild(origEl);
  }

  if (settings.overlayDirection === 'top-down') {
    overlayMessages.prepend(item);
    overlayMessages.scrollTop = 0;
  } else {
    overlayMessages.appendChild(item);
    overlayMessages.scrollTop = overlayMessages.scrollHeight;
  }

  overlayTimers.set(item,settings.overlayAutoHide);
}

function applyOverlayMessageAppearance(item,msg){
  const opacity=Number(settings.overlayBubbleBgOpacity??82),border=Number(settings.overlayBubbleBorderWidth??0);
  const transparent=opacity<=(settings.liteMode?0:5);
  item.classList.toggle('bubble-glass',!transparent&&opacity>15);
  item.classList.toggle('is-transparent',transparent);
  item.classList.toggle('no-border',transparent&&border<=0);
  for(const key of ['background','backdropFilter','webkitBackdropFilter','boxShadow','border','borderColor'])item.style[key]='';
  if(transparent){
    item.style.background='transparent';item.style.backdropFilter='none';item.style.webkitBackdropFilter='none';item.style.boxShadow='none';
    if(border<=0)item.style.border='none';
  }else if(settings.overlayBubbleUseUserColor&&msg.color&&border>0)item.style.borderColor=msg.color;
}

function connectWS() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === 'init') {
        if (payload.data.settings) applyOverlaySettings(payload.data.settings);
        if (payload.data.status) {
          statusDot.classList.toggle('connected', !!payload.data.status.connected);
          if (payload.data.status.channel && overlayChannelLabel) {
            overlayChannelLabel.textContent = `💬 #${payload.data.status.channel} (Ziehen zum Bewegen)`;
          }
        }
        if (Array.isArray(payload.data.history)) {
          overlayMessages.innerHTML = '';
          payload.data.history.slice(-20).forEach((m) => appendOverlayMessage(m));
        }
      } else if (payload.type === 'settingsUpdated') {
        applyOverlaySettings(payload.data);
      } else if (payload.type === 'status') {
        statusDot.classList.toggle('connected', !!payload.data.connected);
        if (payload.data.channel && overlayChannelLabel) {
          overlayChannelLabel.textContent = `💬 #${payload.data.channel} (Ziehen zum Bewegen)`;
        }
      } else if (payload.type === 'chatMessage') {
        const msg = payload.data;
        if (msg) {
          const urlChan = new URLSearchParams(window.location.search).get('channel');
          const lockedChan = (urlChan || '').toLowerCase().replace(/^#/, '');
          const msgChan = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');
          if (lockedChan) {
            if (msgChan && msgChan !== lockedChan) return;
          } else {
            const activeTab = (settings.activeChatTab || 'all').toLowerCase().replace(/^#/, '');
            if (activeTab && activeTab !== 'all' && msgChan && msgChan !== activeTab) {
              return;
            }
          }
        }
        appendOverlayMessage(msg);
      } else if (payload.type === 'messageDeleted') {
        const msgId = payload.data && payload.data.messageId;
        if (msgId) {
          const el = overlayMessages.querySelector(`[data-msg-id="${msgId}"]`);
          if (el) {overlayTimers.clear(el);el.remove();}
        }
      } else if (payload.type === 'chatCleared') {
        overlayTimers.clearAll();
        overlayMessages.innerHTML = '';
      }
    } catch (e) {
      console.error('Overlay WS error:', e);
    }
  };

  ws.onclose = () => {
    statusDot.classList.remove('connected');
    setTimeout(connectWS, 2500);
  };
}

connectWS();
