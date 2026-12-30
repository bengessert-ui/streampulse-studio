const popupStack = document.getElementById('popupStack');
const dragAnchorBox = document.getElementById('dragAnchorBox');
const saveDragPosBtn = document.getElementById('saveDragPosBtn');

let settings = {
  popupEnabled: true,
  popupPosition: 'top-right',
  popupUseCustomPos: false,
  popupDuration: 7,
  popupMaxCount: 4,
  popupAnimation: 'bounce',
  popupStyle: 'cyber_neon',
  popupBgColor: '#121524',
  popupBgColor2: '#1f1638',
  popupUseGradient: true,
  popupBgOpacity: 92,
  popupBorderColor: '#9146ff',
  popupUseUserColorBorder: true,
  popupBorderWidth: 2,
  popupBorderRadius: 14,
  popupGlowStrength: 16,
  popupFontSize: 16,
  popupFontFamily: 'Inter',
  popupTextColor: '#ffffff',
  popupShowAvatar: true,
  popupShowBadges: true,
  popupShowTime: true,
  popupShowTranslation: true,
  popupShowTimerBar: true,
  popupClickThrough: true,
  popupSoundEnabled: false,
  popupSoundType: 'pop',
  popupSoundVolume: 40
};

const popupUrlParams = new URLSearchParams(window.location.search);
const isObsPopupMode = popupUrlParams.get('obs') === '1';
const isObsMuted = popupUrlParams.get('mute') === '1';
const obsChannelFilter = (popupUrlParams.get('channel') || '').toLowerCase().replace(/^#/, '');

const popupSound=new MessageSoundPlayer({settings:()=>({...settings,audioDeviceId:'default'}),failed:message=>console.warn('[Nachrichtenton]',message)});
const popupTimers=new MessageTimer({exitClass:'popup-exit',fadeMs:320});
function playPopupSound(){ if(!settings.liteMode && !isObsMuted)popupSound.play(); }
function popupDurationSeconds(){return Math.max(2,Math.min(120,Number(settings.popupDuration)||7));}
function schedulePopup(card){
  const timing=popupTimers.set(card,popupDurationSeconds());
  const bar=card.querySelector('.popup-timer-bar');
  if(bar){bar.style.animation='none';void bar.offsetWidth;bar.style.animation='';bar.style.animationDelay='-'+timing.age+'s';}
}

function hexToRgba(hex, alphaPercent) {
  let c = (hex || '#121524').replace('#', '');
  if (c.length === 3) c = c.split('').map((x) => x + x).join('');
  const num = parseInt(c, 16) || 0;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const a = Math.max(0, Math.min(1, Number(alphaPercent ?? 92) / 100));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function applyPopupSettings(newSettings) {
  const previousDuration=settings.popupDuration;
  settings = { ...settings, ...newSettings };
  document.body.classList.toggle('lite-mode', Boolean(settings.liteMode));
  for(const [name,key] of [['original','popupShowOriginal'],['username','popupShowUsername'],['time','popupShowTime'],['timer','popupShowTimerBar']])document.body.classList.toggle(`lite-hide-${name}`,Boolean(settings.liteMode&&settings[key]===false));
  document.documentElement.style.setProperty('--lite-popup-accent',settings.popupAccentColor||'#72e2c2');
  popupStack.className = `popup-stack pos-${settings.popupPosition || 'top-right'}`;
  if(settings.liteMode)popupSound.stop();else popupSound.update();
  for(const card of popupStack.querySelectorAll('.popup-card')){applyPopupAppearance(card,card._message||{});if(previousDuration!==settings.popupDuration)schedulePopup(card);}
}

function removePopupById(msgId) {
  if (!msgId) return;
  const el = popupStack.querySelector(`[data-msg-id="${msgId}"]`);
  if (el) {popupTimers.clear(el);el.remove();}
}

function showPopup(msg, forceTest = false) {
  if (!settings.popupEnabled && !forceTest && !isObsPopupMode) return;

  // Strikte Filterung: Popup NUR für den aktuell geöffneten Tab (oder ?channel= in OBS) anzeigen!
  if (!forceTest) {
    const activeTab = obsChannelFilter || (settings.activeChatTab || '').toLowerCase().replace(/^#/, '');
    if (activeTab && activeTab !== 'all') {
      const msgChan = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');
      if (msgChan && msgChan !== activeTab) {
        return; // Nachricht stammt aus einem anderen Tab -> kein Popup anzeigen!
      }
    }
  }

  playPopupSound();

  const maxCount = Math.max(1, Number(settings.popupMaxCount) || 4);
  const isBottom = (settings.popupPosition || '').startsWith('bottom');
  while (popupStack.children.length >= maxCount) {
    popupStack.removeChild(isBottom ? popupStack.firstElementChild : popupStack.lastElementChild);
  }

  const card = document.createElement('div');
  if (msg.id) card.dataset.msgId = msg.id;

  const styleClass = `style-${settings.popupStyle || 'cyber_neon'}`;
  const animClass = `anim-${settings.popupAnimation || 'bounce'}`;
  card.className = `popup-card ${styleClass} ${animClass}`;

  card._message=msg;
  applyPopupAppearance(card,msg);
  const durationSec = popupDurationSeconds();
  const borderColor = (settings.popupUseUserColorBorder && msg.color) ? msg.color : (settings.popupBorderColor || '#9146ff');

  const layout = document.createElement('div');
  layout.className = 'popup-layout';

  if (settings.popupShowAvatar !== false) {
    const avatar = document.createElement('div');
    avatar.className = 'popup-avatar';
    avatar.style.background = `linear-gradient(135deg, ${borderColor}, #4f46e5)`;
    avatar.textContent = (msg.username || '?').charAt(0).toUpperCase();
    layout.appendChild(avatar);
  }

  const body = document.createElement('div');
  body.className = 'popup-body';

  const header = document.createElement('div');
  header.className = 'popup-header';

  const userWrap = document.createElement('div');
  userWrap.className = 'popup-user-wrap';

  if (!settings.liteMode && settings.popupShowBadges && Array.isArray(msg.badges)) {
    msg.badges.forEach((b) => {
      const badge = document.createElement('span');
      badge.className = `popup-badge badge-${b.toLowerCase()}`;
      badge.textContent = b;
      userWrap.appendChild(badge);
    });
  }

  const userEl = document.createElement('span');
  userEl.className = 'popup-username';
  userEl.style.color = msg.color || (settings.liteMode ? (settings.popupAccentColor || '#72e2c2') : '#a970ff');
  userEl.textContent = msg.username || 'TwitchUser';
  userWrap.appendChild(userEl);
  header.appendChild(userWrap);

  const metaWrap = document.createElement('div');
  metaWrap.className = 'popup-meta';

  if (settings.popupShowTime || settings.liteMode) {
    const timeEl = document.createElement('span');
    timeEl.className = 'popup-time';
    const d = msg.timestamp ? new Date(msg.timestamp) : new Date();
    timeEl.textContent = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    metaWrap.appendChild(timeEl);
  }


  header.appendChild(metaWrap);
  body.appendChild(header);

  const textEl = document.createElement('div');
  textEl.className = 'popup-message';
  const showTrans = Boolean(settings.popupShowTranslation && msg.wasTranslated && msg.translatedText && msg.detectedLang !== 'de' && msg.sourceLang !== 'de');
  if (showTrans) {
    if (msg.translatedHtml) textEl.innerHTML = msg.translatedHtml;
    else textEl.textContent = msg.translatedText;
  } else if (msg.messageHtml) {
    textEl.innerHTML = msg.messageHtml;
  } else {
    textEl.textContent = msg.originalText;
  }
  body.appendChild(textEl);

  if (showTrans && msg.originalText) {
    const origEl = document.createElement('div');
    origEl.className = 'popup-original';
    if (msg.messageHtml) {
      const lbl = document.createElement('span');
      lbl.textContent = `Original (${(msg.detectedLang || '').toUpperCase()}): `;
      const span = document.createElement('span');
      span.innerHTML = msg.messageHtml;
      origEl.append(lbl, span);
    } else {
      origEl.textContent = `Original (${(msg.detectedLang || '').toUpperCase()}): ${msg.originalText}`;
    }
    body.appendChild(origEl);
  }

  layout.appendChild(body);
  card.appendChild(layout);

  if (settings.popupShowTimerBar !== false || settings.liteMode) {
    const bar = document.createElement('div');
    bar.className = 'popup-timer-bar';
    card.appendChild(bar);
  }

  if (isBottom) {
    popupStack.appendChild(card);
  } else {
    popupStack.prepend(card);
  }

  schedulePopup(card);
}

function applyPopupAppearance(card,msg){
  const durationSec = popupDurationSeconds();
  const borderColor = (settings.popupUseUserColorBorder && msg.color)
    ? msg.color
    : (settings.popupBorderColor || '#9146ff');

  const c1 = hexToRgba(settings.popupBgColor || '#121524', settings.popupBgOpacity ?? 92);
  const c2 = hexToRgba(settings.popupBgColor2 || '#1f1638', settings.popupBgOpacity ?? 92);
  const bgValue = settings.popupUseGradient
    ? `linear-gradient(135deg, ${c1}, ${c2})`
    : c1;

  const bgOpacity = Number(settings.popupBgOpacity ?? 92);
  const isTransparent = bgOpacity <= (settings.liteMode ? 0 : 5);
  const borderW = Number(settings.popupBorderWidth ?? 2);
  const glowPx = Number(settings.popupGlowStrength ?? 16);

  card.classList.toggle('is-transparent',isTransparent);
  card.style.border='';card.style.background='';card.style.backdropFilter='';card.style.webkitBackdropFilter='';
  if (isTransparent) {
    card.style.setProperty('--popup-bg', 'transparent');
    card.style.background = 'transparent';
    card.style.backdropFilter = 'none';
    card.style.webkitBackdropFilter = 'none';
    card.style.boxShadow = glowPx > 0 ? `0 0 ${glowPx}px ${hexToRgba(borderColor, 55)}` : 'none';
    if (borderW <= 0) {
      card.style.border = 'none';
    }
  } else {
    card.style.setProperty('--popup-bg', bgValue);
    card.style.boxShadow = `0 10px 28px rgba(0, 0, 0, 0.55), 0 0 ${glowPx}px ${glowPx > 0 ? hexToRgba(borderColor, 50) : 'transparent'}`;
  }
  card.style.setProperty('--popup-border', borderColor);
  card.style.setProperty('--popup-border-w', `${borderW}px`);
  card.style.setProperty('--popup-glow', `${glowPx}px`);
  card.style.setProperty('--popup-glow-color', glowPx > 0 ? hexToRgba(borderColor, 50) : 'transparent');
  card.style.setProperty('--popup-text', settings.popupTextColor || '#ffffff');
  card.style.setProperty('--popup-font-size', `${settings.popupFontSize || 16}px`);
  card.style.setProperty('--popup-font', `'${settings.popupFontFamily || 'Inter'}', sans-serif`);
  card.style.setProperty('--popup-radius', `${settings.popupBorderRadius ?? 14}px`);
  card.style.setProperty('--popup-duration', `${durationSec}s`);
  card.style.setProperty('--lite-popup-shadow',isTransparent?'none':glowPx>0?`0 0 ${glowPx}px ${hexToRgba(borderColor,50)}`:'0 3px 12px rgba(0,0,0,.2)');
}

function updateDragBoxSizeLabel() {
  const label = document.getElementById('dragBoxSizeInfo');
  if (label) {
    label.textContent = `📐 Größe: ${window.innerWidth} × ${window.innerHeight} px`;
  }
}

window.addEventListener('resize', updateDragBoxSizeLabel);

document.querySelectorAll('.drag-preset-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const w = Number(btn.dataset.w);
    const h = Number(btn.dataset.h);
    if (!w || !h) return;
    try {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ popupWidth: w, popupHeight: h })
      });
      setTimeout(updateDragBoxSizeLabel, 100);
    } catch (e) {}
  });
});

if (saveDragPosBtn) {
  saveDragPosBtn.addEventListener('click', async () => {
    try {
      await fetch('/api/popup/drag-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false })
      });
    } catch (e) {}
    if (dragAnchorBox) dragAnchorBox.style.display = 'none';
  });
}

function connectWS() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === 'init' || payload.type === 'settingsUpdated') {
        const s = payload.type === 'init' ? payload.data.settings : payload.data;
        if (s) applyPopupSettings(s);
      } else if (payload.type === 'chatMessage') {
        const msg = payload.data;
        if (msg) {
          const activeTab = (settings.activeChatTab || 'all').toLowerCase().replace(/^#/, '');
          if (activeTab && activeTab !== 'all') {
            const msgChan = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');
            if (msgChan && msgChan !== activeTab) {
              return; // Zeige Popup NUR für den aktuell geöffneten Tab
            }
          }
        }
        showPopup(msg, false);
      } else if (payload.type === 'popupTest') {
        showPopup(payload.data, true);
      } else if (payload.type === 'popupDragMode') {
        const active = !!(payload.data && payload.data.enabled);
        if (dragAnchorBox) {
          dragAnchorBox.style.display = active ? 'flex' : 'none';
          if (active) updateDragBoxSizeLabel();
        }
      } else if (payload.type === 'messageDeleted') {
        removePopupById(payload.data && payload.data.messageId);
      } else if (payload.type === 'chatCleared') {
        popupTimers.clearAll();
        popupStack.innerHTML = '';
      }
    } catch (e) {
      console.error('Popup WS Error:', e);
    }
  };

  ws.onclose = () => setTimeout(connectWS, 2500);
}

connectWS();
