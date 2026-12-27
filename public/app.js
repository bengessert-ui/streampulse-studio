let settings = {};
let voicesList = [];
let ttsQueue = [];
let isSpeaking = false;
let isPaused = false;
let currentAudio = null;
let userLastSpokenMap = new Map();
let lastDeviceVerificationUri = '';

function showToast(msg, color = '#9146ff') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.borderLeftColor = color;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

let allFollowedChannels = [];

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

function cleanChannelInput(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  s = s.replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '');
  s = s.split('/')[0].split('?')[0].replace(/^#/, '').trim().toLowerCase();
  return s;
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// SIDEBAR TAB SWITCHING & HELPER
const AUTH_ONLY_TABS = new Set([
  'tab-followed',
  'tab-moderation',
  'tab-obs-overlays',
  'tab-obs',
  'tab-streamer',
  'tab-bot',
  'tab-activity',
  'tab-stats'
]);

function isGuestModeActive() {
  const isLogged = Boolean(settings && settings.authUsername && settings.authOAuthToken);
  return !isLogged && !Boolean(settings && settings.showAllStreamerTabsWhenLoggedOut);
}

function switchToTab(tabId, skipSave = false) {
  if (!tabId) return;
  if (isGuestModeActive() && AUTH_ONLY_TABS.has(tabId)) {
    tabId = 'tab-twitch-player';
  }
  if (!document.getElementById(tabId)?.classList.contains('tab-pane')) tabId = 'tab-twitch-player';
  if (isGuestModeActive() && ['tab-voice', 'tab-filters', 'tab-overlay', 'tab-popups'].includes(tabId) && typeof window.setStudioScope === 'function') {
    window.setStudioScope('watch');
  }
  playUiCyberSound('tab');
  document.querySelectorAll('.nav-btn').forEach((b) => {
    const active = b.dataset.tab === tabId;
    b.classList.toggle('active', active);
    if (b.dataset.tab) b.setAttribute('aria-current', active ? 'page' : 'false');
  });
  document.querySelectorAll('.tab-pane').forEach((p) => {
    p.classList.toggle('active', p.id === tabId);
  });
  if (!skipSave && settings && settings.activeMainTab !== tabId) {
    settings.activeMainTab = tabId;
    saveSettingsPatch({ activeMainTab: tabId });
  }

  // Doppel-Stream-Schutz: Garantierte gegenseitige Stummschaltung/Entladung der Iframes
  const streamContainer = document.getElementById('inAppStreamContainer');
  const streamIframe = document.getElementById('mainStreamIframe');
  const twitchMainIframe = document.getElementById('twitchTabMainPlayerIframe');
  const twitchSecondIframe = document.getElementById('twitchTabSecondPlayerIframe');

  if (tabId === 'tab-twitch-player') {
    // 1. Twitch-Live-Tab aktiv: Mini-Stream über dem Chat sofort stummschalten/entladen & ausblenden
    if (streamContainer) {
      streamContainer.classList.add('hidden-due-to-twitch-tab');
      if (streamIframe) {
        streamIframe.src = ''; // Verhindert doppelten Stream-Ton!
      }
    }
    // Twitch-Theater-Player initialisieren
    initTwitchPlayerTab();
  } else {
    // 2. Zu anderem Tab gewechselt: Großen Twitch-Player sofort stoppen/entladen, damit KEIN Ton im Hintergrund weiterläuft!
    if (twitchMainIframe && twitchMainIframe.src) {
      twitchMainIframe.src = '';
    }
    if (twitchSecondIframe && twitchSecondIframe.src) {
      twitchSecondIframe.src = '';
    }

    if (streamContainer) {
      const wasHidden = streamContainer.classList.contains('hidden-due-to-twitch-tab');
      streamContainer.classList.remove('hidden-due-to-twitch-tab');
      if (wasHidden && settings.showStreamInApp !== false) {
        // Respektiere den gespeicherten Mute-Status (NIEMALS beim Tab-Wechsel wieder laut stellen!)
        isInAppStreamMuted = Boolean(settings.inAppStreamMuted);
        if (typeof syncAllStreamMuteButtonsUI === 'function') syncAllStreamMuteButtonsUI();

        // Mini-Player startet synchron mit dem aktiven Stream
        const targetCh = cleanChannelInput(
          (settings.activeChatTab && settings.activeChatTab !== 'all')
            ? settings.activeChatTab
            : (currentTwitchPlayerChannel || settings.channel || 'crew_sun79')
        );
        updateInAppStreamState(true, targetCh, true);
      }
    }
  }

  if (tabId === 'tab-streamer') {
    loadStreamerDashboard();
  } else if (tabId === 'tab-followed') {
    loadFollowedChannels();
  } else if (tabId === 'tab-voicechanger') {
    loadVoicePresets();
    updateVoiceMasterButtonUI(Boolean(window.voiceChanger && window.voiceChanger.isActive));
  } else if (tabId === 'tab-info') {
    refreshInfoTab();
    if (typeof window.runStudioHealthCheck === 'function') window.runStudioHealthCheck();
  } else if (tabId === 'tab-soundboard') {
    refreshSoundboardTab();
  } else if (tabId === 'tab-bot') {
    refreshBotTab();
  } else if (tabId === 'tab-stats') {
    refreshStatsTab();
  } else if (tabId === 'tab-obs') {
    refreshObsTab();
  } else if (tabId === 'tab-activity') {
    refreshActivityTab();
  } else if (tabId === 'tab-moderation') {
    refreshModerationTab();
  } else if (tabId === 'tab-twitch-player') {
    initTwitchPlayerTab();
  } else if (tabId === 'tab-categories') {
    initCategoriesTab();
  }
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchToTab(btn.dataset.tab);
  });
});

// SAVE SETTINGS HELPER
let pendingSettingsPatch = {};
let saveTimeout = null;
let settingsSaveChain = Promise.resolve();
let lastLocalSettingsWriteAt = 0;

function getContrastInk(hex) {
  let c = String(hex || '#6366f1').replace('#', '').trim();
  if (c.length === 3) c = c.split('').map((x) => x + x).join('');
  const num = parseInt(c, 16);
  if (Number.isNaN(num)) return '#ffffff';
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 >= 155 ? '#09090b' : '#ffffff';
}

window.activeStudioScope = 'own';

const WATCH_PROFILE_DEFAULTS = {
  ttsEnabled: false,
  voice: 'de-DE-KatjaNeural',
  volume: 75,
  rate: 5,
  pitch: 0,
  readUsername: true,
  usernameTemplate: '{user} sagt: {message}',
  audioDeviceId: 'default',
  translateEnabled: true,
  targetLanguage: 'de',
  popupEnabled: false,
  overlayEnabled: true,
  modTargetChannel: ''
};

function getOwnChannelName() {
  return cleanChannelInput(settings.authUsername || settings.channel || '');
}

function getWatchProfile() {
  return { ...WATCH_PROFILE_DEFAULTS, ...(settings.watchProfile || {}) };
}

function getScopeForChannel(chName) {
  const clean = cleanChannelInput(chName);
  const own = getOwnChannelName();
  if (!own || !clean || clean === own) return 'own';
  return 'watch';
}

function getActiveProfile(scope = window.activeStudioScope) {
  return scope === 'watch' ? getWatchProfile() : settings;
}

function saveScopedPatch(patch, immediate = false, forcedScope = null) {
  const scope = forcedScope || window.activeStudioScope || 'own';
  if (scope === 'watch') {
    const merged = { ...getWatchProfile(), ...patch };
    settings.watchProfile = merged;
    window.__spSettings = settings;
    return saveSettingsPatch({ watchProfile: merged }, immediate);
  }
  return saveSettingsPatch(patch, immediate);
}

function getActiveModChannel() {
  const own = getOwnChannelName();
  if (window.activeStudioScope === 'own' && own) {
    return own;
  }
  const wp = getWatchProfile();
  const explicitWatch = cleanChannelInput(wp.modTargetChannel || '');
  if (explicitWatch && explicitWatch !== own) return explicitWatch;
  const active = cleanChannelInput(settings.activeChatTab || '');
  if (active && active !== 'all' && active !== own) return active;
  const joined = (Array.isArray(settings.joinedChannels) ? settings.joinedChannels : [])
    .map((c) => cleanChannelInput(c))
    .filter((c) => c && c !== own);
  if (joined.length > 0) return joined[0];
  return active && active !== 'all' ? active : (own || cleanChannelInput(settings.channel || ''));
}
window.getActiveModChannel = getActiveModChannel;

function syncAllStreamMuteButtonsUI() {
  const muted = Boolean(isInAppStreamMuted);
  const miniBtn = document.getElementById('inAppStreamMuteBtn');
  if (miniBtn) {
    miniBtn.textContent = muted ? '🔇 Mute' : '🔊 Ton AN';
    miniBtn.classList.toggle('active', !muted);
  }
  const stageBtn = document.getElementById('twitchTabMuteBtn');
  if (stageBtn) {
    stageBtn.textContent = muted ? '🔇 Stumm' : '🔊 Ton AN';
    stageBtn.classList.toggle('active', !muted);
  }
}

function setStreamMutedState(nextMuted, persist = true) {
  isInAppStreamMuted = Boolean(nextMuted);
  settings.inAppStreamMuted = isInAppStreamMuted;
  window.__spSettings = settings;
  if (persist) saveSettingsPatch({ inAppStreamMuted: isInAppStreamMuted }, true);
  syncAllStreamMuteButtonsUI();

  const isTwitchLiveTabActive = document.getElementById('tab-twitch-player')?.classList.contains('active');
  if (isTwitchLiveTabActive) {
    const ch = currentTwitchPlayerChannel || cleanChannelInput(settings.activeChatTab || settings.channel || 'crew_sun79');
    const stageIframe = document.getElementById('twitchTabMainPlayerIframe');
    if (stageIframe && ch) {
      stageIframe.src = buildTwitchPlayerUrl(ch, isInAppStreamMuted, true);
    }
  } else {
    const iframe = document.getElementById('mainStreamIframe');
    if (iframe && currentInAppStreamChannel) {
      iframe.src = buildTwitchPlayerUrl(currentInAppStreamChannel, isInAppStreamMuted, true);
    }
  }
}

function populateWatchModChannelSelect() {
  const sel = document.getElementById('watchModChannelSelect');
  const pill = document.getElementById('watchModTargetPill');
  if (!sel) return;
  const own = getOwnChannelName();
  const wp = getWatchProfile();
  const candidates = new Set();
  (Array.isArray(settings.joinedChannels) ? settings.joinedChannels : []).forEach((c) => {
    const cl = cleanChannelInput(c);
    if (cl && cl !== own) candidates.add(cl);
  });
  (Array.isArray(settings.streamQuickChannels) ? settings.streamQuickChannels : []).forEach((c) => {
    const cl = cleanChannelInput(c);
    if (cl && cl !== own) candidates.add(cl);
  });
  const activeTab = cleanChannelInput(settings.activeChatTab || '');
  if (activeTab && activeTab !== 'all' && activeTab !== own) candidates.add(activeTab);
  const savedTarget = cleanChannelInput(wp.modTargetChannel || '');
  if (savedTarget && savedTarget !== own) candidates.add(savedTarget);

  const list = Array.from(candidates);
  const currentTarget = savedTarget || (activeTab && activeTab !== own ? activeTab : (list[0] || ''));

  sel.innerHTML = '';
  if (list.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Noch kein fremder Kanal offen (rechts Namen eingeben)';
    sel.appendChild(opt);
  } else {
    list.forEach((ch) => {
      const opt = document.createElement('option');
      opt.value = ch;
      opt.textContent = `#${ch}`;
      if (ch === currentTarget) opt.selected = true;
      sel.appendChild(opt);
    });
  }
  if (pill) {
    pill.textContent = currentTarget ? `Ziel: #${currentTarget}` : 'Kein Fremd-Kanal gewählt';
  }
}

window.setStudioScope = function setStudioScope(nextScope = 'own') {
  const scope = nextScope === 'watch' ? 'watch' : 'own';
  window.activeStudioScope = scope;
  document.body.dataset.studioScope = scope;

  const isOwn = scope === 'own';
  const ownCh = getOwnChannelName() || 'dein_kanal';
  const prof = getActiveProfile(scope);

  // Sync TTS & Voice controls to the active scope profile (own vs watch!)
  setCheck('ttsEnabledToggle', Boolean(prof.ttsEnabled));
  setVal('voiceSelect', prof.voice || 'de-DE-KatjaNeural');
  setVal('volumeSlider', prof.volume ?? (isOwn ? 85 : 75));
  setText('volumeVal', `${prof.volume ?? (isOwn ? 85 : 75)}%`);
  setVal('rateSlider', prof.rate ?? 5);
  setText('rateVal', `${(prof.rate ?? 5) >= 0 ? '+' : ''}${prof.rate ?? 5}%`);
  setVal('pitchSlider', prof.pitch ?? 0);
  setText('pitchVal', `${(prof.pitch ?? 0) >= 0 ? '+' : ''}${prof.pitch ?? 0} Hz`);
  setCheck('readUsernameToggle', prof.readUsername !== false);
  setVal('usernameTemplateInput', prof.usernameTemplate || '{user} sagt: {message}');
  const audioSel = document.getElementById('audioDeviceSelect');
  if (audioSel && prof.audioDeviceId) {
    if (Array.from(audioSel.options).some((o) => o.value === prof.audioDeviceId)) {
      audioSel.value = prof.audioDeviceId;
    }
  }
  setCheck('translateEnabledToggle', prof.translateEnabled !== false);
  if (prof.targetLanguage) setVal('targetLanguageSelect', prof.targetLanguage);
  setCheck('popupEnabledToggle', Boolean(prof.popupEnabled));

  // Voice pane scope banner & own fixed card vs watch connect card
  const vBanner = document.getElementById('voiceScopeBanner');
  const vPill = document.getElementById('voiceScopePill');
  const vText = document.getElementById('voiceScopeText');
  const ownCard = document.getElementById('ownChannelFixedCard');
  const connectCard = document.getElementById('channelConnectCard');
  const ownOnlyRow = document.getElementById('ttsOwnChannelOnlyRow');
  const ownNameEl = document.getElementById('ownChannelFixedName');
  const vTitle = document.getElementById('voicePaneTitle');
  const vSub = document.getElementById('voicePaneSubtitle');

  if (vBanner) {
    vBanner.style.display = 'flex';
    vBanner.classList.toggle('is-own', isOwn);
    vBanner.classList.toggle('is-watch', !isOwn);
  }
  if (vPill) vPill.textContent = isOwn ? `FIX · MEIN EIGENER KANAL (#${ownCh})` : 'GESCHAUTE KANÄLE · FREMDE STREAMS';
  if (vText) {
    vText.textContent = isOwn
      ? `Alle Einstellungen hier gelten fest & ausschließlich für deinen eigenen Stream (#${ownCh}).`
      : 'Unabhängiges Vorlese- & Anzeige-Profil nur für fremde Streams, die du schaust — dein eigener Stream bleibt unberührt.';
  }
  if (vTitle) vTitle.textContent = isOwn ? 'Sprachausgabe (TTS) · Mein eigener Stream' : 'Sprachausgabe (TTS) · Geschaute Kanäle';
  if (vSub) {
    vSub.textContent = isOwn
      ? `Fix für #${ownCh}: Vorlesestimme, Lautstärke & Audio-Ausgang exklusiv für deinen eigenen Stream.`
      : 'Separates TTS-Profil für fremde Kanäle, die du gerade schaust.';
  }
  if (ownCard) ownCard.style.display = isOwn ? 'block' : 'none';
  if (connectCard) connectCard.style.display = isOwn ? 'none' : 'block';
  if (ownOnlyRow) ownOnlyRow.style.display = isOwn ? 'none' : 'none';
  if (ownNameEl) ownNameEl.textContent = `#${ownCh}`;

  // Moderation pane scope banner & foreign mod target picker
  const mBanner = document.getElementById('modScopeBanner');
  const mPill = document.getElementById('modScopePill');
  const mText = document.getElementById('modScopeText');
  const watchModCard = document.getElementById('watchModTargetCard');
  const mTitle = document.getElementById('modPaneTitle');
  const mSub = document.getElementById('modPaneSubtitle');

  if (mBanner) {
    mBanner.style.display = 'flex';
    mBanner.classList.toggle('is-own', isOwn);
    mBanner.classList.toggle('is-watch', !isOwn);
  }
  if (mPill) mPill.textContent = isOwn ? `FIX · MEIN EIGENER KANAL (#${ownCh})` : 'MOD · FREMDE KANÄLE';
  if (mText) {
    mText.textContent = isOwn
      ? `Alle Mod-Aktionen hier gelten fest und ausschließlich für deinen eigenen Kanal (#${ownCh}).`
      : 'Moderations-Center für fremde Kanäle, in denen du Stream-Mod bist. Wähle unten deinen Zielkanal.';
  }
  if (mTitle) mTitle.textContent = isOwn ? `Moderation · Mein Kanal (#${ownCh})` : 'Moderation · Fremde Kanäle (Stream-Mod)';
  if (mSub) {
    mSub.textContent = isOwn
      ? `Fest verknüpft mit #${ownCh}: Raum-Modi, Timeouts, Banns & Ankündigungen für deinen eigenen Stream.`
      : 'Moderations-Tools & Pop-out Mod-Fenster für geschaute Kanäle, in denen du Moderator bist.';
  }
  if (watchModCard) watchModCard.style.display = isOwn ? 'none' : 'block';
  if (!isOwn) populateWatchModChannelSelect();
};

function saveSettingsPatch(patch, immediate = false) {
  settings = { ...settings, ...patch };
  window.__spSettings = settings;
  pendingSettingsPatch = { ...pendingSettingsPatch, ...patch };
  lastLocalSettingsWriteAt = Date.now();
  applyAppAppearance(settings);
  renderAppDesignPreview();
  renderLivePopupPreview();
  renderLiveOverlayPreview();
  updateTopQuickButtons();

  const sendNow = () => {
    const toSend = { ...pendingSettingsPatch };
    pendingSettingsPatch = {};
    if (Object.keys(toSend).length === 0) return settingsSaveChain;
    lastLocalSettingsWriteAt = Date.now();
    settingsSaveChain = settingsSaveChain
      .then(() => fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toSend)
      }))
      .catch((e) => {
        console.error('Save settings error:', e);
      });
    return settingsSaveChain;
  };

  if (immediate) {
    clearTimeout(saveTimeout);
    return sendNow();
  } else {
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(sendNow, 180);
  }
}

// Flush pending settings before window unloads
window.addEventListener('beforeunload', () => {
  if (Object.keys(pendingSettingsPatch).length > 0) {
    try {
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingSettingsPatch),
        keepalive: true
      });
    } catch (e) {}
  }
});
window.addEventListener('pagehide', () => {
  if (Object.keys(pendingSettingsPatch).length > 0) {
    try {
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingSettingsPatch),
        keepalive: true
      });
    } catch (e) {}
  }
});

document.addEventListener('DOMContentLoaded', () => {
  const search = document.getElementById('sidebarFindInput');
  const sidebar = document.getElementById('appSidebar');
  const empty = document.getElementById('sidebarFindEmpty');
  if (!search || !sidebar) return;
  const buttons = [...sidebar.querySelectorAll('.nav-btn[data-tab]')];
  const filter = () => {
    const query = search.value.trim().toLocaleLowerCase('de');
    let matches = 0;
    buttons.forEach(button => {
      const visible = button.textContent.toLocaleLowerCase('de').includes(query);
      button.hidden = !visible;
      if (visible) matches++;
    });
    sidebar.classList.toggle('is-searching', Boolean(query));
    if (empty) empty.hidden = !query || matches > 0;
  };
  search.addEventListener('input', filter);
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape') { search.value = ''; filter(); search.blur(); }
    if (event.key === 'Enter') {
      const first = buttons.find(button => !button.hidden);
      if (first) { first.click(); search.value = ''; filter(); search.blur(); }
    }
  });
});

const APP_THEMES = {
  arctic_glass: {
    name: 'Arctic Glass', primary: '#146c94', primaryHover: '#0e5575', accent: '#087e77',
    bgDark: '#0b1824', bgPanel: '#112434', bgCard: '#183044', bgInput: '#0e2030',
    textMain: '#edfaff', textMuted: '#a9c7d7'
  },
  warm_slate: {
    name: 'Warm Slate', primary: '#d2995b', primaryHover: '#e6ae72', accent: '#7dd3bd',
    bgDark: '#171923', bgPanel: '#20232e', bgCard: '#292d3a', bgInput: '#1c1e28',
    textMain: '#f6f0e8', textMuted: '#b7b3b0'
  },
  twitch_violet: {
    name: 'Twitch Violet',
    primary: '#9146ff',
    primaryHover: '#a668ff',
    accent: '#00f5d4',
    bgDark: '#090b10',
    bgPanel: '#111520',
    bgCard: '#161b29',
    bgInput: '#0d1018',
    textMain: '#f1f5f9',
    textMuted: '#94a3b8'
  },
  cyberpunk: {
    name: 'Cyberpunk Neon',
    primary: '#ff007f',
    primaryHover: '#ff3399',
    accent: '#00f0ff',
    bgDark: '#080a10',
    bgPanel: '#0e121c',
    bgCard: '#131826',
    bgInput: '#0b0e17',
    textMain: '#ffffff',
    textMuted: '#8b9bb4'
  },
  midnight_oled: {
    name: 'Midnight OLED',
    primary: '#3b82f6',
    primaryHover: '#60a5fa',
    accent: '#38bdf8',
    bgDark: '#000000',
    bgPanel: '#070709',
    bgCard: '#0d0d12',
    bgInput: '#050508',
    textMain: '#f8fafc',
    textMuted: '#64748b'
  },
  emerald_matrix: {
    name: 'Emerald Stream',
    primary: '#10b981',
    primaryHover: '#34d399',
    accent: '#00f5d4',
    bgDark: '#060e0a',
    bgPanel: '#0a1610',
    bgCard: '#0e1e17',
    bgInput: '#07120c',
    textMain: '#ecfdf5',
    textMuted: '#6ee7b7'
  },
  sunset_flame: {
    name: 'Sunset Flame',
    primary: '#f97316',
    primaryHover: '#fb923c',
    accent: '#ef4444',
    bgDark: '#0f090b',
    bgPanel: '#190e12',
    bgCard: '#221419',
    bgInput: '#130a0d',
    textMain: '#fff1f2',
    textMuted: '#fda4af'
  },
  royal_gold: {
    name: 'Royal VIP Gold',
    primary: '#f59e0b',
    primaryHover: '#fbbf24',
    accent: '#eab308',
    bgDark: '#0a0b12',
    bgPanel: '#12141f',
    bgCard: '#1a1c2b',
    bgInput: '#0e101a',
    textMain: '#fef3c7',
    textMuted: '#fde68a'
  },
  ice_blizzard: {
    name: 'Ice Blizzard',
    primary: '#38bdf8',
    primaryHover: '#7dd3fc',
    accent: '#818cf8',
    bgDark: '#080d1a',
    bgPanel: '#0e162a',
    bgCard: '#131e38',
    bgInput: '#0a1020',
    textMain: '#f0f9ff',
    textMuted: '#bae6fd'
  },
  synthwave: {
    name: '80s Synthwave',
    primary: '#ec4899',
    primaryHover: '#f472b6',
    accent: '#facc15',
    bgDark: '#130826',
    bgPanel: '#1c0c38',
    bgCard: '#26124a',
    bgInput: '#16092e',
    textMain: '#fdf2f8',
    textMuted: '#f472b6'
  },
  crimson_demon: {
    name: 'Crimson Demon',
    primary: '#ef4444',
    primaryHover: '#f87171',
    accent: '#ff0055',
    bgDark: '#0a0406',
    bgPanel: '#14080c',
    bgCard: '#1d0c12',
    bgInput: '#100508',
    textMain: '#ffffff',
    textMuted: '#fca5a5'
  },
  matrix_hacker: {
    name: 'Matrix Terminal',
    primary: '#00ff66',
    primaryHover: '#33ff88',
    accent: '#00ffcc',
    bgDark: '#020904',
    bgPanel: '#041308',
    bgCard: '#071c0d',
    bgInput: '#030d06',
    textMain: '#f0fff4',
    textMuted: '#86efac'
  },
  galaxy_nebula: {
    name: 'Galaxy Nebula',
    primary: '#a855f7',
    primaryHover: '#c084fc',
    accent: '#38bdf8',
    bgDark: '#080614',
    bgPanel: '#0e0b24',
    bgCard: '#151136',
    bgInput: '#0a081a',
    textMain: '#faf5ff',
    textMuted: '#d8b4fe'
  },
  gameboy_nostalgia: {
    name: 'GameBoy 90s',
    primary: '#8bac0f',
    primaryHover: '#9bbc0f',
    accent: '#306230',
    bgDark: '#0f380f',
    bgPanel: '#154715',
    bgCard: '#1d5a1d',
    bgInput: '#0b2b0b',
    textMain: '#e0f8d0',
    textMuted: '#8bac0f'
  }
};

function applyAppAppearance(s = {}) {
  const root = document.documentElement;
  const themeId = s.appTheme || 'twitch_violet';
  const preset = APP_THEMES[themeId];

  const primary = s.appPrimaryColor || (preset ? preset.primary : '#9146ff');
  const accent = s.appAccentColor || (preset ? preset.accent : '#00f5d4');
  const bgDark = s.appBgColor || (preset ? preset.bgDark : '#090b10');
  const bgCard = s.appCardColor || (preset ? preset.bgCard : '#161b29');
  const bgPanel = preset ? preset.bgPanel : hexToRgba(bgDark, 95);
  const bgInput = preset ? preset.bgInput : hexToRgba(bgDark, 98);
  const textMain = s.appTextColor || (preset ? preset.textMain : '#f1f5f9');
  const textMuted = preset ? preset.textMuted : '#94a3b8';
  const borderHighlight = hexToRgba(primary, 48);
  const glowColor = hexToRgba(primary, 40);
  const glowStrength = Number(s.appGlowStrength !== undefined ? s.appGlowStrength : 16);
  const radius = Number(s.appBorderRadius !== undefined ? s.appBorderRadius : 14);
  const glassBlur = Number(s.appGlassBlur !== undefined ? s.appGlassBlur : 16);
  const chatFont = Number(s.chatFontSize !== undefined ? s.chatFontSize : 13);

  let fontFam = "'Inter', system-ui, sans-serif";
  if (s.appFontFamily === 'Poppins') fontFam = "'Poppins', 'Inter', system-ui, sans-serif";
  else if (s.appFontFamily === 'Plus Jakarta Sans') fontFam = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif";
  else if (s.appFontFamily === 'Space Grotesk') fontFam = "'Space Grotesk', 'Inter', system-ui, sans-serif";
  else if (s.appFontFamily === 'Orbitron') fontFam = "'Orbitron', 'Inter', sans-serif";
  else if (s.appFontFamily === 'JetBrains Mono') fontFam = "'JetBrains Mono', monospace";

  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-hover', primary);
  root.style.setProperty('--primary-ink', getContrastInk(primary));
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-ink', getContrastInk(accent));
  root.style.setProperty('--bg-dark', bgDark);
  root.style.setProperty('--bg-card', bgCard);
  root.style.setProperty('--bg-panel', bgPanel);
  root.style.setProperty('--bg-input', bgInput);
  root.style.setProperty('--text-main', textMain);
  root.style.setProperty('--text-muted', textMuted);
  root.style.setProperty('--border-highlight', borderHighlight);
  root.style.setProperty('--app-glow-color', glowColor);
  root.style.setProperty('--app-glow-strength', `${glowStrength}px`);
  root.style.setProperty('--app-card-radius', `${radius}px`);
  root.style.setProperty('--app-font', fontFam);
  root.style.setProperty('--app-glass-blur', `${glassBlur}px`);
  root.style.setProperty('--chat-font-size', `${chatFont}px`);

  // Background pattern wallpaper (clear ALL previous pattern-* classes so aurora/matrix/starlight never stack)
  Array.from(document.body.classList).filter((c) => c.startsWith('pattern-')).forEach((c) => document.body.classList.remove(c));
  document.body.classList.add(`pattern-${s.appBgPattern || 'mesh'}`);

  // Density
  document.body.classList.remove('density-compact', 'density-normal', 'density-relaxed');
  document.body.classList.add(`density-${s.appUiDensity || 'normal'}`);

  // Glass effect
  document.body.classList.toggle('glass-enabled', s.appGlassEffect !== false);

  // Animation Physics
  document.body.classList.remove('anim-ultra_smooth', 'anim-cyber_snappy', 'anim-minimal', 'anim-off');
  document.body.classList.add(`anim-${s.appAnimSpeed || 'ultra_smooth'}`);

  // RGB Rainbow border
  document.body.classList.toggle('rgb-border-enabled', Boolean(s.appRgbBorder));

  // Sync quick theme dropdown in header
  const quickSel = document.getElementById('quickThemeSelect');
  if (quickSel) quickSel.value = themeId in APP_THEMES ? themeId : 'custom';

  // Sync active card in theme grid
  document.querySelectorAll('#themePresetGrid .theme-card').forEach((card) => {
    const active = card.dataset.themeId === themeId;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', String(active));
  });

  // Ambient Animation Engine
  if (typeof updateAmbientEffect === 'function') {
    updateAmbientEffect(s.appBgPattern || 'mesh');
  }

  // Modern / Classic Architecture + RGB Engine v5
  if (typeof window.applyModernStudioDesign === 'function') {
    window.applyModernStudioDesign(s);
  }
}
window.APP_THEMES = APP_THEMES;
window.applyAppAppearance = applyAppAppearance;

// AMBIENT ANIMATION ENGINE (MATRIX RAIN, CYBER AURORA, STARLIGHT, RGB WAVE)
let ambientAnimFrame = null;
let currentAmbientMode = null;

function updateAmbientEffect(pattern) {
  const canvas = document.getElementById('ambientEffectCanvas');
  if (!canvas) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) pattern = 'solid';
  if (currentAmbientMode === pattern) return;
  currentAmbientMode = pattern;

  if (ambientAnimFrame) {
    cancelAnimationFrame(ambientAnimFrame);
    ambientAnimFrame = null;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();

  if (pattern === 'matrix_rain') {
    canvas.style.display = 'block';
    const katakana = '0123456789ABCDEFｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ';
    const fontSize = 14;
    let columns = Math.max(10, Math.floor(canvas.width / fontSize));
    let drops = Array(columns).fill(1);

    const drawMatrix = () => {
      ctx.fillStyle = 'rgba(2, 9, 4, 0.08)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#00ff66';
      ctx.font = `${fontSize}px 'JetBrains Mono', monospace`;

      for (let i = 0; i < drops.length; i++) {
        const text = katakana.charAt(Math.floor(Math.random() * katakana.length));
        ctx.fillText(text, i * fontSize, drops[i] * fontSize);
        if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i]++;
      }
      ambientAnimFrame = requestAnimationFrame(drawMatrix);
    };
    drawMatrix();
  } else if (pattern === 'cyber_aurora') {
    canvas.style.display = 'block';
    let t = 0;
    const drawAurora = () => {
      t += 0.006;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const grad1 = ctx.createRadialGradient(
        canvas.width * (0.35 + 0.2 * Math.sin(t * 0.7)),
        canvas.height * (0.35 + 0.15 * Math.cos(t * 0.5)),
        50,
        canvas.width * 0.4,
        canvas.height * 0.4,
        canvas.width * 0.6
      );
      grad1.addColorStop(0, 'rgba(145, 70, 255, 0.25)');
      grad1.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad1;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const grad2 = ctx.createRadialGradient(
        canvas.width * (0.65 + 0.15 * Math.cos(t * 0.6)),
        canvas.height * (0.6 + 0.2 * Math.sin(t * 0.8)),
        40,
        canvas.width * 0.7,
        canvas.height * 0.6,
        canvas.width * 0.55
      );
      grad2.addColorStop(0, 'rgba(0, 245, 212, 0.2)');
      grad2.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad2;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ambientAnimFrame = requestAnimationFrame(drawAurora);
    };
    drawAurora();
  } else if (pattern === 'starlight_particles') {
    canvas.style.display = 'block';
    const count = 60;
    const stars = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      radius: Math.random() * 2 + 0.8,
      speed: Math.random() * 0.4 + 0.15,
      alpha: Math.random(),
      fade: (Math.random() * 0.01 + 0.005) * (Math.random() > 0.5 ? 1 : -1)
    }));

    const drawStars = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      stars.forEach((s) => {
        s.y -= s.speed;
        if (s.y < 0) {
          s.y = canvas.height;
          s.x = Math.random() * canvas.width;
        }
        s.alpha += s.fade;
        if (s.alpha > 1 || s.alpha < 0.2) s.fade = -s.fade;

        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(168, 85, 247, ${s.alpha * 0.8})`;
        ctx.shadowColor = '#00f5d4';
        ctx.shadowBlur = 8;
        ctx.fill();
      });
      ambientAnimFrame = requestAnimationFrame(drawStars);
    };
    drawStars();
  } else if (pattern === 'rgb_gaming_pulse') {
    canvas.style.display = 'block';
    let hue = 0;
    const drawRgb = () => {
      hue = (hue + 0.6) % 360;
      document.documentElement.style.setProperty('--rgb-angle', `${hue}deg`);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, `hsla(${hue}, 80%, 55%, 0.08)`);
      grad.addColorStop(0.5, `hsla(${(hue + 90) % 360}, 85%, 55%, 0.05)`);
      grad.addColorStop(1, `hsla(${(hue + 180) % 360}, 80%, 55%, 0.08)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ambientAnimFrame = requestAnimationFrame(drawRgb);
    };
    drawRgb();
  } else {
    // mesh, grid, dots, solid
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.display = 'none';
  }
}

// WEB AUDIO CYBER SOUND SYNTHESIZER
let uiAudioCtx = null;
function playUiCyberSound(type = 'click', forceTest = false) {
  if (!forceTest && (!window.settings || window.settings.appUiSounds !== true)) return;
  const volPct = Number((window.settings && window.settings.appUiSoundVolume) ?? 35);
  if (!forceTest && volPct <= 0) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!uiAudioCtx) uiAudioCtx = new AudioCtx();
    if (uiAudioCtx.state === 'suspended') uiAudioCtx.resume();

    const now = uiAudioCtx.currentTime;
    const osc = uiAudioCtx.createOscillator();
    const gain = uiAudioCtx.createGain();
    const vol = (Math.max(1, volPct) / 100) * 0.05;

    if (type === 'tab') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(750, now + 0.06);
      gain.gain.setValueAtTime(vol * 0.8, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now);
      osc.stop(now + 0.07);
    } else if (type === 'chat') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1200, now + 0.045);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.05);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(650, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.035);
      gain.gain.setValueAtTime(vol * 0.7, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.start(now);
      osc.stop(now + 0.04);
    }

    osc.connect(gain);
    gain.connect(uiAudioCtx.destination);
  } catch (e) {}
}

function renderAppDesignPreview() {
  const card = document.getElementById('appPreviewCard');
  if (!card) return;
  card.style.borderRadius = `var(--app-card-radius, 14px)`;
  card.style.fontFamily = `var(--app-font)`;
}

function updateTopQuickButtons() {
  const popBtn = document.getElementById('quickPopupToggleBtn');
  if (popBtn) {
    const on = settings.popupEnabled !== false;
    popBtn.textContent = on ? '🔔 Popups: AN' : '🔕 Popups: AUS';
    popBtn.classList.toggle('active', on);
  }
}

// LIVE INTERACTIVE POPUP PREVIEW IN SETTINGS
function renderLivePopupPreview() {
  const box = document.getElementById('livePopupPreviewCard');
  if (!box) return;

  const c1 = hexToRgba(settings.popupBgColor || '#121524', settings.popupBgOpacity ?? 92);
  const c2 = hexToRgba(settings.popupBgColor2 || '#1f1638', settings.popupBgOpacity ?? 92);
  const bg = settings.popupUseGradient !== false ? `linear-gradient(135deg, ${c1}, ${c2})` : c1;
  const borderCol = settings.popupBorderColor || '#9146ff';
  const borderW = Number(settings.popupBorderWidth ?? 2);
  const radius = Number(settings.popupBorderRadius ?? 14);
  const glow = Number(settings.popupGlowStrength ?? 16);
  const fontSize = Number(settings.popupFontSize || 16);
  const textCol = settings.popupTextColor || '#ffffff';

  const isTransparent = Number(settings.popupBgOpacity ?? 92) <= 5;
  if (isTransparent) {
    box.style.background = 'transparent';
    box.style.backdropFilter = 'none';
    box.style.webkitBackdropFilter = 'none';
    box.style.boxShadow = glow > 0 ? `0 0 ${glow}px ${hexToRgba(borderCol, 55)}` : 'none';
    box.style.border = borderW > 0 ? `${borderW}px solid ${borderCol}` : 'none';
  } else {
    box.style.background = settings.popupStyle === 'light_clean' ? '#ffffff' : bg;
    box.style.backdropFilter = 'blur(14px)';
    box.style.webkitBackdropFilter = 'blur(14px)';
    box.style.boxShadow = `0 8px 24px rgba(0,0,0,0.5), 0 0 ${glow}px ${glow > 0 ? hexToRgba(borderCol, 55) : 'transparent'}`;
    box.style.border = `${borderW}px solid ${settings.popupStyle === 'gold_vip' ? '#fbbf24' : borderCol}`;
  }
  box.style.color = settings.popupStyle === 'light_clean' ? '#0f172a' : textCol;
  box.style.borderRadius = settings.popupStyle === 'minimal_pill' ? '26px' : `${radius}px`;
  box.style.fontSize = `${fontSize}px`;
  box.style.fontFamily = settings.popupStyle === 'matrix_code' ? "'JetBrains Mono', monospace" : `'${settings.popupFontFamily || 'Inter'}', sans-serif`;

  const avatarHtml = settings.popupShowAvatar !== false
    ? `<div style="width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,${borderCol},#4f46e5);display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff;flex-shrink:0;">S</div>`
    : '';

  const badgeHtml = settings.popupShowBadges !== false
    ? `<span style="background:#10b981;color:#052e16;font-size:10px;font-weight:800;padding:1px 5px;border-radius:4px;">VIP</span>`
    : '';

  const timerHtml = settings.popupShowTimerBar !== false
    ? `<div style="position:absolute;bottom:0;left:0;height:3px;width:68%;background:${borderCol};"></div>`
    : '';

  box.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:12px;">
      ${avatarHtml}
      <div style="flex:1;min-width:0;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:3px;">
          <div style="display:flex;align-items:center;gap:6px;">
            ${badgeHtml}
            <strong style="color:${borderCol};">StreamFan99</strong>
          </div>
          <span style="font-size:11px;opacity:0.7;">22:15</span>
        </div>
        <div style="line-height:1.35;">Mega geiler Stream heute! Die Popups sehen krank aus 🔥</div>
      </div>
    </div>
    ${timerHtml}
  `;
}

// LIVE INTERACTIVE OVERLAY PREVIEW IN SETTINGS
function renderLiveOverlayPreview() {
  const box = document.getElementById('liveOverlayPreviewBox');
  const topbar = document.getElementById('liveOverlayPreviewTopbar');
  const tag = document.getElementById('ovTopbarStateLabel');
  const m1 = document.getElementById('ovPrevMsg1');
  const m2 = document.getElementById('ovPrevMsg2');
  if (!box || !m1 || !m2) return;

  const bgOpacity = Number(settings.overlayBgOpacity ?? 0);
  const outerBorderW = Number(settings.overlayOuterBorderWidth ?? 0);
  const outerBorderCol = settings.overlayOuterBorderColor || '#9146ff';
  const outerGlow = Number(settings.overlayOuterGlow ?? 0);

  box.style.background = bgOpacity <= 5 ? 'transparent' : hexToRgba(settings.overlayBgColor || '#0c0e14', bgOpacity);
  box.style.border = outerBorderW > 0
    ? `${outerBorderW}px solid ${outerBorderCol}`
    : (bgOpacity <= 5 ? 'none' : '1px dashed rgba(255,255,255,0.15)');
  box.style.boxShadow = outerGlow > 0 ? `0 0 ${outerGlow}px ${hexToRgba(outerBorderCol, 55)}` : 'none';

  const mode = settings.overlayTopbarMode || 'hover';
  if (topbar && tag) {
    if (mode === 'hidden') {
      topbar.style.opacity = '0.2';
      tag.textContent = 'Komplett ausgeblendet';
    } else if (mode === 'hover') {
      topbar.style.opacity = '0.55';
      tag.textContent = 'Unsichtbar (Nur bei Maus-Hover)';
    } else {
      topbar.style.opacity = '1';
      tag.textContent = 'Immer sichtbar';
    }
  }

  const bubbleOpacity = Number(settings.overlayBubbleBgOpacity ?? 82);
  const bubbleBg = hexToRgba(settings.overlayBubbleBgColor || '#121622', bubbleOpacity);
  const bubbleBorderW = Number(settings.overlayBubbleBorderWidth ?? 0);
  const bubbleBorderCol = settings.overlayBubbleBorderColor || '#9146ff';
  const textCol = settings.overlayTextColor || '#f1f4fb';
  const fontSize = Number(settings.overlayFontSize || 18);

  let shadow = 'none';
  if (settings.overlayTextShadow === 'strong') shadow = '0 2px 5px rgba(0,0,0,0.95), 0 0 2px #000';
  else if (settings.overlayTextShadow === 'soft') shadow = '0 1px 3px rgba(0,0,0,0.75)';

  [m1, m2].forEach((m, idx) => {
    m.style.background = bubbleOpacity <= 5 ? 'transparent' : bubbleBg;
    const bCol = (settings.overlayBubbleUseUserColor && idx === 0) ? '#10b981' : bubbleBorderCol;
    m.style.border = (bubbleBorderW > 0) ? `${bubbleBorderW}px solid ${bCol}` : 'none';
    m.style.borderRadius = `${settings.overlayBorderRadius ?? 10}px`;
    m.style.color = textCol;
    m.style.fontSize = `${Math.min(22, fontSize)}px`;
    m.style.textShadow = shadow;
    m.style.backdropFilter = (bubbleOpacity > 15) ? 'blur(8px)' : 'none';
    m.style.webkitBackdropFilter = (bubbleOpacity > 15) ? 'blur(8px)' : 'none';
    m.style.boxShadow = 'none';
  });
}

// UI HELPER FUNCTIONS (GLOBAL SCOPE)
function setVal(id, v) {
  const el = document.getElementById(id);
  if (el && v !== undefined && v !== null) el.value = v;
}
function setCheck(id, v) {
  const el = document.getElementById(id);
  if (el) el.checked = !!v;
}
function setText(id, v) {
  const el = document.getElementById(id);
  if (el && v !== undefined && v !== null) el.textContent = String(v);
}

// POPULATE UI FROM SETTINGS
function populateSettingsUI(s) {
  settings = { ...settings, ...s };
  window.__spSettings = settings;

  setVal('channelInput', s.channel || 'crew_sun79');
  setCheck('ttsEnabledToggle', Boolean(s.ttsEnabled));
  setCheck('ttsOwnChannelOnlyToggle', s.ttsOwnChannelOnly !== false);
  if (typeof window.setStudioScope === 'function') {
    window.setStudioScope(window.activeStudioScope || 'own');
  }
  if (typeof window.syncSoundboardDeckFromSettings === 'function') {
    window.syncSoundboardDeckFromSettings(s);
  }
  if (typeof window.syncFaceFilterFromSettings === 'function') {
    window.syncFaceFilterFromSettings(s);
  }
  // Sync Chat Sound & Highlight Preferences (v5.1.0)
  setCheck('chatMessageSoundToggle', s.chatMessageSoundEnabled === true);
  setCheck('chatHighlightSoundToggle', s.chatHighlightSound === true);
  if (typeof window.syncChatSoundBellUI === 'function') window.syncChatSoundBellUI();
  const hlInput = document.getElementById('chatHighlightWordsInput');
  if (hlInput) {
    hlInput.value = Array.isArray(s.chatHighlightWords) ? s.chatHighlightWords.join(', ') : '';
  }
  updateChatTabTtsButtonUI();
  if (typeof applyChatDisplayPreferences === 'function') applyChatDisplayPreferences(s);
  const activeDispCh = cleanChannelInput((s.activeChatTab && s.activeChatTab !== 'all') ? s.activeChatTab : (s.channel || ''));
  const initChBadge = document.getElementById('chatChannelBadge');
  if (initChBadge && activeDispCh) initChBadge.textContent = `#${activeDispCh}`;
  setVal('voiceSelect', s.voice || 'de-DE-KatjaNeural');
  setVal('volumeSlider', s.volume ?? 85);
  setText('volumeVal', `${s.volume ?? 85}%`);
  setVal('rateSlider', s.rate ?? 5);
  setText('rateVal', `${(s.rate ?? 5) >= 0 ? '+' : ''}${s.rate ?? 5}%`);
  setVal('pitchSlider', s.pitch ?? 0);
  setText('pitchVal', `${(s.pitch ?? 0) >= 0 ? '+' : ''}${s.pitch ?? 0} Hz`);
  setCheck('readUsernameToggle', s.readUsername !== false);
  setVal('usernameTemplateInput', s.usernameTemplate || '{user} sagt: {message}');

  // Popups
  setCheck('popupEnabledToggle', s.popupEnabled !== false);
  setVal('popupDisplaySelect', String(s.popupDisplayIndex ?? 0));
  setVal('popupWidthInput', s.popupWidth ?? 410);
  setVal('popupHeightInput', s.popupHeight ?? 560);
  setVal('popupOffsetXInput', s.popupOffsetX ?? 24);
  setVal('popupOffsetYInput', s.popupOffsetY ?? 24);
  setVal('popupStyleSelect', s.popupStyle || 'cyber_neon');
  setVal('popupAnimationSelect', s.popupAnimation || 'bounce');
  setVal('popupBgColorInput', s.popupBgColor || '#121524');
  setVal('popupBgColor2Input', s.popupBgColor2 || '#1f1638');
  setVal('popupBorderColorInput', s.popupBorderColor || '#9146ff');
  setVal('popupBgOpacitySlider', s.popupBgOpacity ?? 92);
  setText('popupBgOpacityVal', (s.popupBgOpacity ?? 92) <= 5 ? '0% (100% Unsichtbar)' : `${s.popupBgOpacity ?? 92}%`);
  setVal('popupBorderWidthSlider', s.popupBorderWidth ?? 2);
  setText('popupBorderWidthVal', `${s.popupBorderWidth ?? 2} px`);
  setVal('popupGlowStrengthSlider', s.popupGlowStrength ?? 16);
  setText('popupGlowStrengthVal', `${s.popupGlowStrength ?? 16} px`);
  setVal('popupBorderRadiusSlider', s.popupBorderRadius ?? 14);
  setText('popupBorderRadiusVal', `${s.popupBorderRadius ?? 14} px`);
  setVal('popupFontSizeInput', s.popupFontSize ?? 16);
  setVal('popupDurationInput', s.popupDuration ?? 7);
  setVal('popupMaxCountInput', s.popupMaxCount ?? 4);
  setCheck('popupUseGradientToggle', s.popupUseGradient !== false);
  setCheck('popupUseUserColorBorderToggle', s.popupUseUserColorBorder !== false);
  setCheck('popupShowAvatarToggle', s.popupShowAvatar !== false);
  setCheck('popupShowBadgesToggle', s.popupShowBadges !== false);
  setCheck('popupShowTimerBarToggle', s.popupShowTimerBar !== false);
  setCheck('popupClickThroughToggle', s.popupClickThrough !== false);
  setCheck('popupSoundEnabledToggle', !!s.popupSoundEnabled);
  setVal('popupSoundTypeSelect',s.popupSoundType||'pop');
  setVal('popupSoundVolumeSlider',s.popupSoundVolume??40);
  setText('popupSoundVolumeValue',`${s.popupSoundVolume??40} %`);

  document.querySelectorAll('#popupPosGrid .pos-cell').forEach((cell) => {
    cell.classList.toggle('active', !s.popupUseCustomPos && cell.dataset.pos === (s.popupPosition || 'top-right'));
  });

  // Overlay & Frame
  setVal('overlayTopbarModeSelect', s.overlayTopbarMode || 'hover');
  setVal('overlayBgOpacitySlider', s.overlayBgOpacity ?? 0);
  setText('overlayBgOpacityVal', (s.overlayBgOpacity ?? 0) <= 5 ? '0% (100% Unsichtbar)' : `${s.overlayBgOpacity}%`);
  setVal('overlayOuterBorderWidthSlider', s.overlayOuterBorderWidth ?? 0);
  setText('overlayOuterBorderWidthVal', (s.overlayOuterBorderWidth ?? 0) === 0 ? '0 px (Unsichtbar)' : `${s.overlayOuterBorderWidth} px`);
  setVal('overlayBgColorInput', s.overlayBgColor || '#0c0e14');
  setVal('overlayOuterBorderColorInput', s.overlayOuterBorderColor || '#9146ff');
  setVal('overlayOuterGlowSlider', s.overlayOuterGlow ?? 0);
  setText('overlayOuterGlowVal', `${s.overlayOuterGlow ?? 0} px`);
  setVal('overlayWidthInput', s.overlayWidth ?? 440);
  setVal('overlayHeightInput', s.overlayHeight ?? 640);
  setCheck('overlayAlwaysOnTopToggle', s.overlayAlwaysOnTop !== false);
  setCheck('overlayAlwaysOnTopToggleVoice', s.overlayAlwaysOnTop !== false);
  setCheck('overlayClickThroughToggle', !!s.overlayClickThrough);

  // Stream PiP Settings (normalize both legacy 0..1 floats and 20..100 percentages)
  setCheck('streamPipAlwaysOnTopToggle', s.streamPipAlwaysOnTop !== false);
  setCheck('streamPipClickThroughToggle', !!s.streamPipClickThrough);
  const rawPipOp = s.streamPipOpacity !== undefined ? Number(s.streamPipOpacity) : 100;
  const pipOpacityPct = Math.max(20, Math.min(100, Math.round(rawPipOp <= 1 ? rawPipOp * 100 : rawPipOp)));
  setVal('streamPipOpacitySlider', pipOpacityPct);
  setText('streamPipOpacityVal', `${pipOpacityPct}%`);

  setVal('overlayBubbleBgOpacitySlider', s.overlayBubbleBgOpacity ?? 82);
  setText('overlayBubbleBgOpacityVal', (s.overlayBubbleBgOpacity ?? 82) <= 5 ? '0% (Nur Schrift - Keine Box!)' : `${s.overlayBubbleBgOpacity ?? 82}%`);
  setVal('overlayBubbleBorderWidthSlider', s.overlayBubbleBorderWidth ?? 0);
  setText('overlayBubbleBorderWidthVal', `${s.overlayBubbleBorderWidth ?? 0} px`);
  setVal('overlayBubbleBgColorInput', s.overlayBubbleBgColor || '#121622');
  setVal('overlayBubbleBorderColorInput', s.overlayBubbleBorderColor || '#9146ff');
  setVal('overlayTextColorInput', s.overlayTextColor || '#f1f4fb');
  setVal('overlayFontSizeInput', s.overlayFontSize ?? 18);
  setVal('overlayTextShadowSelect', s.overlayTextShadow || 'strong');
  setVal('overlayAutoHideInput', s.overlayAutoHide ?? 0);
  setVal('overlayDirectionSelect', s.overlayDirection || 'bottom-up');
  setVal('overlayAnimationSelect', s.overlayAnimation || 'slide');
  setCheck('overlayBubbleUseUserColorToggle', !!s.overlayBubbleUseUserColor);
  setCheck('overlayShowBadgesToggle', s.overlayShowBadges !== false);
  setCheck('overlayShowTimestampToggle', !!s.overlayShowTimestamp);
  setCheck('overlayShowTranslationToggle', s.overlayShowTranslation !== false);

  // Auth & Profile
  setVal('authUsernameInput', s.authUsername || '');
  setVal('authTokenInput', s.authOAuthToken || '');
  updateAuthProfileUI();

  // Filters & Translator
  setVal('ttsAllowedRolesSelect', s.ttsAllowedRoles || 'all');
  setVal('minLengthInput', s.minLength ?? 2);
  setVal('maxLengthInput', s.maxLength ?? 200);
  setVal('userCooldownInput', s.userCooldownSeconds ?? 0);
  setCheck('filterCommandsToggle', s.filterCommands !== false);
  setCheck('filterBotsToggle', s.filterBots !== false);
  setCheck('replaceLinksToggle', s.replaceLinks !== false);
  setCheck('limitRepeatedCharsToggle', s.limitRepeatedChars !== false);
  setVal('blockedWordsInput', Array.isArray(s.blockedWords) ? s.blockedWords.join(', ') : '');
  setVal('mutedUsersInput', Array.isArray(s.mutedUsers) ? s.mutedUsers.join(', ') : '');
  setCheck('translateEnabledToggle', s.translateEnabled !== false);
  setVal('targetLanguageSelect', s.targetLanguage || 'de');
  setVal('ignoredLanguagesInput', Array.isArray(s.ignoredLanguages) ? s.ignoredLanguages.join(', ') : '');

  // App Appearance & Themes
  applyAppAppearance(s);
  renderAppDesignPreview();
  const activeThemeId = s.appTheme || 'twitch_violet';
  const activePreset = APP_THEMES[activeThemeId];
  const primaryCol = s.appPrimaryColor || (activePreset ? activePreset.primary : '#9146ff');
  const accentCol = s.appAccentColor || (activePreset ? activePreset.accent : '#00f5d4');
  const bgDarkCol = s.appBgColor || (activePreset ? activePreset.bgDark : '#090b10');
  const bgCardCol = s.appCardColor || (activePreset ? activePreset.bgCard : '#161b29');
  const textMainCol = s.appTextColor || (activePreset ? activePreset.textMain : '#f1f5f9');

  setVal('appPrimaryColorInput', primaryCol);
  setText('appPrimaryColorVal', primaryCol.toUpperCase());
  setVal('appAccentColorInput', accentCol);
  setText('appAccentColorVal', accentCol.toUpperCase());
  setVal('appBgColorInput', bgDarkCol);
  setText('appBgColorVal', bgDarkCol.toUpperCase());
  setVal('appCardColorInput', bgCardCol);
  setText('appCardColorVal', bgCardCol.toUpperCase());
  setVal('appTextColorInput', textMainCol);
  setText('appTextColorVal', textMainCol.toUpperCase());
  setVal('appFontFamilySelect', s.appFontFamily || 'Inter');
  setVal('appBgPatternSelect', s.appBgPattern || 'mesh');
  setVal('appBorderRadiusSlider', s.appBorderRadius ?? 14);
  setText('appBorderRadiusVal', `${s.appBorderRadius ?? 14} px`);
  setVal('appGlowStrengthSlider', s.appGlowStrength ?? 16);
  setText('appGlowStrengthVal', `${s.appGlowStrength ?? 16} px`);
  setVal('appUiDensitySelect', s.appUiDensity || 'normal');
  setCheck('appGlassEffectToggle', s.appGlassEffect !== false);

  // UI Audio & Klick-Sounds
  const uiSoundsOn = s.appUiSounds === true;
  setCheck('appUiSoundsToggle', uiSoundsOn);
  setCheck('appUiSoundsToggle2', uiSoundsOn);
  setVal('appUiSoundVolumeSlider', s.appUiSoundVolume ?? 35);
  setText('appUiSoundVolumeVal', `${s.appUiSoundVolume ?? 35}%`);
  const uiChip = document.getElementById('uiSoundsStateChip');
  if (uiChip) {
    if (uiSoundsOn) {
      uiChip.textContent = 'Aktiv (Klick-Audio an)';
      uiChip.style.background = 'rgba(16,185,129,0.15)';
      uiChip.style.color = '#10b981';
      uiChip.style.borderColor = 'rgba(16,185,129,0.3)';
    } else {
      uiChip.textContent = 'Stummgeschaltet (Aus)';
      uiChip.style.background = 'rgba(239,68,68,0.15)';
      uiChip.style.color = '#ef4444';
      uiChip.style.borderColor = 'rgba(239,68,68,0.3)';
    }
  }

  // Voice Changer Settings Values (inkl. gespeicherter Custom-FX Regler)
  setCheck('vcMonitorToggle', s.voiceChangerMonitorEnabled === true);
  setCheck('vcNoiseSuppressionToggle', s.voiceChangerNoiseSuppression !== false);
  setCheck('vcVoiceMeeterModeToggle', s.voiceChangerVoicemeeterMode === true);
  setCheck('vcAiEnabledToggle', s.voiceChangerAiEnabled === true);
  setVal('vcAiModelId', s.voiceChangerAiModel || 'beatrice-jvs');
  setVal('vcAiSpeakerId', s.voiceChangerAiSpeaker || 0);
  setCheck('vcAiPitchMatchToggle', s.voiceChangerAiPitchMatch !== false);
  setVal('vcVoiceMeeterStripSelect', s.voiceChangerVoicemeeterStrip ?? 0);
  if (window.voiceChanger) window.voiceChanger.noiseSuppressionEnabled = s.voiceChangerNoiseSuppression !== false;
  setVal('vcMonitorVolSlider', s.voiceChangerMonitorVolume ?? 75);
  setText('vcMonitorVolVal', `${s.voiceChangerMonitorVolume ?? 75}%`);
  setVal('vcInputDeviceSelect', s.voiceChangerInputDeviceId || 'default');
  setVal('vcOutputDeviceSelect', s.voiceChangerOutputDeviceId || '');
  setVal('vcMonitorDeviceSelect', s.voiceChangerMonitorDeviceId || 'default');
  updateCustomFxSliders({
    pitch: s.voiceChangerPitch ?? 2.8,
    formant: s.voiceChangerFormant ?? 22,
    robot: s.voiceChangerRobot ?? 0,
    distortion: s.voiceChangerDistortion ?? 0,
    reverb: s.voiceChangerReverb ?? 0,
    echo: s.voiceChangerEcho ?? 0,
    noiseGate: s.voiceChangerNoiseGate ?? -55,
    eqBass: s.voiceChangerEqBass ?? 2,
    eqMid: s.voiceChangerEqMid ?? 2,
    eqTreble: s.voiceChangerEqTreble ?? 4
  });

  // Central Sound & Audio Settings Values (inkl. Event-Sounds & Eigener-Kanal-Filter)
  const actOn = s.activitySoundsEnabled === true;
  activitySoundsEnabled = actOn;
  setCheck('settingsActivitySoundsToggle', actOn);
  const btnToggleActSound = document.getElementById('btnToggleActivitySound');
  if (btnToggleActSound) {
    btnToggleActSound.textContent = actOn ? '🔔 Event-Sounds: AN' : '🔕 Event-Sounds: AUS';
    btnToggleActSound.classList.toggle('active', actOn);
  }
  const actVol = s.activitySoundsVolume ?? 65;
  setVal('settingsActivitySoundsVolumeSlider', actVol);
  setText('settingsActivitySoundsVolumeVal', `${actVol}%`);
  setVal('activityTabVolumeSlider', actVol);
  setText('activityTabVolumeVal', `${actVol}%`);

  const onlyLive = s.activityOnlyWhenLive !== false;
  setCheck('activityOnlyWhenLiveToggle', onlyLive);
  setCheck('settingsActivityOnlyWhenLiveToggle', onlyLive);

  setCheck('activitySoundFollowEnabledToggle', s.activitySoundFollowEnabled !== false);
  setCheck('activitySoundSubEnabledToggle', s.activitySoundSubEnabled !== false);
  setCheck('activitySoundRaidEnabledToggle', s.activitySoundRaidEnabled !== false);
  setCheck('activitySoundBitsEnabledToggle', s.activitySoundBitsEnabled !== false);

  const followSnd = s.activitySoundFollow || 'levelup';
  const subSnd = s.activitySoundSub || 'subhorn';
  const raidSnd = s.activitySoundRaid || 'hypetrain';
  const bitsSnd = s.activitySoundBits || 'cheerbits';
  setVal('activitySoundFollowSelect', followSnd);
  setVal('settingsActivitySoundFollowSelect', followSnd);
  setVal('activitySoundSubSelect', subSnd);
  setVal('settingsActivitySoundSubSelect', subSnd);
  setVal('activitySoundRaidSelect', raidSnd);
  setVal('settingsActivitySoundRaidSelect', raidSnd);
  setVal('activitySoundBitsSelect', bitsSnd);
  setVal('settingsActivitySoundBitsSelect', bitsSnd);

  // Persistente UI-Zustände (Kategorien, Sortierung, Ambilight, Dual-Stream, Stream-Mute)
  if (s.categoriesSort) setVal('categoriesSortSelect', s.categoriesSort);
  if (s.categoriesLayout) setCategoriesLayout(s.categoriesLayout, false);
  if (s.followedSortOrder) {
    followedSortOrder = s.followedSortOrder;
    setVal('followedSortSelect', s.followedSortOrder);
  }
  if (s.dualStreamChannel2) setVal('dualStreamSecondInput', s.dualStreamChannel2);
  if (s.inAppStreamMuted !== undefined) {
    isInAppStreamMuted = Boolean(s.inAppStreamMuted);
    syncAllStreamMuteButtonsUI();
  }
  if (s.ambilightEnabled !== undefined) {
    const stage = document.getElementById('twitchStageContainer');
    const ambBtn = document.getElementById('twitchTabAmbilightBtn');
    if (stage) stage.classList.toggle('ambilight-active', Boolean(s.ambilightEnabled));
    if (ambBtn) ambBtn.classList.toggle('active', Boolean(s.ambilightEnabled));
  }

  setVal('settingsSoundboardVolumeSlider', s.soundboardVolume ?? 80);
  setText('settingsSoundboardVolumeVal', `${s.soundboardVolume ?? 80}%`);
  setVal('settingsSoundboardDeviceSelect', s.soundboardAudioDeviceId || 'default');
  if (window.soundEngine) {
    if (s.soundboardVolume !== undefined) {
      window.soundEngine.setVolume(Number(s.soundboardVolume) / 100);
    }
    if (s.soundboardAudioDeviceId) {
      window.soundEngine.setMainSinkId(s.soundboardAudioDeviceId);
    }
  }

  // Tray & Windows Autostart
  setCheck('closeToTrayToggle', s.closeToTray !== false);
  setCheck('minimizeToTrayToggle', !!s.minimizeToTray);
  setCheck('autoStartWithWindowsToggle', !!s.autoStartWithWindows);
  setCheck('startMinimizedToggle', !!s.startMinimized);

  // Automatische Updates & Version
  setVal('updateRepoInput', s.updateRepo || 'bengessert-ui/streampulse-studio');
  setVal('customUpdateUrlInput', s.customUpdateUrl || '');
  setCheck('autoCheckUpdatesToggle', s.autoCheckUpdates !== false);
  setVal('infoRepoInput', s.updateRepo || 'bengessert-ui/streampulse-studio');
  setCheck('infoAutoCheckToggle', s.autoCheckUpdates !== false);

  // Soundboard & Master Volume
  setVal('soundboardVolumeSlider', s.soundboardVolume ?? 80);
  setText('soundboardVolumeVal', `${s.soundboardVolume ?? 80}%`);
  setVal('soundboardCooldownInput', s.soundboardCooldown ?? 4);
  setVal('soundboardRoleSelect', s.soundboardRole || 'all');
  setCheck('soundboardChatTriggersToggle', s.soundboardChatTriggersEnabled !== false);
  if (window.soundEngine) {
    window.soundEngine.setVolume((s.soundboardVolume ?? 80) / 100);
  }

  // Discord & Virtual Audio Routing
  setCheck('discordAudioRoutingToggle', !!s.discordAudioRouting);
  const discordGroup = document.getElementById('discordRoutingSettingsGroup');
  if (discordGroup) discordGroup.style.display = s.discordAudioRouting ? 'block' : 'none';
  setVal('discordVolumeSlider', s.discordVolume ?? 80);
  setText('discordVolumeVal', `${s.discordVolume ?? 80}%`);
  if (window.soundEngine) {
    window.soundEngine.setDiscordRouting(!!s.discordAudioRouting, s.discordAudioDeviceId || '', (s.discordVolume ?? 80) / 100);
    if (typeof window.soundEngine.setLocalMonitorMode === 'function') {
      window.soundEngine.setLocalMonitorMode(s.soundboardLocalMonitor || 'auto');
    }
  }
  setVal('sbLocalMonitorModeSelect', s.soundboardLocalMonitor || 'auto');
  loadAudioDevices();

  // Rollen & Berechtigungen & Anti-Spam
  setVal('botTtsAllowedRolesSelect', s.ttsAllowedRoles || 'all');
  setVal('ttsMaxPerUserPerMinuteInput', s.ttsMaxPerUserPerMinute || 0);
  setCheck('ttsChannelPointsOnlyToggle', !!s.ttsChannelPointsOnly);
  setVal('ttsChannelPointsRewardTitleInput', s.ttsChannelPointsRewardTitle || '');

  // OBS Studio Einstellungen
  setVal('obsHostInput', s.obsHost || 'localhost');
  setVal('obsPortInput', s.obsPort || 4455);
  setVal('obsPasswordInput', s.obsPassword || '');
  setCheck('obsAutoConnectToggle', !!s.obsAutoConnect);

  // Globale Tastatur-Hotkeys
  setCheck('hotkeysEnabledToggle', s.hotkeysEnabled !== false);
  syncHotkeysUI(s);

  // Sidebar collapsed state
  const appSb = document.getElementById('appSidebar');
  if (appSb) {
    if (s.sidebarCollapsed) {
      appSb.classList.add('collapsed');
    } else {
      appSb.classList.remove('collapsed');
    }
  }

  // Chat Addons & Emotes
  setCheck('emotes7tvToggle', s.emotes7tv !== false);
  setCheck('emotesBttvToggle', s.emotesBttv !== false);
  setCheck('emotesFfzToggle', s.emotesFfz !== false);
  setCheck('filterEmoteSpamToggle', !!s.filterEmoteSpam);
  setCheck('ttsActiveChannelOnlyToggle', !!s.ttsActiveChannelOnly);

  // Multi-Channel Tabs & In-App Stream
  const joined = Array.isArray(s.joinedChannels) && s.joinedChannels.length > 0
    ? s.joinedChannels
    : [cleanChannelInput(s.channel || 'crew_sun79')];
  renderChatTabs(joined, s.activeChatTab || 'all');
  updateInAppStreamState(!!s.showStreamInApp, s.activeChatTab || s.channel);

  // Layout Sizes (Resizable Chat & Sidebar)
  applyChatPanelWidth(s.chatPanelWidth ?? 380, false);
  applySidebarWidth(s.sidebarWidth ?? 235, false);

  renderFavorites(s.favoriteChannels || []);
  renderQuickStreamersBar();
  renderLivePopupPreview();
  renderLiveOverlayPreview();
  updateTopQuickButtons();

  // v3.7.1: Restore persisted UI views, sort orders, Ambilight, In-App Mute & Active Main Tab
  setVal('categoriesSortSelect', s.categoriesSort || 'popular');
  setCategoriesLayout(s.categoriesLayout || localStorage.getItem('streampulse_categories_layout') || 'grid', false);
  if (s.followedSortOrder) {
    followedSortOrder = s.followedSortOrder;
    setVal('followedSortSelect', s.followedSortOrder);
  }
  const stageEl = document.getElementById('twitchStageContainer');
  const ambBtn = document.getElementById('twitchTabAmbilightBtn');
  if (stageEl && ambBtn) {
    const ambOn = s.ambilightEnabled !== false;
    stageEl.classList.toggle('ambilight-active', ambOn);
    ambBtn.classList.toggle('active', ambOn);
  }
  if (typeof s.inAppStreamMuted === 'boolean') {
    isInAppStreamMuted = s.inAppStreamMuted;
    const muteBtn = document.getElementById('inAppStreamMuteBtn');
    if (muteBtn) {
      muteBtn.textContent = isInAppStreamMuted ? '🔇 Mute' : '🔊 Ton AN';
      muteBtn.classList.toggle('active', !isInAppStreamMuted);
    }
  }
  if (s.dualStreamChannel2) {
    setVal('dualStreamSecondInput', s.dualStreamChannel2);
  }

  updateAuthProfileUI();

  if (!window.__initialTabRestored && s.activeMainTab) {
    window.__initialTabRestored = true;
    const targetBtn = document.querySelector(`.sidebar .nav-btn[data-tab="${s.activeMainTab}"]`);
    if (targetBtn && targetBtn.style.display !== 'none') {
      switchToTab(s.activeMainTab);
    }
  }
}

// RESIZABLE WORKSPACE (CHAT & SIDEBAR)
function applyChatPanelWidth(w, save = false) {
  const width = Math.max(260, Math.min(850, Number(w) || 380));
  document.documentElement.style.setProperty('--chat-width', `${width}px`);
  const panel = document.getElementById('appLivePanel');
  if (panel) panel.style.width = `${width}px`;

  const slider = document.getElementById('chatPanelWidthSlider');
  const label = document.getElementById('chatPanelWidthVal');
  if (slider) slider.value = width;
  if (label) label.textContent = `${width} px`;

  if (save) {
    saveSettingsPatch({ chatPanelWidth: width });
  }
}

function applySidebarWidth(w, save = false) {
  const width = Math.max(170, Math.min(420, Number(w) || 235));
  document.documentElement.style.setProperty('--sidebar-width', `${width}px`);
  const sidebar = document.getElementById('appSidebar');
  if (sidebar) sidebar.style.width = `${width}px`;

  const slider = document.getElementById('sidebarWidthSlider');
  const label = document.getElementById('sidebarWidthVal');
  if (slider) slider.value = width;
  if (label) label.textContent = `${width} px`;

  if (save) {
    saveSettingsPatch({ sidebarWidth: width });
  }
}

// MULTI-CHANNEL TABS & STREAM HELPER
let lastRenderedJoinedKey = '';

function renderChatTabs(channels, activeTab = 'all') {
  const bar = document.getElementById('chatTabsBar');
  const topbar = document.getElementById('topbarChatTabs');

  const chList = (Array.isArray(channels) && channels.length > 0)
    ? channels
    : (Array.isArray(settings.joinedChannels) && settings.joinedChannels.length > 0
        ? settings.joinedChannels
        : [cleanChannelInput(settings.channel || 'crew_sun79')]);

  const cleanActive = cleanChannelInput(activeTab || settings.activeChatTab || 'all');
  const joinedKey = chList.map((c) => cleanChannelInput(c)).join('|');

  // Fast path: wenn die Kanalliste unverändert ist, aktualisiere nur die CSS-Klassen
  const hasBarPills = bar && bar.querySelectorAll('.channel-tab-pill').length === chList.length;
  const hasTopPills = topbar && topbar.querySelectorAll('.topbar-tab-pill').length === chList.length;
  if (joinedKey === lastRenderedJoinedKey && hasBarPills && hasTopPills) {
    if (bar) {
      bar.querySelectorAll('.channel-tab-pill').forEach((el) => {
        el.classList.toggle('active', el.dataset.tabChannel === cleanActive);
      });
    }
    if (topbar) {
      topbar.querySelectorAll('.topbar-tab-pill').forEach((el) => {
        const isAct = (el.dataset.tabChannel === cleanActive);
        el.classList.toggle('active', isAct);
        const svg = el.querySelector('.tab-twitch-icon');
        if (svg) svg.setAttribute('fill', isAct ? '#ffffff' : '#a855f7');
      });
    }
    return;
  }
  lastRenderedJoinedKey = joinedKey;

  const checkIsLive = (name) => {
    try {
      if (typeof allFollowedChannels === 'undefined' || !Array.isArray(allFollowedChannels)) return false;
      return allFollowedChannels.some((f) => (f.login || f.user_login || '').toLowerCase() === name.toLowerCase() && (f.isLive || f.is_live));
    } catch (e) {
      return false;
    }
  };

  // 1. RENDER CHAT TABS ABOVE CHAT (#chatTabsBar)
  if (bar) {
    bar.innerHTML = '';

    chList.forEach((ch, idx) => {
      const clean = cleanChannelInput(ch);
      if (!clean) return;
      const tab = document.createElement('div');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('tabindex', '0');
      tab.className = `channel-tab-pill ${activeTab === clean ? 'active' : ''}`;
      tab.dataset.tabChannel = clean;
      tab.draggable = false; // Only draggable when grabbing the grip handle!
      tab.title = `Kanal #${clean} (Klicken zum Wechseln, ‹ › oder ⠿ zum Sortieren)`;

      const isLive = checkIsLive(clean);

      const iconHtml = isLive
        ? '<span class="tab-live-pulse" title="🔴 LIVE"></span>'
        : '<span class="tab-favicon">💬</span>';

      const reorderHtml = chList.length > 1
        ? `<span class="tab-reorder-nav" title="Reihenfolge anpassen">
            <span class="tab-nav-btn tab-nav-left" title="Nach links verschieben">‹</span>
            <span class="tab-nav-btn tab-nav-right" title="Nach rechts verschieben">›</span>
          </span>`
        : '';

      const closeHtml = chList.length > 1
        ? '<span class="close-tab-x" title="Kanal verlassen">✕</span>'
        : '';

      const dragGripHtml = `<span class="tab-drag-grip" title="⠿ Anfassen zum Verschieben">⠿</span>`;

      tab.innerHTML = `
        ${dragGripHtml}
        ${iconHtml}
        <span class="tab-text">#${clean}</span>
        ${reorderHtml}
        ${closeHtml}
      `;

      // Enable drag ONLY when pointer is on the drag grip
      tab.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.tab-drag-grip')) {
          tab.draggable = true;
        } else {
          tab.draggable = false;
        }
      });

      // Reorder buttons (left / right)
      const moveLeft = tab.querySelector('.tab-nav-left');
      if (moveLeft) {
        moveLeft.addEventListener('click', (e) => {
          e.stopPropagation();
          swapJoinedChannelLeft(clean);
        });
      }
      const moveRight = tab.querySelector('.tab-nav-right');
      if (moveRight) {
        moveRight.addEventListener('click', (e) => {
          e.stopPropagation();
          swapJoinedChannelRight(clean);
        });
      }

      // Drag and Drop
      let dragDepth = 0;
      let pDownX = 0, pDownY = 0, didDrag = false;

      tab.addEventListener('dragstart', (e) => {
        didDrag = true;
        window.__draggedChannel = clean;
        window.__draggedChannelType = 'channelTab';
        try {
          e.dataTransfer.setData('text/plain', clean);
          e.dataTransfer.effectAllowed = 'move';
        } catch (_) {}
        tab.classList.add('is-dragging');
      });
      tab.addEventListener('dragend', () => {
        tab.draggable = false;
        tab.classList.remove('is-dragging');
        document.querySelectorAll('#chatTabsBar .channel-tab-pill, #topbarChatTabs .topbar-tab-pill').forEach((el) => {
          el.classList.remove('drag-over-target');
        });
        window.__draggedChannel = null;
        window.__draggedChannelType = null;
      });
      tab.addEventListener('dragenter', (e) => {
        e.preventDefault();
        dragDepth++;
        tab.classList.add('drag-over-target');
      });
      tab.addEventListener('dragover', (e) => {
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      });
      tab.addEventListener('dragleave', () => {
        dragDepth--;
        if (dragDepth <= 0) {
          dragDepth = 0;
          tab.classList.remove('drag-over-target');
        }
      });
      tab.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDepth = 0;
        tab.classList.remove('drag-over-target');
        let source = window.__draggedChannel;
        if (!source) {
          try { source = e.dataTransfer.getData('text/plain'); } catch (_) {}
        }
        if (source && source.toLowerCase() !== clean.toLowerCase()) {
          moveJoinedChannelTab(source, clean);
        }
        window.__draggedChannel = null;
      });

      const closeSpan = tab.querySelector('.close-tab-x');
      if (closeSpan) {
        closeSpan.addEventListener('click', async (e) => {
          e.stopPropagation();
          await partChannelTab(clean);
        });
      }

      tab.addEventListener('click', (e) => {
        if (e.target.closest('.close-tab-x, .tab-nav-btn, .topbar-tab-close-x, .tab-reorder-nav')) return;
        switchChatTab(clean);
      });
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          switchChatTab(clean);
        }
      });

      bar.appendChild(tab);
    });

    // Re-append add button (+)
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.id = 'addChatTabBtn';
    addBtn.className = 'add-tab-btn';
    addBtn.title = 'Weiteren Kanal als Tab hinzufügen (+)';
    addBtn.textContent = '+';
    addBtn.addEventListener('click', () => {
      const modal = document.getElementById('addTabModal');
      if (modal) {
        modal.style.display = 'flex';
        const input = document.getElementById('newTabChannelInput');
        if (input) {
          input.value = '';
          input.focus();
        }
      }
    });
    bar.appendChild(addBtn);
  }

  // 2. RENDER TOPBAR TABS (#topbarChatTabs - Opera GX Style)
// Live Hover Preview Card Cache & Controller for Topbar Stream Tabs
const topbarTabStatusCache = new Map();
let topbarHoverHideTimer = null;
let topbarHoverActiveChan = '';

function ensureTopbarTabHoverCard() {
  let card = document.getElementById('topbarTabHoverCard');
  if (!card) {
    card = document.createElement('div');
    card.id = 'topbarTabHoverCard';
    card.className = 'topbar-tab-hover-card';
    document.body.appendChild(card);
  }
  return card;
}

function getChannelMsgPerMin(ch) {
  const list = channelVelocityTimestamps.get(cleanChannelInput(ch)) || [];
  const cutoff = Date.now() - 60000;
  return list.filter((t) => t >= cutoff).length;
}

function renderTopbarTabHoverCard(clean, data, anchorRect) {
  const card = ensureTopbarTabHoverCard();
  if (topbarHoverActiveChan !== clean) return;
  const ownCh = getOwnChannelName();
  const isOwn = Boolean(ownCh && clean === ownCh);
  const scope = isOwn ? 'own' : 'watch';
  const prof = getActiveProfile(scope);
  const disabledList = (Array.isArray(settings.ttsDisabledChannels) ? settings.ttsDisabledChannels : []).map((c) => c.toLowerCase());
  const ttsOn = Boolean(prof.ttsEnabled) && !disabledList.includes(clean);
  const msgPerMin = getChannelMsgPerMin(clean);

  const isLive = Boolean(data && data.isLive);
  const displayName = (data && data.displayName) || clean;
  const avatar = (data && data.avatarUrl) || '';
  const viewers = (data && data.viewerCount !== undefined) ? Number(data.viewerCount).toLocaleString('de-DE') : '';
  const title = (data && data.title) || (isLive ? 'Live auf Twitch' : 'Aktuell offline');
  const game = (data && data.game) || '';

  // Also refresh the tiny status dot on the tab pill itself!
  document.querySelectorAll(`#topbarChatTabs .topbar-tab-pill[data-tab-channel="${clean}"] .tab-status-dot`).forEach((dot) => {
    dot.classList.toggle('is-live', isLive);
  });

  card.innerHTML = `
    <div class="tth-head">
      ${avatar ? `<img class="tth-avatar ${isLive ? 'is-live' : ''}" src="${escapeHtml(avatar)}" alt="">` : `<div class="tth-avatar ${isLive ? 'is-live' : ''}" style="display:grid;place-items:center;font-weight:700;color:#d4d4d8;">${escapeHtml(displayName.slice(0, 1).toUpperCase())}</div>`}
      <div style="min-width:0;flex:1;">
        <div class="tth-name-row">
          <span class="tth-name">${escapeHtml(displayName)}</span>
          <span class="tth-live-badge ${isLive ? '' : 'offline'}">${isLive ? '● LIVE' : 'OFFLINE'}</span>
          ${isLive && viewers ? `<span class="tth-viewers">${viewers} Zuschauer</span>` : ''}
        </div>
        ${game ? `<div style="font-size:11px;color:#a78bfa;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(game)}</div>` : ''}
      </div>
    </div>
    <div class="tth-title">${escapeHtml(title)}</div>
    <div class="tth-meta-row">
      <span class="tth-chip ${isOwn ? 'is-own' : 'is-watch'}">${isOwn ? 'Mein eigener Kanal' : 'Geschauter Stream'}</span>
      <span class="tth-chip">Chat: ${msgPerMin}/Min</span>
      <span class="tth-chip">TTS: ${ttsOn ? 'AN' : 'AUS'}</span>
    </div>
    <div class="tth-hint">Klicken zum Wechseln · Ziehen zum Sortieren · Mittelklick zum Schließen</div>
  `;

  const cardW = 310;
  const left = Math.max(12, Math.min(window.innerWidth - cardW - 12, anchorRect.left + anchorRect.width / 2 - cardW / 2));
  const top = Math.max(48, anchorRect.bottom + 8);
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
  card.classList.add('open');
}

async function showTopbarTabHoverCard(clean, tabEl) {
  clearTimeout(topbarHoverHideTimer);
  topbarHoverActiveChan = clean;
  const rect = tabEl.getBoundingClientRect();
  const cached = topbarTabStatusCache.get(clean);
  const isFresh = cached && (Date.now() - cached.ts < 45000);
  renderTopbarTabHoverCard(clean, cached ? cached.data : { displayName: clean, isLive: false, title: 'Live-Infos werden geladen…' }, rect);

  if (!isFresh) {
    try {
      const res = await fetch(`/api/twitch/channel-status/${encodeURIComponent(clean)}`);
      const json = await res.json();
      if (json && json.ok && json.data) {
        topbarTabStatusCache.set(clean, { ts: Date.now(), data: json.data });
        if (topbarHoverActiveChan === clean) {
          renderTopbarTabHoverCard(clean, json.data, tabEl.getBoundingClientRect());
        }
      }
    } catch (_) {}
  }
}

function hideTopbarTabHoverCard() {
  clearTimeout(topbarHoverHideTimer);
  topbarHoverHideTimer = setTimeout(() => {
    topbarHoverActiveChan = '';
    const card = document.getElementById('topbarTabHoverCard');
    if (card) card.classList.remove('open');
  }, 90);
}

  if (topbar) {
    topbar.innerHTML = '';

    const activeCh = (activeTab && activeTab !== 'all') ? activeTab : (chList[0] || settings.channel || 'crew_sun79');
    const ownCh = getOwnChannelName();

    chList.forEach((ch, idx) => {
      const clean = cleanChannelInput(ch);
      if (!clean) return;
      const topTab = document.createElement('div');
      topTab.setAttribute('role', 'tab');
      topTab.setAttribute('tabindex', '0');
      const isAct = (activeCh.toLowerCase() === clean.toLowerCase());
      const isOwn = Boolean(ownCh && clean === ownCh);
      topTab.className = `topbar-tab-pill ${isAct ? 'active' : ''}${isOwn ? ' is-own-tab' : ''}`;
      topTab.dataset.tabChannel = clean;
      topTab.draggable = true;

      const cachedLive = topbarTabStatusCache.get(clean)?.data?.isLive;
      const isLive = cachedLive !== undefined ? Boolean(cachedLive) : checkIsLive(clean);

      const closeHtml = chList.length > 1
        ? '<span class="topbar-tab-close-x" title="Tab schließen">✕</span>'
        : '';

      topTab.innerHTML = `
        <span class="tab-status-dot ${isLive ? 'is-live' : ''}"></span>
        ${isOwn ? '<span class="tab-own-star" title="Mein eigener Kanal">★</span>' : ''}
        <span class="tab-text">${clean}</span>
        ${closeHtml}
      `;

      // Rich Hover Preview Card
      topTab.addEventListener('mouseenter', () => showTopbarTabHoverCard(clean, topTab));
      topTab.addEventListener('mouseleave', hideTopbarTabHoverCard);
      topTab.addEventListener('mousedown', hideTopbarTabHoverCard);

      // Background live-dot warm-up if not yet cached
      if (!topbarTabStatusCache.has(clean)) {
        fetch(`/api/twitch/channel-status/${encodeURIComponent(clean)}`)
          .then((r) => r.json())
          .then((j) => {
            if (j && j.ok && j.data) {
              topbarTabStatusCache.set(clean, { ts: Date.now(), data: j.data });
              const dot = topTab.querySelector('.tab-status-dot');
              if (dot) dot.classList.toggle('is-live', Boolean(j.data.isLive));
            }
          })
          .catch(() => {});
      }

      // Drag and Drop (direct smooth tab drag — no cluttered grips or arrows!)
      let dragDepth = 0;
      let topDownX = 0, topDownY = 0, didTopDrag = false;

      topTab.addEventListener('dragstart', (e) => {
        didTopDrag = true;
        window.__draggedChannel = clean;
        window.__draggedChannelType = 'channelTab';
        try {
          e.dataTransfer.setData('text/plain', clean);
          e.dataTransfer.effectAllowed = 'move';
        } catch (_) {}
        topTab.classList.add('is-dragging');
      });
      topTab.addEventListener('dragend', () => {
        topTab.draggable = true;
        topTab.classList.remove('is-dragging');
        document.querySelectorAll('#topbarChatTabs .topbar-tab-pill, #chatTabsBar .channel-tab-pill').forEach((el) => {
          el.classList.remove('drag-over-target');
        });
        window.__draggedChannel = null;
        window.__draggedChannelType = null;
      });
      topTab.addEventListener('dragenter', (e) => {
        e.preventDefault();
        dragDepth++;
        topTab.classList.add('drag-over-target');
      });
      topTab.addEventListener('dragover', (e) => {
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      });
      topTab.addEventListener('dragleave', () => {
        dragDepth--;
        if (dragDepth <= 0) {
          dragDepth = 0;
          topTab.classList.remove('drag-over-target');
        }
      });
      topTab.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDepth = 0;
        topTab.classList.remove('drag-over-target');
        let source = window.__draggedChannel;
        if (!source) {
          try { source = e.dataTransfer.getData('text/plain'); } catch (_) {}
        }
        if (source && source.toLowerCase() !== clean.toLowerCase()) {
          moveJoinedChannelTab(source, clean);
        }
        window.__draggedChannel = null;
      });

      const closeX = topTab.querySelector('.topbar-tab-close-x');
      if (closeX) {
        closeX.addEventListener('click', async (e) => {
          e.stopPropagation();
          await partChannelTab(clean);
        });
      }

      topTab.addEventListener('click', (e) => {
        if (e.target.closest('.topbar-tab-close-x, .tab-nav-btn, .close-tab-x, .tab-reorder-nav')) return;
        switchChatTab(clean);
      });
      topTab.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          switchChatTab(clean);
        }
      });

      topbar.appendChild(topTab);
    });

    // Opera GX style '+' button at the end of tabs
    const topAddBtn = document.createElement('button');
    topAddBtn.type = 'button';
    topAddBtn.className = 'topbar-tab-add-btn';
    topAddBtn.title = 'Neuen Twitch-Kanal als Tab öffnen (+)';
    topAddBtn.textContent = '+';
    topAddBtn.addEventListener('click', () => {
      const modal = document.getElementById('addTabModal');
      if (modal) {
        modal.style.display = 'flex';
        const input = document.getElementById('newTabChannelInput');
        if (input) {
          input.value = '';
          input.focus();
        }
      }
    });
    topbar.appendChild(topAddBtn);
  }

  // Aktiven Tab sanft in das Sichtfeld scrollen (horizontal)
  try {
    const activeTop = topbar ? topbar.querySelector('.topbar-tab-pill.active') : null;
    if (activeTop) activeTop.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    const activeChat = bar ? bar.querySelector('.channel-tab-pill.active') : null;
    if (activeChat) activeChat.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  } catch (e) {}
}

function getSafeJoinedChannelsList() {
  if (Array.isArray(settings.joinedChannels) && settings.joinedChannels.length > 0) {
    return [...settings.joinedChannels];
  }
  const fallback = cleanChannelInput(settings.channel || 'crew_sun79');
  return fallback ? [fallback] : ['crew_sun79'];
}

function swapJoinedChannelLeft(channel) {
  const clean = cleanChannelInput(channel);
  const chs = getSafeJoinedChannelsList();
  const idx = chs.findIndex((c) => cleanChannelInput(c) === clean);
  if (idx > 0) {
    const tmp = chs[idx];
    chs[idx] = chs[idx - 1];
    chs[idx - 1] = tmp;
    settings.joinedChannels = chs;
    renderChatTabs(chs, settings.activeChatTab);
    saveSettingsPatch({ joinedChannels: chs }, true);
    fetch('/api/channels/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: chs })
    }).catch(() => {});
    showToast(`Tab #${clean} nach links verschoben`, '#9146ff');
  }
}

function swapJoinedChannelRight(channel) {
  const clean = cleanChannelInput(channel);
  const chs = getSafeJoinedChannelsList();
  const idx = chs.findIndex((c) => cleanChannelInput(c) === clean);
  if (idx >= 0 && idx < chs.length - 1) {
    const tmp = chs[idx];
    chs[idx] = chs[idx + 1];
    chs[idx + 1] = tmp;
    settings.joinedChannels = chs;
    renderChatTabs(chs, settings.activeChatTab);
    saveSettingsPatch({ joinedChannels: chs }, true);
    fetch('/api/channels/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: chs })
    }).catch(() => {});
    showToast(`Tab #${clean} nach rechts verschoben`, '#9146ff');
  }
}

function moveJoinedChannelTab(source, target) {
  const cleanSrc = cleanChannelInput(source);
  const cleanTgt = cleanChannelInput(target);
  if (!cleanSrc || !cleanTgt || cleanSrc === cleanTgt) return;

  const chs = getSafeJoinedChannelsList();
  const srcIdx = chs.findIndex((c) => cleanChannelInput(c) === cleanSrc);
  const tgtIdx = chs.findIndex((c) => cleanChannelInput(c) === cleanTgt);
  if (srcIdx >= 0 && tgtIdx >= 0 && srcIdx !== tgtIdx) {
    const [item] = chs.splice(srcIdx, 1);
    chs.splice(tgtIdx, 0, item);
    settings.joinedChannels = chs;
    renderChatTabs(chs, settings.activeChatTab);
    saveSettingsPatch({ joinedChannels: chs }, true);
    fetch('/api/channels/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: chs })
    }).catch(() => {});
    showToast(`Tab #${cleanSrc} verschoben`, '#10b981');
  }
}

// STREAM QUICK CHANNELS (OBEN IM TWITCH LIVE TAB)
function renderQuickStreamersBar() {
  const bar = document.getElementById('twitchQuickStreamersBar');
  if (!bar) return;
  const quickList = Array.isArray(settings.streamQuickChannels) && settings.streamQuickChannels.length > 0
    ? settings.streamQuickChannels
    : ['crew_sun79', 'montanablack88', 'letshugotv', 'papaplatte', 'filow', 'bastighg', 'eliasn97'];

  bar.innerHTML = '';
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.style.cssText = 'font-size:11px;font-weight:700;color:#94a3b8;align-self:center;margin-right:4px;';
  hint.textContent = 'Schnellzugriff:';
  bar.appendChild(hint);

  quickList.forEach((ch, idx) => {
    const clean = cleanChannelInput(ch);
    if (!clean) return;
    const chip = document.createElement('div');
    chip.setAttribute('role', 'button');
    chip.setAttribute('tabindex', '0');
    chip.className = `quick-ch-chip ${currentTwitchPlayerChannel === clean ? 'active' : ''}`;
    chip.dataset.channel = clean;
    chip.draggable = true;
    chip.title = `Stream #${clean} laden (Ziehen oder ‹ › zum Tauschen/Sortieren)`;

    chip.innerHTML = `
      <span class="quick-ch-move quick-ch-left" title="Nach links verschieben">‹</span>
      <span class="quick-ch-name">#${clean}</span>
      <span class="quick-ch-move quick-ch-right" title="Nach rechts verschieben">›</span>
      <span class="quick-ch-del" title="Entfernen">✕</span>
    `;

    chip.querySelector('.quick-ch-left').addEventListener('click', (e) => {
      e.stopPropagation();
      swapQuickStreamer(idx, idx - 1);
    });
    chip.querySelector('.quick-ch-right').addEventListener('click', (e) => {
      e.stopPropagation();
      swapQuickStreamer(idx, idx + 1);
    });
    chip.querySelector('.quick-ch-del').addEventListener('click', (e) => {
      e.stopPropagation();
      removeQuickStreamer(clean);
    });

    let dragDepth = 0;
    let chipDownX = 0, chipDownY = 0, didChipDrag = false;

    chip.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.quick-ch-move, .quick-ch-del')) return;
      chipDownX = e.clientX;
      chipDownY = e.clientY;
      didChipDrag = false;
    });

    chip.addEventListener('pointerup', (e) => {
      if (e.target.closest('.quick-ch-move, .quick-ch-del')) return;
      const dist = Math.hypot(e.clientX - chipDownX, e.clientY - chipDownY);
      if (dist < 6 && !didChipDrag) {
        loadTwitchPlayerChannel(clean);
        document.querySelectorAll('#twitchQuickStreamersBar .quick-ch-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
      }
    });

    chip.addEventListener('dragstart', (e) => {
      didChipDrag = true;
      window.__draggedQuickStreamer = clean;
      try {
        e.dataTransfer.setData('text/plain', clean);
        e.dataTransfer.effectAllowed = 'move';
      } catch (_) {}
      chip.classList.add('is-dragging');
    });
    chip.addEventListener('dragend', (e) => {
      chip.classList.remove('is-dragging');
      document.querySelectorAll('#twitchQuickStreamersBar .quick-ch-chip').forEach((c) => c.classList.remove('drag-over-target'));
      window.__draggedQuickStreamer = null;
      const dist = Math.hypot(e.clientX - chipDownX, e.clientY - chipDownY);
      if (dist < 8) {
        loadTwitchPlayerChannel(clean);
        document.querySelectorAll('#twitchQuickStreamersBar .quick-ch-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
      }
    });
    chip.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth++;
      chip.classList.add('drag-over-target');
    });
    chip.addEventListener('dragover', (e) => {
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
    });
    chip.addEventListener('dragleave', () => {
      dragDepth--;
      if (dragDepth <= 0) {
        dragDepth = 0;
        chip.classList.remove('drag-over-target');
      }
    });
    chip.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      chip.classList.remove('drag-over-target');
      let source = window.__draggedQuickStreamer;
      if (!source) {
        try { source = e.dataTransfer.getData('text/plain'); } catch (_) {}
      }
      if (source && source.toLowerCase() !== clean.toLowerCase()) {
        moveQuickStreamer(source, clean);
      }
      window.__draggedQuickStreamer = null;
    });

    chip.addEventListener('click', (e) => {
      if (e.target.closest('.quick-ch-move, .quick-ch-del')) return;
      loadTwitchPlayerChannel(clean);
      document.querySelectorAll('#twitchQuickStreamersBar .quick-ch-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
    });
    chip.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        loadTwitchPlayerChannel(clean);
      }
    });

    bar.appendChild(chip);
  });

  // Add button for new quick streamer
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'quick-ch-add-btn';
  addBtn.title = 'Streamer zum Schnellzugriff oben hinzufügen (+)';
  addBtn.innerHTML = '+ Kanal';
  addBtn.addEventListener('click', () => {
    const input = prompt('Twitch-Kanal zum Schnellzugriff oben hinzufügen:');
    if (input) {
      addQuickStreamer(input);
    }
  });
  bar.appendChild(addBtn);
}

function swapQuickStreamer(fromIdx, toIdx) {
  const list = [...(settings.streamQuickChannels || ['crew_sun79', 'montanablack88', 'letshugotv', 'papaplatte', 'filow', 'bastighg', 'eliasn97'])];
  if (toIdx >= 0 && toIdx < list.length) {
    const tmp = list[fromIdx];
    list[fromIdx] = list[toIdx];
    list[toIdx] = tmp;
    settings.streamQuickChannels = list;
    saveSettingsPatch({ streamQuickChannels: list }, true);
    fetch('/api/stream-quick-channels/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: list })
    }).catch(() => {});
    renderQuickStreamersBar();
  }
}

function moveQuickStreamer(source, target) {
  const list = [...(settings.streamQuickChannels || ['crew_sun79', 'montanablack88', 'letshugotv', 'papaplatte', 'filow', 'bastighg', 'eliasn97'])];
  const srcIdx = list.findIndex((c) => c.toLowerCase() === source.toLowerCase());
  const tgtIdx = list.findIndex((c) => c.toLowerCase() === target.toLowerCase());
  if (srcIdx >= 0 && tgtIdx >= 0 && srcIdx !== tgtIdx) {
    const [item] = list.splice(srcIdx, 1);
    list.splice(tgtIdx, 0, item);
    settings.streamQuickChannels = list;
    saveSettingsPatch({ streamQuickChannels: list }, true);
    fetch('/api/stream-quick-channels/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: list })
    }).catch(() => {});
    renderQuickStreamersBar();
    showToast(`Schnellzugriff #${source} verschoben`, '#10b981');
  }
}

function removeQuickStreamer(chName) {
  const clean = cleanChannelInput(chName);
  const list = (settings.streamQuickChannels || []).filter((c) => c.toLowerCase() !== clean.toLowerCase());
  settings.streamQuickChannels = list;
  saveSettingsPatch({ streamQuickChannels: list }, true);
  fetch('/api/stream-quick-channels/reorder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channels: list })
  }).catch(() => {});
  renderQuickStreamersBar();
  showToast(`#${clean} aus Schnellzugriff entfernt`, '#f59e0b');
}

function addQuickStreamer(chName) {
  const clean = cleanChannelInput(chName);
  if (!clean) return;
  const list = [...(settings.streamQuickChannels || [])];
  if (!list.some((c) => c.toLowerCase() === clean.toLowerCase())) {
    list.push(clean);
    settings.streamQuickChannels = list;
    saveSettingsPatch({ streamQuickChannels: list }, true);
    fetch('/api/stream-quick-channels/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channels: list })
    }).catch(() => {});
    renderQuickStreamersBar();
    showToast(`✅ #${clean} zum Schnellzugriff hinzugefügt!`, '#10b981');
  }
}

function switchChatTab(targetChannel) {
  const clean = cleanChannelInput(targetChannel);
  if (!clean) return;

  const prev = settings.activeChatTab;
  settings.activeChatTab = clean;
  if (prev !== clean) {
    saveSettingsPatch({ activeChatTab: clean }, true);
  }

  document.querySelectorAll('#chatTabsBar .channel-tab-pill').forEach((btn) => {
    const isActive = btn.dataset.tabChannel === clean;
    btn.classList.toggle('active', isActive);
    if (isActive) {
      try { btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }); } catch (e) {}
    }
  });
  document.querySelectorAll('#topbarChatTabs .topbar-tab-pill').forEach((btn) => {
    const isActive = btn.dataset.tabChannel === clean;
    btn.classList.toggle('active', isActive);
    const svg = btn.querySelector('.tab-twitch-icon');
    if (svg) svg.setAttribute('fill', isActive ? '#ffffff' : '#a855f7');
    if (isActive) {
      try { btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }); } catch (e) {}
    }
  });

  filterChatMessagesByTab(clean);

  // AUTOMATIC STREAM ON TAB SWITCH (Nur ein Player gleichzeitig!):
  const isTwitchLiveTabActive = document.getElementById('tab-twitch-player')?.classList.contains('active');
  if (clean && clean !== 'all') {
    currentTwitchPlayerChannel = clean;
    if (!isTwitchLiveTabActive) {
      updateInAppStreamState(true, clean, true);
      settings.showStreamInApp = true;
    }
  } else {
    if (settings.showStreamInApp && !isTwitchLiveTabActive) {
      updateInAppStreamState(true, settings.channel, true);
    }
  }

  if (clean && typeof loadTwitchPlayerChannel === 'function') {
    loadTwitchPlayerChannel(clean, false);
  }

  const chBadge = document.getElementById('chatChannelBadge');
  if (chBadge && clean && clean !== 'all') {
    chBadge.textContent = `#${clean}`;
  }
  const connTxt = document.getElementById('connText');
  const connPillEl = document.getElementById('connectionPill');
  if (connPillEl && connPillEl.classList.contains('connected') && clean && clean !== 'all') {
    if (connTxt) connTxt.textContent = `Verbunden: #${clean}`;
    connPillEl.title = `Verbunden mit #${clean} — Klicken für TTS & Kanal`;
  }
  const cardBannerEl = document.getElementById('channelConnectStatusBanner');
  if (cardBannerEl && cardBannerEl.classList.contains('connected') && clean && clean !== 'all') {
    cardBannerEl.textContent = `🟢 Verbunden: #${clean}`;
  }
  if (window.modernStudio && typeof window.modernStudio.refreshNav === 'function') {
    window.modernStudio.refreshNav();
  }

  updateChatTabTtsButtonUI();
  updateChatSpeedometerUI();
  showToast(`Chat-Ansicht: #${clean}`, '#9146ff');
}

function updateChatTabTtsButtonUI() {
  const btn = document.getElementById('toggleChatTabTtsBtn');
  const queueBox = document.getElementById('ttsQueueBox');
  const currentTab = cleanChannelInput(settings.activeChatTab || settings.channel || 'crew_sun79');
  const scope = getScopeForChannel(currentTab);
  const prof = getActiveProfile(scope);
  const disabledList = (Array.isArray(settings.ttsDisabledChannels) ? settings.ttsDisabledChannels : []).map((c) => c.toLowerCase());
  const scopeEnabled = Boolean(prof.ttsEnabled);
  const isMuted = Boolean(currentTab && disabledList.includes(currentTab));
  const isActuallyActive = scopeEnabled && !isMuted;

  if (queueBox) {
    const isIdleAndOff = !isActuallyActive && !isSpeaking && ttsQueue.length === 0;
    queueBox.classList.toggle('tts-queue-idle', isIdleAndOff);
  }

  if (!btn) return;
  btn.classList.toggle('active', isActuallyActive);
  btn.classList.toggle('danger', scopeEnabled && isMuted);

  const isModern = document.body.classList.contains('ui-modern');
  const scopeLabel = scope === 'own' ? 'Mein Stream' : 'Geschauter Stream';
  if (!scopeEnabled) {
    btn.textContent = isModern ? 'TTS: AUS' : '🔇 TTS: AUS';
    btn.title = `Vorlesen (${scopeLabel}: #${currentTab}) ist aus — Klicke zum Einschalten`;
  } else if (isMuted) {
    btn.textContent = isModern ? 'TTS: AUS' : '🔇 TTS: AUS';
    btn.title = `TTS für #${currentTab} stummgeschaltet — Klicke zum Aktivieren`;
  } else {
    btn.textContent = isModern ? 'TTS: AN' : '🗣️ TTS: AN';
    btn.title = `TTS (${scopeLabel}: #${currentTab}) ist AKTIV — Klicke zum Stummschalten`;
  }
}

function filterChatMessagesByTab(activeTab) {
  const currentTab = cleanChannelInput(activeTab || settings.activeChatTab || 'all');
  const list = document.getElementById('liveChatList');
  if (!list) return;

  list.innerHTML = '';
  const msgs = (currentTab === 'all')
    ? (Array.isArray(allChannelMessages) ? allChannelMessages : [])
    : (channelMessageBuffers.get(currentTab) || []);

  if (msgs.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'empty-chat-hint';
    hint.style.cssText = 'text-align:center;padding:24px 10px;color:#94a3b8;font-size:12px;opacity:0.8;';
    hint.textContent = (currentTab === 'all')
      ? 'Noch keine Chat-Nachrichten empfangen...'
      : `Noch keine Nachrichten in #${currentTab}...`;
    list.appendChild(hint);
    return;
  }

  msgs.forEach((m) => {
    try {
      const el = createChatMessageDomElement(m, currentTab);
      if (el) list.appendChild(el);
    } catch (_) {}
  });

  list.scrollTop = list.scrollHeight;
  unreadChatCount = 0;
  const scrollBtn = document.getElementById('chatScrollBottomBtn');
  if (scrollBtn) scrollBtn.style.display = 'none';
}

async function partChannelTab(chName) {
  try {
    const res = await fetch('/api/channels/part', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: chName })
    });
    const data = await res.json();
    if (res.ok) {
      settings.joinedChannels = data.channels || data.joinedChannels || [];
      const nextActive = (settings.activeChatTab === chName) ? 'all' : (settings.activeChatTab || 'all');
      renderChatTabs(settings.joinedChannels, nextActive);
      switchChatTab(nextActive);
      showToast(`Kanal #${chName} verlassen`, '#f59e0b');
    }
  } catch (e) {
    showToast('Fehler beim Verlassen des Kanals', '#ef4444');
  }
}

async function joinChannelTab(chName) {
  const clean = cleanChannelInput(chName);
  if (!clean) return;
  try {
    const res = await fetch('/api/channels/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: clean })
    });
    const data = await res.json();
    if (res.ok) {
      settings.joinedChannels = data.channels || data.joinedChannels || [];
      renderChatTabs(settings.joinedChannels, clean);
      switchChatTab(clean);
      showToast(`✅ Kanal #${clean} als Tab hinzugefügt!`, '#10b981');
    } else {
      showToast(data.error || 'Fehler beim Hinzufügen des Tabs', '#ef4444');
    }
  } catch (e) {
    showToast('Verbindungsfehler', '#ef4444');
  }
}

async function openStreamerInNewTab(chName) {
  const clean = cleanChannelInput(chName);
  if (!clean) return;
  await joinChannelTab(clean);
  updateInAppStreamState(true, clean);
  settings.showStreamInApp = true;
  saveSettingsPatch({ showStreamInApp: true }, true);
}

let currentInAppStreamChannel = '';
let isInAppStreamMuted = true;

function buildTwitchPlayerUrl(channelName, muted = false, autoplay = true) {
  const clean = cleanChannelInput(channelName);
  if (!clean) return '';
  const host = window.location.hostname || '127.0.0.1';
  const parents = new Set(['localhost', '127.0.0.1']);
  if (host && host !== 'localhost' && host !== '127.0.0.1') parents.add(host);
  const parentParams = Array.from(parents).map((p) => `parent=${encodeURIComponent(p)}`).join('&');
  return `https://player.twitch.tv/?channel=${encodeURIComponent(clean)}&${parentParams}&autoplay=${autoplay ? 'true' : 'false'}&muted=${muted ? 'true' : 'false'}`;
}

function updateInAppStreamState(show, channel, forceReload = false) {
  const container = document.getElementById('inAppStreamContainer');
  const iframe = document.getElementById('mainStreamIframe');
  const title = document.getElementById('inAppStreamTitle');
  const toggleBtn = document.getElementById('toggleInAppStreamBtn');

  if (toggleBtn) {
    toggleBtn.classList.toggle('active', !!show);
  }

  if (!container || !iframe) return;

  // Wenn der Twitch-Live-Hauptplayer geöffnet ist, darf der Mini-Player NIEMALS laufen
  const isTwitchLiveTabActive = document.getElementById('tab-twitch-player')?.classList.contains('active');
  if (isTwitchLiveTabActive) {
    iframe.src = '';
    currentInAppStreamChannel = '';
    container.classList.add('hidden-due-to-twitch-tab');
    return;
  }

  if (show) {
    const ch = cleanChannelInput(channel || settings.activeChatTab || settings.channel || 'crew_sun79');
    const safeCh = (ch && ch !== 'all') ? ch : cleanChannelInput(settings.channel || 'crew_sun79');
    container.style.display = 'block';
    if (title) title.textContent = `📺 Live Stream (#${safeCh})`;

    const targetSrc = buildTwitchPlayerUrl(safeCh, isInAppStreamMuted, true);

    if (forceReload || currentInAppStreamChannel !== safeCh || !iframe.src || !iframe.src.includes(`channel=${encodeURIComponent(safeCh)}`)) {
      currentInAppStreamChannel = safeCh;
      iframe.src = targetSrc;
    }
  } else {
    container.style.display = 'none';
    iframe.src = '';
    currentInAppStreamChannel = '';
  }
}

function updateAuthProfileUI() {
  const isLogged = !!(settings.authUsername && settings.authOAuthToken);
  const pill = document.getElementById('authBadgePill');
  const profileBox = document.getElementById('loggedInProfileBox');
  const displayEl = document.getElementById('profileDisplayName');
  const avatarEl = document.getElementById('profileAvatarInitial');
  const avatarImg = document.getElementById('profileAvatarImg');
  const broadcasterBadge = document.getElementById('profileBroadcasterBadge');
  const loginSub = document.getElementById('profileLoginSub');
  const followersChip = document.getElementById('profileFollowersChip');
  const viewsChip = document.getElementById('profileViewsChip');
  const bioText = document.getElementById('profileBioText');
  const deviceBox = document.getElementById('deviceFlowBox');

  if (pill) {
    pill.textContent = isLogged ? `🔑 @${settings.authDisplayName || settings.authUsername}` : '🔒 Gast-Modus';
    pill.classList.toggle('logged-in', isLogged);
  }
  if (profileBox) {
    profileBox.style.display = isLogged ? 'flex' : 'none';
  }
  if (isLogged && deviceBox) {
    deviceBox.style.display = 'none';
  }

  const name = settings.authDisplayName || settings.authUsername || 'TwitchUser';
  if (displayEl) displayEl.textContent = name;
  if (loginSub) loginSub.textContent = `@${settings.authUsername || 'twitchuser'}`;

  if (avatarImg && settings.authAvatarUrl) {
    avatarImg.src = settings.authAvatarUrl;
    avatarImg.style.display = 'block';
    if (avatarEl) avatarEl.style.display = 'none';
  } else {
    if (avatarImg) avatarImg.style.display = 'none';
    if (avatarEl) {
      avatarEl.style.display = 'flex';
      avatarEl.textContent = name.charAt(0).toUpperCase();
    }
  }

  if (broadcasterBadge) {
    const bType = settings.authBroadcasterType || '';
    if (bType === 'partner') {
      broadcasterBadge.textContent = 'Partner (Twitch)';
      broadcasterBadge.className = 'broadcaster-type-badge partner';
    } else if (bType === 'affiliate') {
      broadcasterBadge.textContent = 'Affiliate';
      broadcasterBadge.className = 'broadcaster-type-badge affiliate';
    } else {
      broadcasterBadge.textContent = 'Streamer';
      broadcasterBadge.className = 'broadcaster-type-badge standard';
    }
  }

  if (followersChip) {
    const fCount = Number(settings.authFollowerCount || 0);
    followersChip.textContent = `👤 ${fCount.toLocaleString()} Follower`;
  }
  if (viewsChip) {
    const vCount = Number(settings.authViewCount || 0);
    viewsChip.textContent = `👁️ ${vCount.toLocaleString()} Aufrufe`;
  }

  if (bioText) {
    if (settings.authDescription) {
      bioText.textContent = settings.authDescription;
      bioText.style.display = 'block';
    } else {
      bioText.style.display = 'none';
    }
  }

  // --- KLARE UNTERSCHEIDUNG: ANGEMELDET (STREAMER-VOLLMODUS) vs. NICHT ANGEMELDET (GAST-MODUS) ---
  const showAllWhenLoggedOut = Boolean(settings.showAllStreamerTabsWhenLoggedOut);
  const showStreamerTabs = isLogged || showAllWhenLoggedOut;

  document.body.classList.toggle('guest-mode', !showStreamerTabs);
  document.body.classList.toggle('auth-mode', isLogged);

  // Guest Chat Composer Banner vs. Logged-in Composer
  const guestBanner = document.getElementById('guestChatLoginBanner');
  const sendForm = document.getElementById('sendChatForm');
  if (guestBanner) guestBanner.style.display = isLogged ? 'none' : 'flex';
  if (sendForm) sendForm.style.display = isLogged ? 'flex' : 'none';

  document.querySelectorAll('[data-streamer-only="true"]').forEach((el) => {
    el.style.display = showStreamerTabs ? '' : 'none';
  });

  // In Guest Mode, keep scope on 'watch' and redirect away from auth-only tabs
  if (!showStreamerTabs) {
    if (window.activeStudioScope !== 'watch' && typeof window.setStudioScope === 'function') {
      window.setStudioScope('watch');
    }
    const activePane = document.querySelector('.tab-pane.active');
    if (activePane && AUTH_ONLY_TABS.has(activePane.id)) {
      switchToTab('tab-twitch-player', true);
    }
  }
  if (typeof window.applyModernStudioDesign === 'function') {
    window.applyModernStudioDesign(settings);
  }

  const modeCard = document.getElementById('sidebarAuthModeCard');
  const modeBadge = document.getElementById('sidebarModeBadge');
  const modeChannelChip = document.getElementById('sidebarModeChannelChip');
  const modeHint = document.getElementById('sidebarModeHintText');
  const quickLoginBtn = document.getElementById('sidebarQuickLoginBtn');
  const toggleAllBtn = document.getElementById('sidebarToggleAllTabsBtn');

  if (modeCard) {
    if (isLogged) {
      modeCard.style.background = 'rgba(16, 185, 129, 0.12)';
      modeCard.style.borderColor = 'rgba(16, 185, 129, 0.4)';
    } else {
      modeCard.style.background = 'rgba(145, 70, 255, 0.12)';
      modeCard.style.borderColor = 'rgba(145, 70, 255, 0.35)';
    }
  }
  if (modeBadge) {
    modeBadge.textContent = isLogged ? '👑 STREAMER-MODUS' : '🔒 BASIS-MODUS';
    modeBadge.style.color = isLogged ? '#10b981' : '#f59e0b';
  }
  if (modeChannelChip) {
    modeChannelChip.textContent = isLogged ? `@${name}` : 'Nicht angemeldet';
    modeChannelChip.style.color = isLogged ? '#00f5d4' : '#94a3b8';
  }
  if (modeHint) {
    modeHint.textContent = isLogged
      ? `Angemeldet als @${name}: Alle 21 Streamer-Tools & eigene Kanal-Events sind freigeschaltet!`
      : (showAllWhenLoggedOut
          ? 'Basis-Modus (Alle Tabs eingeblendet). Für eigene Kanal-Events & Moderation bitte mit Twitch anmelden.'
          : 'Basis-Ansicht aktiv. Melde dich mit Twitch an, um alle Streamer-Tools & eigene Kanal-Events freizuschalten.');
  }
  if (quickLoginBtn) {
    quickLoginBtn.textContent = isLogged ? `🔑 @${name}` : '🔑 Mit Twitch anmelden';
    quickLoginBtn.style.background = isLogged ? 'rgba(16, 185, 129, 0.25)' : '';
  }
  if (toggleAllBtn) {
    toggleAllBtn.style.display = isLogged ? 'none' : 'inline-flex';
    toggleAllBtn.textContent = showAllWhenLoggedOut ? '🔒 Nur Basis' : '👁️ Alle Tabs';
  }

  // Activity Tab Auth Status Badge
  const actAuthBadge = document.getElementById('activityAuthChannelStatusBadge');
  if (actAuthBadge) {
    if (isLogged) {
      actAuthBadge.textContent = `👑 Eigener Kanal: #${settings.authUsername}`;
      actAuthBadge.style.background = 'rgba(16, 185, 129, 0.18)';
      actAuthBadge.style.color = '#10b981';
      actAuthBadge.style.borderColor = 'rgba(16, 185, 129, 0.35)';
    } else {
      actAuthBadge.textContent = '🔒 Nicht angemeldet (Nur Test-Simulator aktiv)';
      actAuthBadge.style.background = 'rgba(245, 158, 11, 0.18)';
      actAuthBadge.style.color = '#f59e0b';
      actAuthBadge.style.borderColor = 'rgba(245, 158, 11, 0.35)';
    }
  }
}

function renderFavorites(favs) {
  const bar = document.getElementById('favoritesBar');
  if (!bar) return;
  bar.innerHTML = '';
  favs.forEach((ch) => {
    const chip = document.createElement('div');
    chip.className = 'fav-chip';
    chip.innerHTML = `<span>#${ch}</span><span class="del-fav" title="Entfernen">✕</span>`;
    chip.addEventListener('click', (e) => {
      if (e.target.classList.contains('del-fav')) {
        const next = (settings.favoriteChannels || []).filter((x) => x !== ch);
        saveSettingsPatch({ favoriteChannels: next }, true);
        renderFavorites(next);
        return;
      }
      document.getElementById('channelInput').value = ch;
      connectToChannel(ch);
    });
    bar.appendChild(chip);
  });
}

async function connectToChannel(chName) {
  const clean = cleanChannelInput(chName);
  if (!clean) return;
  document.getElementById('channelInput').value = clean;
  try {
    const res = await fetch('/api/channel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: clean })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Verbindungsfehler', '#ef4444');
      return;
    }
    const joined = Array.isArray(settings.joinedChannels) ? settings.joinedChannels : [];
    if (!joined.includes(clean)) {
      settings.joinedChannels = [...joined, clean];
    }
    settings.channel = clean;
    renderChatTabs(settings.joinedChannels, clean);
    switchChatTab(clean);
    if (data.status) {
      updateStatusUI(data.status);
    }
    pollLiveStreamUptime();
    showToast(`Verbunden mit #${clean}!`, '#10b981');
  } catch (e) {
    showToast('Verbindungsfehler: ' + e.message, '#ef4444');
  }
}

// LOAD VOICES & DISPLAYS & AUDIO DEVICES
async function loadVoices(customList) {
  try {
    let list = customList;
    if (!Array.isArray(list) || list.length === 0) {
      const res = await fetch('/api/voices');
      if (res.ok) {
        const data = await res.json();
        list = data.voices;
      }
    }
    if (Array.isArray(list) && list.length > 0) {
      voicesList = list;
      const sel = document.getElementById('voiceSelect');
      if (sel) {
        sel.innerHTML = '';
        voicesList.forEach((v) => {
          const opt = document.createElement('option');
          opt.value = v.id;
          opt.textContent = `${v.label || v.name || v.id} (${v.lang || 'de-DE'})`;
          sel.appendChild(opt);
        });
      }
    }
    const sel = document.getElementById('voiceSelect');
    if (sel && settings.voice) {
      sel.value = settings.voice;
    }
  } catch (e) {
    console.warn('loadVoices error:', e);
  }
}

async function loadDisplays() {
  try {
    const res = await fetch('/api/displays');
    const data = await res.json();
    const sel = document.getElementById('popupDisplaySelect');
    if (!sel || !Array.isArray(data.displays)) return;
    sel.innerHTML = '';
    data.displays.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = String(d.index);
      opt.textContent = d.label;
      sel.appendChild(opt);
    });
    sel.value = String(settings.popupDisplayIndex ?? 0);
  } catch (e) {}
}

let _audioDevicesLoadPromise = null;
async function loadAudioDevices(forceRefresh = false) {
  const mainSel = document.getElementById('audioDeviceSelect');
  const sbMainSel = document.getElementById('soundboardAudioDeviceSelect');
  const settingsSbSel = document.getElementById('settingsSoundboardDeviceSelect');
  const discordSel = document.getElementById('discordAudioDeviceSelect');
  const vcMicSel = document.getElementById('vcInputDeviceSelect');
  const vcOutSel = document.getElementById('vcOutputDeviceSelect');
  const vcMonSel = document.getElementById('vcMonitorDeviceSelect');

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;

    //NOTE: Do NOT call getUserMedia({ audio: true }) here! Electron already grants
    // media permissions in main.js, so enumerateDevices() returns full device labels
    // without opening/closing the microphone driver on startup.
    let devices = window.__cachedEnumeratedDevices;
    if (!devices || forceRefresh) {
      if (!_audioDevicesLoadPromise) {
        _audioDevicesLoadPromise = navigator.mediaDevices.enumerateDevices().then((d) => {
          window.__cachedEnumeratedDevices = d;
          return d;
        }).finally(() => {
          _audioDevicesLoadPromise = null;
        });
      }
      devices = await _audioDevicesLoadPromise;
    }

    const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    window.__validOutputDeviceIds = new Set(audioOutputs.map((d) => d.deviceId));
    window.__validInputDeviceIds = new Set(audioInputs.map((d) => d.deviceId));

    // Auto-heal virtual cable leaks
    const isVirtualDev = (id) => {
      if (!id || id === 'default') return false;
      if (settings.discordAudioDeviceId && id === settings.discordAudioDeviceId) return true;
      return audioOutputs.some((d) => d.deviceId === id && (
        (d.label || '').toLowerCase().includes('cable') ||
        (d.label || '').toLowerCase().includes('virtual') ||
        (d.label || '').toLowerCase().includes('voicemeeter')
      ));
    };

    if (isVirtualDev(settings.audioDeviceId)) {
      console.warn('[Audio] Auto-Heal: audioDeviceId war auf Virtual Cable gesetzt. Reset auf default.');
      settings.audioDeviceId = 'default';
      saveSettingsPatch({ audioDeviceId: 'default' }, true);
    }
    if (isVirtualDev(settings.soundboardAudioDeviceId)) {
      console.warn('[Audio] Auto-Heal: soundboardAudioDeviceId war auf Virtual Cable gesetzt. Reset auf default.');
      settings.soundboardAudioDeviceId = 'default';
      saveSettingsPatch({ soundboardAudioDeviceId: 'default' }, true);
    }

    // Helper to populate an output select element
    const populateOutputSel = (sel, savedVal) => {
      if (!sel) return;
      sel.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = 'default';
      defOpt.textContent = '🔊 Standard-Ausgabegerät (Kopfhörer / Windows)';
      sel.appendChild(defOpt);

      let foundSaved = false;
      audioOutputs.forEach((dev, idx) => {
        if (dev.deviceId === 'default') return;
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        const label = dev.label || `Ausgang ${idx + 1}`;
        const isVirt = isVirtualDev(dev.deviceId);

        if (isVirt) {
          opt.textContent = `⚠️ ${label} (Virtual Cable - Discord!)`;
        } else {
          opt.textContent = `🎧 ${label}`;
        }

        if (savedVal && savedVal === dev.deviceId && !isVirt) {
          opt.selected = true;
          foundSaved = true;
        }
        sel.appendChild(opt);
      });

      if (!foundSaved && savedVal && savedVal !== 'default' && !isVirtualDev(savedVal)) {
        const customOpt = document.createElement('option');
        customOpt.value = savedVal;
        customOpt.textContent = `🎧 Gespeichertes Gerät (${savedVal.slice(0, 14)}...)`;
        customOpt.selected = true;
        sel.appendChild(customOpt);
      } else if (!savedVal || savedVal === 'default' || isVirtualDev(savedVal)) {
        sel.value = 'default';
      }
    };

    // 1. Populate Main TTS Output
    populateOutputSel(mainSel, settings.audioDeviceId || 'default');

    // 1b. Populate Soundboard Outputs (Both Main Tab and Settings Modal)
    const activeSbDev = (settings.soundboardAudioDeviceId && !isVirtualDev(settings.soundboardAudioDeviceId))
      ? settings.soundboardAudioDeviceId
      : (settings.audioDeviceId || 'default');
    populateOutputSel(sbMainSel, activeSbDev);
    populateOutputSel(settingsSbSel, activeSbDev);

    // 2. Populate Discord Virtual Audio Output (Soundboard)
    if (discordSel) {
      discordSel.innerHTML = '';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = '(Kein zweites Gerät / Nur Hauptausgang)';
      discordSel.appendChild(noneOpt);

      let foundDiscordSaved = false;
      let recommendedId = '';

      audioOutputs.forEach((dev, idx) => {
        if (dev.deviceId === 'default') return;
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        const label = dev.label || `Ausgabegerät ${idx + 1}`;
        opt.textContent = `🎧 ${label}`;

        const lower = label.toLowerCase();
        if (lower.includes('cable') || lower.includes('voicemeeter') || lower.includes('virtual')) {
          opt.textContent = `⭐ ${label} (Empfohlen für Discord)`;
          if (!recommendedId) recommendedId = dev.deviceId;
        }

        if (settings.discordAudioDeviceId && settings.discordAudioDeviceId === dev.deviceId) {
          opt.selected = true;
          foundDiscordSaved = true;
        }
        discordSel.appendChild(opt);
      });

      if (!foundDiscordSaved && settings.discordAudioDeviceId) {
        const customOpt = document.createElement('option');
        customOpt.value = settings.discordAudioDeviceId;
        customOpt.textContent = `🎧 Gespeichertes Gerät (${settings.discordAudioDeviceId.slice(0, 14)}...)`;
        customOpt.selected = true;
        discordSel.appendChild(customOpt);
      } else if (!foundDiscordSaved && recommendedId && !settings.discordAudioDeviceId && settings.discordAudioRouting) {
        discordSel.value = recommendedId;
        saveSettingsPatch({ discordAudioDeviceId: recommendedId }, true);
        if (window.soundEngine) window.soundEngine.setDiscordSinkId(recommendedId);
      }
    }

    // 3. Populate Voice Changer: Mic Input, Discord Output, Monitor Output
    if (vcMicSel) {
      vcMicSel.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = 'default';
      defOpt.textContent = '🎤 Automatisch (Alle echten Mikrofone aktiv)';
      vcMicSel.appendChild(defOpt);

      let foundMic = false;
      audioInputs.forEach((dev, idx) => {
        if (dev.deviceId === 'default' || dev.deviceId === 'communications') return;
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        const label = dev.label || `Mikrofon ${idx + 1}`;
        opt.textContent = `🎤 ${label}`;
        if (settings.voiceChangerInputDeviceId && settings.voiceChangerInputDeviceId === dev.deviceId) {
          opt.selected = true;
          foundMic = true;
        }
        vcMicSel.appendChild(opt);
      });
      if (!foundMic && settings.voiceChangerInputDeviceId && settings.voiceChangerInputDeviceId !== 'default') {
        const customOpt = document.createElement('option');
        customOpt.value = settings.voiceChangerInputDeviceId;
        customOpt.textContent = `🎤 Gespeichertes Mikrofon (${settings.voiceChangerInputDeviceId.slice(0, 14)}...)`;
        customOpt.selected = true;
        vcMicSel.appendChild(customOpt);
      } else if (!foundMic) {
        vcMicSel.value = 'default';
      }
    }

    if (vcOutSel) {
      vcOutSel.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = '';
      defOpt.textContent = '(Kein Discord-Ausgang / Deaktiviert)';
      vcOutSel.appendChild(defOpt);

      let foundOut = false;
      audioOutputs.forEach((dev, idx) => {
        if (dev.deviceId === 'default') return;
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        const label = dev.label || `Ausgang ${idx + 1}`;
        opt.textContent = `🎧 ${label}`;
        const lower = label.toLowerCase();
        if (lower.includes('cable') || lower.includes('virtual')) {
          opt.textContent = `🎧 ${label} (virtueller Ausgang)`;
        }
        if (settings.voiceChangerOutputDeviceId && settings.voiceChangerOutputDeviceId === dev.deviceId) {
          opt.selected = true;
          foundOut = true;
        }
        vcOutSel.appendChild(opt);
      });
      if (!foundOut && audioOutputs.some(device => device.deviceId !== 'default')) {
        vcOutSel.value = '';
        if (settings.voiceChangerOutputDeviceId) {
          settings.voiceChangerOutputDeviceId = '';
          saveSettingsPatch({ voiceChangerOutputDeviceId: '' }, true);
        }
      }
    }

    if (vcMonSel) {
      vcMonSel.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = 'default';
      defOpt.textContent = '🎧 Standard-Ausgang (nur für normale Mikrofone)';
      vcMonSel.appendChild(defOpt);

      // Loop-Protection Auto-Heal: Monitor MUST NOT be a virtual cable or match Discord output
      const currentMon = settings.voiceChangerMonitorDeviceId || 'default';
      const isMonVirtual = (currentMon !== 'default') && (
        (settings.voiceChangerOutputDeviceId && currentMon === settings.voiceChangerOutputDeviceId) ||
        (settings.discordAudioDeviceId && currentMon === settings.discordAudioDeviceId) ||
        audioOutputs.some((d) => d.deviceId === currentMon && (
          (d.label || '').toLowerCase().includes('cable') ||
          (d.label || '').toLowerCase().includes('virtual') ||
          (d.label || '').toLowerCase().includes('voicemeeter')
        ))
      );
      if (isMonVirtual) {
        console.warn('[VoiceChanger] Loop-Schutz: Monitor war auf Virtual Cable gesetzt. Auto-Heal auf default.');
        settings.voiceChangerMonitorDeviceId = 'default';
        saveSettingsPatch({ voiceChangerMonitorDeviceId: 'default' }, true);
      }

      audioOutputs.forEach((dev, idx) => {
        if (dev.deviceId === 'default') return;
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        const label = dev.label || `Kopfhörer ${idx + 1}`;
        const lower = label.toLowerCase();
        const isVirt = lower.includes('cable') || lower.includes('virtual') || lower.includes('voicemeeter') ||
          (settings.voiceChangerOutputDeviceId && settings.voiceChangerOutputDeviceId === dev.deviceId) ||
          (settings.discordAudioDeviceId && settings.discordAudioDeviceId === dev.deviceId);

        if (isVirt) {
          opt.textContent = `🚫 ${label} (Virtual Cable - Nicht für Vorhören!)`;
          opt.disabled = true;
        } else {
          opt.textContent = `🎧 ${label}`;
          if (settings.voiceChangerMonitorDeviceId && settings.voiceChangerMonitorDeviceId === dev.deviceId) {
            opt.selected = true;
          }
        }
        vcMonSel.appendChild(opt);
      });

      if (!settings.voiceChangerMonitorDeviceId || settings.voiceChangerMonitorDeviceId === 'default' || isMonVirtual) {
        vcMonSel.value = 'default';
      }
    }

    // Sync Sinks into SoundEngine
    if (window.soundEngine) {
      if (typeof window.soundEngine.setOutputDevices === 'function') {
        window.soundEngine.setOutputDevices(audioOutputs);
      }
      if (typeof window.soundEngine.setLocalMonitorMode === 'function') {
        window.soundEngine.setLocalMonitorMode(settings.soundboardLocalMonitor || 'auto');
      }
      window.soundEngine.setMainSinkId(settings.soundboardAudioDeviceId || settings.audioDeviceId || 'default');
      window.soundEngine.setDiscordRouting(
        !!settings.discordAudioRouting,
        settings.discordAudioDeviceId || '',
        (settings.discordVolume ?? 80) / 100
      );
      if (typeof window.updateSoundboardRoutingHint === 'function') {
        window.updateSoundboardRoutingHint();
      }
    }

    // Automatic PC Audio Environment & Active App Detection (VoiceMeeter, Discord, Wave Link, Sonar, OBS)
    if (typeof window.runAutoAudioDetect === 'function') {
      const needsFirstAutoSetup = !settings.discordAudioDeviceId && !settings.voiceChangerOutputDeviceId;
      window.runAutoAudioDetect({ apply: needsFirstAutoSetup, silent: true, devices });
    }
  } catch (err) {
    console.warn('Fehler beim Laden der Audiogeräte:', err);
  }
}

// TTS QUEUE & PLAYBACK ENGINE (Dual-Profile: Own Stream vs. Watched Channels!)
function shouldReadMessage(msg) {
  const msgChan = cleanChannelInput(msg.channel || '');
  const scope = getScopeForChannel(msgChan);
  const prof = getActiveProfile(scope);
  if (!prof.ttsEnabled) return false;
  const user = (msg.username || '').toLowerCase();
  const text = (msg.originalText || '').trim();
  if (!text) return false;

  // Filter emote spam (if message consists entirely of emotes and setting is active)
  if (settings.filterEmoteSpam && msg.isOnlyEmotes) return false;

  // 1. Kanal-spezifischer Mute: Ist TTS für diesen spezifischen Chat-Tab stummgeschaltet?
  const disabledChans = (Array.isArray(settings.ttsDisabledChannels) ? settings.ttsDisabledChannels : []).map((c) => c.toLowerCase());
  if (msgChan && disabledChans.includes(msgChan)) return false;

  // 2. Strenger Tab-Fokus für geschaute Kanäle: Nur Nachrichten aus dem aktuell sichtbaren Tab vorlesen!
  //    (Eigener Kanal wird immer vorgelesen, wenn dein eigenes Stream-TTS an ist!)
  if (scope === 'watch' && settings.ttsActiveChannelOnly !== false && settings.activeChatTab && settings.activeChatTab !== 'all') {
    if (msgChan && msgChan !== settings.activeChatTab.toLowerCase()) return false;
  }

  // Role check
  const allowed = settings.ttsAllowedRoles || 'all';
  if (allowed === 'mods_only' && !msg.isMod && !msg.isBroadcaster) return false;
  if (allowed === 'subs_vips_mods' && !msg.isSub && !msg.isVip && !msg.isMod && !msg.isBroadcaster) return false;

  // Bot & Muted check
  if (settings.filterBots !== false && Array.isArray(settings.botBlacklist)) {
    if (settings.botBlacklist.map((x) => x.toLowerCase()).includes(user)) return false;
  }
  if (Array.isArray(settings.mutedUsers) && settings.mutedUsers.map((x) => x.toLowerCase()).includes(user)) {
    return false;
  }

  // Command filter
  if (settings.filterCommands !== false && text.startsWith('!')) return false;

  // Length check
  if (text.length < (Number(settings.minLength) || 1)) return false;
  if (text.length > (Number(settings.maxLength) || 300)) return false;

  // Blocked words
  if (Array.isArray(settings.blockedWords) && settings.blockedWords.length > 0) {
    const lowerText = text.toLowerCase();
    for (const bw of settings.blockedWords) {
      if (bw && lowerText.includes(bw.toLowerCase())) return false;
    }
  }

  // Cooldown check
  const cd = Number(settings.userCooldownSeconds) || 0;
  if (cd > 0) {
    const last = userLastSpokenMap.get(user) || 0;
    if (Date.now() - last < cd * 1000) return false;
    userLastSpokenMap.set(user, Date.now());
  }

  return true;
}

function formatSpokenText(msg, forcedScope = null) {
  const scope = forcedScope || getScopeForChannel(msg.channel || '');
  const prof = getActiveProfile(scope);
  let content = (prof.translateEnabled !== false && msg.spokenText !== undefined && msg.spokenText !== null)
    ? msg.spokenText
    : ((prof.translateEnabled !== false && msg.translatedText)
      ? msg.translatedText
      : msg.originalText);
  if (!String(content || '').trim()) return '';

  if (settings.replaceLinks !== false) {
    content = content.replace(/https?:\/\/\S+/gi, settings.linkReplacementText || 'ein Link');
  }
  if (settings.limitRepeatedChars !== false) {
    content = content.replace(/(.)\1{4,}/g, '$1$1$1');
  }

  if (prof.readUsername !== false) {
    const tpl = prof.usernameTemplate || '{user} sagt: {message}';
    return tpl.replace('{user}', msg.username || 'Jemand').replace('{message}', content);
  }
  return content;
}

function enqueueTTS(text, label = '', scope = null) {
  const effScope = scope || window.activeStudioScope || 'own';
  ttsQueue.push({ text, label, scope: effScope });
  updateQueueUI();
  processTTSQueue();
}

function updateQueueUI() {
  const badge = document.getElementById('queueCountBadge');
  if (badge) badge.textContent = String(ttsQueue.length);
  const queueBox = document.getElementById('ttsQueueBox');
  if (queueBox) {
    queueBox.classList.toggle('tts-queue-idle', !settings.ttsEnabled && !isSpeaking && ttsQueue.length === 0);
  }
}

async function processTTSQueue() {
  if (isSpeaking || isPaused || ttsQueue.length === 0) return;

  const item = ttsQueue.shift();
  updateQueueUI();
  isSpeaking = true;

  const bar = document.getElementById('nowSpeakingBar');
  if (bar) bar.textContent = `🔊 Spricht: ${item.text}`;

  const prof = getActiveProfile(item.scope || 'own');
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: item.text,
        voice: prof.voice || 'de-DE-KatjaNeural',
        rate: prof.rate ?? 5,
        pitch: prof.pitch ?? 0
      })
    });

    if (!res.ok) throw new Error('TTS Server Fehler');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    audio.volume = Math.max(0, Math.min(1, (Number(prof.volume ?? 85)) / 100));

    let targetSink = (prof.audioDeviceId && prof.audioDeviceId !== 'default') ? prof.audioDeviceId : '';
    const discordSink = (settings.discordAudioDeviceId && settings.discordAudioDeviceId !== 'default') ? settings.discordAudioDeviceId : '';

    // DISCORD-LEAK-SCHUTZ: Chat-Nachrichten dürfen NIEMALS an das Discord-Kabel gesendet werden!
    if (targetSink && discordSink && targetSink === discordSink) {
      console.warn('[TTS] Discord-Schutz: Chat-Nachrichten wurden auf Headset umgeleitet, um Discord-Mithören zu verhindern.');
      targetSink = '';
      settings.audioDeviceId = 'default';
      saveSettingsPatch({ audioDeviceId: 'default' }, true);
    }

    if (targetSink && typeof audio.setSinkId === 'function') {
      try {
        await audio.setSinkId(targetSink);
      } catch (e) {}
    }

    await new Promise((resolve) => {
      audio.onended = resolve;
      audio.onerror = resolve;
      audio.play().catch(resolve);
    });

    URL.revokeObjectURL(url);
  } catch (err) {
    // Fallback to browser speechSynthesis
    try {
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(item.text);
        u.lang = 'de-DE';
        u.volume = Math.max(0, Math.min(1, (Number(settings.volume ?? 85)) / 100));
        u.onend = resolve;
        u.onerror = resolve;
        window.speechSynthesis.speak(u);
      });
    } catch (e) {}
  }

  currentAudio = null;
  isSpeaking = false;
  if (bar && ttsQueue.length === 0) {
    bar.textContent = 'Bereit für Sprachausgabe...';
  }
  processTTSQueue();
}

// POPULAR TWITCH & BTTV EMOTES CATALOG
const TWITCH_POPULAR_EMOTES = [
  { code: 'PogChamp', url: 'https://static-cdn.jtvnw.net/emoticons/v2/305954156/default/dark/2.0' },
  { code: 'Kappa', url: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0' },
  { code: 'LUL', url: 'https://static-cdn.jtvnw.net/emoticons/v2/425618/default/dark/2.0' },
  { code: 'KEKW', url: 'https://cdn.betterttv.net/emote/5e9c6c187e090362f8b0b9e8/2x' },
  { code: 'PepeLaugh', url: 'https://cdn.betterttv.net/emote/5c548025009a2e735f6b3f81/2x' },
  { code: 'MonkaW', url: 'https://cdn.betterttv.net/emote/59e59fb5920e747f70b7b6f1/2x' },
  { code: 'MonkaS', url: 'https://cdn.betterttv.net/emote/56e9f494fff3cc5c35e5287e/2x' },
  { code: 'BibleThump', url: 'https://static-cdn.jtvnw.net/emoticons/v2/86/default/dark/2.0' },
  { code: 'AYAYA', url: 'https://cdn.betterttv.net/emote/58493d9256065a4c4381108f/2x' },
  { code: '5Head', url: 'https://cdn.betterttv.net/emote/5d6096974932b21d9c0d1656/2x' },
  { code: 'EZ', url: 'https://cdn.betterttv.net/emote/5590b223b344e2c1600d703d/2x' },
  { code: 'Clap', url: 'https://cdn.betterttv.net/emote/566ca06065dbbdab32ec054e/2x' },
  { code: 'ResidentSleeper', url: 'https://static-cdn.jtvnw.net/emoticons/v2/245/default/dark/2.0' },
  { code: 'Kreygasm', url: 'https://static-cdn.jtvnw.net/emoticons/v2/41/default/dark/2.0' },
  { code: 'TriHard', url: 'https://static-cdn.jtvnw.net/emoticons/v2/120232/default/dark/2.0' },
  { code: 'NotLikeThis', url: 'https://static-cdn.jtvnw.net/emoticons/v2/58765/default/dark/2.0' },
  { code: 'WutFace', url: 'https://static-cdn.jtvnw.net/emoticons/v2/28087/default/dark/2.0' },
  { code: 'DansGame', url: 'https://static-cdn.jtvnw.net/emoticons/v2/33/default/dark/2.0' },
  { code: 'CoolCat', url: 'https://static-cdn.jtvnw.net/emoticons/v2/58127/default/dark/2.0' },
  { code: 'HeyGuys', url: 'https://static-cdn.jtvnw.net/emoticons/v2/30259/default/dark/2.0' },
  { code: 'VoHiYo', url: 'https://static-cdn.jtvnw.net/emoticons/v2/81274/default/dark/2.0' },
  { code: 'bleedPurple', url: 'https://static-cdn.jtvnw.net/emoticons/v2/62835/default/dark/2.0' },
  { code: 'TwitchLit', url: 'https://static-cdn.jtvnw.net/emoticons/v2/115847/default/dark/2.0' },
  { code: 'Pog', url: 'https://cdn.betterttv.net/emote/5ff83e74ff91702f5e04cb24/2x' },
  { code: 'Sadge', url: 'https://cdn.betterttv.net/emote/5e0fa9d40550d42106b8a489/2x' },
  { code: 'widepeepoHappy', url: 'https://cdn.betterttv.net/emote/5c0b0a880ec18d22d1033288/2x' },
  { code: 'CatJAM', url: 'https://cdn.betterttv.net/emote/5f1b0186cf6d2144653d2970/2x' },
  { code: 'COGGERS', url: 'https://cdn.betterttv.net/emote/5afbf42751965a396495252b/2x' },
  { code: 'PepeHands', url: 'https://cdn.betterttv.net/emote/59f27b3f4932b21d9c0d1657/2x' },
  { code: 'peepoClap', url: 'https://cdn.betterttv.net/emote/5d29486c9906660b3f52479e/2x' },
  { code: 'GIGACHAD', url: 'https://cdn.betterttv.net/emote/609431bc39b5010444d0cbdc/2x' },
  { code: 'modCheck', url: 'https://cdn.betterttv.net/emote/5d7eefb7c0652668c9e4d394/2x' }
];

function formatTwitchEmotes(html) {
  if (!html) return '';
  let res = html;
  TWITCH_POPULAR_EMOTES.forEach((em) => {
    const reg = new RegExp(`(^|\\s)(${em.code})(?=[\\s.,!?]|$)`, 'g');
    res = res.replace(reg, `$1<img class="twitch-inline-emote" src="${em.url}" alt="${em.code}" title="${em.code}" onerror="this.style.display='none'">`);
  });
  return res;
}

// RENDER CHAT MESSAGE IN LIVE PANEL (AUTHENTISCHES TWITCH-DESIGN)
let unreadChatCount = 0;
const channelVelocityTimestamps = new Map(); // channelName.toLowerCase() -> Array of timestamps

function updateChatSpeedometerUI() {
  const badge = document.getElementById('chatSpeedBadge');
  if (!badge) return;
  const now = Date.now();

  // Alte Timestamps (> 60s) für alle Kanäle bereinigen
  for (const [ch, timestamps] of channelVelocityTimestamps.entries()) {
    const valid = timestamps.filter((t) => now - t <= 60000);
    if (valid.length > 0) {
      channelVelocityTimestamps.set(ch, valid);
    } else {
      channelVelocityTimestamps.delete(ch);
    }
  }

  // Welcher Chat-Tab ist aktuell geöffnet?
  const activeTab = (settings.activeChatTab || '').toLowerCase().replace(/^#/, '');

  let count = 0;
  if (!activeTab || activeTab === 'all') {
    // Gesamtzahl über alle Kanäle
    for (const timestamps of channelVelocityTimestamps.values()) {
      count += timestamps.length;
    }
    badge.textContent = `⚡ ${count}/Min`;
    badge.title = `Chat-Geschwindigkeit (alle Kanäle): ${count} Nachrichten/Minute`;
  } else {
    // Exklusiv nur für den aktuell ausgewählten Tab!
    const timestamps = channelVelocityTimestamps.get(activeTab) || [];
    count = timestamps.length;
    badge.textContent = `⚡ ${count}/Min`;
    badge.title = `Chat-Geschwindigkeit für #${activeTab}: ${count} Nachrichten/Minute`;
  }

  badge.classList.toggle('high-activity', count >= 25);
}
setInterval(updateChatSpeedometerUI, 3000);

// Message-Ringbuffer pro Kanal & Gesamt (Verhindert Datenverlust & Ausblenden beim Tab-Wechsel)
const channelMessageBuffers = new Map(); // channelName.toLowerCase() -> Array of msg objects (max 200)
const allChannelMessages = []; // all incoming messages (max 300)

function createChatMessageDomElement(msg, activeTab = 'all') {
  const rawText = msg.originalText || msg.rawMessage || msg.message || '';
  const msgChannel = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');
  const lowerUser = (msg.username || '').toLowerCase();
  const nowMs = msg.timestamp ? (new Date(msg.timestamp).getTime() || Date.now()) : Date.now();

  const item = document.createElement('div');
  item.className = 'chat-item';
  if (msg.id) item.dataset.msgId = msg.id;
  item.dataset.username = lowerUser;
  item.dataset.text = rawText.toLowerCase();
  item.dataset.channel = msgChannel;
  item.dataset.addedAt = String(nowMs);

  // Mention & Custom Keyword Highlight (nur eigener @Username oder eigene Highlight-Wörter — nie fremde Streamer!)
  const lowerRaw = rawText.toLowerCase();
  const currentAuth = (settings.authUsername || '').toLowerCase();
  const customWords = Array.isArray(settings.chatHighlightWords)
    ? settings.chatHighlightWords.map((w) => String(w || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const matchedCustomWord = customWords.some((w) => lowerRaw.includes(w));
  const matchedMention = Boolean(currentAuth && (lowerRaw.includes('@' + currentAuth) || new RegExp(`\\b${currentAuth.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(rawText)));
  if (matchedMention || matchedCustomWord) {
    item.classList.add('mention-highlight', 'is-highlight');
    item.dataset.isHighlight = '1';
  }

  const d = msg.timestamp ? new Date(msg.timestamp) : new Date();
  const timeStr = isNaN(d.getTime())
    ? String(msg.timestamp || '')
    : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

  const timeHtml = `<span class="chat-time">${timeStr}</span>`;

  let badgesHtml = '';
  if (Array.isArray(msg.badges) && msg.badges.length > 0) {
    badgesHtml = `<span class="chat-badges-wrap">` + msg.badges.map((b) => {
      const lower = b.toLowerCase();
      let icon = '';
      if (lower === 'broadcaster') icon = '🎥 ';
      else if (lower === 'mod') icon = '⚔️ ';
      else if (lower === 'vip') icon = '💎 ';
      else if (lower === 'sub') icon = '⭐ ';
      else if (lower === 'turbo' || lower === 'prime') icon = '👑 ';
      return `<span class="chat-badge ${lower}" title="${escapeHtml(b)}">${icon}${escapeHtml(b)}</span>`;
    }).join('') + `</span>`;
  }

  const chanTag = (activeTab === 'all' && msgChannel) ? `<span class="chat-channel-tag" style="margin-right:5px;font-size:10px;color:#9146ff;font-weight:700;">#${escapeHtml(msgChannel)}</span>` : '';

  const transHtml = (msg.wasTranslated && msg.translatedText && msg.translatedText !== rawText)
    ? `<div class="chat-orig-sub" style="font-size:11px;color:#00f5d4;margin-left:4px;margin-top:2px;">🌍 Übersetzt (${(msg.detectedLang || '').toUpperCase()}): ${msg.translatedHtml || formatTwitchEmotes(escapeHtml(msg.translatedText))}</div>`
    : '';

  const richBase = msg.messageHtml || escapeHtml(rawText);
  const renderedRich = formatTwitchEmotes(richBase);
  const renderedPlain = escapeHtml(rawText);
  const displayUsername = msg.displayName || msg.username || 'User';

  item.innerHTML = `
    <div class="chat-line-content">
      ${timeHtml}
      ${chanTag}
      ${badgesHtml}
      <span class="chat-username" style="color:${msg.color || '#a970ff'}" data-user="${escapeHtml(displayUsername)}">${escapeHtml(displayUsername)}</span><span class="chat-colon">:</span>
      <span class="chat-msg-text"><span class="chat-msg-rich">${renderedRich}</span><span class="chat-msg-plain">${renderedPlain}</span></span>
    </div>
    ${transHtml}
    <div class="chat-mod-bar">
      <button type="button" class="mini-btn reply-btn" title="Auf diesen User antworten">💬</button>
      <button type="button" class="mini-btn speak-btn" title="Jetzt vorlesen">🔊</button>
      <button type="button" class="mini-btn mute-btn" title="User für TTS stummschalten">🔇</button>
      <button type="button" class="mini-btn del-btn danger" title="Nachricht löschen">🗑️</button>
      <button type="button" class="mini-btn to1-btn danger" title="1 Min. Timeout">1m</button>
      <button type="button" class="mini-btn ban-btn danger" title="Permanent bannen">🚫</button>
    </div>
  `;

  // Username click & Reply button to mention
  const handleMention = () => {
    const input = document.getElementById('sendChatInput');
    if (input) {
      input.value = `@${displayUsername} ` + input.value;
      input.focus();
    }
  };
  item.querySelector('.chat-username')?.addEventListener('click', handleMention);
  item.querySelector('.reply-btn')?.addEventListener('click', handleMention);

  item.querySelector('.speak-btn')?.addEventListener('click', () => {
    enqueueTTS(formatSpokenText({ ...msg, originalText: rawText }), msg.username);
  });

  item.querySelector('.mute-btn')?.addEventListener('click', () => {
    const u = (msg.username || '').toLowerCase();
    const current = Array.isArray(settings.mutedUsers) ? settings.mutedUsers : [];
    if (!current.includes(u)) {
      const next = [...current, u];
      saveSettingsPatch({ mutedUsers: next }, true);
      const mInput = document.getElementById('mutedUsersInput');
      if (mInput) mInput.value = next.join(', ');
      showToast(`${msg.username} für TTS stummgeschaltet`, '#f59e0b');
    }
  });

  item.querySelector('.del-btn')?.addEventListener('click', async () => {
    if (!msg.id) return;
    const res = await fetch('/api/mod/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: msg.id, channel: msgChannel || getActiveModChannel() })
    });
    if (res.ok) {
      item.remove();
      showToast('Nachricht gelöscht', '#10b981');
    } else {
      showToast('Fehler beim Löschen', '#ef4444');
    }
  });

  item.querySelector('.to1-btn')?.addEventListener('click', () => modTimeoutUser(msg.username, 60, msgChannel));
  item.querySelector('.ban-btn')?.addEventListener('click', () => modBanUser(msg.username, msgChannel));

  return item;
}

function appendLiveChatMessage(msg) {
  if (!msg) return;

  const rawText = msg.originalText || msg.rawMessage || msg.message || '';
  const msgChannel = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');
  const lowerUser = (msg.username || '').toLowerCase();
  const nowMs = Date.now();

  // 1. In globalen & kanal-spezifischen Ringbuffer einpflegen
  allChannelMessages.push(msg);
  if (allChannelMessages.length > 300) allChannelMessages.shift();

  if (msgChannel) {
    if (!channelMessageBuffers.has(msgChannel)) {
      channelMessageBuffers.set(msgChannel, []);
    }
    const buf = channelMessageBuffers.get(msgChannel);
    buf.push(msg);
    if (buf.length > 200) buf.shift();

    if (!channelVelocityTimestamps.has(msgChannel)) {
      channelVelocityTimestamps.set(msgChannel, []);
    }
    channelVelocityTimestamps.get(msgChannel).push(nowMs);
  }
  updateChatSpeedometerUI();

  // 2. Prüfen, ob die Nachricht im aktuell sichtbaren Tab dargestellt werden soll
  const activeTab = cleanChannelInput(settings.activeChatTab || 'all');
  const shouldRenderInDom = (activeTab === 'all' || activeTab === msgChannel || msg.isBot);
  if (!shouldRenderInDom) {
    // Hintergrund-Nachricht wird nur im Ringbuffer gespeichert!
    // Dadurch werden die sichtbaren Nachrichten des aktiven Tabs NIEMALS verdrängt oder gelöscht!
    return;
  }

  const list = document.getElementById('liveChatList');
  if (!list) return;

  // Strikte DOM-Deduplizierung
  if (msg.id) {
    try {
      const safeId = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(String(msg.id)) : String(msg.id).replace(/"/g, '\\"');
      if (list.querySelector(`.chat-item[data-msg-id="${safeId}"]`)) {
        return;
      }
    } catch (e) {}
  }

  // 750ms Duplikat-Schutz
  const lastItem = list.lastElementChild;
  if (
    lastItem &&
    lastItem.classList &&
    lastItem.classList.contains('chat-item') &&
    lastItem.dataset.channel === msgChannel &&
    lastItem.dataset.username === lowerUser &&
    lastItem.dataset.text === rawText.toLowerCase() &&
    nowMs - Number(lastItem.dataset.addedAt || 0) < 750
  ) {
    return;
  }

  const hint = list.querySelector('.empty-chat-hint');
  if (hint) hint.remove();

  while (list.children.length >= 200) {
    list.removeChild(list.firstElementChild);
  }

  const item = createChatMessageDomElement(msg, activeTab);
  if (!item) return;

  if (item.dataset.isHighlight === '1') {
    window.__chatHighlightCount = (window.__chatHighlightCount || 0) + 1;
    const hlBtn = document.getElementById('toggleChatHighlightsOnlyBtn');
    if (hlBtn) hlBtn.textContent = `⭐ Highlights (${window.__chatHighlightCount})`;
    if (settings.chatHighlightSound === true && window.soundEngine && typeof window.soundEngine.playSound === 'function') {
      const nowHl = Date.now();
      if (!window.__lastHighlightPingAt || nowHl - window.__lastHighlightPingAt > 1800) {
        window.__lastHighlightPingAt = nowHl;
        window.soundEngine.playSound({ id: '__hl_ping', name: 'Highlight Ping', audioSrc: '/api/lite/sounds/ping.wav', volumeBoost: 0.45 }, true);
      }
    }
  }

  // Auto-scroll or pause detection
  const isAtBottom = (list.scrollHeight - list.scrollTop - list.clientHeight) < 80;
  list.appendChild(item);

  if (isAtBottom) {
    list.scrollTop = list.scrollHeight;
    unreadChatCount = 0;
    const scrollBtn = document.getElementById('chatScrollBottomBtn');
    if (scrollBtn) scrollBtn.style.display = 'none';
  } else {
    unreadChatCount++;
    const scrollBtn = document.getElementById('chatScrollBottomBtn');
    const badge = document.getElementById('chatUnreadCountBadge');
    if (scrollBtn) {
      scrollBtn.style.display = 'flex';
      if (badge) badge.textContent = String(unreadChatCount);
    }
  }

  // Play chat notification tone ONLY when explicitly enabled in Chat-Einstellungen (never auto-beeps from UI Sounds!)
  if (settings.chatMessageSoundEnabled === true) {
    playUiCyberSound('chat', true);
  }
}

async function modTimeoutUser(username, duration, targetChannel = '') {
  const ch = cleanChannelInput(targetChannel) || getActiveModChannel();
  const res = await fetch('/api/mod/timeout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, duration, channel: ch })
  });
  const data = await res.json();
  if (res.ok) showToast(`⏱️ ${username} für ${duration}s in #${ch} gesperrt`, '#10b981');
  else showToast(data.error || 'Mod-Fehler (Bist du eingeloggt & Mod?)', '#ef4444');
}

async function modBanUser(username, targetChannel = '') {
  const ch = cleanChannelInput(targetChannel) || getActiveModChannel();
  const res = await fetch('/api/mod/ban', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, channel: ch })
  });
  const data = await res.json();
  if (res.ok) showToast(`🚫 ${username} in #${ch} gebannt`, '#10b981');
  else showToast(data.error || 'Mod-Fehler', '#ef4444');
}

async function runModAction(action, payload = {}, targetChannel = '') {
  const ch = cleanChannelInput(targetChannel) || getActiveModChannel();
  const res = await fetch('/api/mod/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload, channel: ch })
  });
  const data = await res.json();
  if (res.ok) showToast(`✅ Mod-Aktion ausgeführt: ${action} (#${ch})`, '#10b981');
  else showToast(data.error || 'Mod-Aktion fehlgeschlagen (Bitte erst anmelden!)', '#ef4444');
}

// STREAMER DASHBOARD & CREATOR REGIE LOGIC
let streamerDashboardLoading = false;
let categoryDebounceTimer = null;

async function loadStreamerDashboard() {
  if (streamerDashboardLoading) return;
  streamerDashboardLoading = true;

  const channelNameEl = document.getElementById('streamerChannelName');
  const liveIndicatorEl = document.getElementById('streamerLiveIndicator');
  const uptimeEl = document.getElementById('streamerUptimeText');
  const viewersEl = document.getElementById('streamerViewerCount');
  const followersEl = document.getElementById('streamerFollowerCount');
  const badgeEl = document.getElementById('streamerBroadcasterBadge');
  const titleInput = document.getElementById('streamTitleInput');
  const gameNameEl = document.getElementById('currentSelectedGameName');
  const gameIdInput = document.getElementById('currentSelectedGameId');
  const tagsInput = document.getElementById('streamTagsInput');
  const langSelect = document.getElementById('streamLanguageSelect');

  try {
    const [infoRes, liveRes] = await Promise.all([
      fetch('/api/streamer/channel-info').then((r) => r.json()).catch(() => ({ ok: false })),
      fetch('/api/streamer/live-info').then((r) => r.json()).catch(() => ({ ok: false }))
    ]);

    const info = (infoRes.ok && (infoRes.data || infoRes.info)) ? (infoRes.data || infoRes.info) : null;
    const live = (liveRes.ok && (liveRes.data || liveRes.live)) ? (liveRes.data || liveRes.live) : null;

    if (info) {
      if (channelNameEl) channelNameEl.textContent = info.broadcaster_name || settings.authDisplayName || settings.authUsername || 'Mein Kanal';
      if (titleInput && (!document.activeElement || document.activeElement !== titleInput)) {
        titleInput.value = info.title || '';
      }
      if (gameNameEl) gameNameEl.textContent = info.game_name || 'Keins ausgewählt';
      if (gameIdInput) gameIdInput.value = info.game_id || '';
      if (tagsInput && (!document.activeElement || document.activeElement !== tagsInput)) {
        tagsInput.value = Array.isArray(info.tags) ? info.tags.join(', ') : '';
      }
      if (langSelect && info.broadcaster_language) {
        langSelect.value = info.broadcaster_language;
      }
    } else {
      if (channelNameEl) channelNameEl.textContent = settings.authDisplayName || settings.authUsername || settings.channel || 'Kanal';
    }

    const isStreamLive = Boolean(live && (live.is_live || live.type === 'live' || live.started_at));
    currentStreamIsLive = isStreamLive;
    currentStreamStartedAt = (isStreamLive && live.started_at) ? new Date(live.started_at).getTime() : null;
    updateUptimeTickerNow();

    if (isStreamLive) {
      if (liveIndicatorEl) {
        liveIndicatorEl.textContent = '🔴 LIVE';
        liveIndicatorEl.className = 'live-indicator-pill live';
      }
      if (uptimeEl && live.started_at) {
        const diffMs = Date.now() - new Date(live.started_at).getTime();
        const mins = Math.floor(diffMs / 60000) % 60;
        const hours = Math.floor(diffMs / 3600000);
        uptimeEl.textContent = `⏱️ Live seit ${hours > 0 ? hours + 'h ' : ''}${mins}m`;
      }
      if (viewersEl) viewersEl.textContent = Number(live.viewer_count || 0).toLocaleString();
    } else {
      if (liveIndicatorEl) {
        liveIndicatorEl.textContent = '⚫ OFFLINE';
        liveIndicatorEl.className = 'live-indicator-pill offline';
      }
      if (uptimeEl) uptimeEl.textContent = '💤 Nicht live';
      if (viewersEl) viewersEl.textContent = '0';
    }

    if (followersEl) {
      const count = (info && (info.followerCount !== undefined || info.follower_count !== undefined))
        ? (info.followerCount ?? info.follower_count)
        : (settings.authFollowerCount || 0);
      followersEl.textContent = Number(count).toLocaleString();

      if (count === 0) {
        const targetUser = settings.authUsername || settings.channel || 'realgodwalk';
        fetch(`https://decapi.me/twitch/followcount/${encodeURIComponent(targetUser)}`)
          .then((r) => r.text())
          .then((txt) => {
            const parsed = parseInt(txt.trim(), 10);
            if (!isNaN(parsed) && parsed >= 0) {
              settings.authFollowerCount = parsed;
              followersEl.textContent = Number(parsed).toLocaleString();
            }
          })
          .catch(() => {});
      }
    }
    if (badgeEl) {
      const bt = settings.authBroadcasterType || '';
      badgeEl.textContent = bt === 'partner' ? 'Partner' : (bt === 'affiliate' ? 'Affiliate' : 'Streamer');
    }
  } catch (err) {
    console.error('Failed to load streamer dashboard:', err);
  } finally {
    streamerDashboardLoading = false;
  }
}

async function performCategorySearch(query) {
  const dropdown = document.getElementById('categorySearchResultsBox');
  if (!dropdown) return;

  const q = (query || '').trim();
  if (!q) {
    dropdown.style.display = 'none';
    dropdown.innerHTML = '';
    return;
  }

  dropdown.style.display = 'block';
  dropdown.innerHTML = '<div style="padding:10px;color:#94a3b8;font-size:12px;">🔍 Suche Spiele/Kategorien...</div>';

  try {
    const res = await fetch(`/api/streamer/categories?query=${encodeURIComponent(q)}`);
    const json = await res.json();
    if (!json.ok || !json.data || json.data.length === 0) {
      dropdown.innerHTML = '<div style="padding:10px;color:#94a3b8;font-size:12px;">Keine passende Kategorie gefunden</div>';
      return;
    }

    dropdown.innerHTML = '';
    json.data.slice(0, 8).forEach((cat) => {
      const item = document.createElement('div');
      item.className = 'category-search-item';
      const boxArt = (cat.box_art_url || '').replace('{width}', '52').replace('{height}', '72');
      item.innerHTML = `
        <img class="category-search-thumb" src="${boxArt || ''}" alt="" onerror="this.style.display='none'">
        <span class="category-search-name">${cat.name}</span>
      `;
      item.addEventListener('click', () => {
        const nameEl = document.getElementById('currentSelectedGameName');
        const idInput = document.getElementById('currentSelectedGameId');
        const searchInput = document.getElementById('streamCategorySearchInput');
        if (nameEl) nameEl.textContent = cat.name;
        if (idInput) idInput.value = cat.id;
        if (searchInput) searchInput.value = '';
        dropdown.style.display = 'none';
        showToast(`🎮 Spiel ausgewählt: ${cat.name}`);
      });
      dropdown.appendChild(item);
    });
  } catch (err) {
    dropdown.innerHTML = `<div style="padding:10px;color:#ef4444;font-size:12px;">Fehler: ${err.message}</div>`;
  }
}

// ==========================================================================
// IN-APP AUTO-UPDATE SYSTEM & VERSION DYNAMICS
// ==========================================================================
let currentAppVersion = '6.4.7';
let currentAvailableUpdate = null;
let downloadedUpdateFilePath = null;
let autoInstallAfterDownload = true;

function updateAppVersionUI(ver) {
  if (!ver) return;
  currentAppVersion = ver;
  const vText = `v${ver}`;

  const headerBadge = document.getElementById('headerAppVersionBadge');
  if (headerBadge) headerBadge.textContent = vText;

  const topbarVer = document.getElementById('topbarVersionText');
  if (topbarVer && !topbarVer.dataset.override) {
    topbarVer.textContent = vText;
  }

  const appCurrentVersionBadge = document.getElementById('appCurrentVersionBadge');
  if (appCurrentVersionBadge) appCurrentVersionBadge.textContent = vText;

  const infoVer = document.getElementById('infoAppVersionDisplay');
  if (infoVer) infoVer.textContent = vText;

  const infoEcho = document.getElementById('infoCurrentVerEcho');
  if (infoEcho) infoEcho.textContent = ver;

  const modalCurVer = document.getElementById('updateModalCurrentVer');
  if (modalCurVer) modalCurVer.textContent = `Installiert: ${vText}`;

  const navInfoSubtext = document.getElementById('navInfoSubtext');
  if (navInfoSubtext && !navInfoSubtext.dataset.hasUpdate) {
    navInfoSubtext.textContent = vText;
  }

  const navChangelogBadge = document.getElementById('navChangelogBadge');
  if (navChangelogBadge) navChangelogBadge.textContent = vText;
}

function setUpdatePipelineStep(stepNum) {
  const m1 = document.getElementById('modalStep1');
  const m2 = document.getElementById('modalStep2');
  const m3 = document.getElementById('modalStep3');
  const i1 = document.getElementById('infoStepCheck');
  const i2 = document.getElementById('infoStepDownload');
  const i3 = document.getElementById('infoStepInstall');

  [m1, i1].forEach((el) => el && el.classList.toggle('active', stepNum >= 1));
  [m2, i2].forEach((el) => el && el.classList.toggle('active', stepNum >= 2));
  [m3, i3].forEach((el) => el && el.classList.toggle('active', stepNum >= 3));
}

function showUpdateModal(updateData = null, isPreview = false) {
  if (typeof updateData === 'boolean') {
    isPreview = updateData;
    updateData = null;
  }

  const fallbackPreview = {
    latestVersion: currentAppVersion || '3.4.0',
    releaseName: `StreamPulse Studio v${currentAppVersion || '3.4.0'} Update- & Setup-Center`,
    releaseNotes: [
      '🔄 Repariertes Custom Update- & Setup-Fenster mit 3-Stufen-Pipeline & Live-Check',
      '🛠️ NSIS Auto-Installer Fix (verhindert Selbstabbruch via taskkill /T)',
      '📑 Topbar Stream- & Chat-Tabs + direkter 📺 Stream-Popup Button oben',
      '🎙️ Discord & Virtual Cable Soundboard-Routing für Sprachkanäle',
      '🔊 75+ Soundboard-Karten mit klarer Namens- & Trigger-Anzeige',
      '⏱️ Exakter Stream-Uptime-Timer für den eigenen Kanal'
    ].join('\n'),
    isPreview: true,
    updateAvailable: false
  };

  if (updateData && typeof updateData === 'object' && !updateData.isPreview) {
    currentAvailableUpdate = updateData;
  }

  const hasRealUpdate = Boolean(
    currentAvailableUpdate &&
      typeof currentAvailableUpdate === 'object' &&
      currentAvailableUpdate.updateAvailable
  );

  const data = hasRealUpdate
    ? currentAvailableUpdate
    : (updateData && typeof updateData === 'object' ? updateData : fallbackPreview);

  const modal = document.getElementById('updateModal');
  const badge = document.getElementById('updateModalVersionBadge');
  const statusChip = document.getElementById('updateModalStatusChip');
  const title = document.getElementById('updateModalTitle');
  const changelog = document.getElementById('updateChangelogContent');
  const startBtn = document.getElementById('startUpdateDownloadBtn');
  const simBtn = document.getElementById('simulateUpdateDemoBtn');
  const finishBtn = document.getElementById('finishUpdateInstallBtn');
  const silentBtn = document.getElementById('finishUpdateSilentBtn');
  const progressWrap = document.getElementById('updateProgressWrap');

  const v = data.latestVersion || data.version || currentAppVersion || '3.4.0';
  if (badge) badge.textContent = `Ziel: v${v}`;
  if (title) title.textContent = data.releaseName || `StreamPulse Studio v${v}`;
  if (changelog) changelog.textContent = data.releaseNotes || 'Keine Versionshinweise angegeben.';

  if (statusChip) {
    if (downloadedUpdateFilePath) {
      statusChip.textContent = '📦 Bereit zum Setup';
      statusChip.style.background = 'rgba(0, 245, 212, 0.2)';
      statusChip.style.color = '#00f5d4';
    } else if (hasRealUpdate) {
      statusChip.textContent = `🚀 Update v${v} verfügbar!`;
      statusChip.style.background = 'rgba(16, 185, 129, 0.22)';
      statusChip.style.color = '#6ee7b7';
    } else {
      statusChip.textContent = '✅ Aktuellste Version';
      statusChip.style.background = 'rgba(255, 255, 255, 0.08)';
      statusChip.style.color = '#cbd5e1';
    }
  }

  setUpdatePipelineStep(downloadedUpdateFilePath ? 3 : 1);

  const hasValidDownload = Boolean(data.downloadUrl && String(data.downloadUrl).startsWith('http'));

  if (simBtn) {
    simBtn.style.display = (!hasRealUpdate || !hasValidDownload) ? 'inline-block' : 'none';
  }
  if (startBtn) {
    if (!hasValidDownload) {
      startBtn.style.display = 'none';
    } else {
      startBtn.style.display = downloadedUpdateFilePath ? 'none' : 'inline-block';
      startBtn.disabled = false;
      startBtn.textContent = '⬇️ Jetzt herunterladen & installieren';
    }
  }
  if (finishBtn) {
    finishBtn.style.display = downloadedUpdateFilePath ? 'inline-block' : 'none';
    finishBtn.disabled = false;
  }
  if (silentBtn) {
    silentBtn.style.display = downloadedUpdateFilePath ? 'inline-block' : 'none';
    silentBtn.disabled = false;
  }
  if (progressWrap && !downloadedUpdateFilePath) {
    progressWrap.style.display = 'none';
  }

  if (modal) modal.style.display = 'flex';

  // Trigger a fresh check in the background if we don't have a real update yet
  if (!hasRealUpdate && !isPreview) {
    triggerUpdateCheck(false);
  }
}

function handleUpdateStatus(status) {
  if (!status) return;
  const vCurrent = status.currentVersion || currentAppVersion;
  updateAppVersionUI(vCurrent);

  const topbarBtn = document.getElementById('topbarUpdateBtn');
  const topbarIcon = document.getElementById('topbarUpdateIcon');
  const topbarVer = document.getElementById('topbarVersionText');

  const navInfoSubtext = document.getElementById('navInfoSubtext');
  const notifBtn = document.getElementById('updateNotificationBtn');
  const headerBadge = document.getElementById('updateHeaderVersionBadge');
  const quickBtn = document.getElementById('openUpdateModalQuickBtn');
  const statusText = document.getElementById('updateCheckStatusText');

  // Tab Info Elements
  const infoStatusBadge = document.getElementById('infoAppStatusBadge');
  const infoStatePill = document.getElementById('infoUpdateStatePill');
  const infoFoundBox = document.getElementById('infoUpdateFoundBox');
  const infoUpToDateBox = document.getElementById('infoUpToDateBox');
  const infoEcho = document.getElementById('infoCurrentVerEcho');
  const infoFoundTitle = document.getElementById('infoFoundVersionTitle');
  const infoFoundDate = document.getElementById('infoFoundVersionDate');
  const infoFoundChangelog = document.getElementById('infoFoundChangelog');
  const infoStartDlBtn = document.getElementById('infoStartDownloadBtn');
  const infoFinishInstBtn = document.getElementById('infoFinishInstallBtn');
  const infoProgressWrap = document.getElementById('infoDownloadProgressWrap');

  if (status.updateAvailable) {
    currentAvailableUpdate = status;
    const vLatest = status.latestVersion || status.version || 'Neu';

    if (topbarBtn) {
      topbarBtn.classList.add('update-pulse-btn');
      topbarBtn.title = `🚀 Update v${vLatest} verfügbar! Klicken zum Herunterladen & Installieren.`;
    }
    if (topbarIcon) topbarIcon.textContent = '🚀';
    if (topbarVer) {
      topbarVer.textContent = `Update v${vLatest}!`;
      topbarVer.dataset.override = 'true';
    }

    if (headerBadge) headerBadge.textContent = `v${vLatest}`;
    if (notifBtn) notifBtn.style.display = 'inline-flex';
    if (quickBtn) quickBtn.style.display = 'inline-block';
    if (statusText) statusText.innerHTML = `<span style="color:#10b981;font-weight:700;">⚡ Update v${vLatest} verfügbar!</span>`;

    if (navInfoSubtext) {
      navInfoSubtext.dataset.hasUpdate = 'true';
      navInfoSubtext.innerHTML = `<strong style="color:#10b981;">⚡ v${vLatest}</strong>`;
    }

    if (infoStatusBadge) {
      infoStatusBadge.textContent = `⚡ Update v${vLatest} verfügbar!`;
      infoStatusBadge.style.background = 'rgba(16, 185, 129, 0.2)';
      infoStatusBadge.style.color = '#34d399';
      infoStatusBadge.style.borderColor = 'rgba(16, 185, 129, 0.5)';
    }
    if (infoStatePill) {
      infoStatePill.textContent = `Update v${vLatest} bereit`;
      infoStatePill.style.background = '#10b981';
      infoStatePill.style.color = '#000';
    }
    if (infoFoundBox) infoFoundBox.style.display = 'block';
    if (infoUpToDateBox) infoUpToDateBox.style.display = 'none';

    if (infoFoundTitle) {
      infoFoundTitle.textContent = `Neues Update v${vLatest}: ${status.releaseName || 'Neues Release'}`;
    }
    if (infoFoundDate) {
      infoFoundDate.textContent = status.publishedAt
        ? `Veröffentlicht am ${new Date(status.publishedAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
        : 'Offizielles StreamPulse Release';
    }
    if (infoFoundChangelog) {
      infoFoundChangelog.textContent = status.releaseNotes || 'Keine Versionshinweise hinterlegt.';
    }

    if (downloadedUpdateFilePath) {
      if (infoStartDlBtn) infoStartDlBtn.style.display = 'none';
      if (infoFinishInstBtn) infoFinishInstBtn.style.display = 'inline-block';
    } else {
      if (infoStartDlBtn) {
        infoStartDlBtn.style.display = 'inline-block';
        infoStartDlBtn.disabled = false;
        infoStartDlBtn.textContent = '⬇️ Jetzt Update herunterladen & installieren';
      }
      if (infoFinishInstBtn) infoFinishInstBtn.style.display = 'none';
    }

    if (infoProgressWrap && !downloadedUpdateFilePath) {
      infoProgressWrap.style.display = 'none';
    }
  } else {
    if (topbarBtn) {
      topbarBtn.classList.remove('update-pulse-btn');
      topbarBtn.title = 'Klicken für Update-Prüfung & Info-Tab';
    }
    if (topbarIcon) topbarIcon.textContent = '🔄';
    if (topbarVer) {
      delete topbarVer.dataset.override;
      topbarVer.textContent = `v${vCurrent}`;
    }

    if (notifBtn) notifBtn.style.display = 'none';
    if (quickBtn) quickBtn.style.display = 'none';
    if (statusText) statusText.innerHTML = `<span style="color:#94a3b8;">✅ Du nutzt die aktuellste Version (v${vCurrent})</span>`;

    if (navInfoSubtext) {
      delete navInfoSubtext.dataset.hasUpdate;
      navInfoSubtext.textContent = `v${vCurrent}`;
    }

    if (infoStatusBadge) {
      infoStatusBadge.textContent = '✅ Auf dem neuesten Stand';
      infoStatusBadge.style.background = '';
      infoStatusBadge.style.color = '';
      infoStatusBadge.style.borderColor = '';
    }
    if (infoStatePill) {
      infoStatePill.textContent = 'Bereit';
      infoStatePill.style.background = '';
      infoStatePill.style.color = '';
    }
    if (infoFoundBox) infoFoundBox.style.display = 'none';
    if (infoUpToDateBox) infoUpToDateBox.style.display = 'block';
    if (infoEcho) infoEcho.textContent = vCurrent;
  }
}

async function triggerUpdateCheck(isManual = false) {
  const checkBtns = [
    document.getElementById('infoCheckUpdateBtn'),
    document.getElementById('infoCheckAgainBtn'),
    document.getElementById('manualCheckUpdateBtn'),
    document.getElementById('modalCheckUpdateNowBtn')
  ].filter(Boolean);

  checkBtns.forEach((b) => {
    b.disabled = true;
    b.dataset.prevText = b.textContent;
    b.textContent = '⏳ Prüfe GitHub...';
  });

  const statePill = document.getElementById('infoUpdateStatePill');
  if (statePill) statePill.textContent = 'Prüfe...';

  try {
    const res = await fetch('/api/update/check');
    const json = await res.json();
    handleUpdateStatus(json);

    // If #updateModal is currently open, refresh its contents with the live check result
    const modal = document.getElementById('updateModal');
    if (modal && modal.style.display === 'flex') {
      if (json && json.updateAvailable) {
        showUpdateModal(json, false);
      } else if (json && json.ok) {
        const statusChip = document.getElementById('updateModalStatusChip');
        if (statusChip) {
          statusChip.textContent = `✅ Aktuell (v${json.currentVersion || currentAppVersion})`;
        }
      }
    }

    if (json.updateAvailable) {
      if (isManual) {
        showToast(`🚀 Update v${json.latestVersion} gefunden!`, '#10b981');
        showUpdateModal(json, false);
      }
    } else if (json.configured === false) {
      if (isManual) {
        showToast('ℹ️ Kein GitHub-Repository konfiguriert.', '#f59e0b');
      }
    } else if (json.error) {
      if (isManual) {
        showToast(`❌ Update-Check fehlgeschlagen: ${json.error}`, '#ef4444');
      }
    } else {
      if (isManual) {
        showToast(`✅ Du nutzt bereits die aktuellste Version (v${json.currentVersion || currentAppVersion})!`, '#10b981');
      }
    }
    return json;
  } catch (err) {
    if (isManual) {
      showToast('❌ Fehler bei Update-Prüfung: ' + err.message, '#ef4444');
    }
  } finally {
    checkBtns.forEach((b) => {
      b.disabled = false;
      b.textContent = b.dataset.prevText || '🔄 Nach Updates suchen';
    });
  }
}

async function refreshInfoTab() {
  const repoInput = document.getElementById('infoRepoInput');
  if (repoInput) {
    repoInput.value = settings.updateRepo || 'bengessert-ui/streampulse-studio';
  }
  const autoCheck = document.getElementById('infoAutoCheckToggle');
  if (autoCheck) {
    autoCheck.checked = settings.autoCheckUpdates !== false;
  }
  updateAppVersionUI(currentAppVersion);

  try {
    const res = await fetch('/api/update/status');
    const json = await res.json();
    if (json && json.cachedUpdate) {
      handleUpdateStatus(json.cachedUpdate);
    }
  } catch (e) {
    console.warn('Failed to load update status:', e);
  }
}

async function executeUpdateDownload(autoInstall = true) {
  autoInstallAfterDownload = Boolean(autoInstall);
  const modalStartBtn = document.getElementById('startUpdateDownloadBtn');
  const infoStartBtn = document.getElementById('infoStartDownloadBtn');

  [modalStartBtn, infoStartBtn].forEach((b) => {
    if (b) {
      b.disabled = true;
      b.textContent = '⏳ Download startet...';
    }
  });

  setUpdatePipelineStep(2);
  const modalPWrap = document.getElementById('updateProgressWrap');
  const infoPWrap = document.getElementById('infoDownloadProgressWrap');
  if (modalPWrap) modalPWrap.style.display = 'flex';
  if (infoPWrap) infoPWrap.style.display = 'block';

  try {
    const dlUrl =
      currentAvailableUpdate && typeof currentAvailableUpdate === 'object'
        ? currentAvailableUpdate.downloadUrl
        : null;
    const res = await fetch('/api/update/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ downloadUrl: dlUrl })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || 'Download konnte nicht gestartet werden.');
    }
  } catch (err) {
    showToast('❌ Download-Fehler: ' + err.message, '#ef4444');
    [modalStartBtn, infoStartBtn].forEach((b) => {
      if (b) {
        b.disabled = false;
        b.textContent = '⬇️ Jetzt Update herunterladen & installieren';
      }
    });
  }
}

async function executeUpdateInstall(silent = false) {
  const modalFinishBtn = document.getElementById('finishUpdateInstallBtn');
  const modalSilentBtn = document.getElementById('finishUpdateSilentBtn');
  const infoFinishBtn = document.getElementById('infoFinishInstallBtn');

  [modalFinishBtn, modalSilentBtn, infoFinishBtn].forEach((b) => {
    if (b) {
      b.disabled = true;
      b.textContent = '⏳ Starte Setup...';
    }
  });

  showToast(
    silent
      ? '⚡ Starte Schnell-Update... StreamPulse aktualisiert sich und startet automatisch neu!'
      : '🚀 Starte Update-Installer... Die App schließt sich für das Setup.',
    '#10b981'
  );

  try {
    const res = await fetch('/api/update/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: downloadedUpdateFilePath, silent: Boolean(silent) })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || 'Installer konnte nicht gestartet werden.');
    }
  } catch (err) {
    showToast('❌ Installations-Fehler: ' + err.message, '#ef4444');
    if (modalFinishBtn) {
      modalFinishBtn.disabled = false;
      modalFinishBtn.textContent = '🚀 Setup-Assistent starten';
    }
    if (modalSilentBtn) {
      modalSilentBtn.disabled = false;
      modalSilentBtn.textContent = '⚡ Schnell-Installation (Auto-Neustart)';
    }
    if (infoFinishBtn) {
      infoFinishBtn.disabled = false;
      infoFinishBtn.textContent = '🔄 Jetzt neu starten & Installation abschließen';
    }
  }
}

// ==========================================================================
// STREAMPULSE - SOUNDBOARD, BOT, STATS, OBS & AI SUMMARY CONTROLLERS
// ==========================================================================

// --- SOUNDBOARD CONTROLLER ---
let allSoundboardSounds = Array.isArray(window.DEFAULT_BUILTIN_SOUNDS) ? [...window.DEFAULT_BUILTIN_SOUNDS] : [];
window.__spAllSounds = allSoundboardSounds;
let currentSoundCat = 'all';
let currentSoundSearch = '';

function renderSoundboard(sounds = allSoundboardSounds, cat = currentSoundCat, query = currentSoundSearch) {
  if (Array.isArray(sounds) && sounds.length > 0) {
    allSoundboardSounds = sounds;
  } else if ((!allSoundboardSounds || allSoundboardSounds.length === 0) && Array.isArray(window.DEFAULT_BUILTIN_SOUNDS)) {
    allSoundboardSounds = [...window.DEFAULT_BUILTIN_SOUNDS];
  }
  window.__spAllSounds = allSoundboardSounds;
  const grid = document.getElementById('soundboardGrid');
  if (!grid) return;

  const favSet = new Set(Array.isArray(settings.soundboardFavorites) ? settings.soundboardFavorites : []);
  if (!(window.__sbLoopIds instanceof Set)) window.__sbLoopIds = new Set();

  const q = String(query || '').toLowerCase().trim();
  const filtered = allSoundboardSounds.filter((s) => {
    let matchesCat = false;
    if (cat === 'all') matchesCat = true;
    else if (cat === 'favorites') matchesCat = favSet.has(s.id);
    else if (cat === 'meme') matchesCat = s.category === 'meme';
    else if (cat === 'gaming') matchesCat = s.category === 'gaming' || s.category === 'retro';
    else if (cat === 'twitch') matchesCat = s.category === 'twitch' || s.category === 'alert';
    else if (cat === 'anime') matchesCat = s.category === 'anime';
    else if (cat === 'sfx') matchesCat = s.category === 'sfx';
    else if (cat === 'custom') matchesCat = Boolean(s.isCustom || s.category === 'custom');
    else matchesCat = s.category === cat;

    if (!matchesCat) return false;
    if (!q) return true;
    const nameMatch = (s.name || '').toLowerCase().includes(q);
    const triggerMatch = Array.isArray(s.triggers) && s.triggers.some((t) => t.toLowerCase().includes(q));
    const descMatch = (s.description || '').toLowerCase().includes(q);
    return nameMatch || triggerMatch || descMatch;
  });

  // Sort favorites & custom pads to the top in "Alle" for instant reach!
  if (cat === 'all' && !q) {
    filtered.sort((a, b) => {
      const aFav = favSet.has(a.id) ? 2 : (a.isCustom ? 1 : 0);
      const bFav = favSet.has(b.id) ? 2 : (b.isCustom ? 1 : 0);
      return bFav - aFav;
    });
  }

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="hint" style="grid-column: 1 / -1; padding: 28px; text-align: center;">${cat === 'favorites' ? 'Noch keine Favoriten markiert — klicke einfach auf ★ bei deinen Lieblingssounds!' : 'Keine Sounds gefunden.'}</div>`;
    return;
  }

  const myCountBadge = document.getElementById('sbMySoundsCountBadge');
  if (myCountBadge) {
    const customCnt = allSoundboardSounds.filter((s) => s.isCustom || s.category === 'custom').length;
    myCountBadge.textContent = customCnt > 0 ? `${allSoundboardSounds.length} Pads (${customCnt} eigene)` : `${allSoundboardSounds.length} Tasten`;
  }

  // Build Alt+1..Alt+9 quick-play map (top 9 favorites or top 9 displayed)
  const quickSlots = new Map();
  const favSounds = allSoundboardSounds.filter((s) => favSet.has(s.id));
  const slotSource = favSounds.length > 0 ? favSounds : filtered;
  slotSource.slice(0, 9).forEach((s, idx) => quickSlots.set(s.id, idx + 1));
  window.__sbQuickSlots = slotSource.slice(0, 9);
  if (typeof window.refreshAppsQuickFunBar === 'function') {
    window.refreshAppsQuickFunBar();
  }

  grid.innerHTML = '';
  filtered.forEach((snd) => {
    const isCustom = Boolean(snd.isCustom || snd.category === 'custom');
    const isFav = favSet.has(snd.id);
    const isLoop = window.__sbLoopIds.has(snd.id);
    const isPlaying = Boolean(window.soundEngine && window.soundEngine.isSoundPlaying(snd.id));
    const slotNum = quickSlots.get(snd.id);

    const card = document.createElement('div');
    card.className = `sound-card${isCustom ? ' is-custom-pad' : ''}${isFav ? ' is-fav-pad' : ''}${isPlaying ? ' is-playing' : ''}`;
    card.dataset.soundId = snd.id;
    if (isCustom && snd.color) {
      card.style.setProperty('--pad-color', snd.color);
    }

    const mainTrigger = Array.isArray(snd.triggers) && snd.triggers.length > 0 ? snd.triggers[0] : '!sound';
    const srcTag = snd.sourceType === 'youtube' ? 'YT' : snd.sourceType === 'upload' ? 'DATEI' : snd.sourceType === 'recording' ? 'REC' : (snd.category || 'meme').toUpperCase();
    const trimTag = (Number(snd.startSec) > 0 || Number(snd.endSec) > 0)
      ? `<span class="sound-trim-chip" title="Zugeschnittener Ausschnitt">${Number(snd.startSec || 0).toFixed(1)}s${Number(snd.endSec) > 0 ? '–' + Number(snd.endSec).toFixed(1) + 's' : '+'}</span>`
      : '';
    const slotHtml = slotNum ? `<span class="sound-hotkey-chip" title="Schnell-Hotkey: Alt+${slotNum}">Alt+${slotNum}</span>` : '';
    const customActionsHtml = isCustom
      ? `<button type="button" class="sound-mini-act btn-edit-custom-sound" title="Sound bearbeiten (Name, Schnitt, Lautstärke)">✏️</button>
         <button type="button" class="sound-mini-act danger btn-del-custom-sound" title="Sound löschen">🗑️</button>`
      : '';

    card.innerHTML = `
      <div class="sound-card-top">
        <span class="sound-card-icon">${snd.icon || '🔊'}</span>
        <div class="sound-card-top-right">
          ${slotHtml}
          <span class="sound-card-cat-badge">${escapeHtml(srcTag)}</span>
          <div class="sound-card-custom-actions">
            <button type="button" class="sound-mini-act btn-fav-sound${isFav ? ' is-fav' : ''}" title="${isFav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren (★)'}">${isFav ? '★' : '☆'}</button>
            <button type="button" class="sound-mini-act btn-loop-sound${isLoop ? ' is-loop' : ''}" title="${isLoop ? 'Loop deaktivieren' : 'Endlos-Loop aktivieren'}">🔁</button>
            ${customActionsHtml}
          </div>
        </div>
      </div>
      <div class="sound-card-name" title="${escapeHtml(snd.name)}">${escapeHtml(snd.name)}</div>
      <div class="sound-card-bottom">
        <span class="sound-card-trigger" title="Chat-Befehl">${escapeHtml(mainTrigger)}</span>
        ${trimTag}
        <span class="sound-play-badge">${isPlaying ? '⏹ Stopp' : '▶ Play'}</span>
      </div>
    `;

    card.querySelector('.btn-fav-sound')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = new Set(Array.isArray(settings.soundboardFavorites) ? settings.soundboardFavorites : []);
      if (cur.has(snd.id)) cur.delete(snd.id);
      else cur.add(snd.id);
      const nextArr = Array.from(cur);
      settings.soundboardFavorites = nextArr;
      saveSettingsPatch({ soundboardFavorites: nextArr }, true);
      renderSoundboard(allSoundboardSounds, currentSoundCat, currentSoundSearch);
    });

    card.querySelector('.btn-loop-sound')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.__sbLoopIds.has(snd.id)) window.__sbLoopIds.delete(snd.id);
      else window.__sbLoopIds.add(snd.id);
      e.currentTarget.classList.toggle('is-loop', window.__sbLoopIds.has(snd.id));
      showToast(window.__sbLoopIds.has(snd.id) ? `🔁 Loop für "${snd.name}" AN` : `Loop für "${snd.name}" AUS`, '#6366f1');
    });

    card.querySelector('.btn-edit-custom-sound')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof window.openSoundboardCustomModal === 'function') {
        window.openSoundboardCustomModal(snd);
      }
    });

    card.querySelector('.btn-del-custom-sound')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!window.confirm(`Sound "${snd.name}" wirklich vom Soundboard löschen?`)) return;
      try {
        await fetch(`/api/soundboard/custom/${encodeURIComponent(snd.id)}`, { method: 'DELETE' });
        showToast(`Sound "${snd.name}" gelöscht`, '#f59e0b');
        refreshSoundboardTab();
      } catch (err) {
        showToast('Löschen fehlgeschlagen', '#ef4444');
      }
    });

    card.addEventListener('click', (e) => {
      if (e.target.closest('.sound-card-custom-actions')) return;
      if (!window.soundEngine) return;

      if (window.soundEngine.isSoundPlaying(snd.id)) {
        window.soundEngine.stopSound(snd.id);
        fetch('/api/soundboard/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ soundId: snd.id })
        }).catch(() => {});
        showToast(`Sound "${snd.name}" gestoppt`, '#f59e0b');
        return;
      }

      if (typeof window.lastLocalSoundTriggers === 'undefined') window.lastLocalSoundTriggers = {};
      if (!(window.__localTriggerIds instanceof Set)) window.__localTriggerIds = new Set();
      const triggerId = `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      window.__localTriggerIds.add(triggerId);
      setTimeout(() => window.__localTriggerIds.delete(triggerId), 5000);
      window.lastLocalSoundTriggers[snd.id] = Date.now();

      window.soundEngine.playSound({ ...snd, loop: window.__sbLoopIds.has(snd.id) });

      fetch('/api/soundboard/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ soundId: snd.id, isManual: true, triggerId })
      }).catch(() => {});
    });

    grid.appendChild(card);
  });
}

// Wire Live Soundboard Master Deck + Alt+1..9 Quick-Play + Live Playing State Badges
function initSoundboardStudioDeck() {
  if (window.__sbStudioDeckWired) return;
  window.__sbStudioDeckWired = true;

  const deckVol = document.getElementById('sbDeckVolSlider');
  const deckVolVal = document.getElementById('sbDeckVolVal');
  const mainVol = document.getElementById('soundboardVolumeSlider');
  const mainVolVal = document.getElementById('soundboardVolumeVal');
  const syncVolUI = (v) => {
    const val = Math.max(0, Math.min(100, Number(v ?? 80)));
    if (deckVol) deckVol.value = String(val);
    if (deckVolVal) deckVolVal.textContent = `${val}%`;
    if (mainVol) mainVol.value = String(val);
    if (mainVolVal) mainVolVal.textContent = `${val}%`;
    if (window.soundEngine) window.soundEngine.setVolume(val / 100);
  };
  deckVol?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    syncVolUI(val);
    saveSettingsPatch({ soundboardVolume: val });
  });
  mainVol?.addEventListener('input', (e) => syncVolUI(Number(e.target.value)));

  const fxSel = document.getElementById('sbDeckFxSelect');
  fxSel?.addEventListener('change', (e) => {
    const mode = e.target.value || 'normal';
    settings.soundboardFxMode = mode;
    if (window.soundEngine?.setSoundFxMode) window.soundEngine.setSoundFxMode(mode);
    saveSettingsPatch({ soundboardFxMode: mode }, true);
    showToast(`Soundboard-FX: ${e.target.options[e.target.selectedIndex]?.text || mode}`, '#6366f1');
  });

  const overlapBtn = document.getElementById('sbDeckOverlapBtn');
  const syncOverlapBtn = () => {
    const single = Boolean(settings.soundboardSingleMode);
    if (overlapBtn) {
      overlapBtn.textContent = single ? 'Modus: Einzeln' : 'Modus: Überlappen';
      overlapBtn.classList.toggle('active', single);
    }
    if (window.soundEngine?.setSinglePlaybackMode) window.soundEngine.setSinglePlaybackMode(single);
  };
  overlapBtn?.addEventListener('click', () => {
    const next = !settings.soundboardSingleMode;
    settings.soundboardSingleMode = next;
    syncOverlapBtn();
    saveSettingsPatch({ soundboardSingleMode: next }, true);
    showToast(next ? 'Einzel-Modus: Neuer Sound stoppt vorherigen' : 'Überlappen: Mehrere Sounds gleichzeitig', '#6366f1');
  });

  document.getElementById('sbDeckRandomBtn')?.addEventListener('click', () => {
    const cards = Array.from(document.querySelectorAll('#soundboardGrid .sound-card'));
    if (!cards.length) return;
    const pick = cards[Math.floor(Math.random() * cards.length)];
    pick.click();
  });

  const nowPlayingPill = document.getElementById('sbDeckNowPlayingPill');
  if (nowPlayingPill) {
    nowPlayingPill.style.cursor = 'pointer';
    nowPlayingPill.title = 'Klicken zum sofortigen Stoppen aller Sounds';
    nowPlayingPill.addEventListener('click', () => {
      if (window.soundEngine) window.soundEngine.stopAllSounds();
    });
  }

  // Live Playing Indicator on Pads & Now-Playing Pill
  const updateNowPlayingUI = (soundId, playing) => {
    const card = soundId ? document.querySelector(`#soundboardGrid .sound-card[data-sound-id="${CSS.escape(soundId)}"]`) : null;
    if (card) {
      card.classList.toggle('is-playing', playing);
      const badge = card.querySelector('.sound-play-badge');
      if (badge) badge.textContent = playing ? '⏹ Stopp' : '▶ Play';
    }
    const pill = document.getElementById('sbDeckNowPlayingPill');
    const txt = document.getElementById('sbDeckNowPlayingText');
    if (pill && txt && window.soundEngine) {
      const activeIds = Array.from(window.soundEngine.activeSounds.keys());
      if (activeIds.length > 0) {
        const lastId = activeIds[activeIds.length - 1];
        const found = (allSoundboardSounds || []).find((s) => s.id === lastId);
        txt.textContent = found ? found.name : lastId;
        pill.style.display = 'inline-flex';
      } else {
        pill.style.display = 'none';
      }
    }
  };

  if (window.soundEngine) {
    window.soundEngine.onSoundStart((id) => updateNowPlayingUI(id, true));
    window.soundEngine.onSoundEnd((id) => updateNowPlayingUI(id, false));
    window.soundEngine.onAllStop(() => {
      document.querySelectorAll('#soundboardGrid .sound-card.is-playing').forEach((c) => {
        c.classList.remove('is-playing');
        const b = c.querySelector('.sound-play-badge');
        if (b) b.textContent = '▶ Play';
      });
      const pill = document.getElementById('sbDeckNowPlayingPill');
      if (pill) pill.style.display = 'none';
    });
  }

  // Alt+1..Alt+9 Quick-Play Hotkeys for top 9 favorites/pads
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (!/^[1-9]$/.test(e.key)) return;
    const tag = (e.target && e.target.tagName) || '';
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    const idx = Number(e.key) - 1;
    const slotSound = Array.isArray(window.__sbQuickSlots) ? window.__sbQuickSlots[idx] : null;
    if (!slotSound) return;
    e.preventDefault();
    const card = document.querySelector(`#soundboardGrid .sound-card[data-sound-id="${CSS.escape(slotSound.id)}"]`);
    if (card) card.click();
    else if (window.soundEngine) window.soundEngine.playSound(slotSound);
  });

  // Sync initial settings into Deck
  window.syncSoundboardDeckFromSettings = (s = settings) => {
    if (s.soundboardVolume !== undefined) syncVolUI(s.soundboardVolume);
    if (fxSel && s.soundboardFxMode) {
      fxSel.value = s.soundboardFxMode;
      if (window.soundEngine?.setSoundFxMode) window.soundEngine.setSoundFxMode(s.soundboardFxMode);
    }
    syncOverlapBtn();
  };
  window.syncSoundboardDeckFromSettings(settings);
}

async function refreshSoundboardTab() {
  try {
    const res = await fetch('/api/soundboard/sounds');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        allSoundboardSounds = data;
      }
    }
  } catch (e) {
    console.warn('Soundboard load error:', e);
  }
  renderSoundboard();
}
window.refreshSoundboardTab = refreshSoundboardTab;


// ==========================================================================
// ONLINE SOUNDBOARD CONTROLLER (100.000+ INTERNET-SOUNDS AUS MYINSTANTS)
// ==========================================================================
let onlineSoundList = [];
let currentOnlineQuery = '';
let currentOnlinePage = 1;
let onlineHasNext = false;
let onlinePreviewAudio = null;
let currentPreviewSoundId = null;
let onlineSearchDebounce = null;
let onlineSoundboardInitialized = false;

function initOnlineSoundboard() {
  if (onlineSoundboardInitialized) return;
  onlineSoundboardInitialized = true;
  window.loadOnlineSounds = loadOnlineSounds;

  // Category Chips
  const chipsContainer = document.getElementById('onlineCategoryChips');
  if (chipsContainer) {
    chipsContainer.addEventListener('click', (e) => {
      const chip = e.target.closest('.online-chip');
      if (!chip) return;
      chipsContainer.querySelectorAll('.online-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const q = chip.dataset.query || '';
      const input = document.getElementById('onlineSoundSearchInput');
      if (input) {
        input.value = q;
        const clearBtn = document.getElementById('onlineSearchClearBtn');
        if (clearBtn) clearBtn.style.display = q ? 'block' : 'none';
      }
      currentOnlineQuery = q;
      currentOnlinePage = 1;
      loadOnlineSounds(q, 1);
    });
  }

  // Search input with debounce
  const searchInput = document.getElementById('onlineSoundSearchInput');
  const clearBtn = document.getElementById('onlineSearchClearBtn');
  const searchSubmitBtn = document.getElementById('btnOnlineSearchSubmit');

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      if (clearBtn) clearBtn.style.display = val ? 'block' : 'none';
      clearTimeout(onlineSearchDebounce);
      onlineSearchDebounce = setTimeout(() => {
        currentOnlineQuery = val;
        currentOnlinePage = 1;
        loadOnlineSounds(val, 1);
      }, 350);
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(onlineSearchDebounce);
        const val = e.target.value.trim();
        currentOnlineQuery = val;
        currentOnlinePage = 1;
        loadOnlineSounds(val, 1);
      }
    });
  }

  if (clearBtn && searchInput) {
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearBtn.style.display = 'none';
      currentOnlineQuery = '';
      currentOnlinePage = 1;
      if (chipsContainer) {
        chipsContainer.querySelectorAll('.online-chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.query === '');
        });
      }
      loadOnlineSounds('', 1);
    });
  }

  if (searchSubmitBtn && searchInput) {
    searchSubmitBtn.addEventListener('click', () => {
      const val = searchInput.value.trim();
      currentOnlineQuery = val;
      currentOnlinePage = 1;
      loadOnlineSounds(val, 1);
    });
  }

  // Pagination buttons
  const btnPrev = document.getElementById('btnOnlinePrevPage');
  const btnNext = document.getElementById('btnOnlineNextPage');
  const btnMore = document.getElementById('btnOnlineLoadMore');

  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      if (currentOnlinePage > 1) {
        currentOnlinePage--;
        loadOnlineSounds(currentOnlineQuery, currentOnlinePage, false);
      }
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', () => {
      currentOnlinePage++;
      loadOnlineSounds(currentOnlineQuery, currentOnlinePage, false);
    });
  }

  if (btnMore) {
    btnMore.addEventListener('click', () => {
      currentOnlinePage++;
      loadOnlineSounds(currentOnlineQuery, currentOnlinePage, true);
    });
  }
}

async function loadOnlineSounds(query = '', page = 1, append = false) {
  const grid = document.getElementById('onlineSoundGrid');
  const statusTxt = document.getElementById('onlineSearchStatusText');
  const pageIndicator = document.getElementById('onlineSearchPageIndicator');
  const paginationBar = document.getElementById('onlinePaginationBar');
  const btnPrev = document.getElementById('btnOnlinePrevPage');
  const btnNext = document.getElementById('btnOnlineNextPage');

  if (!grid) return;

  if (!append) {
    grid.innerHTML = '<div class="loading-channels-hint" style="grid-column: 1 / -1; padding: 40px; text-align: center;">🌐 Lade Online-Sounds aus dem Internet...</div>';
  }
  if (statusTxt) {
    statusTxt.textContent = query
      ? `Suche nach "${query}" (Seite ${page})...`
      : `Lade virale Trend-Sounds (Seite ${page})...`;
  }

  try {
    const url = query
      ? `/api/soundboard/online/search?q=${encodeURIComponent(query)}&page=${page}`
      : `/api/soundboard/online/trending?page=${page}`;

    const res = await fetch(url);
    if (!res.ok) throw new Error(`Server-Fehler: HTTP ${res.status}`);
    const data = await res.json();

    onlineSoundList = append ? [...onlineSoundList, ...(data.sounds || [])] : (data.sounds || []);
    onlineHasNext = Boolean(data.hasNext);
    currentOnlinePage = page;

    if (pageIndicator) pageIndicator.textContent = `Seite ${page}`;
    if (btnPrev) btnPrev.disabled = (page <= 1);
    if (btnNext) btnNext.disabled = !onlineHasNext;
    if (paginationBar) paginationBar.style.display = 'flex';

    if (statusTxt) {
      const countStr = data.count ? ` (${data.count.toLocaleString()} Sounds gefunden)` : '';
      statusTxt.textContent = query
        ? `Ergebnisse für "${query}"${countStr}`
        : `🔥 Virale Trend-Sounds aus dem Internet${countStr}`;
    }

    renderOnlineSoundsGrid(onlineSoundList, append ? (data.sounds || []) : null);
  } catch (err) {
    console.warn('[OnlineSoundboard] Load error:', err);
    if (!append) {
      grid.innerHTML = `<div class="hint" style="grid-column: 1 / -1; padding: 30px; text-align: center; color: #ef4444;">❌ Fehler beim Laden der Online-Sounds: ${escapeHtml(err.message)}</div>`;
    }
    if (statusTxt) statusTxt.textContent = 'Fehler beim Abrufen der Sounds.';
  }
}

function renderOnlineSoundsGrid(sounds, appendOnlySounds = null) {
  const grid = document.getElementById('onlineSoundGrid');
  if (!grid) return;

  if (!appendOnlySounds) {
    grid.innerHTML = '';
  }

  const itemsToRender = appendOnlySounds || sounds;

  if (itemsToRender.length === 0 && !appendOnlySounds) {
    grid.innerHTML = '<div class="hint" style="grid-column: 1 / -1; padding: 40px; text-align: center;">Keine Sounds gefunden. Versuch z.B. "meme", "minecraft", "discord" oder "anime"!</div>';
    return;
  }

  itemsToRender.forEach((snd) => {
    const card = document.createElement('div');
    card.className = 'online-sound-card';
    card.dataset.soundId = snd.id;

    const mainTrigger = Array.isArray(snd.triggers) && snd.triggers.length > 0 ? snd.triggers[0] : '!sound';

    card.innerHTML = `
      <div class="online-sound-card-header">
        <span class="online-sound-icon">🌐</span>
        <span class="online-sound-trigger-badge">${escapeHtml(mainTrigger)}</span>
      </div>
      <div class="online-sound-name" title="${escapeHtml(snd.name)}">${escapeHtml(snd.name)}</div>
      <div class="online-sound-actions">
        <button type="button" class="btn-online-preview online-action-btn preview" title="Vorab nur für dich auf deinen Kopfhörern vorhören">
          ▶️ Vorhören
        </button>
        <button type="button" class="btn-online-play-live online-action-btn play" title="Sofort live in den Stream & Discord abspielen">
          🔊 Live Play
        </button>
        <button type="button" class="btn-online-add online-action-btn add" title="Dauerhaft zu deinem lokalen Soundboard hinzufügen">
          ➕ Zu Board
        </button>
      </div>
    `;

    // 1. Preview Button
    const previewBtn = card.querySelector('.btn-online-preview');
    if (previewBtn) {
      previewBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (currentPreviewSoundId === snd.id && onlinePreviewAudio) {
          onlinePreviewAudio.pause();
          onlinePreviewAudio = null;
          currentPreviewSoundId = null;
          card.classList.remove('playing');
          previewBtn.innerHTML = '▶️ Vorhören';
          return;
        }

        if (onlinePreviewAudio) {
          try { onlinePreviewAudio.pause(); } catch (err) {}
          document.querySelectorAll('.online-sound-card.playing').forEach((c) => {
            c.classList.remove('playing');
            const b = c.querySelector('.btn-online-preview');
            if (b) b.innerHTML = '▶️ Vorhören';
          });
        }

        const audio = new Audio(snd.audioSrc);
        audio.volume = Math.max(0.05, Math.min(1, (Number(settings.soundboardVolume) || 80) / 100));
        onlinePreviewAudio = audio;
        currentPreviewSoundId = snd.id;

        card.classList.add('playing');
        previewBtn.innerHTML = '⏹️ Stopp';

        audio.onended = () => {
          card.classList.remove('playing');
          previewBtn.innerHTML = '▶️ Vorhören';
          if (currentPreviewSoundId === snd.id) {
            currentPreviewSoundId = null;
            onlinePreviewAudio = null;
          }
        };
        audio.onerror = () => {
          card.classList.remove('playing');
          previewBtn.innerHTML = '▶️ Vorhören';
          showToast('Fehler beim Abspielen der Sound-Vorschau', '#ef4444');
        };

        audio.play().catch(() => {
          card.classList.remove('playing');
          previewBtn.innerHTML = '▶️ Vorhören';
          showToast('Vorschau blockiert oder nicht abspielbar', '#ef4444');
        });
      });
    }

    // 2. Live Play
    const playLiveBtn = card.querySelector('.btn-online-play-live');
    if (playLiveBtn) {
      playLiveBtn.addEventListener('click', (e) => {
        e.stopPropagation();

        if (window.soundEngine && window.soundEngine.isSoundPlaying(snd.id)) {
          window.soundEngine.stopSound(snd.id);
          card.classList.remove('playing');
          playLiveBtn.innerHTML = '⚡ Live spielen';
          showToast(`⏹️ Sound "${snd.name}" gestoppt`, '#f59e0b');
          return;
        }

        card.classList.add('playing');
        playLiveBtn.innerHTML = '⏹️ Stopp';

        if (typeof window.lastLocalSoundTriggers === 'undefined') window.lastLocalSoundTriggers = {};
        if (!(window.__localTriggerIds instanceof Set)) window.__localTriggerIds = new Set();
        const triggerId = `onl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        window.__localTriggerIds.add(triggerId);
        setTimeout(() => window.__localTriggerIds.delete(triggerId), 5000);
        window.lastLocalSoundTriggers[snd.id] = Date.now();

        if (window.soundEngine) {
          window.soundEngine.playSound({
            soundId: snd.id,
            name: snd.name,
            audioSrc: snd.audioSrc,
            isManual: true
          });
        }

        fetch('/api/soundboard/online/play-live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            soundId: snd.id,
            name: snd.name,
            audioSrc: snd.audioSrc,
            isManual: true,
            triggerId
          })
        }).catch(() => {});

        showToast(`🔊 Live abgespielt: "${snd.name}"`, '#10b981');
      });
    }

    // 3. Add to Soundboard
    const addBtn = card.querySelector('.btn-online-add');
    if (addBtn) {
      addBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        addBtn.disabled = true;
        addBtn.textContent = '⏳ Speichern...';
        try {
          const res = await fetch('/api/soundboard/online/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: snd.name,
              audioSrc: snd.audioSrc,
              trigger: mainTrigger
            })
          });
          const data = await res.json();
          if (data.ok) {
            addBtn.textContent = '✅ Im Board';
            addBtn.classList.add('added');
            showToast(`✅ "${snd.name}" zu deinem Soundboard hinzugefügt! (Befehl: ${data.sound && data.sound.triggers ? data.sound.triggers[0] : mainTrigger})`, '#10b981');
            await refreshSoundboardTab();
          } else {
            throw new Error(data.error || 'Fehler beim Hinzufügen');
          }
        } catch (err) {
          addBtn.disabled = false;
          addBtn.textContent = '➕ Zu Board';
          showToast('Fehler beim Hinzufügen: ' + err.message, '#ef4444');
        }
      });
    }

    grid.appendChild(card);
  });
}

// ==========================================================================
// VOICE CHANGER CONTROLLER (50+ VOICES & ONLINE BIBLIOTHEK & DSP TUNER)
// ==========================================================================
let vcPresetsList = [];
let vcOnlineVoicesList = [];
let vcActiveMode = 'presets'; // 'presets' | 'online' | 'custom'
let vcActiveCategory = 'all';
let vcSearchQuery = '';
let vcVoiceChangerInitialized = false;

function updateVoiceMasterButtonUI(isActive) {
  const masterBtn = document.getElementById('btnToggleVoiceChangerMaster');
  const chip = document.getElementById('vcStatusIndicatorChip');
  if (masterBtn) {
    if (isActive) {
      masterBtn.className = 'btn primary voice-master-btn active';
      masterBtn.innerHTML = '🟢 Voice Changer: AN (Live)';
    } else {
      masterBtn.className = 'btn primary voice-master-btn';
      masterBtn.innerHTML = '🔴 Voice Changer: AUS';
    }
  }
  if (chip) {
    if (isActive) {
      const activeId = settings.voiceChangerActivePreset || 'bastighg';
      const activeP = vcPresetsList.find((p) => p.id === activeId) || { name: 'Aktiv' };
      chip.textContent = `Aktiv: ${activeP.name}`;
      chip.style.background = 'rgba(16, 185, 129, 0.2)';
      chip.style.color = '#34d399';
      chip.style.borderColor = 'rgba(16, 185, 129, 0.4)';
    } else {
      chip.textContent = 'Bereit (Aus)';
      chip.style.background = 'rgba(255, 255, 255, 0.05)';
      chip.style.color = '#94a3b8';
      chip.style.borderColor = 'rgba(255, 255, 255, 0.1)';
    }
  }
  // Sync quick "Hear Myself" monitor pill & notify Ome.tv Fun-Bar + Control Center immediately!
  const qMon = document.getElementById('btnVcQuickMonitorToggle');
  const monOn = Boolean(document.getElementById('vcMonitorToggle')?.checked ?? settings.voiceChangerMonitorEnabled);
  if (qMon) {
    qMon.classList.toggle('active', monOn);
    qMon.textContent = monOn ? '🎧 Hören: AN' : '🎧 Hören: AUS';
  }
  window.dispatchEvent(new CustomEvent('streampulse:voiceStateChanged', {
    detail: { active: Boolean(isActive), presetId: settings.voiceChangerActivePreset || '', monitorEnabled: monOn }
  }));
}
window.updateVoiceMasterButtonUI = updateVoiceMasterButtonUI;

// Direct DOM-independent Voice Preset Activation API (works from Ome.tv Fun-Bar, Macros, Hotkeys & Ctrl+K!)
window.activateVoicePresetById = async function activateVoicePresetById(presetId, silentToast = false) {
  if (!vcPresetsList || vcPresetsList.length === 0) await loadVoicePresets();
  const p = (vcPresetsList || []).find((x) => x.id === presetId)
    || (vcPresetsList || []).find((x) => (x.name || '').toLowerCase().includes(String(presetId || '').toLowerCase()));
  if (!p) return false;

  if (window.voiceChanger?._startPromise) await window.voiceChanger._startPromise.catch(() => {});
  if (window.voiceChanger?._usingAi) await window.voiceChanger.stop();
  const aiToggle = document.getElementById('vcAiEnabledToggle');
  if (aiToggle) aiToggle.checked = false;

  const patch = {
    voiceChangerAiEnabled: false,
    voiceChangerActivePreset: p.id,
    voiceChangerPitch: p.pitch ?? 0,
    voiceChangerFormant: p.formant ?? 0,
    voiceChangerRobot: p.robot ?? 0,
    voiceChangerDistortion: p.distortion ?? 0,
    voiceChangerReverb: p.reverb ?? 0,
    voiceChangerEcho: p.echo ?? 0,
    voiceChangerEqBass: p.eqBass ?? 0,
    voiceChangerEqMid: p.eqMid ?? 0,
    voiceChangerEqTreble: p.eqTreble ?? 0
  };
  Object.assign(settings, patch);
  saveSettingsPatch(patch, true);

  if (window.voiceChanger) {
    window.voiceChanger.applyPreset(p);
    if (!window.voiceChanger.isActive) {
      const micId = document.getElementById('vcInputDeviceSelect')?.value || settings.voiceChangerInputDeviceId || 'default';
      const outId = document.getElementById('vcOutputDeviceSelect')?.value || settings.voiceChangerOutputDeviceId || '';
      const monId = document.getElementById('vcMonitorDeviceSelect')?.value || settings.voiceChangerMonitorDeviceId || 'default';
      const monOn = Boolean(document.getElementById('vcMonitorToggle')?.checked ?? settings.voiceChangerMonitorEnabled);
      try {
        await window.voiceChanger.start({
          inputDeviceId: micId,
          outputDeviceId: outId,
          monitorDeviceId: monId,
          monitorEnabled: monOn,
          monitorVolume: Number(document.getElementById('vcMonitorVolSlider')?.value) || settings.voiceChangerMonitorVolume || 100,
          nonBlockingMic: true,
          allowNoMic: true
        });
        window.voiceChanger.applyPreset(p);
        saveSettingsPatch({ voiceChangerEnabled: true }, true);
        updateVoiceMasterButtonUI(true);
        startVcLevelMeter();
      } catch (err) {
        updateVoiceMasterButtonUI(false);
        const errorBox = document.getElementById('vcStartError');
        if (errorBox) { errorBox.textContent = err.message; errorBox.hidden = false; }
        return false;
      }
    } else {
      updateVoiceMasterButtonUI(true);
    }
  }
  updateCustomFxSliders(p);
  document.querySelectorAll('#vcPresetsGrid .voice-card').forEach((c) => {
    const match = c.dataset.voiceId === p.id;
    c.classList.toggle('active', match);
    const b = c.querySelector('.voice-btn-activate span');
    if (b) b.textContent = match ? '✅ Aktiv' : '⚡ Aktivieren';
  });
  const badgeEl = document.getElementById('vcActivePresetBadge');
  if (badgeEl) badgeEl.textContent = `Preset: ${p.name}`;
  if (!silentToast) showToast(`🎙️ Stimme aktiv: ${p.icon || ''} ${p.name}`, '#00f5d4');
  return true;
};

window.toggleVoiceChangerMaster = async function toggleVoiceChangerMaster() {
  const btn = document.getElementById('btnToggleVoiceChangerMaster');
  if (btn) btn.click();
};

async function loadVoicePresets() {
  try {
    const res = await fetch('/api/voice-changer/presets');
    if (res.ok) {
      const data = await res.json();
      vcPresetsList = Array.isArray(data) ? data : (Array.isArray(data.presets) ? data.presets : (Array.isArray(data.voices) ? data.voices : []));
      window.__spVoicePresets = vcPresetsList;
      renderVoicePresetsGrid();
      if (typeof window.refreshAppsQuickFunBar === 'function') window.refreshAppsQuickFunBar();
    }
  } catch (err) {
    console.warn('[VoiceChanger] Error loading presets:', err);
  }
}

async function loadOnlineVoicePresets() {
  const grid = document.getElementById('vcPresetsGrid');
  if (grid) {
    grid.innerHTML = '<div class="loading-channels-hint" style="grid-column: 1 / -1; padding: 40px; text-align: center;">🌐 Lade Online-Stimmen aus dem Internet...</div>';
  }
  try {
    const cat = vcActiveCategory !== 'all' ? vcActiveCategory : '';
    const q = vcSearchQuery || '';
    const url = `/api/voice-changer/online?q=${encodeURIComponent(q)}&category=${encodeURIComponent(cat)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      vcOnlineVoicesList = Array.isArray(data) ? data : (Array.isArray(data.voices) ? data.voices : (Array.isArray(data.presets) ? data.presets : []));
      renderVoicePresetsGrid(vcOnlineVoicesList);
    }
  } catch (err) {
    if (grid) grid.innerHTML = '<div class="hint" style="grid-column: 1 / -1; text-align:center;">Online-Stimmen konnten nicht geladen werden.</div>';
  }
}

function updateCustomFxSliders(p) {
  if (!p) return;
  const setVal = (id, valId, val, unit = '') => {
    const el = document.getElementById(id);
    const badge = document.getElementById(valId);
    if (el) el.value = val;
    if (badge) badge.textContent = `${val}${unit}`;
  };

  setVal('vcSliderPitch', 'vcValPitch', p.pitch ?? 0, ' Halbtöne');
  setVal('vcSliderFormant', 'vcValFormant', p.formant ?? 0, '%');
  setVal('vcSliderRobot', 'vcValRobot', p.robot ?? 0, '%');
  setVal('vcSliderDistortion', 'vcValDistortion', p.distortion ?? 0, '%');
  setVal('vcSliderReverb', 'vcValReverb', p.reverb ?? 0, '%');
  setVal('vcSliderEcho', 'vcValEcho', p.echo ?? 0, '%');
  setVal('vcSliderNoiseGate', 'vcValNoiseGate', p.noiseGate ?? -45, ' dB');

  const b = p.eqBass ?? 0;
  const m = p.eqMid ?? 0;
  const t = p.eqTreble ?? 0;
  const elB = document.getElementById('vcSliderEqBass');
  const elM = document.getElementById('vcSliderEqMid');
  const elT = document.getElementById('vcSliderEqTreble');
  const badgeEq = document.getElementById('vcValEq');
  if (elB) elB.value = b;
  if (elM) elM.value = m;
  if (elT) elT.value = t;
  if (badgeEq) badgeEq.textContent = `${b} / ${m} / ${t} dB`;
}

let vcMeterAnimFrame = null;
function startVcLevelMeter() {
  if (vcMeterAnimFrame) cancelAnimationFrame(vcMeterAnimFrame);
  const bar = document.getElementById('vcLevelMeterBar');
  const dbText = document.getElementById('vcLevelMeterDb');
  const dot = document.getElementById('vcMeterDot');

  const update = () => {
    if (!window.voiceChanger || !window.voiceChanger.isActive) {
      if (bar) bar.style.width = '0%';
      if (dbText) dbText.textContent = 'Bereit (Aus)';
      if (dot) dot.style.background = '#94a3b8';
      return;
    }
    const levels = window.voiceChanger.getLevels();
    const pct = Math.min(100, Math.round(Math.max(levels.input, levels.output * 0.85) * 100));
    if (bar) bar.style.width = `${pct}%`;
    if (dbText) {
      if (pct < 2) {
        dbText.textContent = 'Aktiv (Sprich ins Mikrofon...)';
      } else {
        const dbApprox = Math.round(20 * Math.log10(Math.max(0.01, levels.input)));
        dbText.textContent = `${dbApprox} dB (${pct}%)`;
      }
    }
    if (dot) {
      dot.style.background = pct > 4 ? '#10b981' : '#00f5d4';
    }
    vcMeterAnimFrame = requestAnimationFrame(update);
  };
  update();
}

function stopVcLevelMeter() {
  if (vcMeterAnimFrame) {
    cancelAnimationFrame(vcMeterAnimFrame);
    vcMeterAnimFrame = null;
  }
  const bar = document.getElementById('vcLevelMeterBar');
  const dbText = document.getElementById('vcLevelMeterDb');
  const dot = document.getElementById('vcMeterDot');
  if (bar) bar.style.width = '0%';
  if (dbText) dbText.textContent = 'Inaktiv';
  if (dot) dot.style.background = '#94a3b8';
}

function renderVoicePresetsGrid(customList = null) {
  const grid = document.getElementById('vcPresetsGrid');
  if (!grid) return;
  grid.innerHTML = '';

  const rawList = customList || vcPresetsList;
  const activeId = settings.voiceChangerActivePreset || 'bastighg';
  const favSet = new Set(Array.isArray(settings.voiceChangerFavorites) ? settings.voiceChangerFavorites : []);

  const activeObj = rawList.find((item) => item.id === activeId);
  const activeBadge = document.getElementById('vcActivePresetBadge');
  if (activeBadge && activeObj) {
    activeBadge.textContent = `Preset: ${activeObj.name}`;
  }

  let filtered = rawList.filter((p) => {
    if (vcActiveCategory === 'favorites') {
      if (!favSet.has(p.id)) return false;
    } else if (vcActiveCategory !== 'all' && (p.category || '').toLowerCase() !== vcActiveCategory.toLowerCase()) {
      return false;
    }
    if (vcSearchQuery) {
      const matchName = (p.name || '').toLowerCase().includes(vcSearchQuery);
      const matchDesc = (p.description || '').toLowerCase().includes(vcSearchQuery);
      const matchTags = Array.isArray(p.tags) && p.tags.some((t) => t.toLowerCase().includes(vcSearchQuery));
      if (!matchName && !matchDesc && !matchTags) return false;
    }
    return true;
  });

  // Sort favorites first when viewing all presets
  if (vcActiveCategory === 'all' && favSet.size > 0) {
    filtered = filtered.slice().sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0));
  }

  if (filtered.length === 0) {
    grid.innerHTML = vcActiveCategory === 'favorites'
      ? '<div class="hint" style="grid-column: 1 / -1; padding: 36px; text-align: center;">Noch keine Favoriten markiert. Klicke auf ★ bei deinen Lieblingsstimmen!</div>'
      : '<div class="hint" style="grid-column: 1 / -1; padding: 40px; text-align: center;">Keine Stimmen für diesen Filter gefunden.</div>';
    return;
  }

  filtered.forEach((p) => {
    const isAct = p.id === activeId;
    const isFav = favSet.has(p.id);
    const card = document.createElement('div');
    card.className = `voice-card ${isAct ? 'active' : ''} ${isFav ? 'is-favorite' : ''}`;
    card.dataset.voiceId = p.id;

    // Compact live DSP parameter mini-badges so you immediately see how the preset transforms voice
    const paramChips = [];
    if (Number(p.pitch || 0) !== 0) {
      const pv = Number(p.pitch);
      paramChips.push(`Pitch ${pv > 0 ? '+' : ''}${pv}`);
    }
    if (Number(p.robot || 0) >= 12) paramChips.push(`Robot ${p.robot}%`);
    if (Number(p.reverb || 0) >= 15) paramChips.push(`Hall ${p.reverb}%`);
    if (Number(p.distortion || 0) >= 15) paramChips.push(`FX ${p.distortion}%`);
    if (Number(p.echo || 0) >= 15 && paramChips.length < 3) paramChips.push(`Echo ${p.echo}%`);
    if (paramChips.length === 0) paramChips.push('Clean Studio');
    const paramBadgesHtml = paramChips.slice(0, 3)
      .map((lbl) => `<span class="voice-param-pill">${escapeHtml(lbl)}</span>`)
      .join('');

    const delBtnHtml = p.isCustom
      ? `<button type="button" class="voice-btn-del" title="Eigenes Preset löschen">🗑️</button>`
      : '';

    card.innerHTML = `
      <div>
        <div class="voice-card-header">
          <div class="voice-card-icon">${p.icon || '🎙️'}</div>
          <div class="voice-card-title-group">
            <div class="voice-card-title" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
            <div class="voice-card-cat">${escapeHtml((p.category || 'voice').toUpperCase())}</div>
          </div>
          <button type="button" class="voice-btn-fav ${isFav ? 'is-fav' : ''}" title="${isFav ? 'Aus Favoriten entfernen' : 'Als Favorit anpinnen'}">${isFav ? '★' : '☆'}</button>
        </div>
        <div class="voice-card-desc">${escapeHtml(p.description || '')}</div>
        <div class="voice-param-badges">${paramBadgesHtml}</div>
      </div>
      <div class="voice-card-actions">
        <button type="button" class="voice-btn-activate">
          <span>${isAct ? '✅ Aktiv' : '⚡ Aktivieren'}</span>
        </button>
        <button type="button" class="voice-btn-demo" title="Stimme sofort vorhören (Demo-Sprachbeispiel)">🔊 Demo</button>
        ${delBtnHtml}
      </div>
    `;

    const activateThisPreset = async (silentToast = false) => {
      if (window.voiceChanger?._startPromise) await window.voiceChanger._startPromise.catch(() => {});
      if (window.voiceChanger?._usingAi) await window.voiceChanger.stop();
      const aiToggle = document.getElementById('vcAiEnabledToggle');
      if (aiToggle) aiToggle.checked = false;
      const patch = {
        voiceChangerAiEnabled: false,
        voiceChangerActivePreset: p.id,
        voiceChangerPitch: p.pitch ?? 0,
        voiceChangerFormant: p.formant ?? 0,
        voiceChangerRobot: p.robot ?? 0,
        voiceChangerDistortion: p.distortion ?? 0,
        voiceChangerReverb: p.reverb ?? 0,
        voiceChangerEcho: p.echo ?? 0,
        voiceChangerNoiseGate: p.noiseGate ?? -55,
        voiceChangerEqBass: p.eqBass ?? 0,
        voiceChangerEqMid: p.eqMid ?? 0,
        voiceChangerEqTreble: p.eqTreble ?? 0
      };
      Object.assign(settings, patch);
      const previousError = document.getElementById('vcStartError');
      if (previousError) previousError.hidden = true;
      await saveSettingsPatch(patch, true);

      if (window.voiceChanger) {
        window.voiceChanger.applyPreset(p);
        if (!window.voiceChanger.isActive) {
          const micId = document.getElementById('vcInputDeviceSelect')?.value || settings.voiceChangerInputDeviceId || 'default';
          const outId = document.getElementById('vcOutputDeviceSelect')?.value || settings.voiceChangerOutputDeviceId || '';
          const monId = document.getElementById('vcMonitorDeviceSelect')?.value || settings.voiceChangerMonitorDeviceId || 'default';
          const monToggle = document.getElementById('vcMonitorToggle');
          saveSettingsPatch({ voiceChangerEnabled: true }, true);

          try {
            await window.voiceChanger.start({
              inputDeviceId: micId,
              outputDeviceId: outId,
              monitorDeviceId: monId,
              monitorEnabled: monToggle?.checked ?? false,
              monitorVolume: Number(document.getElementById('vcMonitorVolSlider')?.value) || settings.voiceChangerMonitorVolume || 100,
              nonBlockingMic: true
            });
            window.voiceChanger.applyPreset(p);
            updateVoiceMasterButtonUI(true);
            startVcLevelMeter();
          } catch (err) {
            console.warn('[VoiceChanger] Auto-start on preset click error:', err);
            updateVoiceMasterButtonUI(false);
            saveSettingsPatch({ voiceChangerEnabled: false }, true);
            const errorBox = document.getElementById('vcStartError');
            if (errorBox) { errorBox.textContent = err.message; errorBox.hidden = false; }
            return;
          }
        }
      }
      updateCustomFxSliders(p);

      // Highlight card
      grid.querySelectorAll('.voice-card').forEach((c) => {
        const match = c.dataset.voiceId === p.id;
        c.classList.toggle('active', match);
        const b = c.querySelector('.voice-btn-activate span');
        if (b) b.textContent = match ? '✅ Aktiv' : '⚡ Aktivieren';
      });

      const chip = document.getElementById('vcStatusIndicatorChip');
      if (chip) chip.textContent = `Aktiv: ${p.name}`;
      const badgeEl = document.getElementById('vcActivePresetBadge');
      if (badgeEl) badgeEl.textContent = `Preset: ${p.name}`;

      if (!silentToast) {
        showToast(`🎙️ Stimme aktiviert: "${p.name}" – Sprich jetzt ins Mikrofon oder klicke auf 🔊 Demo!`, '#00f5d4');
      }
    };

    const actBtn = card.querySelector('.voice-btn-activate');
    if (actBtn) {
      actBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await activateThisPreset(false);
      });
    }

    const favBtn = card.querySelector('.voice-btn-fav');
    if (favBtn) {
      favBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const favs = new Set(Array.isArray(settings.voiceChangerFavorites) ? settings.voiceChangerFavorites : []);
        if (favs.has(p.id)) favs.delete(p.id);
        else favs.add(p.id);
        settings.voiceChangerFavorites = Array.from(favs);
        saveSettingsPatch({ voiceChangerFavorites: settings.voiceChangerFavorites }, true);
        renderVoicePresetsGrid(customList);
      });
    }

    // Clicking anywhere on the voice card activates it immediately
    card.addEventListener('click', async (e) => {
      if (e.target.closest('.voice-btn-demo') || e.target.closest('.voice-btn-del') || e.target.closest('.voice-btn-activate') || e.target.closest('.voice-btn-fav')) {
        return;
      }
      await activateThisPreset(false);
    });

    const demoBtn = card.querySelector('.voice-btn-demo');
    if (demoBtn) {
      demoBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await activateThisPreset(true);
        if (window.voiceChanger && typeof window.voiceChanger.playVoicePreview === 'function') {
          await window.voiceChanger.playVoicePreview(p.name);
          updateVoiceMasterButtonUI(true);
          startVcLevelMeter();
          showToast(`🔊 Spiele Stimm-Demo für "${p.name}" ab...`, '#10b981');
        }
      });
    }

    const delBtn = card.querySelector('.voice-btn-del');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`Möchtest du das Preset "${p.name}" wirklich löschen?`)) return;
        try {
          const res = await fetch(`/api/voice-changer/custom-preset/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
          if (res.ok) {
            showToast('Preset gelöscht', '#f59e0b');
            await loadVoicePresets();
          }
        } catch (err) {}
      });
    }

    grid.appendChild(card);
  });
}

function bindCustomFxSliders() {
  const settingMap = {
    pitch: 'voiceChangerPitch',
    formant: 'voiceChangerFormant',
    robot: 'voiceChangerRobot',
    distortion: 'voiceChangerDistortion',
    reverb: 'voiceChangerReverb',
    echo: 'voiceChangerEcho',
    noiseGate: 'voiceChangerNoiseGate'
  };
  const bindSlider = (sliderId, valId, paramKey, unit = '') => {
    const slider = document.getElementById(sliderId);
    const badge = document.getElementById(valId);
    if (!slider) return;

    slider.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if (badge) badge.textContent = `${val}${unit}`;
      if (window.voiceChanger) {
        window.voiceChanger.setParameters({ [paramKey]: val });
      }
      const sKey = settingMap[paramKey];
      if (sKey) {
        settings[sKey] = val;
        saveSettingsPatch({ [sKey]: val });
      }
    });
  };

  bindSlider('vcSliderPitch', 'vcValPitch', 'pitch', ' Halbtöne');
  bindSlider('vcSliderFormant', 'vcValFormant', 'formant', '%');
  bindSlider('vcSliderRobot', 'vcValRobot', 'robot', '%');
  bindSlider('vcSliderDistortion', 'vcValDistortion', 'distortion', '%');
  bindSlider('vcSliderReverb', 'vcValReverb', 'reverb', '%');
  bindSlider('vcSliderEcho', 'vcValEcho', 'echo', '%');
  bindSlider('vcSliderNoiseGate', 'vcValNoiseGate', 'noiseGate', ' dB');

  // 3-Band EQ Sliders
  const bSlider = document.getElementById('vcSliderEqBass');
  const mSlider = document.getElementById('vcSliderEqMid');
  const tSlider = document.getElementById('vcSliderEqTreble');
  const eqBadge = document.getElementById('vcValEq');

  const onEqChange = () => {
    const b = Number(bSlider?.value || 0);
    const m = Number(mSlider?.value || 0);
    const t = Number(tSlider?.value || 0);
    if (eqBadge) eqBadge.textContent = `${b} / ${m} / ${t} dB`;
    if (window.voiceChanger) {
      window.voiceChanger.setParameters({ eqBass: b, eqMid: m, eqTreble: t });
    }
    saveSettingsPatch({ voiceChangerEqBass: b, voiceChangerEqMid: m, voiceChangerEqTreble: t });
  };

  if (bSlider) bSlider.addEventListener('input', onEqChange);
  if (mSlider) mSlider.addEventListener('input', onEqChange);
  if (tSlider) tSlider.addEventListener('input', onEqChange);
}

async function initVoiceChangerUI() {
  if (vcVoiceChangerInitialized) return;
  vcVoiceChangerInitialized = true;

  // 1. Mode Switcher (Schnellauswahl vs. Online vs. Custom FX)
  const btnModePresets = document.getElementById('vcModePresetsBtn');
  const btnModeOnline = document.getElementById('vcModeOnlineBtn');
  const btnModeCustom = document.getElementById('vcModeCustomBtn');
  const btnModeAi = document.getElementById('vcModeAiBtn');
  const aiView = document.getElementById('vcAiView');
  const presetsView = document.getElementById('vcPresetsView');
  const customView = document.getElementById('vcCustomView');

  const switchVcMode = (mode) => {
    vcActiveMode = mode;
    if (btnModePresets) btnModePresets.classList.toggle('active', mode === 'presets');
    if (btnModeOnline) btnModeOnline.classList.toggle('active', mode === 'online');
    if (btnModeCustom) btnModeCustom.classList.toggle('active', mode === 'custom');
    if (btnModeAi) btnModeAi.classList.toggle('active', mode === 'ai');
    if (aiView) aiView.style.display = mode === 'ai' ? 'block' : 'none';

    if (mode === 'ai') {
      if (presetsView) presetsView.style.display = 'none';
      if (customView) customView.style.display = 'none';
      window.refreshAiVoices?.();
    } else if (mode === 'custom') {
      if (presetsView) presetsView.style.display = 'none';
      if (customView) customView.style.display = 'block';
    } else {
      if (presetsView) presetsView.style.display = 'block';
      if (customView) customView.style.display = 'none';
      if (mode === 'online') {
        loadOnlineVoicePresets();
      } else {
        renderVoicePresetsGrid();
      }
    }
  };

  if (btnModePresets) btnModePresets.addEventListener('click', () => switchVcMode('presets'));
  if (btnModeOnline) btnModeOnline.addEventListener('click', () => switchVcMode('online'));
  if (btnModeCustom) btnModeCustom.addEventListener('click', () => switchVcMode('custom'));
  if (btnModeAi) btnModeAi.addEventListener('click', () => switchVcMode('ai'));

  // 1b. Voicemod-style 1-Click "Hear Myself" Quick Monitor Pill in Voice Header!
  const quickMonBtn = document.getElementById('btnVcQuickMonitorToggle');
  if (quickMonBtn) {
    const syncQuickMon = () => {
      const checked = Boolean(document.getElementById('vcMonitorToggle')?.checked);
      quickMonBtn.classList.toggle('active', checked);
      quickMonBtn.textContent = checked ? '🎧 Hören: AN' : '🎧 Hören: AUS';
    };
    quickMonBtn.addEventListener('click', () => {
      const monToggle = document.getElementById('vcMonitorToggle');
      if (monToggle) {
        monToggle.checked = !monToggle.checked;
        monToggle.dispatchEvent(new Event('change', { bubbles: true }));
        syncQuickMon();
      }
    });
    document.getElementById('vcMonitorToggle')?.addEventListener('change', syncQuickMon);
    syncQuickMon();
  }

  // 1c. Demo Sample Button (Hear any voice effect with 1 click!)
  const demoSampleBtn = document.getElementById('btnVoiceDemoSample');
  if (demoSampleBtn) {
    demoSampleBtn.addEventListener('click', async () => {
      if (!window.voiceChanger) return;
      const activeP = vcPresetsList.find((p) => p.id === (settings.voiceChangerActivePreset || 'bastighg')) || vcPresetsList[0];
      if (!window.voiceChanger.isActive) {
        const micId = document.getElementById('vcInputDeviceSelect')?.value || settings.voiceChangerInputDeviceId || 'default';
        const outId = document.getElementById('vcOutputDeviceSelect')?.value || settings.voiceChangerOutputDeviceId || '';
        const monId = document.getElementById('vcMonitorDeviceSelect')?.value || settings.voiceChangerMonitorDeviceId || 'default';
        await window.voiceChanger.start({
          inputDeviceId: micId,
          outputDeviceId: outId,
          monitorDeviceId: monId,
          monitorEnabled: document.getElementById('vcMonitorToggle')?.checked ?? false,
          monitorVolume: Number(document.getElementById('vcMonitorVolSlider')?.value) || settings.voiceChangerMonitorVolume || 100,
          nonBlockingMic: true,
          allowNoMic: true
        });
      }
      if (activeP) {
        window.voiceChanger.applyPreset(activeP);
      }
      if (typeof window.voiceChanger.playVoicePreview === 'function') {
        await window.voiceChanger.playVoicePreview();
        updateVoiceMasterButtonUI(true);
        startVcLevelMeter();
        showToast('🔊 Spiele gesprochene Stimm-Vorschau durch den aktiven Effekt ab!', '#10b981');
      }
    });
  }

  // 2. Master Toggle Switch Button
  const masterBtn = document.getElementById('btnToggleVoiceChangerMaster');
  if (masterBtn) {
    masterBtn.addEventListener('click', async () => {
      if (!window.voiceChanger) return;
      const errorBox = document.getElementById('vcStartError');
      if (errorBox) { errorBox.hidden = true; errorBox.textContent = ''; }
      masterBtn.disabled = true;
      try {
      if (window.voiceChanger.isActive) {
        try { await window.voiceChanger.stop(); }
        catch (error) { showToast('VoiceMeeter-Wiederherstellung prüfen: ' + error.message, '#ef4444'); }
        stopVcLevelMeter();
        updateVoiceMasterButtonUI(false);
        saveSettingsPatch({ voiceChangerEnabled: false }, true);
        showToast('🔴 Voice Changer gestoppt (Aus)', '#ef4444');
      } else {
        try {
          const micId = document.getElementById('vcInputDeviceSelect')?.value || settings.voiceChangerInputDeviceId || 'default';
          const outId = document.getElementById('vcOutputDeviceSelect')?.value || settings.voiceChangerOutputDeviceId || '';
          const monId = document.getElementById('vcMonitorDeviceSelect')?.value || settings.voiceChangerMonitorDeviceId || 'default';
          const monToggle = document.getElementById('vcMonitorToggle');

          const monVol = Number(document.getElementById('vcMonitorVolSlider')?.value) || settings.voiceChangerMonitorVolume || 100;

          await window.voiceChanger.start({
            inputDeviceId: micId,
            outputDeviceId: outId,
            monitorDeviceId: monId,
            monitorEnabled: monToggle?.checked ?? false,
            monitorVolume: monVol
          });

          // Re-apply active preset parameters
          const activeP = vcPresetsList.find((p) => p.id === (settings.voiceChangerActivePreset || 'bastighg')) || vcPresetsList[0];
          if (activeP) {
            window.voiceChanger.applyPreset(activeP);
            updateCustomFxSliders(activeP);
          }

          updateVoiceMasterButtonUI(true);
          startVcLevelMeter();
          saveSettingsPatch({ voiceChangerEnabled: true, voiceChangerMonitorEnabled: monToggle?.checked ?? false }, true);
          showToast('🎙️ Voice Changer live gestartet! Sprich jetzt ins Mikrofon.', '#00f5d4');
        } catch (err) {
          console.error('[VoiceChanger] Start Error:', err);
          showToast('Voice Changer konnte nicht starten: ' + err.message, '#ef4444');
          saveSettingsPatch({ voiceChangerEnabled: false }, true);
          if (errorBox) {
            errorBox.textContent = err.message; errorBox.hidden = false;
            if (document.getElementById('vcAiEnabledToggle')?.checked) {
              const fallback = document.createElement('button'); fallback.type = 'button'; fallback.className = 'btn secondary'; fallback.textContent = 'Effekt-Modus ohne KI starten';
              fallback.onclick = async () => {
                document.getElementById('vcAiEnabledToggle').checked = false;
                await saveSettingsPatch({ voiceChangerAiEnabled: false }, true);
                masterBtn.click();
              };
              errorBox.append(fallback);
            }
          }
          updateVoiceMasterButtonUI(false);
          stopVcLevelMeter();
        }
      }
      } finally { masterBtn.disabled = false; }
    });
  }

  // 2b. 5-Sekunden Testaufnahme & Wiedergabe über die echte Live-DSP-Effektkette
  let vcTestRecording = false;
  const test5SecBtn = document.getElementById('btnVoiceTest5Sec');
  if (test5SecBtn) {
    test5SecBtn.addEventListener('click', async () => {
      if (vcTestRecording) return;
      vcTestRecording = true;
      const originalText = test5SecBtn.innerHTML;

      try {
        if (!window.voiceChanger) throw new Error('VoiceChanger nicht bereit');

        if (!window.voiceChanger.isActive || !window.voiceChanger.stream) {
          const micId = document.getElementById('vcInputDeviceSelect')?.value || settings.voiceChangerInputDeviceId || 'default';
          const outId = document.getElementById('vcOutputDeviceSelect')?.value || settings.voiceChangerOutputDeviceId || '';
          const monId = document.getElementById('vcMonitorDeviceSelect')?.value || settings.voiceChangerMonitorDeviceId || 'default';
          await window.voiceChanger.start({
            inputDeviceId: micId,
            outputDeviceId: outId,
            monitorDeviceId: monId,
            monitorEnabled: document.getElementById('vcMonitorToggle')?.checked ?? false,
            monitorVolume: Number(document.getElementById('vcMonitorVolSlider')?.value) || settings.voiceChangerMonitorVolume || 100
          });
          const activeP = vcPresetsList.find((p) => p.id === (settings.voiceChangerActivePreset || 'bastighg')) || vcPresetsList[0];
          if (activeP) window.voiceChanger.applyPreset(activeP);
          updateVoiceMasterButtonUI(true);
          startVcLevelMeter();
        }

        const recordStream = window.voiceChanger.stream || (await navigator.mediaDevices.getUserMedia({ audio: true }));
        const mediaRecorder = new MediaRecorder(recordStream);
        const chunks = [];

        mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };

        let secondsLeft = 4;
        test5SecBtn.style.background = '#ef4444';
        test5SecBtn.innerHTML = `🔴 Spreche jetzt ins Mikrofon... (${secondsLeft}s)`;

        const countdownInterval = setInterval(() => {
          secondsLeft--;
          if (secondsLeft > 0) {
            test5SecBtn.innerHTML = `🔴 Spreche jetzt ins Mikrofon... (${secondsLeft}s)`;
          } else {
            clearInterval(countdownInterval);
            test5SecBtn.style.background = '#f59e0b';
            test5SecBtn.innerHTML = '⏳ Verarbeite & Spiele Stimme ab...';
          }
        }, 1000);

        mediaRecorder.start();

        await new Promise((resolve) => setTimeout(resolve, 4000));
        clearInterval(countdownInterval);

        mediaRecorder.onstop = async () => {
          try {
            const blob = new Blob(chunks, { type: 'audio/webm' });
            const arrayBuffer = await blob.arrayBuffer();

            const ctx = window.voiceChanger.ctx;
            if (ctx.state === 'suspended') {
              await ctx.resume();
            }
            const decoded = await ctx.decodeAudioData(arrayBuffer);

            const source = ctx.createBufferSource();
            source.buffer = decoded;
            const boost = ctx.createGain();
            boost.gain.setValueAtTime(1.5, ctx.currentTime);
            source.connect(boost);
            boost.connect(window.voiceChanger.inputBus);

            test5SecBtn.style.background = '#10b981';
            test5SecBtn.innerHTML = '🔊 Spiele deine Stimme mit Effekt ab...';

            source.start(0);
            source.onended = () => {
              test5SecBtn.style.background = '#8b5cf6';
              test5SecBtn.innerHTML = originalText;
              vcTestRecording = false;
              showToast('✅ Hörprobe abgeschlossen!', '#10b981');
            };
          } catch (playErr) {
            test5SecBtn.style.background = '#8b5cf6';
            test5SecBtn.innerHTML = originalText;
            vcTestRecording = false;
          }
        };

        mediaRecorder.stop();
      } catch (err) {
        console.error('[VoiceChanger] Test record error:', err);
        test5SecBtn.style.background = '#8b5cf6';
        test5SecBtn.innerHTML = originalText;
        vcTestRecording = false;
        showToast('❌ Mikrofon-Aufnahme fehlgeschlagen: ' + err.message, '#ef4444');
      }
    });
  }

  // 3. Bypass / Mute Mic Button
  const bypassBtn = document.getElementById('btnVoiceChangerBypass');
  if (bypassBtn) {
    let isMuted = false;
    bypassBtn.addEventListener('click', () => {
      if (!window.voiceChanger || !window.voiceChanger.isActive) return;
      isMuted = !isMuted;
      if (window.voiceChanger.masterGain) {
        window.voiceChanger.masterGain.gain.setValueAtTime(isMuted ? 0 : 1, window.voiceChanger.ctx.currentTime);
      }
      bypassBtn.classList.toggle('active', isMuted);
      bypassBtn.textContent = isMuted ? '🔊 Mic Entstummen' : '🔇 Mic Stummschalten';
      showToast(isMuted ? 'Mikrofon stummgeschaltet' : 'Mikrofon wieder aktiv', isMuted ? '#ef4444' : '#10b981');
    });
  }

  // 4. Device Selector Bindings
  for (const [id, key, checkbox] of [
    ['vcVoiceMeeterModeToggle', 'voiceChangerVoicemeeterMode', true],
    ['vcVoiceMeeterStripSelect', 'voiceChangerVoicemeeterStrip', false]
  ]) {
    document.getElementById(id)?.addEventListener('change', async (event) => {
      if (window.voiceChanger?.isActive) {
        if (checkbox) event.target.checked = settings[key] === true;
        else event.target.value = String(settings[key] ?? 0);
        showToast('Voice Changer zuerst ausschalten, damit die bisherige Schaltung wiederhergestellt wird.', '#f59e0b');
        return;
      }
      await saveSettingsPatch({ [key]: checkbox ? event.target.checked : Number(event.target.value) }, true);
      showToast('VoiceMeeter-Option gespeichert. Wirksam beim nächsten Start des Voice Changers.', '#00f5d4');
    });
  }
  const micSel = document.getElementById('vcInputDeviceSelect');
  if (micSel) {
    micSel.addEventListener('change', (e) => {
      if (window.voiceChanger?._vmToken) {
        e.target.value = settings.voiceChangerInputDeviceId || 'default';
        showToast('Im B1-Modus zuerst den Voice Changer ausschalten, bevor du das Mikrofon änderst.', '#f59e0b');
        return;
      }
      const devId = e.target.value;
      saveSettingsPatch({ voiceChangerInputDeviceId: devId }, true);
      if (window.voiceChanger) window.voiceChanger.setInputDevice(devId);
      showToast('🎤 Mikrofon geändert', '#00f5d4');
    });
  }

  const noiseToggle = document.getElementById('vcNoiseSuppressionToggle');
  if (noiseToggle) {
    noiseToggle.addEventListener('change', async (event) => {
      if (window.voiceChanger?._vmToken) {
        event.target.checked = settings.voiceChangerNoiseSuppression !== false;
        showToast('Im B1-Modus zuerst den Voice Changer ausschalten.', '#f59e0b');
        return;
      }
      const enabled = event.target.checked;
      saveSettingsPatch({ voiceChangerNoiseSuppression: enabled }, true);
      if (window.voiceChanger) {
        try {
          await window.voiceChanger.setNoiseSuppression(enabled);
          showToast(enabled ? 'Rauschunterdrückung für Mikrofone aktiviert' : 'Rauschunterdrückung deaktiviert', '#00f5d4');
        } catch (error) {
          showToast(`Mikrofon konnte nicht neu gestartet werden: ${error.message}`, '#ef4444');
        }
      }
    });
  }

  const outSel = document.getElementById('vcOutputDeviceSelect');
  if (outSel) {
    outSel.addEventListener('change', (e) => {
      if (window.voiceChanger?._vmToken) {
        e.target.value = settings.voiceChangerOutputDeviceId || '';
        showToast('Im B1-Modus zuerst den Voice Changer ausschalten, bevor du den Kabel-Ausgang änderst.', '#f59e0b');
        return;
      }
      const devId = e.target.value;
      saveSettingsPatch({ voiceChangerOutputDeviceId: devId }, true);
      if (window.voiceChanger) window.voiceChanger.setOutputDevice(devId);
      showToast('💬 Discord / VoIP Ausgang geändert', '#00f5d4');
    });
  }

  const monSel = document.getElementById('vcMonitorDeviceSelect');
  if (monSel) {
    monSel.addEventListener('change', async (e) => {
      const devId = e.target.value;
      saveSettingsPatch({ voiceChangerMonitorDeviceId: devId }, true);
      if (window.voiceChanger) {
        const result = await window.voiceChanger.setMonitorDevice(devId);
        if (window.voiceChanger.isActive && document.getElementById('vcMonitorToggle')?.checked && !result?.ok) {
          showToast('Kopfhörer-Ausgang nicht verfügbar. Wähle ein anderes Gerät.', '#ef4444');
        }
      }
    });
  }

  const monToggle = document.getElementById('vcMonitorToggle');
  if (monToggle) {
    monToggle.addEventListener('change', async (e) => {
      if (e.target.checked && (window.voiceChanger?.isVirtualInput || document.getElementById('vcVoiceMeeterModeToggle')?.checked) && document.getElementById('vcMonitorDeviceSelect')?.value === 'default') {
        e.target.checked = false;
        showToast('Bei VoiceMeeter zuerst echte Kopfhörer als Monitor-Ausgang wählen', '#f59e0b');
        return;
      }
      const en = e.target.checked;
      saveSettingsPatch({ voiceChangerMonitorEnabled: en }, true);
      const result = window.voiceChanger ? await window.voiceChanger.setMonitorDevice(undefined, en) : null;
      if (en && window.voiceChanger?.isActive && !result?.ok) {
        e.target.checked = false;
        saveSettingsPatch({ voiceChangerMonitorEnabled: false }, true);
        await window.voiceChanger.setMonitorDevice(undefined, false);
        showToast('Abhören konnte nicht gestartet werden. Wähle echte Kopfhörer.', '#ef4444');
      } else {
        showToast(en ? '🎧 Abhören (Monitor) AN' : '🎧 Abhören (Monitor) AUS');
      }
    });
  }

  const monVolSlider = document.getElementById('vcMonitorVolSlider');
  const monVolVal = document.getElementById('vcMonitorVolVal');
  if (monVolSlider) {
    monVolSlider.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if (monVolVal) monVolVal.textContent = `${val}%`;
      saveSettingsPatch({ voiceChangerMonitorVolume: val });
      if (window.voiceChanger) window.voiceChanger.setMonitorDevice(undefined, undefined, val);
    });
  }

  // 5. Category Chips Filtering
  const chips = document.getElementById('vcCategoryChips');
  if (chips) {
    chips.addEventListener('click', (e) => {
      const btn = e.target.closest('.online-chip');
      if (!btn) return;
      chips.querySelectorAll('.online-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      vcActiveCategory = btn.dataset.cat || 'all';
      if (vcActiveMode === 'online') {
        loadOnlineVoicePresets();
      } else {
        renderVoicePresetsGrid();
      }
    });
  }

  // 6. Search input
  const searchInput = document.getElementById('vcSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      vcSearchQuery = (e.target.value || '').trim().toLowerCase();
      if (vcActiveMode === 'online') {
        clearTimeout(onlineSearchDebounce);
        onlineSearchDebounce = setTimeout(loadOnlineVoicePresets, 300);
      } else {
        renderVoicePresetsGrid();
      }
    });
  }

  // 7. Custom FX Sliders live tweak + Reset & 1-Click Quick-FX Starter Templates
  bindCustomFxSliders();

  const applyLabValues = (vals, label) => {
    const p = {
      pitch: vals.pitch ?? 0,
      formant: vals.formant ?? 0,
      robot: vals.robot ?? 0,
      distortion: vals.distortion ?? 0,
      reverb: vals.reverb ?? 0,
      echo: vals.echo ?? 0,
      noiseGate: vals.noiseGate ?? -52,
      eqBass: vals.eqBass ?? 0,
      eqMid: vals.eqMid ?? 0,
      eqTreble: vals.eqTreble ?? 0
    };
    updateCustomFxSliders(p);
    if (window.voiceChanger) window.voiceChanger.setParameters(p);
    const patch = {
      voiceChangerPitch: p.pitch,
      voiceChangerFormant: p.formant,
      voiceChangerRobot: p.robot,
      voiceChangerDistortion: p.distortion,
      voiceChangerReverb: p.reverb,
      voiceChangerEcho: p.echo,
      voiceChangerNoiseGate: p.noiseGate,
      voiceChangerEqBass: p.eqBass,
      voiceChangerEqMid: p.eqMid,
      voiceChangerEqTreble: p.eqTreble
    };
    Object.assign(settings, patch);
    saveSettingsPatch(patch, true);
    const badgeEl = document.getElementById('vcActivePresetBadge');
    if (badgeEl && label) badgeEl.textContent = `Labor: ${label}`;
    if (label) showToast(`🎛️ Live-Labor: ${label}`, '#00f5d4');
  };

  document.getElementById('btnResetCustomVoiceFx')?.addEventListener('click', () => {
    applyLabValues({ pitch: 0, formant: 0, robot: 0, distortion: 0, reverb: 0, echo: 0, noiseGate: -55, eqBass: 0, eqMid: 0, eqTreble: 0 }, 'Neutral / Klar');
  });

  const LAB_TEMPLATES = {
    broadcast: { label: 'Broadcast Warm', pitch: -0.5, formant: -6, robot: 0, distortion: 0, reverb: 4, echo: 0, noiseGate: -50, eqBass: 5, eqMid: 1, eqTreble: 4 },
    epic_deep: { label: 'Tief & Episch', pitch: -6.0, formant: -50, robot: 6, distortion: 12, reverb: 36, echo: 14, noiseGate: -44, eqBass: 10, eqMid: 1, eqTreble: 2 },
    robot_radio: { label: 'Roboter-Funk', pitch: -1.5, formant: -10, robot: 68, distortion: 26, reverb: 12, echo: 15, noiseGate: -40, eqBass: -4, eqMid: 8, eqTreble: 2 },
    cave_ghost: { label: 'Höhlen-Hall', pitch: 1.5, formant: 18, robot: 8, distortion: 0, reverb: 72, echo: 40, noiseGate: -50, eqBass: -4, eqMid: 2, eqTreble: 7 },
    helium_party: { label: 'Helium Party', pitch: 9.5, formant: 58, robot: 0, distortion: 0, reverb: 5, echo: 0, noiseGate: -46, eqBass: -9, eqMid: 2, eqTreble: 5 }
  };
  document.getElementById('vcLabQuickTemplates')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.vc-lab-tpl-btn');
    if (!btn) return;
    const tpl = LAB_TEMPLATES[btn.dataset.tpl];
    if (tpl) applyLabValues(tpl, tpl.label);
  });

  // 7b. Random Preset Button
  document.getElementById('btnVoiceRandomPreset')?.addEventListener('click', () => {
    const cards = Array.from(document.querySelectorAll('#vcPresetsGrid .voice-card'));
    if (cards.length > 0) {
      const currentId = settings.voiceChangerActivePreset || '';
      const pool = cards.length > 1 ? cards.filter((c) => c.dataset.voiceId !== currentId) : cards;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      pick.querySelector('.voice-btn-activate')?.click();
      pick.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (vcPresetsList.length > 0) {
      switchVcMode('presets');
      setTimeout(() => document.getElementById('btnVoiceRandomPreset')?.click(), 60);
    }
  });

  // 8. Save Custom Preset Button
  const savePresetBtn = document.getElementById('btnSaveCustomVoicePreset');
  if (savePresetBtn) {
    savePresetBtn.addEventListener('click', async () => {
      const name = prompt('Name für deine neue eigene Stimme:', 'Mein Custom Sound FX');
      if (!name || !name.trim()) return;

      const newPreset = {
        name: name.trim(),
        category: 'custom',
        icon: '🎛️',
        description: 'Eigene DSP-Stimmenkreation mit individuellen Reglern',
        tags: ['custom', 'dsp', 'creative'],
        pitch: Number(document.getElementById('vcSliderPitch')?.value) || 0,
        formant: Number(document.getElementById('vcSliderFormant')?.value) || 0,
        robot: Number(document.getElementById('vcSliderRobot')?.value) || 0,
        distortion: Number(document.getElementById('vcSliderDistortion')?.value) || 0,
        reverb: Number(document.getElementById('vcSliderReverb')?.value) || 0,
        echo: Number(document.getElementById('vcSliderEcho')?.value) || 0,
        noiseGate: Number(document.getElementById('vcSliderNoiseGate')?.value) || -45,
        eqBass: Number(document.getElementById('vcSliderEqBass')?.value) || 0,
        eqMid: Number(document.getElementById('vcSliderEqMid')?.value) || 0,
        eqTreble: Number(document.getElementById('vcSliderEqTreble')?.value) || 0
      };

      try {
        const res = await fetch('/api/voice-changer/custom-preset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newPreset)
        });
        const data = await res.json();
        if (data.ok) {
          showToast(`🎉 Stimme "${name}" gespeichert!`, '#10b981');
          await loadVoicePresets();
          switchVcMode('presets');
        } else {
          showToast('Fehler: ' + (data.error || 'Speichern fehlgeschlagen'), '#ef4444');
        }
      } catch (err) {
        showToast('Fehler: ' + err.message, '#ef4444');
      }
    });
  }

  // 9. Initial Load of Presets
  await loadVoicePresets();
}

// ==========================================================================
// APP & SYSTEM EINSTELLUNGEN CONTROLLER
// ==========================================================================
function initAppSettingsUI() {
  // 1. Fetch & display real settings path
  fetch('/api/settings/info')
    .then((r) => r.json())
    .then((data) => {
      const display = document.getElementById('appSettingsPathDisplay');
      if (display && data.settingsFile) {
        display.textContent = data.settingsFile;
        display.title = `Ordner: ${data.settingsDir}`;
      }
    })
    .catch(() => {});

  // 2. Open Settings Folder in Windows Explorer
  const btnOpenFolder = document.getElementById('btnOpenSettingsFolder');
  if (btnOpenFolder) {
    btnOpenFolder.addEventListener('click', async () => {
      try {
        await fetch('/api/settings/open-folder', { method: 'POST' });
        showToast('📂 Einstellungen-Ordner im Windows Explorer geöffnet', '#00f5d4');
      } catch (err) {
        showToast('Fehler beim Öffnen des Ordners: ' + err.message, '#ef4444');
      }
    });
  }

  // 3. Export Settings as JSON Backup file
  const btnExport = document.getElementById('btnExportSettingsBackup');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      try {
        const jsonStr = JSON.stringify(settings, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const dateStr = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `StreamPulse-Settings-Backup-${dateStr}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('💾 Einstellungen erfolgreich als JSON exportiert!', '#10b981');
      } catch (err) {
        showToast('Export-Fehler: ' + err.message, '#ef4444');
      }
    });
  }

  // 4. Import Settings from JSON Backup file
  const btnImport = document.getElementById('btnImportSettingsBackup');
  const fileInput = document.getElementById('settingsBackupFileInput');
  if (btnImport && fileInput) {
    btnImport.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const imported = JSON.parse(text);
        if (typeof imported !== 'object' || imported === null) throw new Error('Ungültige JSON-Datei');

        await saveSettingsPatch(imported, true);
        showToast('📥 Einstellungen erfolgreich importiert & angewendet!', '#10b981');
        setTimeout(() => location.reload(), 800);
      } catch (err) {
        showToast('Import fehlgeschlagen: ' + err.message, '#ef4444');
      } finally {
        fileInput.value = '';
      }
    });
  }

  // 5. Reset to Defaults
  const btnResetDefaults = document.getElementById('btnAppResetDefaults');
  if (btnResetDefaults) {
    btnResetDefaults.addEventListener('click', async () => {
      if (!confirm('Möchtest du wirklich alle Einstellungen auf Werkseinstellungen zurücksetzen?')) return;
      try {
        const res = await fetch('/api/settings/reset', { method: 'POST' });
        if (res.ok) {
          showToast('🔄 Auf Werkseinstellungen zurückgesetzt!', '#10b981');
          setTimeout(() => location.reload(), 600);
        }
      } catch (err) {
        showToast('Fehler beim Zurücksetzen: ' + err.message, '#ef4444');
      }
    });
  }

  // 6. Update Checks
  const btnCheckUpdate = document.getElementById('btnCheckAppUpdateNow');
  if (btnCheckUpdate) {
    btnCheckUpdate.addEventListener('click', async () => {
      btnCheckUpdate.disabled = true;
      btnCheckUpdate.textContent = '⏳ Prüfe Updates...';
      try {
        await triggerUpdateCheck(true);
      } finally {
        btnCheckUpdate.disabled = false;
        btnCheckUpdate.textContent = '🔍 Jetzt nach Updates suchen';
      }
    });
  }

  const btnOpenWizard = document.getElementById('btnOpenUpdateWizard');
  if (btnOpenWizard) {
    btnOpenWizard.addEventListener('click', () => {
      showUpdateModal(null, false);
    });
  }

  // 7. Width Slider Resets & live sync
  const sideSlider = document.getElementById('appSidebarWidthSlider');
  const sideVal = document.getElementById('appSidebarWidthVal');
  const btnResetSide = document.getElementById('btnResetSidebarWidth');
  if (sideSlider) {
    sideSlider.value = settings.sidebarWidth || 235;
    if (sideVal) sideVal.textContent = `${sideSlider.value} px`;
    sideSlider.addEventListener('input', (e) => {
      const w = Number(e.target.value);
      if (sideVal) sideVal.textContent = `${w} px`;
      applySidebarWidth(w, false);
      saveSettingsPatch({ sidebarWidth: w });
    });
  }
  if (btnResetSide) {
    btnResetSide.addEventListener('click', () => {
      applySidebarWidth(235, true);
      if (sideSlider) sideSlider.value = 235;
      if (sideVal) sideVal.textContent = '235 px';
      saveSettingsPatch({ sidebarWidth: 235 });
      showToast('Seitenleiste: 235 px');
    });
  }

  const chatSlider = document.getElementById('appChatWidthSlider');
  const chatVal = document.getElementById('appChatWidthVal');
  const btnResetChat = document.getElementById('btnResetChatWidth');
  if (chatSlider) {
    chatSlider.value = settings.chatPanelWidth || 380;
    if (chatVal) chatVal.textContent = `${chatSlider.value} px`;
    chatSlider.addEventListener('input', (e) => {
      const w = Number(e.target.value);
      if (chatVal) chatVal.textContent = `${w} px`;
      applyChatPanelWidth(w, false);
      saveSettingsPatch({ chatPanelWidth: w });
    });
  }
  if (btnResetChat) {
    btnResetChat.addEventListener('click', () => {
      applyChatPanelWidth(380, true);
      if (chatSlider) chatSlider.value = 380;
      if (chatVal) chatVal.textContent = '380 px';
      saveSettingsPatch({ chatPanelWidth: 380 });
      showToast('Chat-Breite: 380 px');
    });
  }
}


// --- STREAM POPUP (PIP) CONTROLLER ---
async function toggleStreamPopup(channel) {
  const ch = channel || settings.activeChatTab || settings.channel || 'crew_sun79';
  const clean = cleanChannelInput(ch === 'all' ? (settings.channel || 'crew_sun79') : ch);
  try {
    const res = await fetch('/api/stream/toggle-pip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: clean })
    });
    const data = await res.json().catch(() => ({}));
    const isOpen = Boolean(data && data.open);
    updateStreamPipButtonState(isOpen, clean);
    showToast(isOpen ? `📺 Stream-Popup für #${clean} geöffnet` : '📺 Stream-Popup geschlossen', '#9146ff');
  } catch (e) {
    showToast('Fehler beim Öffnen des Stream-Popups', '#ef4444');
  }
}

function updateStreamPipButtonState(isOpen, channel = '') {
  const btn = document.getElementById('topbarStreamPopupBtn');
  if (!btn) return;
  btn.classList.toggle('is-open', Boolean(isOpen));
  if (isOpen) {
    btn.innerHTML = `📺 Stream-Popup <span class="topbar-tab-live-dot" style="margin-left:4px;"></span>`;
    btn.title = `Stream-Popup aktiv (#${channel || settings.channel || 'crew_sun79'}) - Klicken zum Schließen`;
  } else {
    btn.innerHTML = `📺 Stream-Popup`;
    btn.title = `Stream-Popup (Mini PiP-Player) öffnen / schließen`;
  }
}

// --- BOT & COMMANDS CONTROLLER ---
let currentBotCommands = [];
let currentBotTimers = [];

function renderBotCommands(commands = currentBotCommands) {
  currentBotCommands = commands || [];
  const list = document.getElementById('botCommandsList');
  if (!list) return;

  const searchInput = document.getElementById('botCommandSearchInput');
  const searchFilter = (searchInput && searchInput.value || '').trim().toLowerCase();

  const filtered = currentBotCommands.filter((c) => {
    if (!searchFilter) return true;
    return String(c.trigger).toLowerCase().includes(searchFilter) ||
      String(c.response).toLowerCase().includes(searchFilter);
  });

  if (filtered.length === 0) {
    list.innerHTML = '<div class="hint" style="grid-column:1/-1; padding:32px; text-align:center;">Keine Chat-Befehle gefunden. Klicke auf "+ Neuer Befehl", um einen anzulegen.</div>';
    return;
  }

  list.innerHTML = '';
  filtered.forEach((cmd) => {
    const card = document.createElement('div');
    card.className = `bot-card ${cmd.enabled !== false ? '' : 'is-disabled'}`;
    const roleMap = {
      everyone: 'Jeder',
      subscriber: 'Subs & VIPs',
      moderator: 'Moderatoren',
      broadcaster: 'Streamer'
    };
    const roleText = roleMap[cmd.role] || 'Jeder';

    const formattedBody = escapeHtml(cmd.response || '')
      .replace(/({user})/g, '<code>$1</code>')
      .replace(/({channel})/g, '<code>$1</code>')
      .replace(/({uptime})/g, '<code>$1</code>')
      .replace(/({game})/g, '<code>$1</code>')
      .replace(/({title})/g, '<code>$1</code>');

    card.innerHTML = `
      <div class="bot-card-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="bot-cmd-trigger-chip">${escapeHtml(cmd.trigger)}</span>
          <div class="bot-badges-wrap">
            <span class="bot-meta-pill role">${roleText}</span>
            <span class="bot-meta-pill">⏱️ ${cmd.cooldown || 5}s</span>
          </div>
        </div>
        <label class="switch" title="Befehl aktivieren / deaktivieren">
          <input type="checkbox" class="bot-cmd-toggle-chk" ${cmd.enabled !== false ? 'checked' : ''} data-id="${cmd.id}">
          <span class="slider"></span>
        </label>
      </div>
      <div class="bot-card-body">
        ${formattedBody}
      </div>
      <div class="bot-card-footer">
        <div class="bot-actions-group">
          <button type="button" class="btn-bot-action test test-cmd-btn" data-id="${cmd.id}" title="Befehl jetzt sofort lokal & im Chat testen">▶ Testen</button>
          <button type="button" class="btn-bot-action edit-cmd-btn" data-id="${cmd.id}" title="Befehl bearbeiten">✏️ Bearbeiten</button>
        </div>
        <button type="button" class="btn-bot-action danger delete-cmd-btn" data-id="${cmd.id}" title="Befehl löschen">🗑️</button>
      </div>
    `;

    const toggleChk = card.querySelector('.bot-cmd-toggle-chk');
    toggleChk.addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      card.classList.toggle('is-disabled', !enabled);
      await fetch('/api/bot/command/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cmd.id, enabled })
      });
      cmd.enabled = enabled;
      showToast(enabled ? `✅ ${cmd.trigger} aktiviert!` : `⏸️ ${cmd.trigger} pausiert!`, enabled ? '#00f5d4' : '#94a3b8');
    });

    card.querySelector('.test-cmd-btn').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/bot/command/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: cmd.id })
        });
        const data = await res.json();
        if (data.ok) {
          showToast(`🚀 Befehl ${cmd.trigger} erfolgreich ausgeführt!`, '#00f5d4');
        }
      } catch (err) {
        showToast('Fehler beim Testen', '#ef4444');
      }
    });

    card.querySelector('.edit-cmd-btn').addEventListener('click', () => {
      openBotCommandModal(cmd);
    });

    card.querySelector('.delete-cmd-btn').addEventListener('click', async () => {
      if (!confirm(`Möchtest du den Befehl "${cmd.trigger}" wirklich löschen?`)) return;
      await fetch('/api/bot/command/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cmd.id })
      });
      currentBotCommands = currentBotCommands.filter((c) => c.id !== cmd.id);
      renderBotCommands();
      showToast(`🗑️ ${cmd.trigger} gelöscht!`);
    });

    list.appendChild(card);
  });
}

function openBotCommandModal(cmd = null) {
  const modal = document.getElementById('botCommandModal');
  if (!modal) return;
  const isEdit = !!cmd;
  document.getElementById('botCommandModalTitle').textContent = isEdit ? '✏️ Chat-Befehl bearbeiten' : '➕ Chat-Befehl erstellen';
  document.getElementById('modalCmdId').value = isEdit ? cmd.id : '';
  document.getElementById('modalCmdTrigger').value = isEdit ? cmd.trigger : '!';
  document.getElementById('modalCmdResponse').value = isEdit ? cmd.response : '';
  document.getElementById('modalCmdCooldown').value = isEdit ? (cmd.cooldown || 10) : 10;
  document.getElementById('modalCmdRole').value = isEdit ? (cmd.role || 'everyone') : 'everyone';
  modal.style.display = 'flex';
  document.getElementById('modalCmdTrigger').focus();
}

function renderBotTimers(timers = currentBotTimers) {
  currentBotTimers = timers || [];
  const list = document.getElementById('botTimersList');
  if (!list) return;

  if (currentBotTimers.length === 0) {
    list.innerHTML = '<div class="hint" style="grid-column:1/-1; padding:32px; text-align:center;">Keine automatischen Timer eingerichtet. Klicke auf "⏱️ Neuer Timer".</div>';
    return;
  }

  list.innerHTML = '';
  currentBotTimers.forEach((t) => {
    const card = document.createElement('div');
    card.className = `bot-card ${t.enabled !== false ? '' : 'is-disabled'}`;

    const formattedBody = escapeHtml(t.message || '')
      .replace(/({channel})/g, '<code>$1</code>')
      .replace(/({uptime})/g, '<code>$1</code>')
      .replace(/({game})/g, '<code>$1</code>')
      .replace(/({title})/g, '<code>$1</code>');

    card.innerHTML = `
      <div class="bot-card-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="bot-cmd-trigger-chip" style="color:#c084fc; border-color:rgba(145, 70, 255, 0.4); background:rgba(145, 70, 255, 0.12);">⏱️ ${escapeHtml(t.name)}</span>
          <div class="bot-badges-wrap">
            <span class="bot-meta-pill">alle ${t.intervalMinutes || 15} Min.</span>
            <span class="bot-meta-pill">💬 min. ${t.minChatLines || 2} Zeilen</span>
          </div>
        </div>
        <label class="switch" title="Timer aktivieren / deaktivieren">
          <input type="checkbox" class="bot-timer-toggle-chk" ${t.enabled !== false ? 'checked' : ''} data-id="${t.id}">
          <span class="slider"></span>
        </label>
      </div>
      <div class="bot-card-body">
        ${formattedBody}
      </div>
      <div class="bot-card-footer">
        <div class="bot-actions-group">
          <button type="button" class="btn-bot-action test test-timer-btn" data-id="${t.id}" title="Timer jetzt sofort senden & testen">▶ Jetzt senden</button>
          <button type="button" class="btn-bot-action edit-timer-btn" data-id="${t.id}" title="Timer bearbeiten">✏️ Bearbeiten</button>
        </div>
        <button type="button" class="btn-bot-action danger delete-timer-btn" data-id="${t.id}" title="Timer löschen">🗑️</button>
      </div>
    `;

    const toggleChk = card.querySelector('.bot-timer-toggle-chk');
    toggleChk.addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      card.classList.toggle('is-disabled', !enabled);
      await fetch('/api/bot/timer/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: t.id, enabled })
      });
      t.enabled = enabled;
      showToast(enabled ? `✅ Timer "${t.name}" aktiviert!` : `⏸️ Timer "${t.name}" pausiert!`, enabled ? '#00f5d4' : '#94a3b8');
    });

    card.querySelector('.test-timer-btn').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/bot/timer/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: t.id })
        });
        const data = await res.json();
        if (data.ok) {
          showToast(`🚀 Timer "${t.name}" gesendet!`, '#00f5d4');
        }
      } catch (err) {
        showToast('Fehler beim Senden', '#ef4444');
      }
    });

    card.querySelector('.edit-timer-btn').addEventListener('click', () => {
      openBotTimerModal(t);
    });

    card.querySelector('.delete-timer-btn').addEventListener('click', async () => {
      if (!confirm(`Möchtest du den Timer "${t.name}" wirklich löschen?`)) return;
      await fetch('/api/bot/timer/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: t.id })
      });
      currentBotTimers = currentBotTimers.filter((item) => item.id !== t.id);
      renderBotTimers();
      showToast(`🗑️ Timer "${t.name}" gelöscht!`);
    });

    list.appendChild(card);
  });
}

function openBotTimerModal(timer = null) {
  const modal = document.getElementById('botTimerModal');
  if (!modal) return;
  const isEdit = !!timer;
  document.getElementById('botTimerModalTitle').textContent = isEdit ? '✏️ Timer bearbeiten' : '⏱️ Automatischen Timer erstellen';
  document.getElementById('modalTimerId').value = isEdit ? timer.id : '';
  document.getElementById('modalTimerName').value = isEdit ? timer.name : '';
  document.getElementById('modalTimerMessage').value = isEdit ? timer.message : '';
  document.getElementById('modalTimerInterval').value = isEdit ? (timer.intervalMinutes || 15) : 15;
  document.getElementById('modalTimerLines').value = isEdit ? (timer.minChatLines || 2) : 2;
  modal.style.display = 'flex';
  document.getElementById('modalTimerName').focus();
}

async function saveBotCommands() {
  renderBotCommands();
  try {
    await fetch('/api/bot/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: currentBotCommands })
    });
  } catch (e) {}
}

async function saveBotTimers() {
  renderBotTimers();
  try {
    await fetch('/api/bot/timers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timers: currentBotTimers })
    });
  } catch (e) {}
}

async function refreshBotTab() {
  try {
    const [cRes, tRes] = await Promise.all([
      fetch('/api/bot/commands'),
      fetch('/api/bot/timers')
    ]);
    const cmds = await cRes.json();
    const tmrs = await tRes.json();
    renderBotCommands(cmds);
    renderBotTimers(tmrs);
  } catch (e) {}
}

// --- STREAM-STATISTIKEN CONTROLLER ---
let statsSessionStart = Date.now();
let currentStreamIsLive = false;
let currentStreamStartedAt = null;

function formatDuration(sec) {
  const s = Math.floor(sec || 0);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(hrs)}:${p(mins)}:${p(secs)}`;
}

function updateUptimeTickerNow() {
  const el = document.getElementById('statsUptimeVal');
  if (!el) return;
  if (currentStreamIsLive && currentStreamStartedAt && !isNaN(currentStreamStartedAt)) {
    const diffSec = Math.max(0, Math.floor((Date.now() - currentStreamStartedAt) / 1000));
    el.textContent = formatDuration(diffSec);
    el.classList.remove('is-offline');
  } else {
    el.textContent = 'OFFLINE';
    el.classList.add('is-offline');
  }
}

async function pollLiveStreamUptime() {
  try {
    const res = await fetch('/api/streamer/live-info');
    if (!res.ok) return;
    const json = await res.json();
    const live = json && (json.live || json.data);
    if (live && (live.is_live || live.type === 'live' || live.started_at)) {
      currentStreamIsLive = true;
      currentStreamStartedAt = live.started_at ? new Date(live.started_at).getTime() : Date.now();
    } else {
      currentStreamIsLive = false;
      currentStreamStartedAt = null;
    }
    updateUptimeTickerNow();
  } catch (e) {}
}

function updateStatsUI(st) {
  if (!st) return;
  if (st.sessionStartTime) statsSessionStart = st.sessionStartTime;

  setText('statsTotalMsgsVal', st.totalMessages || 0);
  setText('statsMpmVal', (st.messagesPerMinute || 0).toFixed(1));
  setText('statsChattersVal', st.uniqueChattersCount || 0);

  // Leaderboard
  const lbList = document.getElementById('statsLeaderboardList');
  if (lbList && Array.isArray(st.topChatters)) {
    if (st.topChatters.length === 0) {
      lbList.innerHTML = '<div class="hint" style="padding:14px; text-align:center;">Noch keine Chat-Aktivität aufgezeichnet.</div>';
    } else {
      lbList.innerHTML = '';
      st.topChatters.forEach((ch, idx) => {
        const item = document.createElement('div');
        item.className = 'leaderboard-item';
        let badgeIcon = '';
        if (ch.badges?.isBroadcaster) badgeIcon = '👑';
        else if (ch.badges?.isMod) badgeIcon = '⚔️';
        else if (ch.badges?.isVip) badgeIcon = '💎';
        else if (ch.badges?.isSub) badgeIcon = '⭐';

        item.innerHTML = `
          <span class="leaderboard-rank">${idx + 1}.</span>
          <span class="leaderboard-name" style="color:${ch.color || '#fff'}">${badgeIcon} ${ch.displayName || ch.username}</span>
          <span class="leaderboard-count">${ch.count} Nachrichten</span>
        `;
        lbList.appendChild(item);
      });
    }
  }

  // Emotes Wall
  const emList = document.getElementById('statsEmotesList');
  if (emList && Array.isArray(st.topEmotes)) {
    if (st.topEmotes.length === 0) {
      emList.innerHTML = '<div class="hint" style="padding:14px; text-align:center;">Noch keine Emotes verwendet.</div>';
    } else {
      emList.innerHTML = '';
      st.topEmotes.forEach((em) => {
        const item = document.createElement('div');
        item.className = 'leaderboard-item';
        const imgHtml = em.url ? `<img src="${em.url}" style="width:24px; height:24px; object-fit:contain; vertical-align:middle;">` : '🌟';
        item.innerHTML = `
          <span>${imgHtml}</span>
          <strong style="flex:1; font-family:'JetBrains Mono', monospace; font-size:12px; color:#cbd5e1;">${em.code}</strong>
          <span class="leaderboard-count">${em.count}x</span>
        `;
        emList.appendChild(item);
      });
    }
  }
}

async function refreshStatsTab() {
  pollLiveStreamUptime();
  try {
    const res = await fetch('/api/stats');
    const json = await res.json();
    updateStatsUI(json);
  } catch (e) {}
}

// Live uptime timer ticker (ticks ONLY when the channel is actually LIVE on Twitch)
setInterval(updateUptimeTickerNow, 1000);
setInterval(pollLiveStreamUptime, 25000);
setTimeout(pollLiveStreamUptime, 1200);

// --- OBS STUDIO CONTROLLER ---
function updateObsUI(obs) {
  if (!obs) return;
  const badge = document.getElementById('obsConnectionBadge');
  const connBtn = document.getElementById('btnConnectObs');
  const disconnBtn = document.getElementById('btnDisconnectObs');
  const autoSetupBtn = document.getElementById('btnObsAutoSetup');
  const sceneText = document.getElementById('obsActiveSceneText');
  const scenesGrid = document.getElementById('obsScenesGrid');
  const streamBtn = document.getElementById('btnObsToggleStream');
  const recBtn = document.getElementById('btnObsToggleRecord');
  const pauseBtn = document.getElementById('btnObsToggleRecordPause');
  const camBtn = document.getElementById('btnObsToggleVirtualCam');
  const studioBtn = document.getElementById('btnObsToggleStudioMode');
  const micBtn = document.getElementById('btnObsToggleMicMute');
  const desktopBtn = document.getElementById('btnObsToggleDesktopMute');
  const errBanner = document.getElementById('obsErrorBanner');

  // Telemetry Elements
  const kpiStreamVal = document.getElementById('obsKpiStreamVal');
  const kpiStreamTime = document.getElementById('obsKpiStreamTime');
  const kpiStreamCard = document.getElementById('obsKpiStreamCard');
  const kpiRecordVal = document.getElementById('obsKpiRecordVal');
  const kpiRecordTime = document.getElementById('obsKpiRecordTime');
  const kpiRecordCard = document.getElementById('obsKpiRecordCard');
  const kpiFpsVal = document.getElementById('obsKpiFpsVal');
  const kpiCpuVal = document.getElementById('obsKpiCpuVal');
  const kpiBitrateVal = document.getElementById('obsKpiBitrateVal');
  const kpiDropsVal = document.getElementById('obsKpiDropsVal');

  if (errBanner) {
    if (!obs.connected && obs.lastError) {
      errBanner.style.display = 'block';
      errBanner.textContent = `ℹ️ ${obs.lastError}`;
    } else {
      errBanner.style.display = 'none';
    }
  }

  // Update telemetry cards
  if (kpiStreamVal) {
    kpiStreamVal.textContent = obs.connected ? (obs.isStreaming ? 'LIVE' : 'OFFLINE') : 'OFFLINE';
    if (kpiStreamTime) kpiStreamTime.textContent = obs.streamTimecode || '00:00:00';
    if (kpiStreamCard) kpiStreamCard.classList.toggle('is-live', !!obs.isStreaming);
  }
  if (kpiRecordVal) {
    kpiRecordVal.textContent = obs.connected ? (obs.isRecording ? (obs.isRecordPaused ? 'PAUSIERT' : 'AUFNAHME') : 'GESTOPPT') : 'GESTOPPT';
    if (kpiRecordTime) kpiRecordTime.textContent = obs.recordTimecode || '00:00:00';
    if (kpiRecordCard) kpiRecordCard.classList.toggle('is-recording', !!obs.isRecording);
  }
  if (kpiFpsVal) {
    kpiFpsVal.textContent = obs.connected && typeof obs.fps === 'number' ? `${obs.fps.toFixed(1)} FPS` : '-- FPS';
  }
  if (kpiCpuVal) {
    kpiCpuVal.textContent = obs.connected && typeof obs.cpuUsage === 'number' ? `${obs.cpuUsage.toFixed(1)}%` : '-- %';
  }
  if (kpiBitrateVal) {
    kpiBitrateVal.textContent = obs.connected && typeof obs.kbitsPerSec === 'number' ? `${obs.kbitsPerSec} kbps` : '-- kbps';
  }
  if (kpiDropsVal) {
    if (obs.connected && obs.droppedFrames !== undefined) {
      const pct = obs.totalFrames > 0 ? ((obs.droppedFrames / obs.totalFrames) * 100).toFixed(1) : '0.0';
      kpiDropsVal.textContent = `${obs.droppedFrames} (${pct}%)`;
    } else {
      kpiDropsVal.textContent = '0 (0.0%)';
    }
  }

  // Regie buttons
  if (streamBtn) {
    streamBtn.classList.toggle('active', !!obs.isStreaming);
    const txt = streamBtn.querySelector('.regie-btn-text');
    if (txt) txt.textContent = obs.isStreaming ? 'Stream beenden' : 'Stream starten';
  }
  if (recBtn) {
    recBtn.classList.toggle('active', !!obs.isRecording);
    const txt = recBtn.querySelector('.regie-btn-text');
    if (txt) txt.textContent = obs.isRecording ? 'Aufnahme beenden' : 'Aufnahme starten';
  }
  if (pauseBtn) {
    pauseBtn.classList.toggle('active', !!obs.isRecordPaused);
    const txt = pauseBtn.querySelector('.regie-btn-text');
    if (txt) txt.textContent = obs.isRecordPaused ? 'Aufnahme fortsetzen' : 'Aufnahme Pause';
  }
  if (camBtn) {
    camBtn.classList.toggle('active', !!obs.isVirtualCam);
    const txt = camBtn.querySelector('.regie-btn-text');
    if (txt) txt.textContent = obs.isVirtualCam ? 'Virtuelle Cam AUS' : 'Virtuelle Kamera';
  }
  if (studioBtn) {
    studioBtn.classList.toggle('active', !!obs.isStudioMode);
    const txt = studioBtn.querySelector('.regie-btn-text');
    if (txt) txt.textContent = obs.isStudioMode ? 'Studio-Modus AUS' : 'Studio-Modus';
  }
  if (micBtn) {
    micBtn.classList.toggle('active', !!obs.micMuted);
    micBtn.textContent = obs.micMuted ? '🎙️ Mikrofon ENTMUTEN' : '🎙️ Mikrofon stummschalten';
  }
  if (desktopBtn) {
    desktopBtn.classList.toggle('active', !!obs.desktopMuted);
    desktopBtn.textContent = obs.desktopMuted ? '🔊 Desktop ENTMUTEN' : '🔊 Desktop-Audio stummschalten';
  }

  if (obs.connected) {
    if (badge) {
      badge.className = 'conn-pill connected';
      badge.innerHTML = '<span class="dot"></span> Verbunden mit OBS';
    }
    if (connBtn) connBtn.style.display = 'none';
    if (autoSetupBtn) autoSetupBtn.style.display = 'none';
    if (disconnBtn) disconnBtn.style.display = 'inline-block';
    if (sceneText) sceneText.textContent = `Aktive Szene: ${obs.currentScene || 'Keine'}`;

    if (scenesGrid && Array.isArray(obs.scenes)) {
      scenesGrid.innerHTML = '';
      obs.scenes.forEach((sc) => {
        const card = document.createElement('div');
        card.className = `obs-scene-card ${sc === obs.currentScene ? 'active' : ''}`;
        card.textContent = sc;
        card.addEventListener('click', async () => {
          try {
            await fetch('/api/obs/scene', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sceneName: sc })
            });
            showToast(`🎬 OBS Szene gewechselt: ${sc}`);
          } catch (e) {}
        });
        scenesGrid.appendChild(card);
      });
    }
  } else {
    if (badge) {
      badge.className = 'conn-pill disconnected';
      badge.innerHTML = '<span class="dot"></span> Warte auf OBS (Auto-Sync)';
    }
    if (connBtn) connBtn.style.display = 'inline-block';
    if (autoSetupBtn) autoSetupBtn.style.display = 'inline-block';
    if (disconnBtn) disconnBtn.style.display = 'none';
    if (sceneText) sceneText.textContent = 'Aktive Szene: Nicht verbunden';
    if (scenesGrid) {
      scenesGrid.innerHTML = '<div class="hint" style="grid-column: 1 / -1; padding: 20px; text-align: center;">Sobald OBS Studio geöffnet ist, verbindet sich StreamPulse automatisch im Hintergrund. Alternativ kannst du oben auf „⚡ Auto-Sync“ klicken.</div>';
    }
  }
}

async function refreshObsTab() {
  try {
    const res = await fetch('/api/obs/status');
    const json = await res.json();
    updateObsUI(json);
  } catch (e) {}
}

// --- TWITCH LIVE-AKTIVITÄTS-FEED CONTROLLER ---
let allActivityEvents = [];
let currentActivityFilter = 'all';
let activitySoundsEnabled = true;

function updateActivityBadge() {
  const badge = document.getElementById('activityFeedCountBadge');
  if (badge) {
    badge.textContent = allActivityEvents.length;
    badge.style.display = allActivityEvents.length > 0 ? 'inline-block' : 'none';
  }
  const countLabel = document.getElementById('activityEventCountLabel');
  if (countLabel) {
    countLabel.textContent = `${allActivityEvents.length} Ereignis${allActivityEvents.length === 1 ? '' : 'se'}`;
  }
}

function getActivityTypeBadgeHtml(type) {
  switch (type) {
    case 'follow':
      return '<span class="act-badge badge-follow">💜 Follow</span>';
    case 'sub':
      return '<span class="act-badge badge-sub">⭐ Abonnement</span>';
    case 'resub':
      return '<span class="act-badge badge-resub">🌟 Resub</span>';
    case 'subgift':
    case 'submysterygift':
      return '<span class="act-badge badge-gift">🎁 Sub-Geschenk</span>';
    case 'raid':
      return '<span class="act-badge badge-raid">🚀 Raid</span>';
    case 'cheer':
    case 'bits':
      return '<span class="act-badge badge-bits">💎 Bits & Cheers</span>';
    case 'channel_points':
    case 'reward':
      return '<span class="act-badge badge-points">🪙 Kanalpunkte</span>';
    default:
      return '<span class="act-badge badge-default">⚡ Event</span>';
  }
}

function getActivityEmoji(type) {
  switch (type) {
    case 'follow': return '💜';
    case 'sub': return '⭐';
    case 'resub': return '🌟';
    case 'subgift':
    case 'submysterygift': return '🎁';
    case 'raid': return '🚀';
    case 'cheer':
    case 'bits': return '💎';
    case 'channel_points':
    case 'reward': return '🪙';
    default: return '⚡';
  }
}

function renderActivityFeed() {
  const list = document.getElementById('activityFeedList');
  if (!list) return;

  const filtered = allActivityEvents.filter((item) => {
    if (currentActivityFilter === 'all') return true;
    if (currentActivityFilter === 'follow') return item.type === 'follow';
    if (currentActivityFilter === 'sub') return ['sub', 'resub', 'subgift', 'submysterygift'].includes(item.type);
    if (currentActivityFilter === 'raid') return item.type === 'raid';
    if (currentActivityFilter === 'bits') return item.type === 'cheer' || item.type === 'bits';
    if (currentActivityFilter === 'redemption') return item.type === 'channel_points' || item.type === 'reward';
    return true;
  });

  if (filtered.length === 0) {
    list.innerHTML = `
      <div class="hint" style="padding: 30px; text-align: center;">
        Noch keine Aktivitäten in diesem Filter vorhanden.<br>Verwende die Test-Buttons oben oder gehe auf Twitch live!
      </div>
    `;
    return;
  }

  list.innerHTML = '';
  filtered.forEach((item) => {
    const card = document.createElement('div');
    card.className = `activity-card act-type-${item.type}`;
    const timeStr = new Date(item.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    card.innerHTML = `
      <div class="act-left">
        <div class="act-avatar-box">
          <span class="act-icon">${getActivityEmoji(item.type)}</span>
        </div>
        <div class="act-body">
          <div class="act-title-row">
            <span class="act-username">${escapeHtml(item.displayName || item.username || 'Anonym')}</span>
            ${getActivityTypeBadgeHtml(item.type)}
            <span class="act-time">${timeStr}</span>
          </div>
          <div class="act-description">${escapeHtml(item.text || item.description || '')}</div>
          ${item.message ? `<div class="act-user-msg">„${escapeHtml(item.message)}“</div>` : ''}
        </div>
      </div>
      <div class="act-actions">
        <button type="button" class="btn-chip btn-act-shoutout" data-user="${escapeHtml(item.username || '')}" title="Shoutout senden">📣 Shoutout</button>
      </div>
    `;

    const soBtn = card.querySelector('.btn-act-shoutout');
    if (soBtn) {
      soBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const u = soBtn.dataset.user;
        if (!u) return;
        await sendModShoutout(u);
      });
    }

    list.appendChild(card);
  });
}

function appendActivityItem(evt, isNew = false) {
  if (!evt) return;

  // Wenn es KEIN manueller Test ist, dürfen Events nur angezeigt werden, wenn man mit Twitch angemeldet ist und es der eigene Kanal ist!
  if (!evt.isTest) {
    const isLogged = Boolean(settings.authUsername && settings.authOAuthToken);
    if (!isLogged) return;
    const evCh = cleanChannelInput(evt.channel || '');
    const ownCh = cleanChannelInput(settings.authUsername || '');
    if (evCh && ownCh && evCh !== ownCh) return;
  }

  allActivityEvents.unshift(evt);
  if (allActivityEvents.length > 100) allActivityEvents.pop();
  updateActivityBadge();
  renderActivityFeed();

  const actSoundOn = (settings.activitySoundsEnabled !== undefined ? Boolean(settings.activitySoundsEnabled) : Boolean(activitySoundsEnabled)) || Boolean(evt.isTest && settings.activitySoundsEnabled !== false);
  const actVolume = (settings.activitySoundsVolume !== undefined ? Number(settings.activitySoundsVolume) : 65) / 100;
  if (isNew && actSoundOn && window.soundEngine && actVolume > 0) {
    try {
      let sndId = 'coin';
      let isTypeEnabled = true;

      if (evt.type === 'follow') {
        sndId = settings.activitySoundFollow || 'levelup';
        isTypeEnabled = settings.activitySoundFollowEnabled !== false;
      } else if (evt.type === 'sub' || evt.type === 'resub' || evt.type === 'subgift' || evt.type === 'gift' || evt.type === 'massgift') {
        sndId = settings.activitySoundSub || 'subhorn';
        isTypeEnabled = settings.activitySoundSubEnabled !== false;
      } else if (evt.type === 'raid') {
        sndId = settings.activitySoundRaid || 'hypetrain';
        isTypeEnabled = settings.activitySoundRaidEnabled !== false;
      } else if (evt.type === 'cheer' || evt.type === 'bits') {
        sndId = settings.activitySoundBits || 'cheerbits';
        isTypeEnabled = settings.activitySoundBitsEnabled !== false;
      }

      if (!isTypeEnabled || sndId === 'none') return;

      const prevVol = window.soundEngine.volume;
      window.soundEngine.setVolume(actVolume);
      window.soundEngine.playSound({
        id: sndId,
        soundId: sndId,
        audioSrc: `/sounds/${sndId}.mp3`,
        isSystem: true,
        sendToDiscord: false
      });
      setTimeout(() => {
        if (window.soundEngine) window.soundEngine.setVolume(prevVol);
      }, 1500);
    } catch (e) {}
  }
}

async function refreshActivityTab() {
  try {
    const res = await fetch('/api/activity/feed');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.events)) {
        allActivityEvents = data.events;
        updateActivityBadge();
        renderActivityFeed();
      }
    }
  } catch (e) {}
}

// --- TWITCH CHAT- & STREAM-MODERATION CONTROLLER ---
const recentShoutouts = new Set();

function logModAction(text) {
  const list = document.getElementById('modActionLogList');
  if (!list) return;
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const row = document.createElement('div');
  row.className = 'mod-log-item';
  row.innerHTML = `<span class="mod-log-time">[${timeStr}]</span> <span class="mod-log-text">${escapeHtml(text)}</span>`;

  const hint = list.querySelector('.hint');
  if (hint) hint.remove();

  list.insertBefore(row, list.firstChild);
}

async function sendModAction(action, payload = {}, targetChannel = '') {
  try {
    const ch = cleanChannelInput(targetChannel) || getActiveModChannel();
    const res = await fetch('/api/mod/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload, channel: ch })
    });
    const data = await res.json().catch(() => ({}));
    if (data.ok || data.success) {
      return true;
    } else {
      showToast(`Mod-Fehler: ${data.error || 'Aktion fehlgeschlagen'}`, '#ef4444');
      return false;
    }
  } catch (e) {
    showToast(`Netzwerkfehler: ${e.message}`, '#ef4444');
    return false;
  }
}

async function sendModShoutout(username) {
  const clean = String(username || '').replace(/^@/, '').trim();
  if (!clean) {
    showToast('Bitte einen Twitch-Nutzernamen angeben', '#f59e0b');
    return;
  }
  const ok = await sendModAction('shoutout', { username: clean });
  if (ok) {
    recentShoutouts.add(clean.toLowerCase());
    renderShoutoutHistory();
    logModAction(`📣 Shoutout an @${clean} gesendet.`);
    showToast(`📣 Shoutout an @${clean} gesendet!`, '#00f5d4');
  }
}

function renderShoutoutHistory() {
  const container = document.getElementById('modShoutoutHistoryChips');
  if (!container) return;
  if (recentShoutouts.size === 0) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = '<span class="hint" style="font-size:11px; margin-right:4px;">Zuletzt empfohlen:</span>';
  recentShoutouts.forEach((u) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'btn-chip';
    chip.textContent = `@${u}`;
    chip.addEventListener('click', () => {
      const inp = document.getElementById('modShoutoutUser');
      if (inp) inp.value = u;
    });
    container.appendChild(chip);
  });
}

function refreshModerationTab() {
  renderShoutoutHistory();
}

// --- EMERGENCY STOP CONTROLLER ---
function triggerEmergencyStopClient(callApi = true) {
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  ttsQueue = [];
  isSpeaking = false;
  const nowSpeaking = document.getElementById('nowSpeakingBar');
  if (nowSpeaking) nowSpeaking.textContent = '🛑 Notfall-Stop: Warteschlange geleert.';
  updateQueueUI();

  if (window.soundEngine && typeof window.soundEngine.stopAll === 'function') {
    window.soundEngine.stopAll();
  }

  if (window.soundEngine && window.soundEngine.ctx) {
    window.soundEngine.ctx.suspend().then(() => {
      setTimeout(() => {
        if (window.soundEngine.ctx) window.soundEngine.ctx.resume().catch(() => {});
      }, 400);
    }).catch(() => {});
  }

  showToast('🛑 Notfall-Stop aktiv: TTS & Soundboard gestoppt!', '#ef4444');

  if (callApi) {
    fetch('/api/tts/emergency-stop', { method: 'POST' }).catch(() => {});
  }
}

// --- AI CHAT RECAP / SUMMARY CONTROLLER ---
function openAiSummaryModal() {
  const modal = document.getElementById('aiSummaryModal');
  if (modal) modal.style.display = 'flex';
  fetchAiSummary();
}

async function fetchAiSummary() {
  const moodBadge = document.getElementById('aiSummaryMoodBadge');
  const summaryText = document.getElementById('aiSummaryText');
  const qList = document.getElementById('aiSummaryQuestionsList');

  if (moodBadge) moodBadge.textContent = 'Analysiere Chat...';
  if (summaryText) summaryText.textContent = 'Lese die letzten Nachrichten aus...';
  if (qList) qList.innerHTML = '<div class="hint" style="padding:10px;">Scanne Fragen...</div>';

  try {
    const res = await fetch('/api/chat/summarize', { method: 'POST' });
    const json = await res.json();
    const sum = json.summary || {};

    if (moodBadge) moodBadge.textContent = sum.mood || 'Ausgeglichen';
    if (summaryText) {
      summaryText.innerHTML = (sum.summaryText || 'Keine Zusammenfassung möglich.')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n\n/g, '<br><br>');
    }

    if (qList) {
      if (Array.isArray(sum.questions) && sum.questions.length > 0) {
        qList.innerHTML = '';
        sum.questions.forEach((q) => {
          const item = document.createElement('div');
          item.className = 'leaderboard-item';
          item.innerHTML = `
            <strong style="color:var(--accent); font-size:12px;">@${q.user}:</strong>
            <span style="font-size:12px; color:#f1f5f9; flex:1;">${q.question}</span>
          `;
          qList.appendChild(item);
        });
      } else {
        qList.innerHTML = '<div class="hint" style="padding:10px;">Keine offenen Fragen an dich gefunden.</div>';
      }
    }
  } catch (err) {
    if (summaryText) summaryText.textContent = 'Fehler beim Abrufen der Zusammenfassung: ' + err.message;
  }
}

// ==========================================================================
// FOLLOWED CHANNELS RADAR & HOVER STREAM PREVIEW CONTROLLER
// ==========================================================================
// (allFollowedChannels is declared at top of file)
let currentFollowedFilter = 'all';
let followedSearchQuery = '';
let followedSortOrder = 'viewers';

async function loadFollowedChannels(forceRefresh = false) {
  const grid = document.getElementById('followedChannelsGrid');
  if (grid && (!allFollowedChannels || allFollowedChannels.length === 0)) {
    grid.innerHTML = '<div class="loading-channels-hint">📡 Scanne gefolgte Kanäle &amp; Live-Streams...</div>';
  }

  try {
    const res = await fetch('/api/channels/followed');
    const data = await res.json();
    if (data.ok && Array.isArray(data.channels)) {
      allFollowedChannels = data.channels;
    }
    const scopeBanner = document.getElementById('followedScopeUpgradeBanner');
    if (scopeBanner) {
      if (data.isAuthenticated && data.hasFollowsScope === false) {
        scopeBanner.style.display = 'block';
      } else {
        scopeBanner.style.display = 'none';
      }
    }
  } catch (err) {
    console.warn('[Followed] Fehler beim Laden:', err);
  }

  updateFollowedCounts();
  renderFollowedChannels();
}

function updateFollowedCounts() {
  const allCount = allFollowedChannels.length;
  const liveCount = allFollowedChannels.filter((c) => c.isLive).length;
  const offCount = allFollowedChannels.filter((c) => !c.isLive).length;
  const favCount = allFollowedChannels.filter((c) => c.isFavorite).length;

  const elAll = document.getElementById('followedCountAll');
  const elLive = document.getElementById('followedCountLive');
  const elOff = document.getElementById('followedCountOffline');
  const elFavs = document.getElementById('followedCountFavs');
  const badge = document.getElementById('followedLiveCountBadge');

  if (elAll) elAll.textContent = allCount;
  if (elLive) elLive.textContent = liveCount;
  if (elOff) elOff.textContent = offCount;
  if (elFavs) elFavs.textContent = favCount;
  if (badge) {
    badge.textContent = liveCount > 0 ? `${liveCount} Live` : 'Radar';
    badge.style.background = liveCount > 0 ? '#ef4444' : 'rgba(255, 255, 255, 0.15)';
    badge.style.color = '#fff';
  }
}

function renderFollowedChannels() {
  const grid = document.getElementById('followedChannelsGrid');
  if (!grid) return;

  const q = followedSearchQuery.trim().toLowerCase();
  let filtered = allFollowedChannels.filter((c) => {
    if (currentFollowedFilter === 'live' && !c.isLive) return false;
    if (currentFollowedFilter === 'offline' && c.isLive) return false;
    if (currentFollowedFilter === 'favs' && !c.isFavorite) return false;
    if (q) {
      const matchName = (c.displayName || '').toLowerCase().includes(q) || (c.login || '').toLowerCase().includes(q);
      const matchGame = (c.gameName || '').toLowerCase().includes(q);
      const matchTitle = (c.title || '').toLowerCase().includes(q);
      if (!matchName && !matchGame && !matchTitle) return false;
    }
    return true;
  });

  // Sort
  if (followedSortOrder === 'alpha') {
    filtered.sort((a, b) => (a.displayName || a.login).localeCompare(b.displayName || b.login));
  } else if (followedSortOrder === 'favs') {
    filtered.sort((a, b) => {
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      if (a.isLive && !b.isLive) return -1;
      if (!a.isLive && b.isLive) return 1;
      return (b.viewerCount || 0) - (a.viewerCount || 0);
    });
  } else {
    // Default 'viewers'
    filtered.sort((a, b) => {
      if (a.isLive && !b.isLive) return -1;
      if (!a.isLive && b.isLive) return 1;
      return (b.viewerCount || 0) - (a.viewerCount || 0);
    });
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-channels-hint">
        <p>Keine passenden Kanäle für diesen Filter gefunden.</p>
        <p style="font-size:12px; margin-top:6px; opacity:0.7;">Füge oben einfach einen beliebigen Kanalnamen hinzu oder wechsle den Filter!</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = '';
  filtered.forEach((ch) => {
    const card = document.createElement('div');
    card.className = `followed-card ${ch.isLive ? 'is-live' : 'is-offline'}`;

    const thumbSrc = ch.thumbnailUrl || `https://static-cdn.jtvnw.net/previews-ttv/live_user_${ch.login}-440x248.jpg`;
    const avatarLetter = (ch.displayName || ch.login || '?')[0].toUpperCase();
    const viewersText = ch.isLive ? `🔴 LIVE (${Number(ch.viewerCount || 0).toLocaleString('de-DE')})` : '⚫ Offline';
    const followersStr = Number(ch.followerCount || 0) > 0 ? `👥 ${Number(ch.followerCount).toLocaleString('de-DE')}` : '';

    const thumbVisualHtml = ch.isLive
      ? `<img class="followed-thumb-img" src="${thumbSrc}" alt="${escapeHtml(ch.displayName)}" onerror="this.style.display='none'">`
      : `<div class="followed-offline-banner">
           <div class="offline-banner-glow"></div>
           <div class="offline-banner-avatar">
             ${ch.avatarUrl ? `<img src="${escapeHtml(ch.avatarUrl)}" alt="">` : `<span>${avatarLetter}</span>`}
           </div>
           <span class="offline-banner-label">DERZEIT OFFLINE</span>
         </div>`;

    card.innerHTML = `
      <div class="followed-thumb-wrap">
        ${thumbVisualHtml}
        <div class="followed-thumb-overlay">
          <div class="followed-thumb-top">
            <span class="followed-status-badge ${ch.isLive ? 'live' : 'offline'}">${viewersText}</span>
            <button type="button" class="followed-fav-star-btn ${ch.isFavorite ? 'is-fav' : ''}" title="${ch.isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}">
              ${ch.isFavorite ? '★' : '☆'}
            </button>
          </div>
          <div class="followed-hover-actions">
            <button type="button" class="followed-hover-btn primary btn-quick-connect" style="flex:1;" title="Streamer in großem Twitch-Live Tab öffnen">
              🎬 In Twitch-Live ansehen
            </button>
          </div>
        </div>
      </div>

      <div class="followed-card-body">
        <div class="followed-streamer-row">
          <div class="followed-avatar-circle">
            ${ch.avatarUrl ? `<img src="${escapeHtml(ch.avatarUrl)}" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">` : avatarLetter}
          </div>
          <div class="followed-streamer-meta">
            <div class="followed-streamer-name">
              <span>@${escapeHtml(ch.displayName || ch.login)}</span>
              ${followersStr ? `<span class="followed-followers-pill">${followersStr}</span>` : ''}
            </div>
            <div class="followed-game-tag">${ch.gameName ? `🎮 ${escapeHtml(ch.gameName)}` : (ch.isLive ? '🎮 Twitch Stream' : 'Kein aktives Spiel')}</div>
          </div>
        </div>
        <div class="followed-stream-title" title="${escapeHtml(ch.title || '')}">${escapeHtml(ch.title || 'Kein Stream-Titel aktiv')}</div>
      </div>

      <div class="followed-card-footer">
        <button type="button" class="footer-btn btn-footer-watch">🎬 Stream ansehen</button>
        <button type="button" class="footer-btn btn-footer-connect">💬 Chat &amp; TTS</button>
        <button type="button" class="footer-btn btn-footer-external">🔗 Twitch ↗</button>
      </div>
    `;

    card.style.cursor = 'pointer';
    card.addEventListener('click', (e) => {
      if (e.target.closest('.followed-fav-star-btn') || e.target.closest('.btn-footer-external') || e.target.closest('.btn-footer-connect')) return;
      switchToTab('tab-twitch-player');
      loadTwitchPlayerChannel(ch.login);
      openStreamerInNewTab(ch.login);
    });

    const favBtn = card.querySelector('.followed-fav-star-btn');
    if (favBtn) {
      favBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await toggleChannelFavorite(ch.login, ch.isFavorite);
      });
    }

    const connectBtn1 = card.querySelector('.btn-quick-connect');
    if (connectBtn1) {
      connectBtn1.addEventListener('click', (e) => {
        e.stopPropagation();
        switchToTab('tab-twitch-player');
        loadTwitchPlayerChannel(ch.login);
        openStreamerInNewTab(ch.login);
      });
    }

    const footerWatch = card.querySelector('.btn-footer-watch');
    if (footerWatch) {
      footerWatch.addEventListener('click', (e) => {
        e.stopPropagation();
        switchToTab('tab-twitch-player');
        loadTwitchPlayerChannel(ch.login);
        openStreamerInNewTab(ch.login);
      });
    }

    const footerConnect = card.querySelector('.btn-footer-connect');
    if (footerConnect) {
      footerConnect.addEventListener('click', (e) => {
        e.stopPropagation();
        openStreamerInNewTab(ch.login);
        showToast(`💬 Kanal #${ch.login} verbunden & Tab aktiv!`, '#10b981');
      });
    }

    const footerExt = card.querySelector('.btn-footer-external');
    if (footerExt) {
      footerExt.addEventListener('click', async (e) => {
        e.stopPropagation();
        await fetch('/api/open-external', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: `https://twitch.tv/${ch.login}` })
        });
      });
    }

    grid.appendChild(card);
  });
}

async function toggleChannelFavorite(channelLogin, currentlyFav) {
  const url = currentlyFav ? '/api/channels/followed/remove' : '/api/channels/followed/add';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: channelLogin })
    });
    if (res.ok) {
      const idx = allFollowedChannels.findIndex((c) => c.login.toLowerCase() === channelLogin.toLowerCase());
      if (idx !== -1) {
        allFollowedChannels[idx].isFavorite = !currentlyFav;
      }
      updateFollowedCounts();
      renderFollowedChannels();
      showToast(currentlyFav ? `Kanal #${channelLogin} aus Favoriten entfernt` : `⭐ #${channelLogin} zu Favoriten hinzugefügt!`);
    }
  } catch (err) {
    showToast('Fehler beim Aktualisieren: ' + err.message, '#ef4444');
  }
}

// ==========================================================================
// IN-GAME HOTKEYS & RECORDER (V3.6.3 COMPREHENSIVE SUITE)
// ==========================================================================
let activeHotkeyRecorder = null;

const DEFAULT_HOTKEYS_MAP = {
  hotkeyEmergencyMute: '',
  hotkeyPauseResumeTTS: '',
  hotkeySkipTTS: '',
  hotkeyClearQueue: '',
  hotkeyVolumeUp: '',
  hotkeyVolumeDown: '',
  hotkeyToggleOverlay: '',
  hotkeyTogglePip: '',
  hotkeyToggleTheater: '',
  hotkeyToggleVoiceChanger: '',
  hotkeyVoiceNextPreset: '',
  hotkeyVoicePrevPreset: '',
  hotkeyVoiceMuteMic: '',
  hotkeySoundSlot1: '',
  hotkeySoundSlot2: '',
  hotkeySoundSlot3: '',
  hotkeySoundSlot4: '',
  hotkeyCreateClip: '',
  hotkeyStreamMarker: ''
};

function syncHotkeysUI(s) {
  if (!s) return;
  document.querySelectorAll('.hotkey-record-btn').forEach((btn) => {
    const settingKey = btn.dataset.setting;
    if (settingKey) {
      const val = s[settingKey] || '';
      btn.textContent = val || 'Nicht belegt';
      btn.classList.toggle('unbound', !val);
    }
  });

  const toggle = document.getElementById('hotkeysEnabledToggle');
  if (toggle) toggle.checked = s.hotkeysEnabled !== false;
}

function setupHotkeyRecorders() {
  document.querySelectorAll('.hotkey-record-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activeHotkeyRecorder && activeHotkeyRecorder !== btn) {
        activeHotkeyRecorder.classList.remove('recording');
        syncHotkeysUI(settings);
      }
      activeHotkeyRecorder = btn;
      btn.classList.add('recording');
      btn.textContent = '⌨️ Taste drücken... (Entf = Löschen)';
    });
  });

  // Hotkey Clear Buttons
  document.querySelectorAll('.hotkey-clear-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const settingKey = btn.dataset.setting;
      if (settingKey) {
        saveSettingsPatch({ [settingKey]: '' }, true);
        const recordBtn = document.querySelector(`.hotkey-record-btn[data-setting="${settingKey}"]`);
        if (recordBtn) {
          recordBtn.textContent = 'Nicht belegt';
          recordBtn.classList.add('unbound');
        }
        showToast('🗑️ Hotkey gelöscht', '#f59e0b');
      }
    });
  });

  window.addEventListener('keydown', (e) => {
    if (!activeHotkeyRecorder) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      activeHotkeyRecorder.classList.remove('recording');
      syncHotkeysUI(settings);
      activeHotkeyRecorder = null;
      showToast('Hotkey-Änderung abgebrochen', '#f59e0b');
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      const settingKey = activeHotkeyRecorder.dataset.setting;
      activeHotkeyRecorder.classList.remove('recording');
      activeHotkeyRecorder.textContent = 'Nicht belegt';
      activeHotkeyRecorder.classList.add('unbound');
      activeHotkeyRecorder = null;
      if (settingKey) {
        saveSettingsPatch({ [settingKey]: '' }, true);
        showToast('🗑️ Hotkey entfernt (nicht belegt)', '#f59e0b');
      }
      return;
    }

    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const parts = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');

    let key = e.key.toUpperCase();
    if (e.code.startsWith('Key')) key = e.code.replace('Key', '').toUpperCase();
    else if (e.code.startsWith('Digit')) key = e.code.replace('Digit', '');
    else if (e.code.startsWith('Numpad')) key = 'Num' + e.code.replace('Numpad', '');
    else if (e.code.startsWith('F') && !isNaN(e.code.slice(1))) key = e.code;
    else if (e.key === 'ArrowUp') key = 'Up';
    else if (e.key === 'ArrowDown') key = 'Down';
    else if (e.key === 'ArrowLeft') key = 'Left';
    else if (e.key === 'ArrowRight') key = 'Right';
    else if (e.key === ' ') key = 'Space';

    parts.push(key);
    const accelerator = parts.join('+');
    const settingKey = activeHotkeyRecorder.dataset.setting;

    activeHotkeyRecorder.classList.remove('recording');
    activeHotkeyRecorder.textContent = accelerator;
    activeHotkeyRecorder = null;

    if (settingKey) {
      saveSettingsPatch({ [settingKey]: accelerator }, true);
      showToast(`⌨️ Hotkey aktualisiert: ${accelerator}`, '#00f5d4');
    }
  });

  // Hotkey Action Buttons (.btn-test-hotkey)
  document.querySelectorAll('.btn-test-hotkey').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      if (action) handleHotkeyAction(action);
    });
  });

  // Reset all hotkeys button
  const resetBtn = document.getElementById('btnResetAllHotkeys');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      saveSettingsPatch(DEFAULT_HOTKEYS_MAP, true);
      syncHotkeysUI(Object.assign({}, settings, DEFAULT_HOTKEYS_MAP));
      showToast('🔄 Alle Hotkeys auf Standard zurückgesetzt!', '#10b981');
    });
  }

  const hotkeysToggle = document.getElementById('hotkeysEnabledToggle');
  if (hotkeysToggle) {
    hotkeysToggle.addEventListener('change', (e) => {
      saveSettingsPatch({ hotkeysEnabled: e.target.checked }, true);
      showToast(e.target.checked ? '⌨️ Hotkeys global aktiviert' : 'Hotkeys deaktiviert', e.target.checked ? '#10b981' : '#f59e0b');
    });
  }
}

async function handleHotkeyAction(action) {
  switch (action) {
    case 'emergency_mute':
      triggerEmergencyStopClient(true);
      showToast('🛑 Notfall-Mute ausgelöst!', '#ef4444');
      break;

    case 'pause_resume_tts': {
      const next = !settings.ttsEnabled;
      saveSettingsPatch({ ttsEnabled: next }, true);
      const ttsToggle = document.getElementById('ttsEnabledToggle');
      if (ttsToggle) ttsToggle.checked = next;
      updateChatTabTtsButtonUI();
      showToast(next ? '🔊 TTS aktiviert' : '⏸️ TTS deaktiviert', next ? '#10b981' : '#f59e0b');
      break;
    }

    case 'skip_tts': {
      const skipBtn = document.getElementById('skipTtsBtn');
      if (skipBtn) skipBtn.click();
      else showToast('⏭️ TTS-Nachricht übersprungen', '#3b82f6');
      break;
    }

    case 'clear_queue': {
      const clearBtn = document.getElementById('clearTtsBtn');
      if (clearBtn) clearBtn.click();
      else showToast('🗑️ TTS-Warteschlange geleert', '#ec4899');
      break;
    }

    case 'volume_up': {
      const newVol = Math.min(100, (Number(settings.volume) || 80) + 10);
      saveSettingsPatch({ volume: newVol }, true);
      const volInput = document.getElementById('volumeSlider');
      const volVal = document.getElementById('volumeVal');
      if (volInput) volInput.value = newVol;
      if (volVal) volVal.textContent = `${newVol}%`;
      if (currentAudio) currentAudio.volume = Math.min(1, newVol / 100);
      showToast(`🔊 TTS Lautstärke: ${newVol}%`, '#10b981');
      break;
    }

    case 'volume_down': {
      const newVol = Math.max(0, (Number(settings.volume) || 80) - 10);
      saveSettingsPatch({ volume: newVol }, true);
      const volInput = document.getElementById('volumeSlider');
      const volVal = document.getElementById('volumeVal');
      if (volInput) volInput.value = newVol;
      if (volVal) volVal.textContent = `${newVol}%`;
      if (currentAudio) currentAudio.volume = Math.min(1, newVol / 100);
      showToast(`🔉 TTS Lautstärke: ${newVol}%`, '#6366f1');
      break;
    }

    case 'toggle_overlay':
      toggleOverlayWindow();
      break;

    case 'toggle_pip':
      if (typeof toggleStreamPopup === 'function') toggleStreamPopup();
      break;

    case 'toggle_theater':
      switchToTab('tab-twitch-player');
      showToast('🎬 Twitch Theater-Player geöffnet', '#9146ff');
      break;

    case 'toggle_voice_changer': {
      const btn = document.getElementById('btnToggleVoiceChangerMaster');
      if (btn) btn.click();
      else showToast('🎙️ Voice Changer umgeschaltet', '#00f5d4');
      break;
    }

    case 'voice_next_preset': {
      cycleVoicePreset(1);
      break;
    }

    case 'voice_prev_preset': {
      cycleVoicePreset(-1);
      break;
    }

    case 'voice_mute_mic': {
      const btn = document.getElementById('btnVoiceChangerBypass');
      if (btn) btn.click();
      else showToast('🔇 Mikrofon stummgeschaltet', '#ef4444');
      break;
    }

    case 'sound_slot_1':
    case 'sound_slot_2':
    case 'sound_slot_3':
    case 'sound_slot_4': {
      const slotNum = parseInt(action.replace('sound_slot_', ''), 10) || 1;
      playQuickSoundSlot(slotNum - 1);
      break;
    }

    case 'create_clip':
      try {
        const res = await fetch('/api/streamer/clip', { method: 'POST' });
        const d = await res.json();
        if (d.ok) {
          showToast('🎬 Sofort-Clip erfolgreich erstellt!', '#10b981');
        } else {
          showToast(d.error || 'Clip fehlgeschlagen (Ist der Stream live?)', '#ef4444');
        }
      } catch (err) {
        showToast('Clip fehlgeschlagen', '#ef4444');
      }
      break;

    case 'stream_marker':
      try {
        const res = await fetch('/api/streamer/marker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ description: 'In-Game Highlight Hotkey' })
        });
        const d = await res.json();
        if (d.ok) showToast('📍 Highlight-Marker erfolgreich gesetzt!', '#06b6d4');
        else showToast(d.error || 'Marker fehlgeschlagen', '#ef4444');
      } catch (err) {
        showToast('Marker fehlgeschlagen', '#ef4444');
      }
      break;
  }
}

async function cycleVoicePreset(direction = 1) {
  if (!vcPresetsList || vcPresetsList.length === 0) {
    await loadVoicePresets();
  }
  const cards = Array.from(document.querySelectorAll('#vcPresetsGrid .voice-card'));
  if (cards.length === 0) return;
  const activeIdx = cards.findIndex((c) => c.classList.contains('active'));
  let nextIdx = 0;
  if (activeIdx !== -1) {
    nextIdx = (activeIdx + direction + cards.length) % cards.length;
  }
  const targetCard = cards[nextIdx];
  const actBtn = targetCard.querySelector('.voice-btn-activate');
  if (actBtn) actBtn.click();
  else targetCard.click();
}

function playQuickSoundSlot(slotIndex = 0) {
  const quickSlots = Array.isArray(window.__sbQuickSlots) ? window.__sbQuickSlots : [];
  if (quickSlots[slotIndex] && window.soundEngine) {
    window.soundEngine.playSound(quickSlots[slotIndex]);
    showToast(`🔔 Soundboard Slot ${slotIndex + 1}: ${quickSlots[slotIndex].name || 'Sound'}`, '#eab308');
    return;
  }
  const soundCards = Array.from(document.querySelectorAll('.sound-card'));
  if (soundCards.length > slotIndex) {
    soundCards[slotIndex].click();
    const title = soundCards[slotIndex].querySelector('.sound-card-name')?.textContent || `Sound ${slotIndex + 1}`;
    showToast(`🔔 Soundboard Slot ${slotIndex + 1}: ${title}`, '#eab308');
  } else {
    showToast(`🔔 Soundboard Slot ${slotIndex + 1} ist leer`, '#eab308');
  }
}

let isOverlayOpenState = false;
function updateOverlayButtonUI(isOpen) {
  isOverlayOpenState = Boolean(isOpen);
  const topBtn = document.getElementById('toggleOverlayBtn');
  if (topBtn) {
    topBtn.textContent = isOverlayOpenState ? '✕ Overlay schließen' : '💬 Overlay öffnen';
    topBtn.classList.toggle('overlay-open-active', isOverlayOpenState);
    topBtn.title = isOverlayOpenState
      ? 'Transparentes Chat-Overlay schließen'
      : 'Transparentes Chat-Overlay über dem Spiel öffnen';
  }
  const btn2 = document.getElementById('openOverlayBtn2');
  if (btn2) {
    btn2.textContent = isOverlayOpenState
      ? '✕ Chat-Overlay schließen'
      : '💬 Chat-Overlay öffnen / schließen';
    btn2.classList.toggle('overlay-open-active', isOverlayOpenState);
  }
  const quickBtn = document.getElementById('openOverlayQuickBtn');
  if (quickBtn) {
    quickBtn.textContent = isOverlayOpenState ? '✕ Overlay schließen' : '💬 Chat-Overlay';
    quickBtn.classList.toggle('overlay-open-active', isOverlayOpenState);
  }
}

async function toggleOverlayWindow() {
  try {
    const res = await fetch('/api/overlay/toggle', { method: 'POST' });
    const data = await res.json();
    if (data && typeof data.open === 'boolean') {
      updateOverlayButtonUI(data.open);
      showToast(data.open ? '💬 Chat-Overlay geöffnet!' : '✕ Chat-Overlay geschlossen', data.open ? '#00f5d4' : '#94a3b8');
    }
  } catch (e) {
    showToast('Fehler beim Umschalten des Overlays', '#ef4444');
  }
}

// BIND ALL UI CONTROLS
function bindUIEvents() {
  // Channel connect
  document.getElementById('connectBtn').addEventListener('click', () => {
    connectToChannel(document.getElementById('channelInput').value);
  });
  document.getElementById('channelInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') connectToChannel(e.target.value);
  });
  document.getElementById('saveFavBtn').addEventListener('click', () => {
    const ch = cleanChannelInput(document.getElementById('channelInput').value);
    if (!ch) return;
    const favs = Array.isArray(settings.favoriteChannels) ? settings.favoriteChannels : [];
    if (!favs.includes(ch)) {
      const next = [...favs, ch];
      saveSettingsPatch({ favoriteChannels: next }, true);
      renderFavorites(next);
      showToast(`⭐ #${ch} als Favorit gespeichert!`);
    }
  });

  // Followed Channels & Radar Events
  const searchFollowed = document.getElementById('followedSearchInput');
  if (searchFollowed) {
    searchFollowed.addEventListener('input', (e) => {
      followedSearchQuery = e.target.value;
      renderFollowedChannels();
    });
  }

  document.querySelectorAll('#followedFilterPills .filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#followedFilterPills .filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      currentFollowedFilter = pill.dataset.filter || 'all';
      renderFollowedChannels();
    });
  });

  const addFollowedBtn = document.getElementById('followedAddChannelBtn');
  const addFollowedInput = document.getElementById('followedAddChannelInput');
  const handleAddFollowed = async () => {
    if (!addFollowedInput) return;
    const val = cleanChannelInput(addFollowedInput.value);
    if (!val) return;
    addFollowedInput.value = '';
    await toggleChannelFavorite(val, false);
    await loadFollowedChannels(true);
  };
  if (addFollowedBtn) addFollowedBtn.addEventListener('click', handleAddFollowed);
  if (addFollowedInput) {
    addFollowedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleAddFollowed();
    });
  }

  const btnRefreshFollowed = document.getElementById('btnRefreshFollowedChannels');
  if (btnRefreshFollowed) {
    btnRefreshFollowed.addEventListener('click', async () => {
      btnRefreshFollowed.classList.add('spinning');
      await loadFollowedChannels(true);
      setTimeout(() => btnRefreshFollowed.classList.remove('spinning'), 500);
      showToast('Live-Status aktualisiert!');
    });
  }

  // Topbar quick actions
  document.getElementById('quickPopupToggleBtn').addEventListener('click', () => {
    const next = !(settings.popupEnabled !== false);
    document.getElementById('popupEnabledToggle').checked = next;
    saveSettingsPatch({ popupEnabled: next }, true);
    showToast(next ? '🔔 Bildschirm-Popups aktiviert' : '🔕 Bildschirm-Popups deaktiviert');
  });

  const toggleOverlay = () => toggleOverlayWindow();
  document.getElementById('toggleOverlayBtn').addEventListener('click', toggleOverlay);
  document.getElementById('openOverlayBtn2').addEventListener('click', toggleOverlay);

  // Stream PiP Popup Button (Topbar)
  const topbarStreamPopupBtn = document.getElementById('topbarStreamPopupBtn');
  if (topbarStreamPopupBtn) {
    topbarStreamPopupBtn.addEventListener('click', () => {
      toggleStreamPopup(settings.activeChatTab || settings.channel);
    });
  }

  // Topbar Add Chat Tab Button
  const topbarAddTabBtn = document.getElementById('topbarAddChatTabBtn');
  if (topbarAddTabBtn) {
    topbarAddTabBtn.addEventListener('click', () => {
      const modal = document.getElementById('addTabModal');
      if (modal) {
        modal.style.display = 'flex';
        const input = document.getElementById('newTabChannelInput');
        if (input) {
          input.value = '';
          input.focus();
        }
      }
    });
  }

  // Voice & Audio (Dual-Scope aware: 'own' saves to Own Stream, 'watch' saves to Watched Channels!)
  document.getElementById('ttsEnabledToggle').addEventListener('change', (e) => {
    saveScopedPatch({ ttsEnabled: e.target.checked }, true);
    updateChatTabTtsButtonUI();
  });
  document.getElementById('ttsOwnChannelOnlyToggle')?.addEventListener('change', (e) => {
    settings.ttsOwnChannelOnly = e.target.checked;
    saveSettingsPatch({ ttsOwnChannelOnly: e.target.checked }, true);
    updateChatTabTtsButtonUI();
  });
  document.getElementById('voiceSelect').addEventListener('change', (e) => saveScopedPatch({ voice: e.target.value }, true));
  document.getElementById('volumeSlider').addEventListener('input', (e) => {
    document.getElementById('volumeVal').textContent = `${e.target.value}%`;
    saveScopedPatch({ volume: Number(e.target.value) });
  });
  document.getElementById('rateSlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('rateVal').textContent = `${v >= 0 ? '+' : ''}${v}%`;
    saveScopedPatch({ rate: v });
  });
  document.getElementById('pitchSlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('pitchVal').textContent = `${v >= 0 ? '+' : ''}${v} Hz`;
    saveScopedPatch({ pitch: v });
  });
  document.getElementById('audioDeviceSelect').addEventListener('change', (e) => {
    const val = e.target.value;
    const discordSink = settings.discordAudioDeviceId || '';
    if (val && discordSink && val === discordSink) {
      showToast('⚠️ Dieses Gerät ist dein Discord-Kabel! Für TTS bitte dein Headset wählen.', '#ef4444');
      e.target.value = 'default';
      saveScopedPatch({ audioDeviceId: 'default' }, true);
      return;
    }
    saveScopedPatch({ audioDeviceId: val }, true);
  });
  document.getElementById('refreshAudioBtn').addEventListener('click', () => loadAudioDevices(true));
  document.getElementById('readUsernameToggle').addEventListener('change', (e) => saveScopedPatch({ readUsername: e.target.checked }, true));
  document.getElementById('usernameTemplateInput').addEventListener('input', (e) => saveScopedPatch({ usernameTemplate: e.target.value }));

  // Reconnect Own Channel quick button inside "Mein eigener Stream -> TTS"
  document.getElementById('btnReconnectOwnChannel')?.addEventListener('click', () => {
    const own = getOwnChannelName();
    if (!own) return showToast('Bitte zuerst unter Studio → Twitch Login anmelden.', '#f59e0b');
    const joined = (Array.isArray(settings.joinedChannels) ? settings.joinedChannels : []).map((c) => cleanChannelInput(c));
    if (joined.includes(own)) switchChatTab(own);
    else if (typeof joinChannelTab === 'function') joinChannelTab(own);
    showToast(`Mein eigener Kanal #${own} aktiviert!`, '#10b981');
  });

  // Foreign Mod Channel selector inside "SCHAUEN -> Mod"
  const watchModSel = document.getElementById('watchModChannelSelect');
  const watchModInp = document.getElementById('watchModCustomChannelInput');
  const watchModApply = document.getElementById('watchModApplyChannelBtn');
  const applyWatchModTarget = (rawCh) => {
    const cl = cleanChannelInput(rawCh);
    if (!cl) return showToast('Bitte einen gültigen Twitch-Kanalnamen eingeben.', '#f59e0b');
    saveScopedPatch({ modTargetChannel: cl }, true, 'watch');
    populateWatchModChannelSelect();
    if (window.modernStudio && typeof window.modernStudio.refreshNav === 'function') {
      window.modernStudio.refreshNav();
    }
    showToast(`Mod-Zielkanal gesetzt: #${cl}`, '#10b981');
  };
  watchModSel?.addEventListener('change', () => {
    if (watchModSel.value) applyWatchModTarget(watchModSel.value);
  });
  watchModApply?.addEventListener('click', () => {
    const target = (watchModInp && watchModInp.value.trim()) || (watchModSel && watchModSel.value) || '';
    if (target) {
      applyWatchModTarget(target);
      if (watchModInp) watchModInp.value = '';
    }
  });

  // Test TTS & Popup
  const playTestVoice = () => {
    const txt = document.getElementById('customTestTextInput').value || 'Hallo! Die Sprachausgabe funktioniert super!';
    enqueueTTS(txt, 'System');
  };
  document.getElementById('playCustomTestBtn').addEventListener('click', playTestVoice);
  document.getElementById('testTtsQuickBtn').addEventListener('click', playTestVoice);

  const triggerTestPopup = async () => {
    await fetch('/api/popup/test', { method: 'POST' });
    showToast('✨ Test-Popup auf dem Bildschirm angezeigt!');
  };
  document.getElementById('triggerPopupTestBtn').addEventListener('click', triggerTestPopup);
  document.getElementById('testPopupQuickBtn').addEventListener('click', triggerTestPopup);

  // Popup Settings & 9-Zone Grid & Interactive Mouse Drag
  document.getElementById('popupEnabledToggle').addEventListener('change', (e) => saveSettingsPatch({ popupEnabled: e.target.checked }, true));
  document.querySelectorAll('#popupPosGrid .pos-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      document.querySelectorAll('#popupPosGrid .pos-cell').forEach((c) => c.classList.remove('active'));
      cell.classList.add('active');
      saveSettingsPatch({ popupPosition: cell.dataset.pos, popupUseCustomPos: false }, true);
      triggerTestPopup();
    });
  });

  document.getElementById('startPopupDragBtn').addEventListener('click', async () => {
    await fetch('/api/popup/drag-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true })
    });
    showToast('🖐️ Ziehe die lila Popup-Box auf deinem Bildschirm an deinen Wunsch-Ort!', '#00f5d4');
  });

  document.getElementById('popupDisplaySelect').addEventListener('change', (e) => saveSettingsPatch({ popupDisplayIndex: Number(e.target.value) }, true));
  document.getElementById('popupWidthInput').addEventListener('change', (e) => saveSettingsPatch({ popupWidth: Number(e.target.value) }, true));
  const popupHeightEl = document.getElementById('popupHeightInput');
  if (popupHeightEl) {
    popupHeightEl.addEventListener('change', (e) => saveSettingsPatch({ popupHeight: Number(e.target.value) || 560 }, true));
  }

  const applyPopupSize = (w, h) => {
    const wEl = document.getElementById('popupWidthInput');
    const hEl = document.getElementById('popupHeightInput');
    if (wEl) wEl.value = w;
    if (hEl) hEl.value = h;
    saveSettingsPatch({ popupWidth: w, popupHeight: h }, true);
    showToast(`📐 Popup-Größe: ${w} × ${h} px`, '#00f5d4');
  };
  const pBtnS = document.getElementById('popupPresetSBtn');
  if (pBtnS) pBtnS.addEventListener('click', () => applyPopupSize(320, 440));
  const pBtnM = document.getElementById('popupPresetMBtn');
  if (pBtnM) pBtnM.addEventListener('click', () => applyPopupSize(410, 560));
  const pBtnL = document.getElementById('popupPresetLBtn');
  if (pBtnL) pBtnL.addEventListener('click', () => applyPopupSize(520, 700));
  const pBtnXL = document.getElementById('popupPresetXLBtn');
  if (pBtnXL) pBtnXL.addEventListener('click', () => applyPopupSize(640, 840));
  document.getElementById('popupOffsetXInput').addEventListener('change', (e) => saveSettingsPatch({ popupOffsetX: Number(e.target.value), popupUseCustomPos: false }, true));
  document.getElementById('popupOffsetYInput').addEventListener('change', (e) => saveSettingsPatch({ popupOffsetY: Number(e.target.value), popupUseCustomPos: false }, true));
  document.getElementById('popupStyleSelect').addEventListener('change', (e) => saveSettingsPatch({ popupStyle: e.target.value }, true));
  document.getElementById('popupAnimationSelect').addEventListener('change', (e) => saveSettingsPatch({ popupAnimation: e.target.value }, true));
  document.getElementById('popupBgColorInput').addEventListener('input', (e) => saveSettingsPatch({ popupBgColor: e.target.value }));
  document.getElementById('popupBgColor2Input').addEventListener('input', (e) => saveSettingsPatch({ popupBgColor2: e.target.value }));
  document.getElementById('popupBorderColorInput').addEventListener('input', (e) => saveSettingsPatch({ popupBorderColor: e.target.value }));

  document.getElementById('popupBgOpacitySlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('popupBgOpacityVal').textContent = v <= 5 ? '0% (100% Unsichtbar)' : `${v}%`;
    saveSettingsPatch({ popupBgOpacity: v });
  });
  document.getElementById('popupBorderWidthSlider').addEventListener('input', (e) => {
    document.getElementById('popupBorderWidthVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ popupBorderWidth: Number(e.target.value) });
  });
  document.getElementById('popupGlowStrengthSlider').addEventListener('input', (e) => {
    document.getElementById('popupGlowStrengthVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ popupGlowStrength: Number(e.target.value) });
  });
  document.getElementById('popupBorderRadiusSlider').addEventListener('input', (e) => {
    document.getElementById('popupBorderRadiusVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ popupBorderRadius: Number(e.target.value) });
  });

  document.getElementById('popupFontSizeInput').addEventListener('change', (e) => saveSettingsPatch({ popupFontSize: Number(e.target.value) }, true));
  document.getElementById('popupDurationInput').addEventListener('change',e=>{
    const seconds=Math.round(Math.max(2,Math.min(120,Number(e.target.value)||7)));e.target.value=seconds;saveSettingsPatch({popupDuration:seconds},true);
  });
  document.getElementById('popupMaxCountInput').addEventListener('change', (e) => saveSettingsPatch({ popupMaxCount: Number(e.target.value) }, true));

  document.getElementById('popupUseGradientToggle').addEventListener('change', (e) => saveSettingsPatch({ popupUseGradient: e.target.checked }, true));
  document.getElementById('popupUseUserColorBorderToggle').addEventListener('change', (e) => saveSettingsPatch({ popupUseUserColorBorder: e.target.checked }, true));
  document.getElementById('popupShowAvatarToggle').addEventListener('change', (e) => saveSettingsPatch({ popupShowAvatar: e.target.checked }, true));
  document.getElementById('popupShowBadgesToggle').addEventListener('change', (e) => saveSettingsPatch({ popupShowBadges: e.target.checked }, true));
  document.getElementById('popupShowTimerBarToggle').addEventListener('change', (e) => saveSettingsPatch({ popupShowTimerBar: e.target.checked }, true));
  document.getElementById('popupClickThroughToggle').addEventListener('change', (e) => saveSettingsPatch({ popupClickThrough: e.target.checked }, true));
  document.getElementById('popupSoundEnabledToggle').addEventListener('change', (e) => saveSettingsPatch({ popupSoundEnabled: e.target.checked }, true));
  document.getElementById('popupSoundTypeSelect').addEventListener('change',e=>saveSettingsPatch({popupSoundType:e.target.value},true));
  document.getElementById('popupSoundVolumeSlider').addEventListener('input',e=>{
    document.getElementById('popupSoundVolumeValue').textContent=`${e.target.value} %`;
    saveSettingsPatch({popupSoundVolume:Number(e.target.value)});
  });
  const popupSoundPreview=new MessageSoundPlayer({settings:()=>({...settings,audioDeviceId:'default'}),failed:message=>showToast(message,'#ef4444')});
  document.getElementById('testPopupSoundBtn').addEventListener('click',()=>{
    if(Number(settings.popupSoundVolume??40)===0){showToast('Der Ton ist stumm. Erhöhe zum Probehören die Ton-Lautstärke.','#f59e0b');return;}
    popupSoundPreview.play({preview:true});
  });
  window.addEventListener('beforeunload',()=>popupSoundPreview.stop());

  // Overlay & Invisible Frame Controls
  document.getElementById('presetGhostOverlayBtn').addEventListener('click', () => {
    const ghostPatch = {
      overlayTopbarMode: 'hover',
      overlayBgOpacity: 0,
      overlayOuterBorderWidth: 0,
      overlayOuterGlow: 0,
      overlayBubbleBgOpacity: 0,
      overlayBubbleBorderWidth: 0,
      overlayTextShadow: 'strong'
    };
    populateSettingsUI({ ...settings, ...ghostPatch });
    saveSettingsPatch(ghostPatch, true);
    showToast('👻 Geister-Modus aktiviert: Fenster-Rahmen & Sprechblasen-Kästen sind jetzt 100% unsichtbar!', '#00f5d4');
  });

  document.getElementById('overlayTopbarModeSelect').addEventListener('change', (e) => saveSettingsPatch({ overlayTopbarMode: e.target.value }, true));
  document.getElementById('overlayBgOpacitySlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('overlayBgOpacityVal').textContent = v <= 5 ? '0% (100% Unsichtbar)' : `${v}%`;
    saveSettingsPatch({ overlayBgOpacity: v });
  });
  document.getElementById('overlayOuterBorderWidthSlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('overlayOuterBorderWidthVal').textContent = v === 0 ? '0 px (Unsichtbar)' : `${v} px`;
    saveSettingsPatch({ overlayOuterBorderWidth: v });
  });
  document.getElementById('overlayBgColorInput').addEventListener('input', (e) => saveSettingsPatch({ overlayBgColor: e.target.value }));
  document.getElementById('overlayOuterBorderColorInput').addEventListener('input', (e) => saveSettingsPatch({ overlayOuterBorderColor: e.target.value }));
  document.getElementById('overlayOuterGlowSlider').addEventListener('input', (e) => {
    document.getElementById('overlayOuterGlowVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ overlayOuterGlow: Number(e.target.value) });
  });
  document.getElementById('overlayWidthInput').addEventListener('change', (e) => saveSettingsPatch({ overlayWidth: Number(e.target.value) }, true));
  document.getElementById('overlayHeightInput').addEventListener('change', (e) => saveSettingsPatch({ overlayHeight: Number(e.target.value) }, true));
  document.getElementById('overlayAlwaysOnTopToggle').addEventListener('change', (e) => saveSettingsPatch({ overlayAlwaysOnTop: e.target.checked }, true));
  document.getElementById('overlayClickThroughToggle').addEventListener('change', (e) => saveSettingsPatch({ overlayClickThrough: e.target.checked }, true));

  document.getElementById('overlayBubbleBgOpacitySlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('overlayBubbleBgOpacityVal').textContent = v <= 5 ? '0% (Nur Schrift - Keine Box!)' : `${v}%`;
    saveSettingsPatch({ overlayBubbleBgOpacity: v });
  });
  document.getElementById('overlayBubbleBorderWidthSlider').addEventListener('input', (e) => {
    document.getElementById('overlayBubbleBorderWidthVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ overlayBubbleBorderWidth: Number(e.target.value) });
  });
  document.getElementById('overlayBubbleBgColorInput').addEventListener('input', (e) => saveSettingsPatch({ overlayBubbleBgColor: e.target.value }));
  document.getElementById('overlayBubbleBorderColorInput').addEventListener('input', (e) => saveSettingsPatch({ overlayBubbleBorderColor: e.target.value }));
  document.getElementById('overlayTextColorInput').addEventListener('input', (e) => saveSettingsPatch({ overlayTextColor: e.target.value }));
  document.getElementById('overlayFontSizeInput').addEventListener('change', (e) => saveSettingsPatch({ overlayFontSize: Number(e.target.value) }, true));
  document.getElementById('overlayTextShadowSelect').addEventListener('change', (e) => saveSettingsPatch({ overlayTextShadow: e.target.value }, true));
  document.getElementById('overlayAutoHideInput').addEventListener('change', (e) => saveSettingsPatch({ overlayAutoHide: Number(e.target.value) }, true));
  document.getElementById('overlayDirectionSelect').addEventListener('change', (e) => saveSettingsPatch({ overlayDirection: e.target.value }, true));
  document.getElementById('overlayAnimationSelect').addEventListener('change', (e) => saveSettingsPatch({ overlayAnimation: e.target.value }, true));
  document.getElementById('overlayBubbleUseUserColorToggle').addEventListener('change', (e) => saveSettingsPatch({ overlayBubbleUseUserColor: e.target.checked }, true));
  document.getElementById('overlayShowBadgesToggle').addEventListener('change', (e) => saveSettingsPatch({ overlayShowBadges: e.target.checked }, true));
  document.getElementById('overlayShowTimestampToggle').addEventListener('change', (e) => saveSettingsPatch({ overlayShowTimestamp: e.target.checked }, true));
  document.getElementById('overlayShowTranslationToggle').addEventListener('change', (e) => saveSettingsPatch({ overlayShowTranslation: e.target.checked }, true));

  document.getElementById('copyObsUrlBtn').addEventListener('click', () => {
    const inp = document.getElementById('obsOverlayUrlInput');
    navigator.clipboard.writeText(inp.value);
    showToast('📋 OBS Overlay-URL kopiert!');
  });

  // 1-Click Direct OAuth Window Login (Opens official Twitch activation right inside the app window!)
  const directWinBtn = document.getElementById('startDirectWindowAuthBtn');
  if (directWinBtn) {
    directWinBtn.addEventListener('click', async () => {
      try {
        directWinBtn.disabled = true;
        const origTxt = directWinBtn.textContent;
        directWinBtn.textContent = '⏳ Öffne Twitch-Autorisierung im Fenster...';
        const res = await fetch('/api/auth/device-start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ useInAppWindow: true, directOAuth: true })
        });
        const data = await res.json();
        directWinBtn.disabled = false;
        directWinBtn.textContent = origTxt;
        if (data && (data.ok || data.success)) {
          lastDeviceVerificationUri = data.verificationUri || data.activateUrl;
          const codeEl = document.getElementById('deviceUserCodeDisplay');
          const boxEl = document.getElementById('deviceFlowBox');
          if (codeEl && data.userCode) codeEl.textContent = data.userCode;
          if (boxEl && data.userCode) boxEl.style.display = 'flex';
          showToast('🪟 Twitch-Fenster geöffnet! Klicke dort einfach auf Aktivieren / Autorisieren.', '#00f5d4');
        } else {
          showToast((data && data.error) || 'Fehler beim Öffnen des Login-Fensters', '#ef4444');
        }
      } catch (e) {
        directWinBtn.disabled = false;
        directWinBtn.textContent = '🪟 1-Klick OAuth-Autorisierung im Fenster';
        showToast('Fehler beim Öffnen des Login-Fensters: ' + e.message, '#ef4444');
      }
    });
  }

  // 1-Click Twitch Official Browser Login (Device Code Flow - Google Compatible!)
  document.getElementById('startBrowserAuthBtn').addEventListener('click', async () => {
    try {
      const btn = document.getElementById('startBrowserAuthBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Öffne Twitch-Aktivierung im Browser...';
      const res = await fetch('/api/auth/device-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useInAppWindow: false })
      });
      const data = await res.json();
      btn.disabled = false;
      btn.textContent = '🌐 Im Standard-Browser autorisieren (Aktivierungs-Code)';
      if (data.ok || data.success) {
        lastDeviceVerificationUri = data.verificationUri || data.activateUrl;
        document.getElementById('deviceUserCodeDisplay').textContent = data.userCode;
        document.getElementById('deviceFlowBox').style.display = 'flex';
        showToast('🌐 Browser geöffnet! Klicke dort einfach auf Aktivieren / Autorisieren.', '#00f5d4');
      } else {
        showToast(data.error || 'Fehler beim Starten des Browser-Logins', '#ef4444');
      }
    } catch (e) {
      const btn = document.getElementById('startBrowserAuthBtn');
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🌐 Im Standard-Browser autorisieren (Aktivierungs-Code)';
      }
      showToast('Login-Start fehlgeschlagen: ' + e.message, '#ef4444');
    }
  });

  document.getElementById('reopenDeviceUrlBtn').addEventListener('click', async () => {
    const res = await fetch('/api/auth/device-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useInAppWindow: false })
    });
    const data = await res.json().catch(() => ({}));
    if (data && data.userCode) {
      document.getElementById('deviceUserCodeDisplay').textContent = data.userCode;
      document.getElementById('deviceFlowBox').style.display = 'flex';
    }
  });

  document.getElementById('openInAppChromeBtn').addEventListener('click', async () => {
    const res = await fetch('/api/auth/device-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useInAppWindow: true })
    });
    const data = await res.json().catch(() => ({}));
    if (data && data.userCode) {
      document.getElementById('deviceUserCodeDisplay').textContent = data.userCode;
      document.getElementById('deviceFlowBox').style.display = 'flex';
    }
  });

  document.getElementById('saveManualAuthBtn').addEventListener('click', async () => {
    const u = document.getElementById('authUsernameInput').value.trim();
    const t = document.getElementById('authTokenInput').value.trim();
    if (!u && !t) {
      return showToast('Bitte OAuth-Token oder Twitch-Benutzernamen eingeben!', '#f59e0b');
    }
    try {
      const res = await fetch('/api/auth/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, token: t })
      });
      const data = await res.json();
      if (data && data.valid) {
        settings.authUsername = data.login || u;
        settings.authDisplayName = data.displayName || data.login || u;
        if (data.avatarUrl) settings.authAvatarUrl = data.avatarUrl;
        if (data.followerCount !== undefined) settings.authFollowerCount = data.followerCount;
        settings.authOAuthToken = t || 'manual_user';
        updateAuthProfileUI();
        loadFollowedChannels(true);
        showToast(`🎉 Erfolgreich angemeldet als @${settings.authDisplayName}!`, '#10b981');
      } else {
        showToast((data && data.error) || 'Token konnte nicht verifiziert werden', '#ef4444');
      }
    } catch (err) {
      showToast('Fehler beim Prüfen der Zugangsdaten', '#ef4444');
    }
  });

  document.getElementById('logoutTwitchBtn').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    settings.authUsername = '';
    settings.authDisplayName = '';
    settings.authOAuthToken = '';
    updateAuthProfileUI();
    showToast('Abgemeldet');
  });

  // Filters & Translator
  const rolesFilterSel = document.getElementById('ttsAllowedRolesSelect');
  if (rolesFilterSel) {
    rolesFilterSel.addEventListener('change', (e) => {
      saveSettingsPatch({ ttsAllowedRoles: e.target.value }, true);
      const other = document.getElementById('botTtsAllowedRolesSelect');
      if (other) other.value = e.target.value;
    });
  }
  document.getElementById('minLengthInput').addEventListener('change', (e) => saveSettingsPatch({ minLength: Number(e.target.value) }, true));
  document.getElementById('maxLengthInput').addEventListener('change', (e) => saveSettingsPatch({ maxLength: Number(e.target.value) }, true));
  document.getElementById('userCooldownInput').addEventListener('change', (e) => saveSettingsPatch({ userCooldownSeconds: Number(e.target.value) }, true));
  document.getElementById('filterCommandsToggle').addEventListener('change', (e) => saveSettingsPatch({ filterCommands: e.target.checked }, true));
  document.getElementById('filterBotsToggle').addEventListener('change', (e) => saveSettingsPatch({ filterBots: e.target.checked }, true));
  document.getElementById('replaceLinksToggle').addEventListener('change', (e) => saveSettingsPatch({ replaceLinks: e.target.checked }, true));
  document.getElementById('limitRepeatedCharsToggle').addEventListener('change', (e) => saveSettingsPatch({ limitRepeatedChars: e.target.checked }, true));

  document.getElementById('blockedWordsInput').addEventListener('change', (e) => {
    const arr = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
    saveSettingsPatch({ blockedWords: arr }, true);
  });
  document.getElementById('mutedUsersInput').addEventListener('change', (e) => {
    const arr = e.target.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    saveSettingsPatch({ mutedUsers: arr }, true);
  });

  document.getElementById('translateEnabledToggle').addEventListener('change', (e) => saveSettingsPatch({ translateEnabled: e.target.checked }, true));
  document.getElementById('targetLanguageSelect').addEventListener('change', (e) => saveSettingsPatch({ targetLanguage: e.target.value }, true));
  document.getElementById('ignoredLanguagesInput').addEventListener('change', (e) => {
    const arr = e.target.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    saveSettingsPatch({ ignoredLanguages: arr }, true);
  });

  // Queue controls
  document.getElementById('pauseTtsBtn').addEventListener('click', () => {
    isPaused = !isPaused;
    const pBtn = document.getElementById('pauseTtsBtn');
    if (document.body.classList.contains('ui-modern')) {
      pBtn.innerHTML = isPaused
        ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
        : `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
    } else {
      pBtn.textContent = isPaused ? '▶️' : '⏸️';
    }
    if (!isPaused) processTTSQueue();
  });
  document.getElementById('skipTtsBtn').addEventListener('click', () => {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.dispatchEvent(new Event('ended'));
    }
    window.speechSynthesis.cancel();
  });
  document.getElementById('clearTtsBtn').addEventListener('click', () => {
    ttsQueue = [];
    updateQueueUI();
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.dispatchEvent(new Event('ended'));
    }
    window.speechSynthesis.cancel();
  });

  // Live Chat Search Filter
  document.getElementById('chatSearchInput').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('#liveChatList .chat-item').forEach((item) => {
      const match = !q || item.dataset.username.includes(q) || item.dataset.text.includes(q);
      item.style.display = match ? 'flex' : 'none';
    });
  });

  // Sidebar Toggle Button
  const toggleSidebarBtn = document.getElementById('toggleSidebarBtn');
  if (toggleSidebarBtn) {
    toggleSidebarBtn.addEventListener('click', () => {
      const sb = document.getElementById('appSidebar');
      if (sb) {
        const isCollapsed = sb.classList.toggle('collapsed');
        saveSettingsPatch({ sidebarCollapsed: isCollapsed }, true);
      }
    });
  }

  // Setup Hotkey Recorders
  setupHotkeyRecorders();

  // Live Chat Send Form, Message History & TAB Autocompletion
  const sendChatInput = document.getElementById('sendChatInput');
  const chatHistory = [];
  let historyIndex = -1;
  let historyDraft = '';

  const CHAT_COMMAND_SUGGESTIONS = [
    '!airhorn', '!bruh', '!fail', '!sheesh', '!siu', '!papatastisch',
    '!emotional', '!egal', '!marceldavis', '!kranplaetze', '!tanzverbot',
    '!bodenlos', '!digga', '!sus', '!alarm', '!quack', '!boing', '!fart',
    '!laugh', '!wow', '!yeet', '!buzzer', '!cash', '!win', '!gg', '!drama',
    '!siren', '!clap', '!ding', '!drumroll', '!coin', '!levelup', '!laser',
    '!jump', '!gameover', '!discord', '!dc', '!socials', '!streamer', '!tts', '!yt', '!help'
  ];

  let tabCompletionMatches = [];
  let tabCompletionIndex = 0;
  let tabPrefix = '';
  let tabWordStart = 0;

  if (sendChatInput) {
    sendChatInput.addEventListener('keydown', (e) => {
      // 1. History Navigation (ArrowUp / ArrowDown)
      if (e.key === 'ArrowUp') {
        if (chatHistory.length > 0) {
          e.preventDefault();
          if (historyIndex === -1) {
            historyDraft = sendChatInput.value;
            historyIndex = 0;
          } else if (historyIndex < chatHistory.length - 1) {
            historyIndex++;
          }
          sendChatInput.value = chatHistory[historyIndex];
          setTimeout(() => sendChatInput.setSelectionRange(sendChatInput.value.length, sendChatInput.value.length), 0);
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        if (historyIndex !== -1) {
          e.preventDefault();
          if (historyIndex > 0) {
            historyIndex--;
            sendChatInput.value = chatHistory[historyIndex];
          } else {
            historyIndex = -1;
            sendChatInput.value = historyDraft;
          }
          setTimeout(() => sendChatInput.setSelectionRange(sendChatInput.value.length, sendChatInput.value.length), 0);
        }
        return;
      }

      // 2. TAB Autocompletion
      if (e.key === 'Tab') {
        e.preventDefault();
        const text = sendChatInput.value;
        const cursorPos = sendChatInput.selectionStart;

        const leftOfCursor = text.slice(0, cursorPos);
        const lastSpace = leftOfCursor.lastIndexOf(' ');
        const currentWordStart = lastSpace === -1 ? 0 : lastSpace + 1;
        const currentWord = leftOfCursor.slice(currentWordStart);

        if (!currentWord) return;

        if (tabCompletionMatches.length === 0 || tabWordStart !== currentWordStart || !currentWord.toLowerCase().startsWith(tabPrefix.toLowerCase())) {
          tabPrefix = currentWord;
          tabWordStart = currentWordStart;
          tabCompletionIndex = 0;

          let pool = [];
          if (tabPrefix.startsWith('!')) {
            pool = CHAT_COMMAND_SUGGESTIONS;
          } else {
            const chatters = Array.from(document.querySelectorAll('#liveChatList .chat-author'))
              .map((el) => el.textContent.trim().replace(/^[@:]+/, ''))
              .filter(Boolean);
            const uniqueChatters = Array.from(new Set(chatters));
            pool = tabPrefix.startsWith('@')
              ? uniqueChatters.map((u) => '@' + u)
              : uniqueChatters;
          }

          tabCompletionMatches = pool.filter((item) =>
            item.toLowerCase().startsWith(tabPrefix.toLowerCase())
          );
        }

        if (tabCompletionMatches.length > 0) {
          const match = tabCompletionMatches[tabCompletionIndex % tabCompletionMatches.length];
          tabCompletionIndex++;
          const before = text.slice(0, tabWordStart);
          const after = text.slice(cursorPos);
          sendChatInput.value = before + match + (after.startsWith(' ') ? '' : ' ') + after;
          const newPos = (before + match + ' ').length;
          sendChatInput.setSelectionRange(newPos, newPos);
        }
        return;
      }

      // Reset TAB completion state on any typing
      if (e.key !== 'Shift') {
        tabCompletionMatches = [];
        tabCompletionIndex = 0;
      }
    });
  }

  document.getElementById('sendChatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('sendChatInput');
    const message = inp.value.trim();
    if (!message) return;

    chatHistory.unshift(message);
    if (chatHistory.length > 50) chatHistory.pop();
    historyIndex = -1;
    historyDraft = '';

    inp.value = '';
    const activeTargetCh = cleanChannelInput(settings.activeChatTab || settings.channel || '');
    const res = await fetch('/api/chat/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        channel: (activeTargetCh && activeTargetCh !== 'all') ? activeTargetCh : ''
      })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Nachricht konnte nicht gesendet werden', '#ef4444');
    }
  });

  // App Appearance & Theme Studio Events
  const quickTheme = document.getElementById('quickThemeSelect');
  if (quickTheme) {
    Object.entries(APP_THEMES).forEach(([id, preset]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = preset.name;
      quickTheme.appendChild(option);
    });
    quickTheme.value = settings.appTheme in APP_THEMES ? settings.appTheme : 'custom';
    quickTheme.addEventListener('change', (e) => {
      const themeId = e.target.value;
      if (APP_THEMES[themeId]) {
        const p = APP_THEMES[themeId];
        const patch = {
          appTheme: themeId,
          appPrimaryColor: p.primary,
          appAccentColor: p.accent,
          appBgColor: p.bgDark,
          appCardColor: p.bgCard,
          appTextColor: p.textMain
        };
        saveSettingsPatch(patch, true);
        populateSettingsUI({ ...settings, ...patch });
        showToast(`🎨 Theme gewechselt: ${p.name}`, p.primary);
      }
    });
  }

  document.querySelectorAll('#themePresetGrid .theme-card').forEach((card) => {
    card.addEventListener('click', () => {
      const themeId = card.dataset.themeId;
      if (APP_THEMES[themeId]) {
        const p = APP_THEMES[themeId];
        const patch = {
          appTheme: themeId,
          appPrimaryColor: p.primary,
          appAccentColor: p.accent,
          appBgColor: p.bgDark,
          appCardColor: p.bgCard,
          appTextColor: p.textMain
        };
        saveSettingsPatch(patch, true);
        populateSettingsUI({ ...settings, ...patch });
        showToast(`🎨 Theme aktiviert: ${p.name}`, p.primary);
      }
    });
  });

  const bindColor = (inputId, valId, settingKey) => {
    const inp = document.getElementById(inputId);
    const tag = document.getElementById(valId);
    if (!inp) return;
    inp.addEventListener('input', (e) => {
      const v = e.target.value;
      if (tag) tag.textContent = v.toUpperCase();
      saveSettingsPatch({ [settingKey]: v, appTheme: 'custom' });
    });
  };
  bindColor('appPrimaryColorInput', 'appPrimaryColorVal', 'appPrimaryColor');
  bindColor('appAccentColorInput', 'appAccentColorVal', 'appAccentColor');
  bindColor('appBgColorInput', 'appBgColorVal', 'appBgColor');
  bindColor('appCardColorInput', 'appCardColorVal', 'appCardColor');
  bindColor('appTextColorInput', 'appTextColorVal', 'appTextColor');

  const appFont = document.getElementById('appFontFamilySelect');
  if (appFont) appFont.addEventListener('change', (e) => saveSettingsPatch({ appFontFamily: e.target.value }, true));

  const appPattern = document.getElementById('appBgPatternSelect');
  if (appPattern) appPattern.addEventListener('change', (e) => saveSettingsPatch({ appBgPattern: e.target.value }, true));

  const appDensity = document.getElementById('appUiDensitySelect');
  if (appDensity) appDensity.addEventListener('change', (e) => saveSettingsPatch({ appUiDensity: e.target.value }, true));

  const appGlass = document.getElementById('appGlassEffectToggle');
  if (appGlass) appGlass.addEventListener('change', (e) => saveSettingsPatch({ appGlassEffect: e.target.checked }, true));

  const appRadius = document.getElementById('appBorderRadiusSlider');
  if (appRadius) appRadius.addEventListener('input', (e) => {
    document.getElementById('appBorderRadiusVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ appBorderRadius: Number(e.target.value) });
  });

  const appGlow = document.getElementById('appGlowStrengthSlider');
  if (appGlow) appGlow.addEventListener('input', (e) => {
    document.getElementById('appGlowStrengthVal').textContent = `${e.target.value} px`;
    saveSettingsPatch({ appGlowStrength: Number(e.target.value) });
  });

  const resetDesignBtn = document.getElementById('resetAppDesignBtn');
  if (resetDesignBtn) {
    resetDesignBtn.addEventListener('click', () => {
      const p = APP_THEMES.obsidian_minimal || APP_THEMES.twitch_violet;
      const themeKey = APP_THEMES.obsidian_minimal ? 'obsidian_minimal' : 'twitch_violet';
      const patch = {
        uiDesignMode: 'modern',
        appTheme: themeKey,
        appPrimaryColor: p.primary,
        appAccentColor: p.accent,
        appBgColor: p.bgDark,
        appCardColor: p.bgCard,
        appTextColor: p.textMain,
        appFontFamily: 'Plus Jakarta Sans',
        appBorderRadius: 16,
        appGlowStrength: 12,
        appBgPattern: 'solid',
        appUiDensity: 'normal',
        appGlassEffect: true,
        appRgbMode: 'off',
        appRgbBorder: false,
        appRgbScope: 'accent',
        appRgbSpeed: 4,
        appRgbIntensity: 65
      };
      saveSettingsPatch(patch, true);
      populateSettingsUI({ ...settings, ...patch });
      showToast('🔄 Design auf Standard (Clean Modern) zurückgesetzt!');
    });
  }

  // Central Sound & Audio Settings Event Listeners
  const actToggle = document.getElementById('settingsActivitySoundsToggle');
  if (actToggle) {
    actToggle.addEventListener('change', (e) => {
      syncActivitySoundState(e.target.checked);
    });
  }

  const actVolSlider = document.getElementById('settingsActivitySoundsVolumeSlider');
  if (actVolSlider) {
    actVolSlider.addEventListener('input', (e) => {
      syncActivityVolume(Number(e.target.value), false);
    });
    actVolSlider.addEventListener('change', (e) => {
      syncActivityVolume(Number(e.target.value), true);
    });
  }

  const sbVolSlider = document.getElementById('settingsSoundboardVolumeSlider');
  if (sbVolSlider) {
    sbVolSlider.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      const valBadge = document.getElementById('settingsSoundboardVolumeVal');
      if (valBadge) valBadge.textContent = `${v}%`;
      if (window.soundEngine) {
        window.soundEngine.setVolume(v / 100);
      }
      saveSettingsPatch({ soundboardVolume: v });
    });
  }

  const onSoundboardDeviceChange = (devId) => {
    if (window.soundEngine && typeof window.soundEngine.setMainSinkId === 'function') {
      window.soundEngine.setMainSinkId(devId);
    }
    const sb1 = document.getElementById('soundboardAudioDeviceSelect');
    const sb2 = document.getElementById('settingsSoundboardDeviceSelect');
    if (sb1 && sb1.value !== devId) sb1.value = devId;
    if (sb2 && sb2.value !== devId) sb2.value = devId;
    saveSettingsPatch({ soundboardAudioDeviceId: devId }, true);
  };

  const sbDeviceSel = document.getElementById('settingsSoundboardDeviceSelect');
  if (sbDeviceSel) {
    sbDeviceSel.addEventListener('change', (e) => onSoundboardDeviceChange(e.target.value));
  }
  const sbMainDeviceSel = document.getElementById('soundboardAudioDeviceSelect');
  if (sbMainDeviceSel) {
    sbMainDeviceSel.addEventListener('change', (e) => onSoundboardDeviceChange(e.target.value));
  }
  const refreshSbAudioBtn = document.getElementById('refreshSoundboardAudioBtn');
  if (refreshSbAudioBtn) {
    refreshSbAudioBtn.addEventListener('click', () => updateAudioDevicesList());
  }

  // Tray & Windows Autostart
  const bindCheck = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', (e) => saveSettingsPatch({ [key]: e.target.checked }, true));
  };
  bindCheck('closeToTrayToggle', 'closeToTray');
  bindCheck('minimizeToTrayToggle', 'minimizeToTray');
  bindCheck('autoStartWithWindowsToggle', 'autoStartWithWindows');
  bindCheck('startMinimizedToggle', 'startMinimized');

  // Chat Addons & Emotes
  bindCheck('emotes7tvToggle', 'emotes7tv');
  bindCheck('emotesBttvToggle', 'emotesBttv');
  bindCheck('emotesFfzToggle', 'emotesFfz');
  bindCheck('filterEmoteSpamToggle', 'filterEmoteSpam');
  bindCheck('ttsActiveChannelOnlyToggle', 'ttsActiveChannelOnly');

  // Stream Player Buttons (In-App & PiP)
  const toggleInAppBtn = document.getElementById('toggleInAppStreamBtn');
  if (toggleInAppBtn) {
    toggleInAppBtn.addEventListener('click', () => {
      const container = document.getElementById('inAppStreamContainer');
      const isCurrentlyOpen = container && container.style.display !== 'none' && !container.classList.contains('hidden-due-to-twitch-tab');
      const next = !isCurrentlyOpen;
      settings.showStreamInApp = next;
      updateInAppStreamState(next, settings.activeChatTab || settings.channel);
      saveSettingsPatch({ showStreamInApp: next }, true);
      showToast(next ? '📺 Live-Stream über Chat geöffnet' : 'Stream geschlossen', next ? '#00f5d4' : '#f59e0b');
    });
  }

  // Per-Tab TTS Toggle Button (Dual-Profile aware: toggles Own Stream TTS or Watched Stream TTS!)
  const toggleChatTtsBtn = document.getElementById('toggleChatTabTtsBtn');
  if (toggleChatTtsBtn) {
    toggleChatTtsBtn.addEventListener('click', () => {
      const currentTab = cleanChannelInput(settings.activeChatTab || settings.channel || 'crew_sun79');
      if (!currentTab) return;
      const scope = getScopeForChannel(currentTab);
      const prof = getActiveProfile(scope);
      let disabledList = (Array.isArray(settings.ttsDisabledChannels) ? settings.ttsDisabledChannels : []).map((c) => c.toLowerCase());

      if (!prof.ttsEnabled) {
        disabledList = disabledList.filter((c) => c !== currentTab);
        settings.ttsDisabledChannels = disabledList;
        saveScopedPatch({ ttsEnabled: true }, true, scope);
        saveSettingsPatch({ ttsDisabledChannels: disabledList }, true);
        if (window.activeStudioScope === scope) setCheck('ttsEnabledToggle', true);
        showToast(`TTS für #${currentTab} (${scope === 'own' ? 'Mein Stream' : 'Geschauter Stream'}) aktiviert!`, '#10b981');
        updateChatTabTtsButtonUI();
        return;
      }

      const idx = disabledList.indexOf(currentTab);
      if (idx >= 0) {
        disabledList.splice(idx, 1);
        showToast(`TTS für #${currentTab} aktiviert!`, '#10b981');
      } else {
        disabledList.push(currentTab);
        showToast(`TTS für #${currentTab} stummgeschaltet!`, '#ef4444');
      }
      settings.ttsDisabledChannels = disabledList;
      saveSettingsPatch({ ttsDisabledChannels: disabledList }, true);
      updateChatTabTtsButtonUI();
    });
  }

  const closeInAppBtn = document.getElementById('closeInAppStreamBtn');
  if (closeInAppBtn) {
    closeInAppBtn.addEventListener('click', () => {
      settings.showStreamInApp = false;
      updateInAppStreamState(false);
      saveSettingsPatch({ showStreamInApp: false }, true);
    });
  }

  const pipStreamBtn = document.getElementById('inAppStreamPipBtn');
  if (pipStreamBtn) {
    pipStreamBtn.addEventListener('click', async () => {
      try {
        const ch = currentInAppStreamChannel || settings.activeChatTab || settings.channel || 'crew_sun79';
        const res = await fetch('/api/stream/toggle-pip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: ch })
        });
        const data = await res.json();
        showToast(data.open ? `🪟 Stream PiP für #${ch} geöffnet!` : 'Stream PiP geschlossen', '#9146ff');
      } catch (e) {
        showToast('Fehler beim Öffnen des PiP-Fensters', '#ef4444');
      }
    });
  }

  const muteStreamBtn = document.getElementById('inAppStreamMuteBtn');
  if (muteStreamBtn) {
    muteStreamBtn.addEventListener('click', () => {
      setStreamMutedState(!isInAppStreamMuted, true);
      showToast(isInAppStreamMuted ? 'Stream stummgeschaltet (gespeichert)' : 'Stream-Ton aktiviert (gespeichert)', '#00f5d4');
    });
  }
  const stageMuteBtn = document.getElementById('twitchTabMuteBtn');
  if (stageMuteBtn) {
    stageMuteBtn.addEventListener('click', () => {
      setStreamMutedState(!isInAppStreamMuted, true);
      showToast(isInAppStreamMuted ? 'Stream stummgeschaltet (gespeichert)' : 'Stream-Ton aktiviert (gespeichert)', '#00f5d4');
    });
  }

  const reloadStreamBtn = document.getElementById('inAppStreamReloadBtn');
  if (reloadStreamBtn) {
    reloadStreamBtn.addEventListener('click', () => {
      const iframe = document.getElementById('mainStreamIframe');
      if (iframe && iframe.src) {
        const prev = iframe.src;
        iframe.src = '';
        setTimeout(() => { iframe.src = prev; }, 120);
        showToast('🔄 Stream neu geladen', '#00f5d4');
      }
    });
  }

  const togglePipBtn = document.getElementById('togglePipStreamBtn');
  if (togglePipBtn) {
    togglePipBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/stream/toggle-pip', { method: 'POST' });
        const data = await res.json();
        showToast(data.open ? '🪟 Stream PiP Fenster geöffnet!' : 'Stream PiP Fenster geschlossen', '#9146ff');
      } catch (e) {
        showToast('Fehler beim Öffnen des PiP-Fensters', '#ef4444');
      }
    });
  }

  // Multi-Channel Tab Modal Buttons
  const confirmAddBtn = document.getElementById('confirmAddTabBtn');
  const modalInput = document.getElementById('newTabChannelInput');
  const modalOverlay = document.getElementById('addTabModal');
  const cancelAddBtn = document.getElementById('cancelAddTabBtn');

  const handleAddTab = async () => {
    if (!modalInput) return;
    const ch = cleanChannelInput(modalInput.value);
    if (!ch) return;
    if (modalOverlay) modalOverlay.style.display = 'none';
    await joinChannelTab(ch);
  };

  if (confirmAddBtn) confirmAddBtn.addEventListener('click', handleAddTab);
  if (modalInput) modalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddTab();
  });
  if (cancelAddBtn && modalOverlay) {
    cancelAddBtn.addEventListener('click', () => {
      modalOverlay.style.display = 'none';
    });
  }

  // STREAM PIP CONTROLS (PIN, OPACITY, CLICKTHROUGH)
  const pipPinToggle = document.getElementById('streamPipAlwaysOnTopToggle');
  if (pipPinToggle) {
    pipPinToggle.addEventListener('change', async (e) => {
      const pinned = e.target.checked;
      saveSettingsPatch({ streamPipAlwaysOnTop: pinned }, true);
      await fetch('/api/stream/pip-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alwaysOnTop: pinned })
      }).catch(() => {});
      showToast(pinned ? '📌 Stream PiP im Vordergrund angepinnt!' : '📌 Stream PiP Vordergrund deaktiviert');
    });
  }

  const pipClickToggle = document.getElementById('streamPipClickThroughToggle');
  if (pipClickToggle) {
    pipClickToggle.addEventListener('change', async (e) => {
      const ct = e.target.checked;
      saveSettingsPatch({ streamPipClickThrough: ct }, true);
      await fetch('/api/stream/pip-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clickThrough: ct })
      }).catch(() => {});
      showToast(ct ? '🖱️ Stream PiP Klick-Durchlässig aktiviert' : '🖱️ Stream PiP interaktiv');
    });
  }

  const pipOpacitySlider = document.getElementById('streamPipOpacitySlider');
  if (pipOpacitySlider) {
    pipOpacitySlider.addEventListener('input', async (e) => {
      const val = Math.max(20, Math.min(100, Number(e.target.value) || 100));
      const opacityValEl = document.getElementById('streamPipOpacityVal');
      if (opacityValEl) opacityValEl.textContent = `${val}%`;
      const opacity = val / 100;
      saveSettingsPatch({ streamPipOpacity: val });
      await fetch('/api/stream/pip-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opacity })
      }).catch(() => {});
    });
  }

  // OVERLAY PINNING SYNC
  const overlayPinToggle = document.getElementById('overlayAlwaysOnTopToggle');
  const overlayPinToggleVoice = document.getElementById('overlayAlwaysOnTopToggleVoice');

  const handleOverlayPinChange = async (pinned) => {
    if (overlayPinToggle) overlayPinToggle.checked = pinned;
    if (overlayPinToggleVoice) overlayPinToggleVoice.checked = pinned;
    saveSettingsPatch({ overlayAlwaysOnTop: pinned }, true);
    await fetch('/api/overlay/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alwaysOnTop: pinned })
    }).catch(() => {});
    showToast(pinned ? '📌 Chat-Overlay im Vordergrund angepinnt!' : '📌 Overlay Vordergrund deaktiviert');
  };

  if (overlayPinToggle) {
    overlayPinToggle.addEventListener('change', (e) => handleOverlayPinChange(e.target.checked));
  }
  if (overlayPinToggleVoice) {
    overlayPinToggleVoice.addEventListener('change', (e) => handleOverlayPinChange(e.target.checked));
  }

  // QUICK ACTIONS IN TAB-VOICE
  const openPipBtn = document.getElementById('openPipQuickBtn');
  if (openPipBtn) {
    openPipBtn.addEventListener('click', async () => {
      await fetch('/api/stream/toggle-pip', { method: 'POST' });
    });
  }
  const openInAppBtn = document.getElementById('openInAppQuickBtn');
  if (openInAppBtn) {
    openInAppBtn.addEventListener('click', () => {
      const next = !settings.showStreamInApp;
      saveSettingsPatch({ showStreamInApp: next }, true);
      updateInAppStreamState(next, settings.activeChatTab || settings.channel);
      showToast(next ? '📺 Stream in App eingeblendet' : '📺 Stream ausgeblendet');
    });
  }
  const openOverlayBtn = document.getElementById('openOverlayQuickBtn');
  if (openOverlayBtn) {
    openOverlayBtn.addEventListener('click', () => toggleOverlayWindow());
  }

  // DIRECT WEB TWITCH LOGIN BUTTONS
  const startTwitchDirectWebLoginBtn = document.getElementById('startTwitchDirectWebLoginBtn');
  if (startTwitchDirectWebLoginBtn) {
    startTwitchDirectWebLoginBtn.addEventListener('click', async () => {
      await fetch('/api/auth/open-twitch-login', { method: 'POST' });
      showToast('🔑 Twitch-Anmeldefenster geöffnet... Bitte einloggen!', '#9146ff');
    });
  }
  const openTwitchWebLoginBtn = document.getElementById('openTwitchWebLoginBtn');
  if (openTwitchWebLoginBtn) {
    openTwitchWebLoginBtn.addEventListener('click', async () => {
      await fetch('/api/auth/open-twitch-login', { method: 'POST' });
      showToast('🔑 Twitch.tv Anmeldefenster geöffnet!', '#9146ff');
    });
  }
  const openCreatorDashboardBtn = document.getElementById('openCreatorDashboardBtn');
  if (openCreatorDashboardBtn) {
    openCreatorDashboardBtn.addEventListener('click', async () => {
      const u = settings.authUsername || 'twitch';
      await fetch('/api/open-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: `https://dashboard.twitch.tv/u/${u}/stream-manager` })
      }).catch(() => {});
    });
  }

  // STREAMER DASHBOARD BUTTONS & INPUTS
  const refreshDashboardBtn = document.getElementById('refreshStreamerDashboardBtn');
  if (refreshDashboardBtn) {
    refreshDashboardBtn.addEventListener('click', async () => {
      await loadStreamerDashboard();
      showToast('🔄 Streamer-Live-Daten aktualisiert!');
    });
  }

  const categorySearchInput = document.getElementById('streamCategorySearchInput');
  const searchCategoryBtn = document.getElementById('searchCategoryBtn');
  if (categorySearchInput) {
    categorySearchInput.addEventListener('input', (e) => {
      clearTimeout(categoryDebounceTimer);
      categoryDebounceTimer = setTimeout(() => {
        performCategorySearch(e.target.value);
      }, 350);
    });
    categorySearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(categoryDebounceTimer);
        performCategorySearch(e.target.value);
      }
    });
  }
  if (searchCategoryBtn) {
    searchCategoryBtn.addEventListener('click', () => {
      const val = (document.getElementById('streamCategorySearchInput') || {}).value;
      performCategorySearch(val);
    });
  }

  const saveStreamInfoBtn = document.getElementById('saveStreamInfoBtn');
  if (saveStreamInfoBtn) {
    saveStreamInfoBtn.addEventListener('click', async () => {
      saveStreamInfoBtn.disabled = true;
      saveStreamInfoBtn.textContent = '⏳ Speichere auf Twitch...';
      const title = (document.getElementById('streamTitleInput') || {}).value || '';
      const game_id = (document.getElementById('currentSelectedGameId') || {}).value || '';
      const tagsRaw = (document.getElementById('streamTagsInput') || {}).value || '';
      const tags = tagsRaw.split(',').map((t) => t.trim()).filter(Boolean);
      const broadcaster_language = (document.getElementById('streamLanguageSelect') || {}).value || 'de';

      try {
        const res = await fetch('/api/streamer/channel-info', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, game_id, tags, broadcaster_language })
        });
        const json = await res.json();
        if (json.ok) {
          showToast('✅ Stream-Informationen live auf Twitch gespeichert!', '#10b981');
        } else {
          showToast(`❌ Fehler: ${json.error || 'Aktualisierung fehlgeschlagen'}`, '#ef4444');
        }
      } catch (err) {
        showToast(`❌ Netzwerkfehler: ${err.message}`, '#ef4444');
      } finally {
        saveStreamInfoBtn.disabled = false;
        saveStreamInfoBtn.textContent = '💾 Stream-Informationen jetzt auf Twitch speichern';
      }
    });
  }

  const createClipBtn = document.getElementById('createLiveClipBtn');
  if (createClipBtn) {
    createClipBtn.addEventListener('click', async () => {
      createClipBtn.disabled = true;
      createClipBtn.textContent = '⏳ Erstelle Clip...';
      try {
        const res = await fetch('/api/streamer/clip', { method: 'POST' });
        const json = await res.json();
        const box = document.getElementById('createdClipResultBox');
        if (json.ok && json.data) {
          const clipUrl = json.data.edit_url || `https://clips.twitch.tv/${json.data.id}`;
          if (box) {
            box.style.display = 'block';
            box.innerHTML = `🎬 Clip erstellt! Link: <a href="${clipUrl}" target="_blank">${clipUrl}</a>`;
          }
          showToast('🎬 Clip erfolgreich erstellt!', '#10b981');
        } else {
          showToast(`❌ Clip-Fehler: ${json.error || 'Konnte Clip nicht erstellen (Stream muss live sein)'}`, '#ef4444');
        }
      } catch (err) {
        showToast('❌ Clip-Fehler: ' + err.message, '#ef4444');
      } finally {
        createClipBtn.disabled = false;
        createClipBtn.textContent = '🎬 Jetzt Clip erstellen';
      }
    });
  }

  const setMarkerBtn = document.getElementById('setStreamMarkerBtn');
  if (setMarkerBtn) {
    setMarkerBtn.addEventListener('click', async () => {
      const descInput = document.getElementById('markerDescriptionInput');
      const desc = descInput ? descInput.value.trim() : '';
      setMarkerBtn.disabled = true;
      try {
        const res = await fetch('/api/streamer/marker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ description: desc })
        });
        const json = await res.json();
        if (json.ok) {
          if (descInput) descInput.value = '';
          showToast('📍 Stream-Marker erfolgreich gesetzt!', '#10b981');
        } else {
          showToast(`❌ Marker-Fehler: ${json.error || 'Stream muss live sein'}`, '#ef4444');
        }
      } catch (err) {
        showToast('❌ Fehler: ' + err.message, '#ef4444');
      } finally {
        setMarkerBtn.disabled = false;
      }
    });
  }

  const startCommercialBtn = document.getElementById('startCommercialBtn');
  if (startCommercialBtn) {
    startCommercialBtn.addEventListener('click', async () => {
      const lenSelect = document.getElementById('commercialDurationSelect');
      const length = Number(lenSelect ? lenSelect.value : 30) || 30;
      startCommercialBtn.disabled = true;
      try {
        const res = await fetch('/api/streamer/commercial', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ length })
        });
        const json = await res.json();
        if (json.ok) {
          showToast(`📢 Werbepause (${length}s) gestartet!`, '#10b981');
        } else {
          showToast(`❌ Werbung-Fehler: ${json.error || 'Nur für Twitch-Partner/Affiliates möglich'}`, '#ef4444');
        }
      } catch (err) {
        showToast('❌ Fehler: ' + err.message, '#ef4444');
      } finally {
        startCommercialBtn.disabled = false;
      }
    });
  }

  const startRaidBtn = document.getElementById('startRaidBtn');
  if (startRaidBtn) {
    startRaidBtn.addEventListener('click', async () => {
      const targetInput = document.getElementById('raidTargetInput');
      const target = targetInput ? targetInput.value.trim() : '';
      if (!target) return showToast('⚠️ Bitte Zielkanal für Raid eingeben', '#f59e0b');
      startRaidBtn.disabled = true;
      try {
        const res = await fetch('/api/streamer/raid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target_broadcaster_name: target })
        });
        const json = await res.json();
        if (json.ok) {
          showToast(`🚀 Raid auf @${target} initiiert!`, '#10b981');
        } else {
          showToast(`❌ Raid-Fehler: ${json.error || 'Raid fehlgeschlagen'}`, '#ef4444');
        }
      } catch (err) {
        showToast('❌ Fehler: ' + err.message, '#ef4444');
      } finally {
        startRaidBtn.disabled = false;
      }
    });
  }

  const cancelRaidBtn = document.getElementById('cancelRaidBtn');
  if (cancelRaidBtn) {
    cancelRaidBtn.addEventListener('click', async () => {
      cancelRaidBtn.disabled = true;
      try {
        const res = await fetch('/api/streamer/cancel-raid', { method: 'POST' });
        const json = await res.json();
        if (json.ok) {
          showToast('🛑 Raid abgebrochen!', '#f59e0b');
        } else {
          showToast(`❌ Fehler: ${json.error || 'Kein aktiver Raid'}`, '#ef4444');
        }
      } catch (err) {
        showToast('❌ Fehler: ' + err.message, '#ef4444');
      } finally {
        cancelRaidBtn.disabled = false;
      }
    });
  }

  // AUTO-UPDATE SYSTEM & INFO-TAB CONTROLS
  const topbarUpdateBtn = document.getElementById('topbarUpdateBtn');
  if (topbarUpdateBtn) {
    topbarUpdateBtn.addEventListener('click', () => {
      showUpdateModal(null, false);
    });
  }

  const headerVerBadge = document.getElementById('headerAppVersionBadge');
  if (headerVerBadge) {
    headerVerBadge.addEventListener('click', () => {
      showUpdateModal(null, false);
    });
  }

  const notifUpdateBtn = document.getElementById('updateNotificationBtn');
  if (notifUpdateBtn) {
    notifUpdateBtn.addEventListener('click', () => showUpdateModal(null, false));
  }

  const quickUpdateModalBtn = document.getElementById('openUpdateModalQuickBtn');
  if (quickUpdateModalBtn) {
    quickUpdateModalBtn.addEventListener('click', () => showUpdateModal(null, false));
  }

  const openUpdatePreviewBtn = document.getElementById('openUpdatePreviewBtn');
  if (openUpdatePreviewBtn) {
    openUpdatePreviewBtn.addEventListener('click', () => showUpdateModal(null, false));
  }

  const infoOpenInstallerPreviewBtn = document.getElementById('infoOpenInstallerPreviewBtn');
  if (infoOpenInstallerPreviewBtn) {
    infoOpenInstallerPreviewBtn.addEventListener('click', () => showUpdateModal(null, false));
  }

  const modalCheckNowBtn = document.getElementById('modalCheckUpdateNowBtn');
  if (modalCheckNowBtn) {
    modalCheckNowBtn.addEventListener('click', () => triggerUpdateCheck(true));
  }

  const closeUpdateModal = () => {
    const modal = document.getElementById('updateModal');
    if (modal) modal.style.display = 'none';
  };
  const closeUpdateBtn = document.getElementById('closeUpdateModalBtn');
  if (closeUpdateBtn) closeUpdateBtn.addEventListener('click', closeUpdateModal);
  const closeUpdateXBtn = document.getElementById('closeUpdateModalXBtn');
  if (closeUpdateXBtn) closeUpdateXBtn.addEventListener('click', closeUpdateModal);

  const simulateUpdateDemoBtn = document.getElementById('simulateUpdateDemoBtn');
  if (simulateUpdateDemoBtn) {
    simulateUpdateDemoBtn.addEventListener('click', () => {
      simulateUpdateDemoBtn.disabled = true;
      simulateUpdateDemoBtn.textContent = '⏳ Simuliere Update-Installation...';
      setUpdatePipelineStep(2);

      const modalPWrap = document.getElementById('updateProgressWrap');
      const modalPTxt = document.getElementById('updateProgressText');
      const modalPPct = document.getElementById('updateProgressPercent');
      const modalPFill = document.getElementById('updateProgressBarFill');
      if (modalPWrap) modalPWrap.style.display = 'flex';

      let pct = 0;
      const demoTimer = setInterval(() => {
        pct += 8;
        if (pct > 100) pct = 100;
        if (modalPPct) modalPPct.textContent = `${pct}%`;
        if (modalPFill) modalPFill.style.width = `${pct}%`;
        if (modalPTxt) modalPTxt.textContent = `Demo: Update-Ablauf für StreamPulse Studio v${currentAppVersion} (${pct}%)`;

        if (pct >= 100) {
          clearInterval(demoTimer);
          setUpdatePipelineStep(3);
          if (modalPTxt) modalPTxt.textContent = '✅ Update-Demo abgeschlossen. Es wurde nichts heruntergeladen.';
          simulateUpdateDemoBtn.disabled = false;
          simulateUpdateDemoBtn.textContent = '✨ Demo abgeschlossen (Erneut abspielen)';
          showToast('✨ Update- & Installations-Vorschau erfolgreich abgeschlossen!', '#00f5d4');
        }
      }, 90);
    });
  }

  // Update check buttons
  const manualCheckBtn = document.getElementById('manualCheckUpdateBtn');
  if (manualCheckBtn) {
    manualCheckBtn.addEventListener('click', () => triggerUpdateCheck(true));
  }

  const infoCheckBtn = document.getElementById('infoCheckUpdateBtn');
  if (infoCheckBtn) {
    infoCheckBtn.addEventListener('click', () => triggerUpdateCheck(true));
  }

  const infoCheckAgainBtn = document.getElementById('infoCheckAgainBtn');
  if (infoCheckAgainBtn) {
    infoCheckAgainBtn.addEventListener('click', () => triggerUpdateCheck(true));
  }

  // Download buttons (Modal & Info-Tab)
  const startDownloadBtn = document.getElementById('startUpdateDownloadBtn');
  if (startDownloadBtn) {
    startDownloadBtn.addEventListener('click', () => executeUpdateDownload(true));
  }

  const infoStartDownloadBtn = document.getElementById('infoStartDownloadBtn');
  if (infoStartDownloadBtn) {
    infoStartDownloadBtn.addEventListener('click', () => executeUpdateDownload(true));
  }

  // Install buttons (Modal & Info-Tab)
  const finishInstallBtn = document.getElementById('finishUpdateInstallBtn');
  if (finishInstallBtn) {
    finishInstallBtn.addEventListener('click', () => executeUpdateInstall(false));
  }

  const finishSilentBtn = document.getElementById('finishUpdateSilentBtn');
  if (finishSilentBtn) {
    finishSilentBtn.addEventListener('click', () => executeUpdateInstall(true));
  }

  const infoFinishInstallBtn = document.getElementById('infoFinishInstallBtn');
  if (infoFinishInstallBtn) {
    infoFinishInstallBtn.addEventListener('click', () => executeUpdateInstall(false));
  }

  // GitHub repo & settings
  const infoOpenGitHubBtn = document.getElementById('infoOpenGitHubBtn');
  if (infoOpenGitHubBtn) {
    infoOpenGitHubBtn.addEventListener('click', () => {
      const repo = settings.updateRepo || 'bengessert-ui/streampulse-studio';
      window.open(`https://github.com/${repo}`, '_blank');
    });
  }

  const repoInput = document.getElementById('updateRepoInput');
  if (repoInput) {
    repoInput.addEventListener('change', (e) => {
      const val = e.target.value.trim();
      saveSettingsPatch({ updateRepo: val }, true);
      const infoRepo = document.getElementById('infoRepoInput');
      if (infoRepo) infoRepo.value = val;
    });
  }

  const customUrlInput = document.getElementById('customUpdateUrlInput');
  if (customUrlInput) {
    customUrlInput.addEventListener('change', (e) => saveSettingsPatch({ customUpdateUrl: e.target.value.trim() }, true));
  }

  const autoCheckToggle = document.getElementById('autoCheckUpdatesToggle');
  if (autoCheckToggle) {
    autoCheckToggle.addEventListener('change', (e) => {
      saveSettingsPatch({ autoCheckUpdates: e.target.checked }, true);
      const infoToggle = document.getElementById('infoAutoCheckToggle');
      if (infoToggle) infoToggle.checked = e.target.checked;
    });
  }

  // STREAMPULSE - EMERGENCY MUTE & HOTKEYS
  const topbarMuteBtn = document.getElementById('topbarEmergencyMuteBtn');
  if (topbarMuteBtn) {
    topbarMuteBtn.addEventListener('click', () => triggerEmergencyStopClient(true));
  }
  const btnTestEmergencyMute = document.getElementById('btnTestEmergencyMute');
  if (btnTestEmergencyMute) {
    btnTestEmergencyMute.addEventListener('click', () => triggerEmergencyStopClient(true));
  }
  const btnTestToggleOverlay = document.getElementById('btnTestToggleOverlay');
  if (btnTestToggleOverlay) {
    btnTestToggleOverlay.addEventListener('click', () => toggleOverlayWindow());
  }
  const btnTestCreateClip = document.getElementById('btnTestCreateClip');
  if (btnTestCreateClip) {
    btnTestCreateClip.addEventListener('click', async () => {
      showToast('🎬 Erstelle Twitch-Clip...', '#9146ff');
      try {
        const res = await fetch('/api/streamer/clip', { method: 'POST' });
        const json = await res.json();
        if (json.ok) showToast('✅ Clip erfolgreich erstellt!', '#10b981');
        else showToast(`⚠️ Clip: ${json.error || 'Erfordert Twitch-Login'}`, '#f59e0b');
      } catch (e) {
        showToast('❌ Clip-Fehler: ' + e.message, '#ef4444');
      }
    });
  }
  const btnTestPauseTts = document.getElementById('btnTestPauseTts');
  if (btnTestPauseTts) {
    btnTestPauseTts.addEventListener('click', () => {
      const next = !settings.ttsEnabled;
      saveSettingsPatch({ ttsEnabled: next }, true);
      showToast(next ? '🔊 TTS Vorlesen ist nun AKTIV' : '⏸️ TTS Vorlesen ist PAUSIERT', next ? '#10b981' : '#f59e0b');
    });
  }
  const hotkeysToggle = document.getElementById('hotkeysEnabledToggle');
  if (hotkeysToggle) {
    hotkeysToggle.addEventListener('change', (e) => saveSettingsPatch({ hotkeysEnabled: e.target.checked }, true));
  }

  // STREAMPULSE - SOUNDBOARD UI BINDINGS
  document.querySelectorAll('#soundboardCategoryBar .subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#soundboardCategoryBar .subtab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentSoundCat = btn.dataset.soundCat || 'all';
      renderSoundboard();
    });
  });

  const soundSearchInput = document.getElementById('soundboardSearchInput');
  if (soundSearchInput) {
    soundSearchInput.addEventListener('input', (e) => {
      currentSoundSearch = e.target.value.trim();
      renderSoundboard();
    });
  }

  const soundVolSlider = document.getElementById('soundboardVolumeSlider');
  if (soundVolSlider) {
    soundVolSlider.addEventListener('input', (e) => {
      const v = Number(e.target.value) || 0;
      setText('soundboardVolumeVal', `${v}%`);
      if (window.soundEngine) window.soundEngine.setVolume(v / 100);
      saveSettingsPatch({ soundboardVolume: v });
    });
  }

  const soundCdInput = document.getElementById('soundboardCooldownInput');
  if (soundCdInput) {
    soundCdInput.addEventListener('change', (e) => saveSettingsPatch({ soundboardCooldown: Number(e.target.value) || 4 }, true));
  }

  const soundRoleSelect = document.getElementById('soundboardRoleSelect');
  if (soundRoleSelect) {
    soundRoleSelect.addEventListener('change', (e) => saveSettingsPatch({ soundboardRole: e.target.value }, true));
  }

  const soundTriggersToggle = document.getElementById('soundboardChatTriggersToggle');
  if (soundTriggersToggle) {
    soundTriggersToggle.addEventListener('change', (e) => saveSettingsPatch({ soundboardChatTriggersEnabled: e.target.checked }, true));
  }

  // Discord & Virtual Cable Audio Routing Events
  const discordToggle = document.getElementById('discordAudioRoutingToggle');
  const discordGroup = document.getElementById('discordRoutingSettingsGroup');
  if (discordToggle) {
    discordToggle.addEventListener('change', (e) => {
      const isEnabled = e.target.checked;
      if (discordGroup) discordGroup.style.display = isEnabled ? 'block' : 'none';
      saveSettingsPatch({ discordAudioRouting: isEnabled }, true);
      if (window.soundEngine) {
        window.soundEngine.setDiscordRouting(isEnabled, settings.discordAudioDeviceId, (settings.discordVolume ?? 80) / 100);
      }
      if (isEnabled) {
        loadAudioDevices();
        showToast('🎙️ Discord-Routing aktiviert! Wähle dein Virtual Cable.', '#10b981');
      } else {
        showToast('Discord-Audio-Routing deaktiviert', '#f59e0b');
      }
    });
  }

  const discordDeviceSel = document.getElementById('discordAudioDeviceSelect');
  if (discordDeviceSel) {
    discordDeviceSel.addEventListener('change', (e) => {
      const devId = e.target.value;
      saveSettingsPatch({ discordAudioDeviceId: devId }, true);
      if (window.soundEngine) {
        window.soundEngine.setDiscordSinkId(devId);
      }
      showToast('Discord-Ausgabegerät gespeichert', '#10b981');
    });
  }

  const discordVol = document.getElementById('discordVolumeSlider');
  const discordVolVal = document.getElementById('discordVolumeVal');
  if (discordVol) {
    discordVol.addEventListener('input', (e) => {
      const val = Number(e.target.value) || 80;
      if (discordVolVal) discordVolVal.textContent = `${val}%`;
      if (window.soundEngine) {
        window.soundEngine.setDiscordVolume(val / 100);
      }
    });
    discordVol.addEventListener('change', (e) => {
      const val = Number(e.target.value) || 80;
      saveSettingsPatch({ discordVolume: val }, true);
    });
  }

  const btnTestDiscord = document.getElementById('btnTestDiscordAudio');
  if (btnTestDiscord) {
    btnTestDiscord.addEventListener('click', () => {
      if (window.soundEngine) {
        window.soundEngine.setDiscordRouting(true, settings.discordAudioDeviceId || 'default', (settings.discordVolume ?? 80) / 100);
        window.soundEngine.playSound({ id: 'airhorn', audioSrc: '/sounds/airhorn.mp3' });
      }
      showToast('🎵 Test-Sound an Discord gesendet!', '#9146ff');
    });
  }

  const btnRefreshAudio = document.getElementById('btnRefreshAudioDevices');
  if (btnRefreshAudio) {
    btnRefreshAudio.addEventListener('click', async () => {
      await loadAudioDevices(true);
      showToast('Audiogeräte aktualisiert!', '#10b981');
    });
  }

  const btnStopSounds = document.getElementById('btnStopAllSounds');
  if (btnStopSounds) {
    btnStopSounds.addEventListener('click', () => {
      if (window.soundEngine) {
        window.soundEngine.stopAll();
      }
      fetch('/api/soundboard/stop', { method: 'POST' }).catch(() => {});
      showToast('⏹️ Alle Sounds sofort gestoppt', '#ef4444');
    });
  }

  // Custom Sound Modal
  const btnAddCustomSound = document.getElementById('btnAddCustomSoundBtn');
  const customSoundModal = document.getElementById('customSoundModal');
  const cancelCustomSound = document.getElementById('cancelCustomSoundBtn');
  const saveCustomSound = document.getElementById('saveCustomSoundBtn');

  if (btnAddCustomSound && customSoundModal) {
    btnAddCustomSound.addEventListener('click', () => {
      customSoundModal.style.display = 'flex';
      setVal('customSoundNameInput', '');
      setVal('customSoundTriggerInput', '!meinSound');
      setVal('customSoundSrcInput', '');
    });
  }
  if (cancelCustomSound && customSoundModal) {
    cancelCustomSound.addEventListener('click', () => {
      customSoundModal.style.display = 'none';
    });
  }
  if (saveCustomSound && customSoundModal) {
    saveCustomSound.addEventListener('click', async () => {
      const name = (document.getElementById('customSoundNameInput')?.value || '').trim();
      const trigger = (document.getElementById('customSoundTriggerInput')?.value || '').trim();
      const audioSrc = (document.getElementById('customSoundSrcInput')?.value || '').trim();
      if (!name) return showToast('⚠️ Bitte Namen für den Sound eingeben', '#f59e0b');

      try {
        const res = await fetch('/api/soundboard/custom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, trigger, audioSrc })
        });
        const json = await res.json();
        if (json.ok) {
          showToast(`✅ Eigener Sound "${name}" hinzugefügt!`, '#10b981');
          customSoundModal.style.display = 'none';
          refreshSoundboardTab();
        }
      } catch (err) {
        showToast('❌ Fehler: ' + err.message, '#ef4444');
      }
    });
  }

  // STREAMPULSE - BOT & COMMANDS UI BINDINGS
  document.querySelectorAll('#botSubtabBar .subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#botSubtabBar .subtab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const sub = btn.dataset.botSubtab;
      const cmdPane = document.getElementById('botSubtabCommands');
      const tmrPane = document.getElementById('botSubtabTimers');
      const rolPane = document.getElementById('botSubtabRoles');
      if (cmdPane) cmdPane.style.display = sub === 'commands' ? 'block' : 'none';
      if (tmrPane) tmrPane.style.display = sub === 'timers' ? 'block' : 'none';
      if (rolPane) rolPane.style.display = sub === 'roles' ? 'block' : 'none';
    });
  });

  // Note: #btnAddBotCommandBtn and #btnAddBotTimerBtn use the clean custom modal handlers bound below.

  // Rollen & Anti-Spam
  const allowedRolesSelect = document.getElementById('botTtsAllowedRolesSelect');
  if (allowedRolesSelect) {
    allowedRolesSelect.addEventListener('change', (e) => {
      saveSettingsPatch({ ttsAllowedRoles: e.target.value }, true);
      const other = document.getElementById('ttsAllowedRolesSelect');
      if (other) other.value = e.target.value;
    });
  }
  const maxPerUserMin = document.getElementById('ttsMaxPerUserPerMinuteInput');
  if (maxPerUserMin) {
    maxPerUserMin.addEventListener('change', (e) => saveSettingsPatch({ ttsMaxPerUserPerMinute: Number(e.target.value) || 0 }, true));
  }
  const chPointsToggle = document.getElementById('ttsChannelPointsOnlyToggle');
  if (chPointsToggle) {
    chPointsToggle.addEventListener('change', (e) => saveSettingsPatch({ ttsChannelPointsOnly: e.target.checked }, true));
  }
  const chPointsTitle = document.getElementById('ttsChannelPointsRewardTitleInput');
  if (chPointsTitle) {
    chPointsTitle.addEventListener('change', (e) => saveSettingsPatch({ ttsChannelPointsRewardTitle: e.target.value.trim() }, true));
  }

  // STREAMPULSE - STATS RESET
  const btnResetStats = document.getElementById('btnResetStats');
  if (btnResetStats) {
    btnResetStats.addEventListener('click', async () => {
      if (confirm('Möchtest du die aktuellen Stream-Statistiken für heute zurücksetzen?')) {
        await fetch('/api/stats/reset', { method: 'POST' });
        showToast('🔄 Statistiken zurückgesetzt!');
        refreshStatsTab();
      }
    });
  }

  // STREAMPULSE - OBS STUDIO UI BINDINGS
  const btnConnectObs = document.getElementById('btnConnectObs');
  if (btnConnectObs) {
    btnConnectObs.addEventListener('click', async () => {
      showToast('🔌 Verbinde mit OBS Studio...', '#9146ff');
      const res = await fetch('/api/obs/connect', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (data && data.obsStatus) updateObsUI(data.obsStatus);
    });
  }
  const btnObsAutoSetup = document.getElementById('btnObsAutoSetup');
  if (btnObsAutoSetup) {
    btnObsAutoSetup.addEventListener('click', async () => {
      btnObsAutoSetup.disabled = true;
      const origTxt = btnObsAutoSetup.textContent;
      btnObsAutoSetup.textContent = '⏳ Aktiviere OBS WebSocket & verbinde...';
      showToast('⚡ Konfiguriere OBS WebSocket v5 automatisch...', '#00f5d4');
      try {
        const res = await fetch('/api/obs/auto-setup', { method: 'POST' });
        const data = await res.json();
        if (data && data.obsStatus) updateObsUI(data.obsStatus);
        if (data && data.result && data.result.ok) {
          showToast('✅ OBS Studio WebSocket aktiviert & verbunden!', '#10b981');
        } else if (data && data.result && data.result.message) {
          showToast(data.result.message, '#f59e0b');
        }
      } catch (e) {
        showToast('OBS Auto-Setup Fehler: ' + e.message, '#ef4444');
      } finally {
        btnObsAutoSetup.disabled = false;
        btnObsAutoSetup.textContent = origTxt;
      }
    });
  }
  const btnDisconnectObs = document.getElementById('btnDisconnectObs');
  if (btnDisconnectObs) {
    btnDisconnectObs.addEventListener('click', async () => {
      await fetch('/api/obs/disconnect', { method: 'POST' });
      showToast('OBS getrennt');
    });
  }
  const obsHostInput = document.getElementById('obsHostInput');
  if (obsHostInput) {
    obsHostInput.addEventListener('change', (e) => saveSettingsPatch({ obsHost: e.target.value.trim() }, true));
  }
  const obsPortInput = document.getElementById('obsPortInput');
  if (obsPortInput) {
    obsPortInput.addEventListener('change', (e) => saveSettingsPatch({ obsPort: Number(e.target.value) || 4455 }, true));
  }
  const obsPasswordInput = document.getElementById('obsPasswordInput');
  if (obsPasswordInput) {
    obsPasswordInput.addEventListener('change', (e) => saveSettingsPatch({ obsPassword: e.target.value }, true));
  }
  const obsAutoConnectToggle = document.getElementById('obsAutoConnectToggle');
  if (obsAutoConnectToggle) {
    obsAutoConnectToggle.addEventListener('change', (e) => saveSettingsPatch({ obsAutoConnect: e.target.checked }, true));
  }
  const btnObsToggleStream = document.getElementById('btnObsToggleStream');
  if (btnObsToggleStream) {
    btnObsToggleStream.addEventListener('click', async () => {
      await fetch('/api/obs/stream', { method: 'POST' });
    });
  }
  const btnObsToggleRecord = document.getElementById('btnObsToggleRecord');
  if (btnObsToggleRecord) {
    btnObsToggleRecord.addEventListener('click', async () => {
      await fetch('/api/obs/record', { method: 'POST' });
    });
  }
  const btnObsToggleRecordPause = document.getElementById('btnObsToggleRecordPause');
  if (btnObsToggleRecordPause) {
    btnObsToggleRecordPause.addEventListener('click', async () => {
      await fetch('/api/obs/record-pause', { method: 'POST' });
    });
  }
  const btnObsSaveReplay = document.getElementById('btnObsSaveReplay');
  if (btnObsSaveReplay) {
    btnObsSaveReplay.addEventListener('click', async () => {
      await fetch('/api/obs/replay-buffer', { method: 'POST' });
      showToast('💾 Replay Buffer gespeichert!', '#10b981');
    });
  }
  const btnObsToggleVirtualCam = document.getElementById('btnObsToggleVirtualCam');
  if (btnObsToggleVirtualCam) {
    btnObsToggleVirtualCam.addEventListener('click', async () => {
      await fetch('/api/obs/virtual-cam', { method: 'POST' });
    });
  }
  const btnObsToggleStudioMode = document.getElementById('btnObsToggleStudioMode');
  if (btnObsToggleStudioMode) {
    btnObsToggleStudioMode.addEventListener('click', async () => {
      await fetch('/api/obs/studio-mode', { method: 'POST' });
    });
  }
  const btnObsToggleMicMute = document.getElementById('btnObsToggleMicMute');
  if (btnObsToggleMicMute) {
    btnObsToggleMicMute.addEventListener('click', async () => {
      await fetch('/api/obs/input-mute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputName: 'mic' })
      });
    });
  }
  const btnObsToggleDesktopMute = document.getElementById('btnObsToggleDesktopMute');
  if (btnObsToggleDesktopMute) {
    btnObsToggleDesktopMute.addEventListener('click', async () => {
      await fetch('/api/obs/input-mute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputName: 'desktop' })
      });
    });
  }
  const btnObsAddBrowserSource = document.getElementById('btnObsAddBrowserSource');
  if (btnObsAddBrowserSource) {
    btnObsAddBrowserSource.addEventListener('click', async () => {
      const overlayUrl = location.origin + '/overlay.html?obs=1';
      showToast('➕ Füge Chat-Overlay in OBS ein...', '#9146ff');
      try {
        const res = await fetch('/api/obs/create-overlay-source', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ overlayUrl })
        });
        const data = await res.json();
        if (data.ok || data.success) {
          showToast('✅ Transparentes Chat-Overlay erfolgreich als Browser-Quelle in OBS eingefügt!', '#10b981');
        } else {
          showToast('OBS Fehler: ' + (data.error || 'Konnte Quelle nicht anlegen'), '#ef4444');
        }
      } catch (e) {
        showToast('Fehler: ' + e.message, '#ef4444');
      }
    });
  }

  // ACTIVITY FEED & CUSTOMIZABLE EVENT SOUNDS LISTENERS
  const syncActivitySoundState = (isEn) => {
    activitySoundsEnabled = Boolean(isEn);
    settings.activitySoundsEnabled = activitySoundsEnabled;
    const btnToggleActSound = document.getElementById('btnToggleActivitySound');
    const chkSettings = document.getElementById('settingsActivitySoundsToggle');
    if (btnToggleActSound) {
      btnToggleActSound.textContent = activitySoundsEnabled ? '🔔 Event-Sounds: AN' : '🔕 Event-Sounds: AUS';
      btnToggleActSound.classList.toggle('active', activitySoundsEnabled);
    }
    if (chkSettings) chkSettings.checked = activitySoundsEnabled;
    saveSettingsPatch({ activitySoundsEnabled }, true);
  };

  const btnToggleActSound = document.getElementById('btnToggleActivitySound');
  if (btnToggleActSound) {
    btnToggleActSound.addEventListener('click', () => {
      syncActivitySoundState(!activitySoundsEnabled);
      showToast(activitySoundsEnabled ? '🔔 Event-Sounds aktiviert' : '🔕 Event-Sounds stummgeschaltet');
    });
  }

  const syncActivityVolume = (v, commit = false) => {
    const vol = Number(v) || 0;
    settings.activitySoundsVolume = vol;
    setVal('settingsActivitySoundsVolumeSlider', vol);
    setText('settingsActivitySoundsVolumeVal', `${vol}%`);
    setVal('activityTabVolumeSlider', vol);
    setText('activityTabVolumeVal', `${vol}%`);
    saveSettingsPatch({ activitySoundsVolume: vol }, commit);
  };

  const actTabVol = document.getElementById('activityTabVolumeSlider');
  if (actTabVol) {
    actTabVol.addEventListener('input', (e) => syncActivityVolume(e.target.value, false));
    actTabVol.addEventListener('change', (e) => syncActivityVolume(e.target.value, true));
  }

  const bindDualToggle = (id1, id2, settingKey) => {
    const el1 = document.getElementById(id1);
    const el2 = document.getElementById(id2);
    const onChange = (checked) => {
      settings[settingKey] = checked;
      if (el1) el1.checked = checked;
      if (el2) el2.checked = checked;
      saveSettingsPatch({ [settingKey]: checked }, true);
    };
    if (el1) el1.addEventListener('change', (e) => onChange(e.target.checked));
    if (el2) el2.addEventListener('change', (e) => onChange(e.target.checked));
  };
  bindDualToggle('activityOnlyWhenLiveToggle', 'settingsActivityOnlyWhenLiveToggle', 'activityOnlyWhenLive');
  bindDualToggle('activitySoundFollowEnabledToggle', null, 'activitySoundFollowEnabled');
  bindDualToggle('activitySoundSubEnabledToggle', null, 'activitySoundSubEnabled');
  bindDualToggle('activitySoundRaidEnabledToggle', null, 'activitySoundRaidEnabled');
  bindDualToggle('activitySoundBitsEnabledToggle', null, 'activitySoundBitsEnabled');

  const bindDualSelect = (id1, id2, settingKey) => {
    const el1 = document.getElementById(id1);
    const el2 = document.getElementById(id2);
    const onChange = (val) => {
      settings[settingKey] = val;
      if (el1 && el1.value !== val) el1.value = val;
      if (el2 && el2.value !== val) el2.value = val;
      saveSettingsPatch({ [settingKey]: val }, true);
      if (val && val !== 'none' && window.soundEngine) {
        window.soundEngine.playSound({ id: val, soundId: val, audioSrc: `/sounds/${val}.mp3`, isSystem: true, sendToDiscord: false });
      }
      showToast('🔔 Event-Sound gespeichert!', '#10b981');
    };
    if (el1) el1.addEventListener('change', (e) => onChange(e.target.value));
    if (el2) el2.addEventListener('change', (e) => onChange(e.target.value));
  };
  bindDualSelect('activitySoundFollowSelect', 'settingsActivitySoundFollowSelect', 'activitySoundFollow');
  bindDualSelect('activitySoundSubSelect', 'settingsActivitySoundSubSelect', 'activitySoundSub');
  bindDualSelect('activitySoundRaidSelect', 'settingsActivitySoundRaidSelect', 'activitySoundRaid');
  bindDualSelect('activitySoundBitsSelect', 'settingsActivitySoundBitsSelect', 'activitySoundBits');

  document.querySelectorAll('.btn-preview-event-sound').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.targetSelect;
      const sel = document.getElementById(targetId);
      const val = (sel && sel.value) || 'subhorn';
      if (val === 'none') {
        showToast('🔇 Für dieses Event ist "Kein Sound" gewählt', '#f59e0b');
        return;
      }
      if (window.soundEngine) {
        window.soundEngine.playSound({ id: val, soundId: val, audioSrc: `/sounds/${val}.mp3`, isSystem: true, sendToDiscord: false });
      }
      showToast(`🔊 Spiele Event-Sound "${val}" ab`, '#00f5d4');
    });
  });

  const btnActTestSelected = document.getElementById('btnActivityTestSelectedSound');
  if (btnActTestSelected) {
    btnActTestSelected.addEventListener('click', () => {
      const val = settings.activitySoundSub || 'subhorn';
      if (window.soundEngine && val !== 'none') {
        window.soundEngine.playSound({ id: val, soundId: val, audioSrc: `/sounds/${val}.mp3`, isSystem: true, sendToDiscord: false });
      }
      showToast('🔊 Event-Sound getestet!', '#10b981');
    });
  }

  // SIDEBAR BASIS-MODUS vs. STREAMER-MODUS BUTTONS
  const sbLoginBtn = document.getElementById('sidebarQuickLoginBtn');
  if (sbLoginBtn) {
    sbLoginBtn.addEventListener('click', () => {
      switchToTab('tab-auth');
    });
  }
  const sbToggleAllBtn = document.getElementById('sidebarToggleAllTabsBtn');
  if (sbToggleAllBtn) {
    sbToggleAllBtn.addEventListener('click', () => {
      const next = !settings.showAllStreamerTabsWhenLoggedOut;
      settings.showAllStreamerTabsWhenLoggedOut = next;
      saveSettingsPatch({ showAllStreamerTabsWhenLoggedOut: next }, true);
      updateAuthProfileUI();
      showToast(next ? '👁️ Alle Streamer-Tabs eingeblendet' : '🔒 Kompakter Basis-Modus aktiv', '#9146ff');
    });
  }
  const btnClearAct = document.getElementById('btnClearActivityFeed');
  if (btnClearAct) {
    btnClearAct.addEventListener('click', async () => {
      await fetch('/api/activity/clear', { method: 'POST' });
      allActivityEvents = [];
      updateActivityBadge();
      renderActivityFeed();
      showToast('🗑️ Aktivitäts-Feed geleert');
    });
  }
  document.querySelectorAll('.activity-test-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const type = btn.dataset.testType;
      await fetch('/api/activity/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type })
      });
    });
  });
  const actFilterBar = document.getElementById('activityFilterBar');
  if (actFilterBar) {
    actFilterBar.querySelectorAll('.subtab-btn').forEach((b) => {
      b.addEventListener('click', () => {
        actFilterBar.querySelectorAll('.subtab-btn').forEach((btn) => btn.classList.remove('active'));
        b.classList.add('active');
        currentActivityFilter = b.dataset.activityFilter || 'all';
        renderActivityFeed();
      });
    });
  }

  // MODERATION TAB EVENT LISTENERS
  const btnEmergency = document.getElementById('btnModEmergencyShield');
  if (btnEmergency) {
    btnEmergency.addEventListener('click', async () => {
      if (confirm('🚨 NOTFALL-SCHUTZ aktivieren?\n\nSchaltet sofort Abonnenten-Only, 30 Sekunden Slow-Mode und Emote-Only ein, um den Stream vor Spam und Raid-Angriffen zu schützen.')) {
        await sendModAction('subscribers');
        await sendModAction('slow', { seconds: 30 });
        await sendModAction('emoteonly');
        logModAction('🛡️ NOTFALL-SCHUTZ AKTIVIERT: Sub-Only + 30s Slow-Mode + Emote-Only!');
        showToast('🛡️ Notfall-Schutz aktiv!', '#ef4444');
      }
    });
  }
  const btnModClear = document.getElementById('btnModClearChat');
  if (btnModClear) {
    btnModClear.addEventListener('click', async () => {
      const ch = getActiveModChannel();
      await fetch('/api/mod/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: ch })
      });
      logModAction(`🧹 Chat #${ch} komplett geleert (/clear).`);
      showToast(`🧹 Chat #${ch} geleert (/clear)`, '#00f5d4');
    });
  }
  const modSlowOn = document.getElementById('modSlowOnBtn');
  if (modSlowOn) {
    modSlowOn.addEventListener('click', async () => {
      const sec = Number(document.getElementById('modSlowSecondsSelect')?.value) || 10;
      await sendModAction('slow', { seconds: sec });
      logModAction(`🐌 Slow-Mode aktiviert (${sec}s).`);
      showToast(`🐌 Slow-Mode auf ${sec}s gesetzt!`, '#00f5d4');
    });
  }
  const modSlowOff = document.getElementById('modSlowOffBtn');
  if (modSlowOff) {
    modSlowOff.addEventListener('click', async () => {
      await sendModAction('slowoff');
      logModAction('⚡ Slow-Mode deaktiviert.');
      showToast('⚡ Slow-Mode ausgeschaltet', '#10b981');
    });
  }
  const modFollowersOn = document.getElementById('modFollowersOnBtn');
  if (modFollowersOn) {
    modFollowersOn.addEventListener('click', async () => {
      const dur = Number(document.getElementById('modFollowersDurationSelect')?.value) || 0;
      await sendModAction('followers', { duration: dur });
      logModAction(`👥 Follower-Only aktiviert (${dur}m).`);
      showToast(`👥 Follower-Only Modus aktiviert!`, '#00f5d4');
    });
  }
  const modFollowersOff = document.getElementById('modFollowersOffBtn');
  if (modFollowersOff) {
    modFollowersOff.addEventListener('click', async () => {
      await sendModAction('followersoff');
      logModAction('⚡ Follower-Only deaktiviert.');
      showToast('⚡ Follower-Only ausgeschaltet', '#10b981');
    });
  }
  const modSubsOn = document.getElementById('modSubsOnBtn');
  if (modSubsOn) {
    modSubsOn.addEventListener('click', async () => {
      await sendModAction('subscribers');
      logModAction('⭐ Abonnenten-Only Modus aktiviert.');
      showToast('⭐ Sub-Only aktiviert!', '#f59e0b');
    });
  }
  const modSubsOff = document.getElementById('modSubsOffBtn');
  if (modSubsOff) {
    modSubsOff.addEventListener('click', async () => {
      await sendModAction('subscribersoff');
      logModAction('⚡ Abonnenten-Only Modus deaktiviert.');
      showToast('⚡ Sub-Only ausgeschaltet', '#10b981');
    });
  }
  const modEmoteOn = document.getElementById('modEmoteOnBtn');
  if (modEmoteOn) {
    modEmoteOn.addEventListener('click', async () => {
      await sendModAction('emoteonly');
      logModAction('😄 Emote-Only Modus aktiviert.');
      showToast('😄 Emote-Only aktiviert!', '#ec4899');
    });
  }
  const modEmoteOff = document.getElementById('modEmoteOffBtn');
  if (modEmoteOff) {
    modEmoteOff.addEventListener('click', async () => {
      await sendModAction('emoteonlyoff');
      logModAction('⚡ Emote-Only Modus deaktiviert.');
      showToast('⚡ Emote-Only ausgeschaltet', '#10b981');
    });
  }
  document.querySelectorAll('.btn-mod-timeout').forEach((b) => {
    b.addEventListener('click', async () => {
      const u = document.getElementById('modTargetUser')?.value?.replace(/^@/, '').trim();
      if (!u) return showToast('Bitte Twitch-Benutzernamen eingeben', '#f59e0b');
      const sec = Number(b.dataset.seconds) || 600;
      const reason = document.getElementById('modReasonInput')?.value?.trim() || 'Moderation';
      const ch = getActiveModChannel();
      const res = await fetch('/api/mod/timeout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, duration: sec, reason, channel: ch })
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok || data.success) {
        logModAction(`⏱️ Timeout an @${u} für ${sec}s (${reason}).`);
        showToast(`⏱️ @${u} für ${sec}s gestummt!`, '#f59e0b');
      } else {
        showToast(`Fehler: ${data.error || 'Timeout fehlgeschlagen'}`, '#ef4444');
      }
    });
  });
  const btnBan = document.getElementById('btnModBanUser');
  if (btnBan) {
    btnBan.addEventListener('click', async () => {
      const u = document.getElementById('modTargetUser')?.value?.replace(/^@/, '').trim();
      if (!u) return showToast('Bitte Twitch-Benutzernamen eingeben', '#f59e0b');
      const reason = document.getElementById('modReasonInput')?.value?.trim() || 'Bann durch StreamPulse';
      if (confirm(`⚠️ Möchtest du Nutzer @${u} wirklich DAUERHAFT aus dem Chat bannen?`)) {
        const ch = getActiveModChannel();
        const res = await fetch('/api/mod/ban', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: u, reason, channel: ch })
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok || data.success) {
          logModAction(`🔨 Nutzer @${u} dauerhaft gebannt (${reason}).`);
          showToast(`🔨 @${u} dauerhaft gebannt!`, '#ef4444');
        } else {
          showToast(`Fehler: ${data.error || 'Bann fehlgeschlagen'}`, '#ef4444');
        }
      }
    });
  }
  const btnUnban = document.getElementById('btnModUnbanUser');
  if (btnUnban) {
    btnUnban.addEventListener('click', async () => {
      const u = document.getElementById('modTargetUser')?.value?.replace(/^@/, '').trim();
      if (!u) return showToast('Bitte Twitch-Benutzernamen eingeben', '#f59e0b');
      const ch = getActiveModChannel();
      const res = await fetch('/api/mod/unban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, channel: ch })
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok || data.success) {
        logModAction(`🕊️ Nutzer @${u} entbannt.`);
        showToast(`🕊️ @${u} erfolgreich entbannt!`, '#10b981');
      } else {
        showToast(`Fehler: ${data.error || 'Entbannen fehlgeschlagen'}`, '#ef4444');
      }
    });
  }
  const btnPurge = document.getElementById('btnModPurgeUser');
  if (btnPurge) {
    btnPurge.addEventListener('click', async () => {
      const u = document.getElementById('modTargetUser')?.value?.replace(/^@/, '').trim();
      if (!u) return showToast('Bitte Twitch-Benutzernamen eingeben', '#f59e0b');
      const ch = getActiveModChannel();
      const res = await fetch('/api/mod/timeout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, duration: 1, reason: 'Purge', channel: ch })
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok || data.success) {
        logModAction(`🧼 Nachrichten von @${u} gelöscht (Purge).`);
        showToast(`🧼 Nachrichten von @${u} gelöscht!`, '#10b981');
      } else {
        showToast(`Fehler: ${data.error || 'Purge fehlgeschlagen'}`, '#ef4444');
      }
    });
  }
  const sendAnnounceBtn = document.getElementById('sendAnnounceBtn');
  if (sendAnnounceBtn) {
    sendAnnounceBtn.addEventListener('click', async () => {
      const text = document.getElementById('modAnnounceText')?.value?.trim();
      if (!text) return showToast('Bitte Ankündigungstext eingeben', '#f59e0b');
      const color = document.getElementById('modAnnounceColor')?.value || 'PRIMARY';
      const ok = await sendModAction('announce', { message: text, color });
      if (ok) {
        logModAction(`📢 Ankündigung gesendet: „${text}“`);
        showToast('📢 Farbige Ankündigung gesendet!', '#9146ff');
        const inp = document.getElementById('modAnnounceText');
        if (inp) inp.value = '';
      }
    });
  }
  document.querySelectorAll('.btn-announce-preset').forEach((b) => {
    b.addEventListener('click', () => {
      const inp = document.getElementById('modAnnounceText');
      if (inp) {
        inp.value = b.dataset.text || '';
        inp.focus();
      }
    });
  });
  const sendShoutoutBtn = document.getElementById('sendShoutoutBtn');
  if (sendShoutoutBtn) {
    sendShoutoutBtn.addEventListener('click', async () => {
      const u = document.getElementById('modShoutoutUser')?.value;
      await sendModShoutout(u);
    });
  }
  const btnClearModLog = document.getElementById('btnClearModLogBtn');
  if (btnClearModLog) {
    btnClearModLog.addEventListener('click', () => {
      const list = document.getElementById('modActionLogList');
      if (list) list.innerHTML = '<div class="hint" style="padding: 16px; text-align: center;">Noch keine Moderations-Aktionen in dieser Sitzung durchgeführt.</div>';
    });
  }

  // STREAMPULSE - AI CHAT RECAP MODAL
  const btnAiSummarize = document.getElementById('btnAiSummarizeChat');
  if (btnAiSummarize) {
    btnAiSummarize.addEventListener('click', () => openAiSummaryModal());
  }
  const closeAi1 = document.getElementById('closeAiSummaryBtn');
  const closeAi2 = document.getElementById('closeAiSummaryBtn2');
  const aiModal = document.getElementById('aiSummaryModal');
  if (closeAi1 && aiModal) closeAi1.addEventListener('click', () => aiModal.style.display = 'none');
  if (closeAi2 && aiModal) closeAi2.addEventListener('click', () => aiModal.style.display = 'none');
  const refreshAiBtn = document.getElementById('refreshAiSummaryBtn');
  if (refreshAiBtn) refreshAiBtn.addEventListener('click', () => fetchAiSummary());

  // Workspace Splitters & Width Sliders
  initWorkspaceResizers();
}

function initWorkspaceResizers() {
  const resizerRight = document.getElementById('resizerRight');
  const resizerLeft = document.getElementById('resizerLeft');
  const panel = document.getElementById('appLivePanel');
  const sidebar = document.getElementById('appSidebar');

  // RESIZE RIGHT (LIVE CHAT PANEL VIA MOUSE DRAG)
  if (resizerRight && panel) {
    resizerRight.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = panel.getBoundingClientRect().width;
      document.body.classList.add('is-resizing');
      resizerRight.classList.add('dragging');

      let currentW = startWidth;
      const onMouseMove = (moveEvt) => {
        const delta = startX - moveEvt.clientX;
        currentW = Math.max(260, Math.min(850, startWidth + delta));
        applyChatPanelWidth(currentW, false);
      };

      const onMouseUp = () => {
        document.body.classList.remove('is-resizing');
        resizerRight.classList.remove('dragging');
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        saveSettingsPatch({ chatPanelWidth: currentW }, true);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    });

    resizerRight.addEventListener('dblclick', () => {
      applyChatPanelWidth(380, true);
      showToast('Chat-Breite auf Standard (380 px) zurückgesetzt');
    });
  }

  // RESIZE LEFT (SIDEBAR VIA MOUSE DRAG)
  if (resizerLeft && sidebar) {
    resizerLeft.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = sidebar.getBoundingClientRect().width;
      document.body.classList.add('is-resizing');
      resizerLeft.classList.add('dragging');

      let currentW = startWidth;
      const onMouseMove = (moveEvt) => {
        const delta = moveEvt.clientX - startX;
        currentW = Math.max(170, Math.min(420, startWidth + delta));
        applySidebarWidth(currentW, false);
      };

      const onMouseUp = () => {
        document.body.classList.remove('is-resizing');
        resizerLeft.classList.remove('dragging');
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        saveSettingsPatch({ sidebarWidth: currentW }, true);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    });

    resizerLeft.addEventListener('dblclick', () => {
      applySidebarWidth(235, true);
      showToast('Seitenleiste auf Standard (235 px) zurückgesetzt');
    });
  }

  // SLIDERS
  const chatSlider = document.getElementById('chatPanelWidthSlider');
  if (chatSlider) {
    chatSlider.addEventListener('input', (e) => {
      const w = Number(e.target.value);
      applyChatPanelWidth(w, false);
      saveSettingsPatch({ chatPanelWidth: w });
    });
  }

  const sidebarSlider = document.getElementById('sidebarWidthSlider');
  if (sidebarSlider) {
    sidebarSlider.addEventListener('input', (e) => {
      const w = Number(e.target.value);
      applySidebarWidth(w, false);
      saveSettingsPatch({ sidebarWidth: w });
    });
  }

  // QUICK BUTTONS IN CHAT HEADER
  const quickNormal = document.getElementById('quickChatNormalBtn');
  if (quickNormal) {
    quickNormal.addEventListener('click', () => {
      applyChatPanelWidth(380, true);
      showToast('Chat-Breite: Normal (380 px)');
    });
  }

  const quickWide = document.getElementById('quickChatWideBtn');
  if (quickWide) {
    quickWide.addEventListener('click', () => {
      applyChatPanelWidth(540, true);
      showToast('Chat-Breite: Breit (540 px)', '#00f5d4');
    });
  }

  // Initialize Online Soundboard, Voice Changer & App Settings
  initOnlineSoundboard();
  initVoiceChangerUI();
  initAppSettingsUI();

  // Hook SoundEngine Play/Stop events to sync all sound cards
  if (window.soundEngine) {
    window.soundEngine.onSoundStart((soundId) => {
      document.querySelectorAll(`.sound-card[data-sound-id="${soundId}"]`).forEach((c) => {
        c.classList.add('playing');
        const b = c.querySelector('.sound-play-badge');
        if (b) {
          b.innerHTML = '⏹️ Stopp';
          b.style.background = '#ef4444';
          b.style.color = '#fff';
        }
      });
    });
    window.soundEngine.onSoundEnd((soundId) => {
      document.querySelectorAll(`.sound-card[data-sound-id="${soundId}"]`).forEach((c) => {
        c.classList.remove('playing');
        const b = c.querySelector('.sound-play-badge');
        if (b) {
          b.innerHTML = '▶️ Play';
          b.style.background = '';
          b.style.color = '';
        }
      });
    });
    window.soundEngine.onAllStop(() => {
      document.querySelectorAll('.sound-card').forEach((c) => {
        c.classList.remove('playing');
        const b = c.querySelector('.sound-play-badge');
        if (b) {
          b.innerHTML = '▶️ Play';
          b.style.background = '';
          b.style.color = '';
        }
      });
      document.querySelectorAll('.online-sound-card').forEach((c) => {
        c.classList.remove('playing');
        const prevBtn = c.querySelector('.btn-online-preview');
        if (prevBtn) prevBtn.innerHTML = '▶️ Vorhören';
      });
    });
  }

}

// WEBSOCKET CONNECTION
function connectWebSocket() {
  if (window._wsReconnectTimer) {
    clearTimeout(window._wsReconnectTimer);
    window._wsReconnectTimer = null;
  }
  if (window._activeAppWs) {
    try {
      window._activeAppWs.onclose = null;
      window._activeAppWs.onmessage = null;
      window._activeAppWs.close();
    } catch (e) {}
    window._activeAppWs = null;
  }

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);
  window._activeAppWs = ws;

  ws.onmessage = (event) => {
    if (window._activeAppWs !== ws) return;
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === 'init') {
        if (payload.data.version) updateAppVersionUI(payload.data.version);
        if (payload.data.settings) populateSettingsUI(payload.data.settings);
        if (payload.data.status) updateStatusUI(payload.data.status);
        if (typeof payload.data.overlayOpen === 'boolean') {
          updateOverlayButtonUI(payload.data.overlayOpen);
        }
        if (payload.data.updateStatus && payload.data.updateStatus.cachedUpdate) {
          handleUpdateStatus(payload.data.updateStatus.cachedUpdate);
        }
        if (payload.data.soundboardSounds) {
          allSoundboardSounds = payload.data.soundboardSounds;
          renderSoundboard();
        }
        if (payload.data.botCommands) renderBotCommands(payload.data.botCommands);
        if (payload.data.botTimers) renderBotTimers(payload.data.botTimers);
        if (payload.data.stats) updateStatsUI(payload.data.stats);
        if (payload.data.obsStatus) updateObsUI(payload.data.obsStatus);
        if (Array.isArray(payload.data.activityFeed)) {
          allActivityEvents = payload.data.activityFeed;
          updateActivityBadge();
          renderActivityFeed();
        }
        if (Array.isArray(payload.data.history)) {
          const list = document.getElementById('liveChatList');
          if (list) list.innerHTML = '';
          payload.data.history.slice(-40).forEach((m) => appendLiveChatMessage(m));
        }
        loadVoices(payload.data.voices);
        loadDisplays();
        loadAudioDevices();
        pollLiveStreamUptime();
      } else if (payload.type === 'status') {
        if (payload.data && payload.data.version) updateAppVersionUI(payload.data.version);
        updateStatusUI(payload.data);
      } else if (payload.type === 'overlayStatus') {
        if (payload.data && typeof payload.data.open === 'boolean') {
          updateOverlayButtonUI(payload.data.open);
        }
      } else if (payload.type === 'playSound') {
        const sid = payload.data && (payload.data.soundId || payload.data.id);
        const tid = payload.data && payload.data.triggerId;
        if (tid && window.__localTriggerIds instanceof Set && window.__localTriggerIds.has(tid)) {
          return;
        }
        const lastT = (sid && window.lastLocalSoundTriggers) ? (window.lastLocalSoundTriggers[sid] || 0) : 0;
        if (Date.now() - lastT > 2000) {
          if (window.soundEngine) {
            window.soundEngine.playSound(payload.data);
          }
        }
      } else if (payload.type === 'stopSound') {
        if (window.soundEngine && payload.data && payload.data.soundId) {
          window.soundEngine.stopSound(payload.data.soundId);
        }
      } else if (payload.type === 'stopAllSounds') {
        if (window.soundEngine) window.soundEngine.stopAll();
      } else if (payload.type === 'emergencyStop') {
        triggerEmergencyStopClient(false);
      } else if (payload.type === 'statsUpdated') {
        updateStatsUI(payload.data);
      } else if (payload.type === 'obsStatus') {
        updateObsUI(payload.data);
      } else if (payload.type === 'activityEvent') {
        appendActivityItem(payload.data, true);
      } else if (payload.type === 'activityCleared') {
        allActivityEvents = [];
        updateActivityBadge();
        renderActivityFeed();
      } else if (payload.type === 'soundboardUpdated') {
        allSoundboardSounds = payload.data;
        renderSoundboard();
      } else if (payload.type === 'streamPipStatus') {
        updateStreamPipButtonState(payload.data && payload.data.isOpen, payload.data && payload.data.channel);
      } else if (payload.type === 'botReply') {
        appendLiveChatMessage({
          username: 'StreamPulseBot',
          displayName: '🤖 StreamPulse Bot',
          color: '#00f5d4',
          channel: settings.channel || '',
          message: payload.data.reply,
          originalText: payload.data.reply,
          rawMessage: payload.data.reply,
          timestamp: payload.data.timestamp || Date.now(),
          isBot: true
        });
      } else if (payload.type === 'timerFired') {
        appendLiveChatMessage({
          username: 'StreamPulseTimer',
          displayName: '⏱️ Timer-Ansage',
          color: '#9146ff',
          channel: settings.channel || '',
          message: payload.data.message,
          originalText: payload.data.message,
          rawMessage: payload.data.message,
          timestamp: payload.data.timestamp || Date.now(),
          isBot: true
        });
      } else if (payload.type === 'hotkeyAction') {
        const act = payload.data && payload.data.action;
        if (act && typeof handleHotkeyAction === 'function') {
          handleHotkeyAction(act);
        }
      } else if (payload.type === 'face_filter_set') {
        if (typeof window.handleChatTriggeredFaceFilter === 'function') {
          window.handleChatTriggeredFaceFilter(payload.data || {});
        } else if (typeof window.selectFaceFilter === 'function' && payload.data?.filterId) {
          window.selectFaceFilter(payload.data.filterId);
        }
      } else if (payload.type === 'face_reaction') {
        const r = payload.data?.reaction;
        if (r && typeof window.triggerFaceReaction === 'function') {
          window.triggerFaceReaction(r, payload.data?.by ? `@${payload.data.by}` : '');
        }
      } else if (payload.type === 'hypeUpdated') {
        window.__spHypeState = payload.data || { hypeScore: 0, hypeTier: 0 };
        window.dispatchEvent(new CustomEvent('streampulse:hypeUpdated', { detail: window.__spHypeState }));
      } else if (payload.type === 'settingsUpdated') {
        if (payload.data?.liteMode) { location.replace('/lite.html'); return; }
        // Prevent out-of-order stale WebSocket echoes from reverting checkboxes/sliders right after local edits
        if (Date.now() - lastLocalSettingsWriteAt < 550) {
          settings = { ...payload.data, ...settings, ...pendingSettingsPatch };
          window.__spSettings = settings;
        } else {
          populateSettingsUI(payload.data);
        }
      } else if (payload.type === 'updateAvailable') {
        handleUpdateStatus(payload.data);
        showToast(`🚀 Update v${payload.data.latestVersion} verfügbar!`, '#10b981');
      } else if (payload.type === 'updateProgress') {
        setUpdatePipelineStep(2);
        const p = payload.data;
        const modalPWrap = document.getElementById('updateProgressWrap');
        const modalPTxt = document.getElementById('updateProgressText');
        const modalPPct = document.getElementById('updateProgressPercent');
        const modalPFill = document.getElementById('updateProgressBarFill');

        const infoPWrap = document.getElementById('infoDownloadProgressWrap');
        const infoPTxt = document.getElementById('infoDownloadProgressText');
        const infoPPct = document.getElementById('infoDownloadProgressPercent');
        const infoPFill = document.getElementById('infoDownloadProgressBarFill');

        if (modalPWrap) modalPWrap.style.display = 'flex';
        if (infoPWrap) infoPWrap.style.display = 'block';

        if (modalPPct) modalPPct.textContent = `${p.percent}%`;
        if (infoPPct) infoPPct.textContent = `${p.percent}%`;

        if (modalPFill) modalPFill.style.width = `${p.percent}%`;
        if (infoPFill) infoPFill.style.width = `${p.percent}%`;

        const mbTrans = (p.transferred / 1048576).toFixed(1);
        const mbTot = (p.total / 1048576).toFixed(1);
        const progressMsg = `Lade Update herunter: ${mbTrans} MB von ${mbTot} MB (${p.percent}%)`;
        if (modalPTxt) modalPTxt.textContent = progressMsg;
        if (infoPTxt) infoPTxt.textContent = progressMsg;
      } else if (payload.type === 'updateReady') {
        setUpdatePipelineStep(3);
        downloadedUpdateFilePath = payload.data.filePath;
        const modalStartBtn = document.getElementById('startUpdateDownloadBtn');
        const modalFinishBtn = document.getElementById('finishUpdateInstallBtn');
        const modalSilentBtn = document.getElementById('finishUpdateSilentBtn');
        const statusChip = document.getElementById('updateModalStatusChip');
        const modalPTxt = document.getElementById('updateProgressText');
        const modalPPct = document.getElementById('updateProgressPercent');
        const modalPFill = document.getElementById('updateProgressBarFill');

        const infoStartBtn = document.getElementById('infoStartDownloadBtn');
        const infoFinishBtn = document.getElementById('infoFinishInstallBtn');
        const infoPTxt = document.getElementById('infoDownloadProgressText');
        const infoPPct = document.getElementById('infoDownloadProgressPercent');
        const infoPFill = document.getElementById('infoDownloadProgressBarFill');

        if (modalPFill) modalPFill.style.width = '100%';
        if (infoPFill) infoPFill.style.width = '100%';
        if (modalPPct) modalPPct.textContent = '100%';
        if (infoPPct) infoPPct.textContent = '100%';
        if (statusChip) {
          statusChip.textContent = '📦 Bereit zum Setup';
          statusChip.style.background = 'rgba(0, 245, 212, 0.2)';
          statusChip.style.color = '#00f5d4';
        }

        const readyMsg = '✅ Download abgeschlossen! Starte Setup...';
        if (modalPTxt) modalPTxt.textContent = readyMsg;
        if (infoPTxt) infoPTxt.textContent = readyMsg;

        if (modalStartBtn) modalStartBtn.style.display = 'none';
        if (modalFinishBtn) {
          modalFinishBtn.style.display = 'inline-block';
          modalFinishBtn.disabled = false;
        }
        if (modalSilentBtn) {
          modalSilentBtn.style.display = 'inline-block';
          modalSilentBtn.disabled = false;
        }
        if (infoStartBtn) infoStartBtn.style.display = 'none';
        if (infoFinishBtn) {
          infoFinishBtn.style.display = 'inline-block';
          infoFinishBtn.disabled = false;
        }

        showToast('✅ Update heruntergeladen! Starte Installations-Assistent...', '#10b981');
        if (autoInstallAfterDownload) {
          autoInstallAfterDownload = false;
          setTimeout(() => {
            executeUpdateInstall(false);
          }, 900);
        }
      } else if (payload.type === 'updateError') {
        const modalStartBtn = document.getElementById('startUpdateDownloadBtn');
        const infoStartBtn = document.getElementById('infoStartDownloadBtn');
        [modalStartBtn, infoStartBtn].forEach((b) => {
          if (b) {
            b.disabled = false;
            b.textContent = '⬇️ Jetzt Update herunterladen & installieren';
          }
        });
        showToast(`❌ Update-Fehler: ${payload.data.error}`, '#ef4444');
      } else if (payload.type === 'authSuccess') {
        if (payload.data && payload.data.settings) {
          populateSettingsUI(payload.data.settings);
        }
        updateAuthProfileUI();
        showToast(`🎉 Erfolgreich angemeldet als @${payload.data.displayName || payload.data.username}!`, '#10b981');
        loadStreamerDashboard();
        loadFollowedChannels(true);
      } else if (payload.type === 'chatMessage') {
        appendLiveChatMessage(payload.data);
        if (shouldReadMessage(payload.data)) {
          const msgScope = getScopeForChannel(payload.data.channel || '');
          enqueueTTS(formatSpokenText(payload.data, msgScope), payload.data.username, msgScope);
        }
      } else if (payload.type === 'messageDeleted') {
        const msgId = payload.data && payload.data.messageId;
        if (msgId) {
          const el = document.querySelector(`#liveChatList [data-msg-id="${msgId}"]`);
          if (el) el.remove();
        }
      } else if (payload.type === 'chatCleared') {
        const list = document.getElementById('liveChatList');
        if (list) list.innerHTML = '';
      }
    } catch (e) {
      console.error('WS error:', e);
    }
  };

  ws.onclose = () => {
    if (window._activeAppWs === ws) {
      window._activeAppWs = null;
    }
    if (window._wsReconnectTimer) clearTimeout(window._wsReconnectTimer);
    window._wsReconnectTimer = setTimeout(connectWebSocket, 2500);
  };
}

function updateStatusUI(st) {
  if (!st) return;
  if (typeof st.overlayOpen === 'boolean') {
    updateOverlayButtonUI(st.overlayOpen);
  }
  const pill = document.getElementById('connectionPill');
  const txt = document.getElementById('connText');
  const chBadge = document.getElementById('chatChannelBadge');
  const isConn = Boolean(st.connected || st.status === 'connected');
  const isConnecting = Boolean(st.connecting || st.status === 'connecting');

  const activeDisplayChan = cleanChannelInput(
    (settings.activeChatTab && settings.activeChatTab !== 'all')
      ? settings.activeChatTab
      : (st.channel || settings.channel || '')
  );

  if (pill && txt) {
    pill.classList.toggle('connected', isConn);
    pill.classList.toggle('connecting', isConnecting && !isConn);
    pill.classList.toggle('disconnected', !isConn && !isConnecting);
    if (isConn) {
      txt.textContent = `Verbunden: #${activeDisplayChan || st.channel}`;
      pill.title = `Verbunden mit #${activeDisplayChan || st.channel} — Klicken für TTS & Kanal`;
    } else if (isConnecting) {
      txt.textContent = `Verbinde mit #${activeDisplayChan || st.channel || ''}...`;
      pill.title = `Verbindet mit #${activeDisplayChan || st.channel || ''}…`;
    } else {
      txt.textContent = st.error ? `Fehler: ${st.error}` : 'Nicht verbunden';
      pill.title = st.error
        ? `Verbindungsfehler: ${st.error} — Klicken für TTS & Kanal`
        : 'Nicht verbunden — Klicken zum Verbinden';
    }
  }
  if (chBadge && activeDisplayChan) {
    chBadge.textContent = `#${activeDisplayChan}`;
  }

  // Also sync the in-card status badge inside tab-voice ("Twitch-Kanal verbinden")
  const cardBanner = document.getElementById('channelConnectStatusBanner');
  if (cardBanner) {
    cardBanner.classList.toggle('connected', isConn);
    cardBanner.classList.toggle('connecting', isConnecting && !isConn);
    cardBanner.classList.toggle('disconnected', !isConn && !isConnecting);
    if (isConn) {
      cardBanner.textContent = `🟢 Verbunden: #${activeDisplayChan || st.channel}`;
    } else if (isConnecting) {
      cardBanner.textContent = `🟡 Verbinde mit #${activeDisplayChan || st.channel || ''}…`;
    } else {
      cardBanner.textContent = st.error ? `🔴 Fehler: ${st.error}` : '⚪ Nicht verbunden';
    }
  }

  if (st.isAuthenticated && st.authUsername) {
    settings.authUsername = st.authUsername;
    settings.authDisplayName = st.authDisplayName || st.authUsername;
    if (st.authAvatarUrl) settings.authAvatarUrl = st.authAvatarUrl;
    if (st.authBroadcasterType) settings.authBroadcasterType = st.authBroadcasterType;
    if (st.authFollowerCount !== undefined) settings.authFollowerCount = st.authFollowerCount;
    if (st.authViewCount !== undefined) settings.authViewCount = st.authViewCount;
    if (st.authDescription !== undefined) settings.authDescription = st.authDescription;
    if (!settings.authOAuthToken) settings.authOAuthToken = 'active';
    window.__spSettings = settings;
    updateAuthProfileUI();
    if (window.modernStudio && typeof window.modernStudio.refreshNav === 'function') {
      window.modernStudio.refreshNav();
    }
  }
}

// Periodic status sync as fallback so UI never gets out of sync
setInterval(async () => {
  try {
    const res = await fetch('/api/status');
    if (res.ok) {
      const st = await res.json();
      updateStatusUI(st);
    }
  } catch (e) {}
}, 3000);

// ==========================================================================
// v3.5.7: TWITCH LIVE PLAYER, KATEGORIEN & BOT CONTROLLER
// ==========================================================================
let currentTwitchPlayerChannel = '';
let isTwitchTheaterMode = false;

function initTwitchPlayerTab() {
  renderQuickStreamersBar();
  const ch = cleanChannelInput(
    currentTwitchPlayerChannel ||
    (settings.activeChatTab && settings.activeChatTab !== 'all' ? settings.activeChatTab : null) ||
    settings.channel ||
    (document.getElementById('twitchPlayerChannelInput') && document.getElementById('twitchPlayerChannelInput').value) ||
    'crew_sun79'
  );
  loadTwitchPlayerChannel(ch);
}

async function loadTwitchPlayerChannel(chName, updateInput = true, forceReload = false) {
  const clean = cleanChannelInput(chName);
  if (!clean) return;
  currentTwitchPlayerChannel = clean;

  const input = document.getElementById('twitchPlayerChannelInput');
  if (input && updateInput) input.value = clean;

  // Keep right-hand Stream-Chat & TTS button automatically synced with the stream opened in Twitch Live!
  if (updateInput && clean !== cleanChannelInput(settings.activeChatTab || '')) {
    const joined = (Array.isArray(settings.joinedChannels) ? settings.joinedChannels : []).map((c) => cleanChannelInput(c));
    if (joined.includes(clean)) {
      switchChatTab(clean);
    } else if (typeof joinChannelTab === 'function') {
      joinChannelTab(clean);
    }
  }

  // Streamer Hero Banner Updates (Sofortanzeige)
  const streamerNameEl = document.getElementById('twitchPlayerStreamerName');
  if (streamerNameEl) streamerNameEl.textContent = clean;

  const titleEl = document.getElementById('twitchPlayerStreamTitle');
  if (titleEl) titleEl.textContent = `Live-Übertragung von ${clean} • Jetzt ansehen`;

  const gameTagEl = document.getElementById('twitchPlayerGameTag');
  if (gameTagEl) gameTagEl.textContent = `🎮 ${clean} Live Stream`;

  const extLink = document.getElementById('twitchTabExternalLink');
  if (extLink) extLink.href = `https://twitch.tv/${clean}`;

  document.querySelectorAll('#twitchQuickStreamersBar .quick-ch-chip').forEach((chip) => {
    chip.classList.toggle('active', cleanChannelInput(chip.dataset.channel) === clean);
  });

  const isTwitchLiveTabActive = document.getElementById('tab-twitch-player')?.classList.contains('active');
  const videoIframe = document.getElementById('twitchTabMainPlayerIframe');
  if (videoIframe) {
    if (isTwitchLiveTabActive) {
      const targetSrc = buildTwitchPlayerUrl(clean, Boolean(settings.inAppStreamMuted), true);
      if (forceReload || !videoIframe.src || !videoIframe.src.includes(`channel=${encodeURIComponent(clean)}`)) {
        videoIframe.src = targetSrc;
      }
      syncAllStreamMuteButtonsUI();
    } else {
      videoIframe.src = '';
    }
  }

  // Live-Metadaten via Twitch GQL abrufen & Hero-Leiste aktualisieren
  try {
    const res = await fetch(`/api/twitch/channel-status/${encodeURIComponent(clean)}`);
    const json = await res.json();
    if (json.ok && json.data && currentTwitchPlayerChannel === clean) {
      const data = json.data;
      if (streamerNameEl) streamerNameEl.textContent = data.displayName || clean;

      const avatarEl = document.getElementById('twitchPlayerAvatar');
      if (avatarEl && data.avatarUrl) avatarEl.src = data.avatarUrl;

      const liveDot = document.getElementById('twitchPlayerLiveIndicator');
      const livePill = document.getElementById('twitchPlayerLiveStatusPill');
      const viewersBadge = document.getElementById('twitchPlayerViewersBadge');
      const viewersNum = document.getElementById('twitchPlayerViewersNum');

      if (data.isLive) {
        if (liveDot) liveDot.style.background = '#ef4444';
        if (livePill) {
          livePill.textContent = '🔴 LIVE';
          livePill.style.background = 'rgba(239, 68, 68, 0.2)';
          livePill.style.borderColor = '#ef4444';
          livePill.style.color = '#ef4444';
        }
        if (viewersBadge) viewersBadge.style.display = 'inline-flex';
        if (viewersNum) viewersNum.textContent = Number(data.viewerCount).toLocaleString('de-DE');
      } else {
        if (liveDot) liveDot.style.background = '#64748b';
        if (livePill) {
          livePill.textContent = '⚪ OFFLINE';
          livePill.style.background = 'rgba(100, 116, 139, 0.2)';
          livePill.style.borderColor = '#64748b';
          livePill.style.color = '#94a3b8';
        }
        if (viewersBadge) viewersBadge.style.display = 'none';
      }

      const partnerBadge = document.getElementById('twitchPlayerVerifiedBadge');
      if (partnerBadge) {
        partnerBadge.style.display = (data.isPartner || data.isAffiliate) ? 'inline-flex' : 'none';
      }

      if (titleEl && data.title) {
        titleEl.textContent = data.title;
        titleEl.title = data.title;
      }

      if (gameTagEl && data.gameName) {
        gameTagEl.textContent = `🎮 ${data.gameName}`;
      }
    }
  } catch (err) {
    console.warn('[TwitchHero] Fehler beim Laden der Live-Metadaten:', err);
  }
}

// TWITCH KATEGORIEN & BROWSE
let currentCategoriesList = [];
let selectedCategoryGenre = 'all';

async function initCategoriesTab() {
  await loadCategories();
}

async function loadCategories(genre = selectedCategoryGenre, query = '') {
  selectedCategoryGenre = genre;
  const container = document.getElementById('categoriesGridContainer');
  if (!container) return;

  try {
    const sortVal = (document.getElementById('categoriesSortSelect') && document.getElementById('categoriesSortSelect').value) || 'popular';
    const url = `/api/twitch/categories?genre=${encodeURIComponent(genre)}&q=${encodeURIComponent(query)}`;
    const res = await fetch(url);
    const data = await res.json();
    let list = (data && data.categories) || [];

    if (sortVal === 'alpha') {
      list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (sortVal === 'viewers') {
      const parseV = (v) => parseInt(String(v || '0').replace(/[^0-9]/g, ''), 10) || 0;
      list.sort((a, b) => parseV(b.viewers || b.viewerCount) - parseV(a.viewers || a.viewerCount));
    }

    currentCategoriesList = list;
    renderCategoriesGrid(list);
  } catch (err) {
    container.innerHTML = '<div class="empty-hint" style="grid-column:1/-1;text-align:center;padding:40px;color:#ef4444;">Fehler beim Laden der Kategorien.</div>';
  }
}

function setCategoriesLayout(layout, persist = false) {
  const container = document.getElementById('categoriesGridContainer');
  const toggle = document.getElementById('categoriesLayoutToggle');
  if (!container) return;
  container.classList.remove('layout-grid', 'layout-list', 'layout-compact');
  container.classList.add(`layout-${layout}`);
  if (toggle) {
    toggle.querySelectorAll('.layout-toggle-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.layout === layout);
    });
  }
  try {
    localStorage.setItem('streampulse_categories_layout', layout);
  } catch (e) {}
  if (persist && settings.categoriesLayout !== layout) {
    settings.categoriesLayout = layout;
    saveSettingsPatch({ categoriesLayout: layout }, true);
  }
}

function renderCategoriesGrid(categories) {
  const container = document.getElementById('categoriesGridContainer');
  if (!container) return;
  if (!Array.isArray(categories) || categories.length === 0) {
    container.innerHTML = '<div class="empty-hint" style="grid-column:1/-1;text-align:center;padding:40px;color:#94a3b8;">Keine Kategorien für diese Suche gefunden.</div>';
    return;
  }

  container.innerHTML = '';
  categories.forEach((cat) => {
    const card = document.createElement('div');
    card.className = 'category-card';
    const boxArt = (cat.box_art_url || '')
      .replace('{width}', '285')
      .replace('{height}', '380') || 'icon.png';
    const viewers = cat.viewers || '10.000+';

    const tagsHtml = Array.isArray(cat.tags)
      ? cat.tags.slice(0, 3).map((t) => `<span class="category-tag-chip">${escapeHtml(t)}</span>`).join('')
      : '';

    card.innerHTML = `
      <div class="category-cover-wrap">
        <img class="category-box-img" src="${boxArt}" alt="${escapeHtml(cat.name)}" loading="lazy" onerror="this.onerror=null; this.src='icon.png';">
        <span class="category-viewers-badge">🔴 ${viewers}</span>
      </div>
      <div class="category-info-body">
        <div class="category-title" title="${escapeHtml(cat.name)}">${escapeHtml(cat.name)}</div>
        <div class="category-tags-row">${tagsHtml}</div>
        <button type="button" class="category-card-btn">🎬 Live-Streams ansehen</button>
      </div>
    `;

    card.addEventListener('click', () => {
      openCategoryStreamsModal(cat);
    });

    container.appendChild(card);
  });
}

let activeCategoryStreams = [];
let categoryStreamsLangFilter = 'all';
let categoryStreamsSearchQuery = '';
let categoryStreamsSort = 'viewers_desc';

async function openCategoryStreamsModal(category) {
  const modal = document.getElementById('categoryStreamsModal');
  const title = document.getElementById('categoryModalTitle');
  const boxArt = document.getElementById('categoryModalBoxArt');
  const viewersBadge = document.getElementById('categoryModalViewers');
  const streamsCount = document.getElementById('categoryModalStreamsCount');
  const list = document.getElementById('categoryStreamsList');
  if (!modal || !list) return;

  title.textContent = `📡 Live-Streams: ${category.name}`;
  if (boxArt) {
    boxArt.src = (category.box_art_url || '').replace('{width}', '100').replace('{height}', '130') || 'icon.png';
  }
  if (viewersBadge) {
    viewersBadge.textContent = category.viewers ? `🔴 ${category.viewers}` : '🔴 Live';
  }
  if (streamsCount) streamsCount.textContent = 'Lade Live-Streams...';

  list.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:30px;">📡 Lade Live-Streams für diese Kategorie...</div>';
  modal.style.display = 'flex';

  categoryStreamsSearchQuery = '';
  categoryStreamsLangFilter = 'all';
  categoryStreamsSort = 'viewers_desc';

  const sInput = document.getElementById('categoryStreamsSearchInput');
  if (sInput) sInput.value = '';

  document.querySelectorAll('#categoryStreamsLangChips .chip-filter').forEach((c) => {
    c.classList.toggle('active', c.dataset.lang === 'all');
  });

  try {
    const res = await fetch(`/api/twitch/category-streams/${encodeURIComponent(category.id || '')}?limit=100`);
    const data = await res.json();
    activeCategoryStreams = (data && data.streams) || [];
    renderCategoryStreams();
  } catch (err) {
    list.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:30px;color:#ef4444;">Fehler beim Laden der Streams.</div>';
  }
}

function renderCategoryStreams() {
  const list = document.getElementById('categoryStreamsList');
  const streamsCount = document.getElementById('categoryModalStreamsCount');
  const modal = document.getElementById('categoryStreamsModal');
  if (!list) return;

  const q = categoryStreamsSearchQuery.trim().toLowerCase();
  let filtered = activeCategoryStreams.filter((st) => {
    if (categoryStreamsLangFilter === 'de') {
      const isDe = st.language === 'de' || (st.title && /[äöüß]|deutsch|ger\b/i.test(st.title));
      if (!isDe) return false;
    } else if (categoryStreamsLangFilter === 'en') {
      if (st.language && st.language !== 'en') return false;
    }
    if (q) {
      const matchName = (st.displayName || '').toLowerCase().includes(q) || (st.login || '').toLowerCase().includes(q);
      const matchTitle = (st.title || '').toLowerCase().includes(q);
      if (!matchName && !matchTitle) return false;
    }
    return true;
  });

  // Sort
  if (categoryStreamsSort === 'viewers_asc') {
    filtered.sort((a, b) => (a.viewerCount || 0) - (b.viewerCount || 0));
  } else if (categoryStreamsSort === 'alpha') {
    filtered.sort((a, b) => (a.displayName || a.login).localeCompare(b.displayName || b.login));
  } else {
    filtered.sort((a, b) => (b.viewerCount || 0) - (a.viewerCount || 0));
  }

  if (streamsCount) {
    streamsCount.textContent = `Zeige ${filtered.length} von ${activeCategoryStreams.length} Live-Streams`;
  }

  if (filtered.length === 0) {
    list.innerHTML = '<div class="hint" style="grid-column:1/-1;text-align:center;padding:40px;color:#94a3b8;">Keine Live-Streams für diese Filtereinstellungen gefunden.</div>';
    return;
  }

  list.innerHTML = '';
  filtered.forEach((st) => {
    const card = document.createElement('div');
    card.className = 'followed-card';
    const thumb = (st.thumbnailUrl || '')
      .replace('{width}', '440')
      .replace('{height}', '248') || 'icon.png';
    const langFlag = (st.language === 'de') ? '🇩🇪 DE' : ((st.language === 'en') ? '🇬🇧 EN' : (st.language ? `🌐 ${st.language.toUpperCase()}` : ''));

    card.innerHTML = `
      <div class="followed-thumb-wrap">
        <img src="${thumb}" alt="${escapeHtml(st.displayName)}" class="followed-thumb-img" onerror="this.onerror=null; this.src='icon.png';">
        <div class="followed-thumb-overlay">
          <div class="followed-thumb-top">
            <span class="followed-status-badge live">🔴 LIVE (${(st.viewerCount || 0).toLocaleString('de-DE')})</span>
            ${langFlag ? `<span class="followed-status-badge offline" style="background:rgba(0,0,0,0.65);">${langFlag}</span>` : ''}
          </div>
          <div class="followed-hover-actions">
            <button type="button" class="followed-hover-btn primary btn-modal-watch" style="flex:1;">
              🎬 Stream sofort ansehen
            </button>
          </div>
        </div>
      </div>
      <div class="followed-card-body">
        <div class="followed-streamer-row">
          <div class="followed-avatar-circle">
            ${st.avatarUrl ? `<img src="${escapeHtml(st.avatarUrl)}" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">` : (st.displayName || '?')[0].toUpperCase()}
          </div>
          <div class="followed-streamer-meta">
            <div class="followed-streamer-name">
              <span>@${escapeHtml(st.displayName || st.login)}</span>
            </div>
            <div class="followed-game-tag">🎮 ${escapeHtml(st.gameName || 'Twitch')}</div>
          </div>
        </div>
        <div class="followed-stream-title" title="${escapeHtml(st.title || '')}">${escapeHtml(st.title || 'Kein Titel')}</div>
      </div>
      <div class="followed-card-footer">
        <button type="button" class="footer-btn btn-modal-watch">🎬 Stream ansehen</button>
        <button type="button" class="footer-btn btn-modal-chat">💬 Chat &amp; TTS</button>
      </div>
    `;

    const handleWatch = () => {
      if (modal) modal.style.display = 'none';
      switchToTab('tab-twitch-player');
      loadTwitchPlayerChannel(st.login);
      openStreamerInNewTab(st.login);
    };

    const handleChat = (e) => {
      e.stopPropagation();
      openStreamerInNewTab(st.login);
      showToast(`💬 Kanal #${st.login} verbunden!`, '#10b981');
    };

    card.querySelectorAll('.btn-modal-watch').forEach((b) => b.addEventListener('click', handleWatch));
    card.querySelectorAll('.btn-modal-chat').forEach((b) => b.addEventListener('click', handleChat));
    card.addEventListener('click', (e) => {
      if (!e.target.closest('button')) handleWatch();
    });

    list.appendChild(card);
  });
}

// BIND EXTRA V3.5.7 UI EVENTS
function bindV357UIEvents() {
  // Twitch Live Controls
  const loadBtn = document.getElementById('twitchPlayerLoadBtn');
  const channelInput = document.getElementById('twitchPlayerChannelInput');
  if (loadBtn && channelInput) {
    loadBtn.addEventListener('click', () => {
      loadTwitchPlayerChannel(channelInput.value);
    });
    channelInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') loadTwitchPlayerChannel(e.target.value);
    });
  }

  renderQuickStreamersBar();

  const theaterBtn = document.getElementById('twitchTabTheaterBtn');
  if (theaterBtn) {
    theaterBtn.addEventListener('click', () => {
      const split = document.getElementById('twitchPlayerSplitLayout');
      if (split) {
        split.classList.toggle('theater-mode');
        isTwitchTheaterMode = split.classList.contains('theater-mode');
        theaterBtn.textContent = isTwitchTheaterMode ? '💬 Chat einblenden' : '⛶ Chat umschalten';
      }
    });
  }

  const toggleSplitChat = document.getElementById('toggleSplitChatBtn');
  if (toggleSplitChat) {
    toggleSplitChat.addEventListener('click', () => {
      const split = document.getElementById('twitchPlayerSplitLayout');
      if (split) {
        split.classList.add('theater-mode');
        if (theaterBtn) theaterBtn.textContent = '💬 Chat einblenden';
      }
    });
  }

  const reloadTwitchBtn = document.getElementById('twitchTabReloadBtn');
  if (reloadTwitchBtn) {
    reloadTwitchBtn.addEventListener('click', () => {
      const ch = currentTwitchPlayerChannel || (settings.activeChatTab && settings.activeChatTab !== 'all' ? settings.activeChatTab : null) || settings.channel || 'crew_sun79';
      loadTwitchPlayerChannel(ch, false, true);
      showToast(`🔄 Stream #${ch} wird neu geladen...`, '#9146ff');
    });
  }

  const pipTwitchBtn = document.getElementById('twitchTabPipBtn');
  if (pipTwitchBtn) {
    pipTwitchBtn.addEventListener('click', async () => {
      const targetCh = currentTwitchPlayerChannel || (settings.activeChatTab && settings.activeChatTab !== 'all' ? settings.activeChatTab : null) || settings.channel || 'crew_sun79';
      await fetch('/api/stream/toggle-pip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: targetCh })
      });
      showToast(`🪟 Stream-PiP für #${targetCh} umgeschaltet`, '#a855f7');
    });
  }

  // Categories Controls
  const catSearch = document.getElementById('categoriesSearchInput');
  if (catSearch) {
    catSearch.addEventListener('input', (e) => {
      loadCategories(selectedCategoryGenre, e.target.value);
    });
  }

  const catSort = document.getElementById('categoriesSortSelect');
  if (catSort) {
    catSort.addEventListener('change', () => {
      settings.categoriesSort = catSort.value;
      saveSettingsPatch({ categoriesSort: catSort.value }, true);
      loadCategories(selectedCategoryGenre, catSearch ? catSearch.value : '');
    });
  }

  document.querySelectorAll('#categoriesGenreChips .chip-filter').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#categoriesGenreChips .chip-filter').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      loadCategories(chip.dataset.genre, catSearch ? catSearch.value : '');
    });
  });

  const catRefresh = document.getElementById('refreshCategoriesBtn');
  if (catRefresh) {
    catRefresh.addEventListener('click', () => {
      loadCategories(selectedCategoryGenre, catSearch ? catSearch.value : '');
      showToast('🔄 Kategorien aktualisiert');
    });
  }

  // Categories Layout Toggle (Kacheln / Liste / Kompakt)
  const catLayoutToggle = document.getElementById('categoriesLayoutToggle');
  if (catLayoutToggle) {
    catLayoutToggle.querySelectorAll('.layout-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const layout = btn.dataset.layout || 'grid';
        setCategoriesLayout(layout, true);
        playUiCyberSound('click');
      });
    });
    const savedLayout = settings.categoriesLayout || localStorage.getItem('streampulse_categories_layout') || 'grid';
    setCategoriesLayout(savedLayout, false);
  }

  const closeCatModal = document.getElementById('closeCategoryStreamsModalBtn');
  if (closeCatModal) {
    closeCatModal.addEventListener('click', () => {
      const modal = document.getElementById('categoryStreamsModal');
      if (modal) modal.style.display = 'none';
    });
  }

  // Category Streams Modal Toolbar Events
  const catStreamsSearch = document.getElementById('categoryStreamsSearchInput');
  if (catStreamsSearch) {
    catStreamsSearch.addEventListener('input', (e) => {
      categoryStreamsSearchQuery = e.target.value;
      renderCategoryStreams();
    });
  }

  document.querySelectorAll('#categoryStreamsLangChips .chip-filter').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#categoryStreamsLangChips .chip-filter').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      categoryStreamsLangFilter = chip.dataset.lang || 'all';
      renderCategoryStreams();
    });
  });

  const catStreamsSort = document.getElementById('categoryStreamsSortSelect');
  if (catStreamsSort) {
    catStreamsSort.addEventListener('change', (e) => {
      categoryStreamsSort = e.target.value;
      renderCategoryStreams();
    });
  }

  // Followed Channels Extra Toolbar Events
  const followedSort = document.getElementById('followedSortSelect');
  if (followedSort) {
    followedSort.addEventListener('change', (e) => {
      followedSortOrder = e.target.value;
      settings.followedSortOrder = followedSortOrder;
      saveSettingsPatch({ followedSortOrder }, true);
      renderFollowedChannels();
    });
  }

  const followedImport = document.getElementById('followedImportBtn');
  if (followedImport) {
    followedImport.addEventListener('click', async () => {
      const input = prompt('Gib einen oder mehrere Twitch-Kanalnamen ein (z.B. zarbex, gronkhtv, eliasn97):\n\nGetrennt durch Komma oder Leerzeichen:');
      if (!input || !input.trim()) return;
      try {
        const res = await fetch('/api/channels/followed/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channels: input.trim() })
        });
        const d = await res.json();
        if (d.ok) {
          showToast(`✅ ${d.count || 1} Kanäle erfolgreich importiert!`, '#10b981');
          await loadFollowedChannels(true);
        } else {
          showToast(d.error || 'Fehler beim Importieren', '#ef4444');
        }
      } catch (err) {
        showToast('Verbindungsfehler beim Importieren', '#ef4444');
      }
    });
  }

  const followedReAuth = document.getElementById('btnFollowedReAuth');
  if (followedReAuth) {
    followedReAuth.addEventListener('click', () => {
      switchToTab('tab-auth');
      const startBtn = document.getElementById('startDirectWindowAuthBtn') || document.getElementById('startBrowserAuthBtn');
      if (startBtn) startBtn.click();
    });
  }

  // Queue Box Minimize Toggle
  const toggleQueueBtn = document.getElementById('toggleQueueBoxBtn');
  if (toggleQueueBtn) {
    toggleQueueBtn.addEventListener('click', () => {
      const q = document.getElementById('ttsQueueBox');
      if (q) {
        q.classList.toggle('is-minimized');
        const min = q.classList.contains('is-minimized');
        toggleQueueBtn.textContent = min ? '▸' : '▾';
      }
    });
  }

  // Bot Command Modal
  const addCmdBtn = document.getElementById('btnAddBotCommandBtn');
  const addCmdQuick = document.getElementById('btnAddBotCommandQuickBtn');
  [addCmdBtn, addCmdQuick].forEach((b) => {
    if (b) b.addEventListener('click', () => openBotCommandModal(null));
  });

  const cancelCmdBtn = document.getElementById('cancelBotCmdBtn');
  if (cancelCmdBtn) {
    cancelCmdBtn.addEventListener('click', () => {
      const modal = document.getElementById('botCommandModal');
      if (modal) modal.style.display = 'none';
    });
  }

  const saveCmdBtn = document.getElementById('saveBotCmdBtn');
  if (saveCmdBtn) {
    saveCmdBtn.addEventListener('click', async () => {
      const id = document.getElementById('modalCmdId').value;
      const trigger = document.getElementById('modalCmdTrigger').value.trim();
      const response = document.getElementById('modalCmdResponse').value.trim();
      const cooldown = Number(document.getElementById('modalCmdCooldown').value) || 10;
      const role = document.getElementById('modalCmdRole').value;

      if (!trigger) {
        showToast('⚠️ Bitte Befehlsauslöser (z.B. !discord) angeben!', '#f59e0b');
        return;
      }

      try {
        const res = await fetch('/api/bot/command/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, trigger, response, cooldown, role, enabled: true })
        });
        const data = await res.json();
        if (data.ok) {
          currentBotCommands = data.commands;
          renderBotCommands();
          document.getElementById('botCommandModal').style.display = 'none';
          showToast(`✅ Befehl ${trigger} gespeichert!`, '#10b981');
        }
      } catch (err) {
        showToast('Fehler beim Speichern', '#ef4444');
      }
    });
  }

  // Bot Timer Modal
  const addTimerBtn = document.getElementById('btnAddBotTimerBtn');
  const addTimerQuick = document.getElementById('btnAddBotTimerQuickBtn');
  [addTimerBtn, addTimerQuick].forEach((b) => {
    if (b) b.addEventListener('click', () => openBotTimerModal(null));
  });

  const cancelTimerBtn = document.getElementById('cancelBotTimerBtn');
  if (cancelTimerBtn) {
    cancelTimerBtn.addEventListener('click', () => {
      const modal = document.getElementById('botTimerModal');
      if (modal) modal.style.display = 'none';
    });
  }

  const saveTimerBtn = document.getElementById('saveBotTimerBtn');
  if (saveTimerBtn) {
    saveTimerBtn.addEventListener('click', async () => {
      const id = document.getElementById('modalTimerId').value;
      const name = document.getElementById('modalTimerName').value.trim();
      const message = document.getElementById('modalTimerMessage').value.trim();
      const intervalMinutes = Number(document.getElementById('modalTimerInterval').value) || 15;
      const minChatLines = Number(document.getElementById('modalTimerLines').value) || 2;

      if (!name) {
        showToast('⚠️ Bitte Namen für den Timer angeben!', '#f59e0b');
        return;
      }

      try {
        const res = await fetch('/api/bot/timer/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, name, message, intervalMinutes, minChatLines, enabled: true })
        });
        const data = await res.json();
        if (data.ok) {
          currentBotTimers = data.timers;
          renderBotTimers();
          document.getElementById('botTimerModal').style.display = 'none';
          showToast(`✅ Timer "${name}" gespeichert!`, '#10b981');
        }
      } catch (err) {
        showToast('Fehler beim Speichern', '#ef4444');
      }
    });
  }

  // Variable insert buttons in Bot modal
  document.querySelectorAll('.insert-var-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ta = document.getElementById('modalCmdResponse');
      if (ta) {
        const v = btn.dataset.var;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        ta.value = ta.value.substring(0, start) + v + ta.value.substring(end);
        ta.focus();
        ta.selectionStart = ta.selectionEnd = start + v.length;
      }
    });
  });

  const cmdSearch = document.getElementById('botCommandSearchInput');
  if (cmdSearch) {
    cmdSearch.addEventListener('input', () => {
      renderBotCommands();
    });
  }
}

// ==========================================================================
// v3.5.8: TWITCH CHAT 2.0, EMOTE PICKER & NEXT-GEN THEMES / AMBIENT ENGINE
// ==========================================================================
function bindV358UIEvents() {
  // 1. Twitch Emote Picker Popover
  const emoteBtn = document.getElementById('btnChatEmotePicker');
  const emotePopover = document.getElementById('twitchEmotePickerPopover');
  const closeEmoteBtn = document.getElementById('closeEmotePickerBtn');
  const emoteGrid = document.getElementById('emotePickerGrid');
  const chatInput = document.getElementById('sendChatInput');

  if (emoteGrid && Array.isArray(TWITCH_POPULAR_EMOTES)) {
    emoteGrid.innerHTML = '';
    TWITCH_POPULAR_EMOTES.forEach((em) => {
      const chip = document.createElement('div');
      chip.className = 'emote-chip';
      chip.title = em.code;
      chip.innerHTML = `<img src="${em.url}" alt="${em.code}" loading="lazy">`;
      chip.addEventListener('click', () => {
        if (chatInput) {
          const start = chatInput.selectionStart || chatInput.value.length;
          const end = chatInput.selectionEnd || chatInput.value.length;
          chatInput.value = chatInput.value.substring(0, start) + em.code + ' ' + chatInput.value.substring(end);
          chatInput.focus();
          chatInput.selectionStart = chatInput.selectionEnd = start + em.code.length + 1;
          const counter = document.getElementById('chatCharCounter');
          if (counter) counter.textContent = `${chatInput.value.length}/500`;
        }
        if (emotePopover) emotePopover.style.display = 'none';
        playUiCyberSound('click');
      });
      emoteGrid.appendChild(chip);
    });
  }

  if (emoteBtn && emotePopover) {
    emoteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVis = emotePopover.style.display === 'flex';
      emotePopover.style.display = isVis ? 'none' : 'flex';
      playUiCyberSound('click');
    });
  }

  if (closeEmoteBtn && emotePopover) {
    closeEmoteBtn.addEventListener('click', () => {
      emotePopover.style.display = 'none';
    });
  }

  document.addEventListener('click', (e) => {
    if (emotePopover && emotePopover.style.display === 'flex') {
      if (!emotePopover.contains(e.target) && e.target !== emoteBtn) {
        emotePopover.style.display = 'none';
      }
    }
  });

  // 2. Chat Input Character Counter
  if (chatInput) {
    chatInput.addEventListener('input', () => {
      const counter = document.getElementById('chatCharCounter');
      if (counter) counter.textContent = `${chatInput.value.length}/500`;
    });
  }

  const sendForm = document.getElementById('sendChatForm');
  if (sendForm) {
    sendForm.addEventListener('submit', () => {
      if (settings.chatMessageSoundEnabled === true) {
        playUiCyberSound('chat', true);
      }
    });
  }

  // 3. Chat Settings Dropdown (portaled to body with fixed viewport-clamped coordinates so it is NEVER covered or clipped!)
  const settingsBtn = document.getElementById('chatSettingsToggleBtn');
  const settingsDropdown = document.getElementById('chatSettingsDropdown');
  const closeSettingsBtn = document.getElementById('closeChatSettingsBtn');

  const positionChatSettingsDropdown = () => {
    if (!settingsBtn || !settingsDropdown) return;
    const rect = settingsBtn.getBoundingClientRect();
    const dropW = Math.min(274, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - dropW - 12, rect.right - dropW));
    const top = Math.max(54, Math.min(window.innerHeight - 230, rect.bottom + 8));
    settingsDropdown.style.width = `${dropW}px`;
    settingsDropdown.style.left = `${Math.round(left)}px`;
    settingsDropdown.style.right = 'auto';
    settingsDropdown.style.top = `${Math.round(top)}px`;
  };

  if (settingsDropdown && settingsDropdown.parentElement !== document.body) {
    document.body.appendChild(settingsDropdown);
  }

  if (settingsDropdown) {
    settingsDropdown.addEventListener('click', (e) => e.stopPropagation());
    settingsDropdown.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  if (settingsBtn && settingsDropdown) {
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVis = settingsDropdown.style.display === 'flex';
      if (isVis) {
        settingsDropdown.style.display = 'none';
      } else {
        settingsDropdown.style.display = 'flex';
        positionChatSettingsDropdown();
      }
      playUiCyberSound('click');
    });
    window.addEventListener('resize', () => {
      if (settingsDropdown.style.display === 'flex') positionChatSettingsDropdown();
    });
  }

  if (closeSettingsBtn && settingsDropdown) {
    closeSettingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      settingsDropdown.style.display = 'none';
    });
  }

  document.addEventListener('click', (e) => {
    if (settingsDropdown && settingsDropdown.style.display === 'flex') {
      if (!settingsDropdown.contains(e.target) && !settingsBtn?.contains(e.target)) {
        settingsDropdown.style.display = 'none';
      }
    }
  });

  // Unified Chat Display Preferences helper (instant live CSS-class effect on ALL existing & new messages!)
  window.applyChatDisplayPreferences = function applyChatDisplayPreferences(src = settings) {
    const showTimes = src.chatShowTimestamps !== false;
    const showBadges = src.chatShowBadges !== false;
    const showEmotes = src.chatRichEmotes !== false;
    const fontSize = Math.max(11, Math.min(18, Number(src.chatFontSize || 13)));

    const listEl = document.getElementById('liveChatList');
    if (listEl) {
      listEl.classList.toggle('chat-hide-timestamps', !showTimes);
      listEl.classList.toggle('chat-hide-badges', !showBadges);
      listEl.classList.toggle('chat-plain-emotes', !showEmotes);
      listEl.style.setProperty('--chat-font-size', `${fontSize}px`);
    }
    document.documentElement.style.setProperty('--chat-font-size', `${fontSize}px`);

    const tEl = document.getElementById('chatToggleTimestamps');
    if (tEl) tEl.checked = showTimes;
    const bEl = document.getElementById('chatToggleBadges');
    if (bEl) bEl.checked = showBadges;
    const eEl = document.getElementById('chatToggleRichEmotes');
    if (eEl) eEl.checked = showEmotes;
    const sEl = document.getElementById('chatFontSizeSlider');
    if (sEl) sEl.value = String(fontSize);
    const vEl = document.getElementById('chatFontSizeVal');
    if (vEl) vEl.textContent = `${fontSize} px`;
  };

  // Chat preference toggles
  const toggleTimes = document.getElementById('chatToggleTimestamps');
  if (toggleTimes) {
    toggleTimes.addEventListener('change', () => {
      settings.chatShowTimestamps = toggleTimes.checked;
      window.applyChatDisplayPreferences(settings);
      saveSettingsPatch({ chatShowTimestamps: toggleTimes.checked }, true);
    });
  }

  const toggleBadges = document.getElementById('chatToggleBadges');
  if (toggleBadges) {
    toggleBadges.addEventListener('change', () => {
      settings.chatShowBadges = toggleBadges.checked;
      window.applyChatDisplayPreferences(settings);
      saveSettingsPatch({ chatShowBadges: toggleBadges.checked }, true);
    });
  }

  const toggleEmotes = document.getElementById('chatToggleRichEmotes');
  if (toggleEmotes) {
    toggleEmotes.addEventListener('change', () => {
      settings.chatRichEmotes = toggleEmotes.checked;
      window.applyChatDisplayPreferences(settings);
      saveSettingsPatch({ chatRichEmotes: toggleEmotes.checked }, true);
    });
  }

  const fontSlider = document.getElementById('chatFontSizeSlider');
  if (fontSlider) {
    fontSlider.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      settings.chatFontSize = val;
      window.applyChatDisplayPreferences(settings);
      saveSettingsPatch({ chatFontSize: val }, true);
    });
  }

  window.applyChatDisplayPreferences(settings);

  // 4. Chat Scroll-Bottom Button
  const scrollBottomBtn = document.getElementById('chatScrollBottomBtn');
  const chatList = document.getElementById('liveChatList');
  if (scrollBottomBtn && chatList) {
    scrollBottomBtn.addEventListener('click', () => {
      chatList.scrollTop = chatList.scrollHeight;
      scrollBottomBtn.style.display = 'none';
      unreadChatCount = 0;
      playUiCyberSound('click');
    });

    chatList.addEventListener('scroll', () => {
      const isAtBottom = (chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight) < 60;
      if (isAtBottom) {
        scrollBottomBtn.style.display = 'none';
        unreadChatCount = 0;
      }
    });
  }

  // 5. Extended Appearance Controls in Tab Design & Themes
  const animSelect = document.getElementById('appAnimSpeedSelect');
  if (animSelect) {
    animSelect.value = settings.appAnimSpeed || 'ultra_smooth';
    animSelect.addEventListener('change', (e) => {
      settings.appAnimSpeed = e.target.value;
      saveSettingsPatch({ appAnimSpeed: e.target.value }, true);
      applyAppAppearance(settings);
      playUiCyberSound('click');
    });
  }

  const glassBlurSlider = document.getElementById('appGlassBlurSlider');
  const glassBlurVal = document.getElementById('appGlassBlurVal');
  if (glassBlurSlider) {
    glassBlurSlider.value = settings.appGlassBlur || 16;
    if (glassBlurVal) glassBlurVal.textContent = `${glassBlurSlider.value} px`;
    glassBlurSlider.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if (glassBlurVal) glassBlurVal.textContent = `${val} px`;
      settings.appGlassBlur = val;
      document.documentElement.style.setProperty('--app-glass-blur', `${val}px`);
      saveSettingsPatch({ appGlassBlur: val }, true);
    });
  }

  const updateUiSoundsUI = (enabled, vol) => {
    const isEn = enabled === true;
    const v = Number(vol ?? 35);
    const t1 = document.getElementById('appUiSoundsToggle');
    const t2 = document.getElementById('appUiSoundsToggle2');
    if (t1) t1.checked = isEn;
    if (t2) t2.checked = isEn;

    const sVol = document.getElementById('appUiSoundVolumeSlider');
    const valText = document.getElementById('appUiSoundVolumeVal');
    if (sVol) sVol.value = v;
    if (valText) valText.textContent = `${v}%`;

    const chip = document.getElementById('uiSoundsStateChip');
    if (chip) {
      if (isEn) {
        chip.textContent = 'Aktiv (Klick-Audio an)';
        chip.style.background = 'rgba(16,185,129,0.15)';
        chip.style.color = '#10b981';
        chip.style.borderColor = 'rgba(16,185,129,0.3)';
      } else {
        chip.textContent = 'Stummgeschaltet (Aus)';
        chip.style.background = 'rgba(239,68,68,0.15)';
        chip.style.color = '#ef4444';
        chip.style.borderColor = 'rgba(239,68,68,0.3)';
      }
    }
  };

  const handleUiSoundsChange = (checked) => {
    settings.appUiSounds = checked;
    saveSettingsPatch({ appUiSounds: checked }, true);
    updateUiSoundsUI(checked, settings.appUiSoundVolume ?? 35);
    if (checked) {
      playUiCyberSound('click', true);
      showToast('🔊 UI-Sounds aktiviert!', '#10b981');
    } else {
      showToast('🔇 UI-Sounds stummgeschaltet!', '#f59e0b');
    }
  };

  const uiSoundsToggle1 = document.getElementById('appUiSoundsToggle');
  if (uiSoundsToggle1) {
    uiSoundsToggle1.checked = settings.appUiSounds === true;
    uiSoundsToggle1.addEventListener('change', () => handleUiSoundsChange(uiSoundsToggle1.checked));
  }

  const uiSoundsToggle2 = document.getElementById('appUiSoundsToggle2');
  if (uiSoundsToggle2) {
    uiSoundsToggle2.checked = settings.appUiSounds === true;
    uiSoundsToggle2.addEventListener('change', () => handleUiSoundsChange(uiSoundsToggle2.checked));
  }

  const uiSoundVolSlider = document.getElementById('appUiSoundVolumeSlider');
  if (uiSoundVolSlider) {
    uiSoundVolSlider.value = settings.appUiSoundVolume ?? 35;
    uiSoundVolSlider.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      settings.appUiSoundVolume = v;
      const valText = document.getElementById('appUiSoundVolumeVal');
      if (valText) valText.textContent = `${v}%`;
      saveSettingsPatch({ appUiSoundVolume: v });
    });
  }

  const btnTestUi = document.getElementById('btnTestUiSound');
  if (btnTestUi) {
    btnTestUi.addEventListener('click', () => {
      playUiCyberSound('click', true);
      showToast('▶️ Klick-Sound getestet!', '#8b5cf6');
    });
  }

  const rgbBorderToggle = document.getElementById('appRgbBorderToggle');
  if (rgbBorderToggle) {
    rgbBorderToggle.checked = Boolean(settings.appRgbBorder || (settings.appRgbMode && settings.appRgbMode !== 'off'));
    rgbBorderToggle.addEventListener('change', () => {
      const enabled = rgbBorderToggle.checked;
      const nextRgbMode = enabled ? (settings.appRgbMode && settings.appRgbMode !== 'off' ? settings.appRgbMode : 'prism') : 'off';
      settings.appRgbBorder = enabled;
      settings.appRgbMode = nextRgbMode;
      saveSettingsPatch({ appRgbBorder: enabled, appRgbMode: nextRgbMode }, true);
      applyAppAppearance(settings);
      playUiCyberSound('click');
    });
  }
}

// ==========================================================================
// v3.6.6: MAUSRAD-SCROLLEN, MITTELKLICK-TAB-SCHLIESSEN & QUICK-BARS
// ==========================================================================
function bindV366UIEvents() {
  function enableHorizontalWheelScroll(element) {
    if (!element) return;
    element.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        element.scrollLeft += e.deltaY * 0.9;
      }
    }, { passive: false });
  }

  ['topbarChatTabs', 'chatTabsBar', 'streamQuickBar', 'twitchQuickStreamersBar', 'categoriesGenreBar'].forEach((id) => {
    enableHorizontalWheelScroll(document.getElementById(id));
  });

  const handleTabMiddleClick = (e) => {
    if (e.button !== 1) return;
    const pill = e.target.closest('.topbar-tab-pill, .channel-tab-pill');
    if (!pill) return;
    e.preventDefault();
    e.stopPropagation();
    const ch = pill.dataset.tabChannel;
    if (ch) {
      partChannelTab(ch);
      showToast(`Tab #${ch} mit Mittelklick geschlossen`, '#f59e0b');
    }
  };

  const topTabs = document.getElementById('topbarChatTabs');
  if (topTabs) topTabs.addEventListener('auxclick', handleTabMiddleClick);

  const chatTabs = document.getElementById('chatTabsBar');
  if (chatTabs) chatTabs.addEventListener('auxclick', handleTabMiddleClick);
}

// ==========================================================================
// v3.7.0 NEXT-GEN OVERHAUL: COMMAND PALETTE (STRG+K), DUAL-STREAM & AMBILIGHT
// ==========================================================================
let currentDualSecondChannel = '';
let cmdPaletteFilteredActions = [];
let cmdPaletteSelectedIndex = 0;

function loadDualSecondStream(chName) {
  const clean = cleanChannelInput(chName);
  if (!clean) return;
  currentDualSecondChannel = clean;
  settings.dualStreamChannel2 = clean;
  saveSettingsPatch({ dualStreamChannel2: clean }, true);
  const inp = document.getElementById('dualStreamSecondInput');
  if (inp) inp.value = clean;
  const isTwitchLiveTabActive = document.getElementById('tab-twitch-player')?.classList.contains('active');
  const iframe = document.getElementById('twitchTabSecondPlayerIframe');
  if (iframe) {
    if (isTwitchLiveTabActive) {
      iframe.src = buildTwitchPlayerUrl(clean, true, true);
    } else {
      iframe.src = '';
    }
  }
}

function toggleDualStreamMode(forceState) {
  const stage = document.getElementById('twitchStageContainer');
  const box2 = document.getElementById('twitchStageSecondBox');
  const btn = document.getElementById('twitchTabDualStreamBtn');
  const iframe2 = document.getElementById('twitchTabSecondPlayerIframe');
  if (!stage || !box2) return;

  const isAct = typeof forceState === 'boolean' ? forceState : !stage.classList.contains('dual-stream-active');
  stage.classList.toggle('dual-stream-active', isAct);
  box2.style.display = isAct ? 'flex' : 'none';
  if (btn) btn.classList.toggle('active', isAct);

  if (isAct) {
    const inp = document.getElementById('dualStreamSecondInput');
    let defaultCh2 = cleanChannelInput(inp ? inp.value : '') || 'papaplatte';
    if (defaultCh2 === currentTwitchPlayerChannel) {
      defaultCh2 = (settings.streamQuickChannels || []).find((c) => c !== currentTwitchPlayerChannel) || 'montanablack88';
    }
    loadDualSecondStream(defaultCh2);
    showToast(`📺📺 Dual-Stream aktiv: #${currentTwitchPlayerChannel} + #${defaultCh2}`, '#00f5d4');
  } else {
    if (iframe2) iframe2.src = 'about:blank';
    showToast('📺 Einzel-Stream Ansicht aktiv', '#9146ff');
  }
}

function openCommandPalette() {
  const modal = document.getElementById('commandPaletteModal');
  const input = document.getElementById('commandPaletteInput');
  if (!modal || !input) return;
  modal.style.display = 'flex';
  input.value = '';
  cmdPaletteSelectedIndex = 0;
  renderCommandPaletteResults('');
  setTimeout(() => input.focus(), 20);
}

function closeCommandPalette() {
  const modal = document.getElementById('commandPaletteModal');
  if (modal) modal.style.display = 'none';
}

function buildCommandPaletteCatalog(query = '') {
  const q = (query || '').trim().toLowerCase();
  const items = [];

  // 1. Direct Custom Channel Jump if user typed a channel name
  const cleanQ = cleanChannelInput(q);
  if (cleanQ && cleanQ.length >= 2 && !cleanQ.includes(' ')) {
    items.push({
      icon: '🎬',
      title: `Stream ansehen: #${cleanQ}`,
      sub: `Öffnet #${cleanQ} sofort im großen Twitch Live Theater-Player`,
      badge: 'Twitch Live',
      run: () => {
        switchToTab('tab-twitch-player');
        loadTwitchPlayerChannel(cleanQ);
        openStreamerInNewTab(cleanQ);
      }
    });
    items.push({
      icon: '💬',
      title: `Chat-Tab öffnen & verbinden: #${cleanQ}`,
      sub: `Fügt #${cleanQ} als neuen Multi-Kanal-Tab hinzu`,
      badge: 'Chat-Tab',
      run: () => {
        openStreamerInNewTab(cleanQ);
      }
    });
    items.push({
      icon: '📺',
      title: `Als 2. Stream im Dual-Stream öffnen: #${cleanQ}`,
      sub: `Schaltet Dual-Stream ein mit #${cleanQ} als zweitem Kanal`,
      badge: 'Multi-Twitch',
      run: () => {
        switchToTab('tab-twitch-player');
        const inp = document.getElementById('dualStreamSecondInput');
        if (inp) inp.value = cleanQ;
        toggleDualStreamMode(true);
      }
    });
  }

  // 2. Quick Actions
  const guestMode = isGuestModeActive();
  const quickActions = [
    ...(guestMode ? [{
      icon: '🔑',
      title: 'Mit Twitch anmelden (Streamer- & Mod-Modus freischalten)',
      sub: 'Schaltet Mein eigener Stream, OBS-Overlays, Chat-Bot, Mod-Tools, Gefolgte Kanäle & Chatten frei',
      badge: 'Twitch Login',
      keywords: 'login anmelden twitch account streamer mod gast',
      run: () => switchToTab('tab-auth')
    }] : []),
    {
      icon: '🌐',
      title: 'Ome.tv & Apps Hub öffnen',
      sub: 'Ome.tv, Discord Web, YouTube & eigene Apps mit Live Face-Filter, Voice Changer & Soundboard',
      badge: 'Apps Hub',
      keywords: 'ometv ome.tv apps webview video chat discord youtube spotify tiktok',
      run: () => switchToTab('tab-apps')
    },
    {
      icon: '🎭',
      title: 'Face-Filter Studio (Snapchat FX) öffnen',
      sub: '21 Echtzeit AR-Gesichtsfilter, Ome.tv Anonym-Zensur, Auto-Webcam & Kamera-Fix',
      badge: 'Face-Filter',
      keywords: 'face filter gesicht snapchat maske kamera webcam ar blur zensur',
      run: () => switchToTab('tab-facefilter')
    },
    {
      icon: '🎲',
      title: 'Zufälligen Gesichtsfilter aktivieren',
      sub: 'Wechselt sofort auf eine zufällige Snapchat-Style Maske oder Video-FX',
      badge: 'Face-Filter',
      keywords: 'zufall random face filter gesicht maske',
      run: () => {
        if (typeof window.triggerRandomFaceFilter === 'function') window.triggerRandomFaceFilter();
      }
    },
    {
      icon: '🎥',
      title: 'StreamPulse Cam für Discord & Ome.tv starten / stoppen',
      sub: 'Startet Zero-OBS Direct Virtual-Cam (1280x720 30 FPS) & liefert alle 104+ 3D-Filter direkt an Discord + Ome.tv',
      badge: 'Virtual-Cam',
      keywords: 'streampulse cam virtual camera discord ome.tv obs starten stoppen filter',
      run: () => {
        if (typeof window.toggleStreamPulseVirtualCam === 'function') window.toggleStreamPulseVirtualCam();
      }
    },
    {
      icon: '🔓',
      title: 'Webcam sofort freigeben (Discord Fehler 2011 Fix)',
      sub: 'Stoppt StreamPulse Kamera-Vorschau & WebView-Cam sofort, damit Discord/OBS exklusiven Zugriff bekommen',
      badge: 'Kamera-Schutz',
      keywords: 'discord fehler 2011 kamera freigeben cam release obs webcam belegt',
      run: () => {
        if (typeof window.releaseFaceCameraForExternalApps === 'function') window.releaseFaceCameraForExternalApps(true);
      }
    },
    {
      icon: '🎥',
      title: 'Ome.tv Kamera-Fix umschalten (AN/AUS)',
      sub: 'Gibt Windows Kamera- & Desktop-App-Berechtigungen frei oder stellt sie wieder her',
      badge: 'Kamera-Fix',
      keywords: 'ome.tv kamera fix zugriff verweigert webcam registry privacy',
      run: () => {
        if (typeof window.toggleCameraFix === 'function') window.toggleCameraFix();
      }
    },
    {
      icon: settings.ttsEnabled ? '🔇' : '🗣️',
      title: settings.ttsEnabled ? 'Neural TTS Vorlesen ausschalten' : 'Neural TTS Vorlesen einschalten',
      sub: 'Schaltet die Sprachausgabe für Chat-Nachrichten um',
      badge: 'Audio / TTS',
      keywords: 'tts sprache vorlesen mute audio an aus',
      run: () => handleHotkeyAction('pause_resume_tts')
    },
    {
      icon: '🛑',
      title: 'Notfall-Stop (Alle Sounds & TTS sofort stoppen)',
      sub: 'Bricht laufende Sprachausgaben und Soundboard-Effekte sofort ab (F8)',
      badge: 'Notfall',
      keywords: 'notfall stop mute panic f8',
      run: () => triggerEmergencyStopClient(true)
    },
    {
      icon: '📺',
      title: 'Dual-Stream Split-View (2 Streams gleichzeitig) umschalten',
      sub: 'Schaue zwei Twitch-Streams nebeneinander im Theater-Modus',
      badge: 'Multi-Twitch',
      keywords: 'dual stream split multi zwei 2 streams',
      run: () => {
        switchToTab('tab-twitch-player');
        toggleDualStreamMode();
      }
    },
    {
      icon: '✨',
      title: 'Ambilight Cinema Glow ein-/ausschalten',
      sub: 'Dynamische Neon-Hintergrundbeleuchtung im Twitch Live Tab',
      badge: 'Design',
      keywords: 'ambilight glow kino beleuchtung effekt',
      run: () => {
        switchToTab('tab-twitch-player');
        document.getElementById('twitchTabAmbilightBtn')?.click();
      }
    },
    {
      icon: '🪟',
      title: 'Stream in schwebendem PiP-Fenster öffnen',
      sub: 'Always-on-Top Mini-Player für Gaming & Desktop',
      badge: 'Fenster',
      keywords: 'pip popup fenster stream always on top',
      run: () => document.getElementById('twitchTabPipBtn')?.click()
    },
    {
      icon: '💬',
      title: 'Transparentes Chat-Overlay öffnen / schließen',
      sub: 'Schwebendes Gaming-Chat-Overlay über deinen Spielen',
      badge: 'Overlay',
      keywords: 'overlay chat transparent fenster',
      run: () => toggleOverlayWindow()
    },
    {
      icon: '🎙️',
      title: 'Voice Changer ein-/ausschalten',
      sub: 'Echtzeit-Stimmverzerrer für Mikrofon & Discord starten oder stoppen',
      badge: 'Voice DSP',
      keywords: 'voice changer stimme mikro mic dsp',
      run: () => document.getElementById('btnToggleVoiceChangerMaster')?.click()
    },
    {
      icon: '🧠',
      title: 'KI Chat-Zusammenfassung erstellen',
      sub: 'Fasst die letzten 15 Minuten im aktuellen Chat-Tab kompakt zusammen',
      badge: 'KI-Analyse',
      keywords: 'ki ai zusammenfassung summary chat',
      run: () => document.getElementById('btnAiSummarizeChat')?.click()
    },
    {
      icon: '≋',
      title: 'Zu StreamPulse Lite wechseln (Kompakter Modus)',
      sub: 'Schlanke Ansicht für 1-Kanal-Übersetzung, Vorlesen & Design-Editor',
      badge: 'Modus',
      keywords: 'lite modus kompakt einfach wechseln',
      run: () => window.switchToLiteMode?.()
    },
    {
      icon: '✨',
      title: 'Lokale KI-Stimmen öffnen (100 Studio-Stimmen)',
      sub: 'Öffnet die lokale KI-Stimmen-Bibliothek im Voice Changer',
      badge: 'KI Voice',
      keywords: 'ki stimmen ai voice seed jvs vctk',
      run: () => {
        switchToTab('tab-voicechanger');
        document.getElementById('vcModeAiBtn')?.click();
      }
    },
    {
      icon: '🛡️',
      title: 'Pop-out Mod-Fenster öffnen (geschauter Kanal / Mod-Kanal)',
      sub: 'Separates anpinnbares Mod-Fenster mit Inline-Del/Timeout/Ban & Raum-Modi öffnen',
      badge: 'Mod',
      requiresAuth: true,
      keywords: 'mod fenster moderation popout timeout ban stream mod kanal',
      run: () => {
        if (typeof window.openStreamPulseModWindow === 'function') window.openStreamPulseModWindow();
      }
    },
    {
      icon: '🔗',
      title: 'Mein Stream: OBS Browser-Overlays & Overlay-Links öffnen',
      sub: 'Popups, Live-Chat, Alerts, Soundboard & Event-Ticker direkt als Link in OBS einfügen',
      badge: 'Mein Stream',
      requiresAuth: true,
      keywords: 'obs overlay link browser source popup alert ticker stream',
      run: () => switchToTab('tab-obs-overlays')
    },
    {
      icon: '✨',
      title: 'Design-Modus wechseln: Neu (Minimal) ↔ Alt (Classic)',
      sub: 'Sofort zwischen dem neuen Clean-Design und dem alten Classic-Studio umschalten',
      badge: 'Design',
      keywords: 'design neu alt modern classic minimal theme ui wechseln',
      run: () => {
        const cur = settings.uiDesignMode === 'classic' ? 'classic' : 'modern';
        if (typeof window.setStreamPulseDesignMode === 'function') {
          window.setStreamPulseDesignMode(cur === 'modern' ? 'classic' : 'modern');
        }
      }
    },
    {
      icon: '🌈',
      title: 'Design- & RGB-Studio öffnen',
      sub: 'Themes, RGB-Rahmen, 1-Klick Design-Pakete & Effekte anpassen',
      badge: 'Design',
      keywords: 'rgb farben design studio themes glow aura',
      run: () => switchToTab('tab-appearance')
    },
    {
      icon: '🎬',
      title: 'YouTube Sound-Deck öffnen (Sounds für Discord & Stream)',
      sub: 'Suche YouTube-Sounds oder füge Links ein und spiele sie live für alle ab',
      badge: 'Soundboard',
      keywords: 'youtube soundboard musik clip discord upload',
      run: () => {
        switchToTab('tab-soundboard');
        document.getElementById('sbModeYoutubeBtn')?.click();
      }
    },
    {
      icon: '📁',
      title: 'Eigenen Sound hochladen / aufnehmen (Sound-Studio)',
      sub: 'Drag & Drop MP3/WAV, Waveform zuschneiden oder direkt aufnehmen',
      badge: 'Soundboard',
      keywords: 'upload hochladen sound mp3 wav aufnehmen',
      run: () => {
        switchToTab('tab-soundboard');
        window.openSoundboardCustomModal?.(null, 'upload');
      }
    },
    {
      icon: '🔍',
      title: 'VoiceMeeter Audiowege prüfen',
      sub: 'Prüft Hardware-Spuren auf doppelte B1-Routen oder Abhörwege',
      badge: 'Audio Routing',
      keywords: 'voicemeeter b1 routing prüfen audiowege',
      run: () => {
        switchToTab('tab-voicechanger');
        document.getElementById('vcInspectRoutesBtn')?.click();
      }
    }
  ];

  quickActions.forEach((act) => {
    if (guestMode && act.requiresAuth) return;
    if (!q || act.title.toLowerCase().includes(q) || act.sub.toLowerCase().includes(q) || (act.keywords && act.keywords.includes(q))) {
      items.push(act);
    }
  });

  // 2a. 1-Klick Studio-Makros (Face + Voice + Sound Combo)
  const macros = Array.isArray(settings.studioMacros) ? settings.studioMacros : [];
  macros.forEach((m) => {
    const fId = m.filterId || m.faceFilter || '';
    const label = `${m.name || ''} ${fId} ${m.voicePreset || ''} ${m.soundId || ''} makro combo troll`.toLowerCase();
    if (!q || label.includes(q)) {
      items.push({
        icon: m.icon || '⚡',
        title: `Makro starten: ${m.name}`,
        sub: [
          fId ? `Face: ${fId}` : '',
          m.voicePreset && m.voicePreset !== '__stop__' ? `Voice: ${m.voicePreset}` : '',
          m.soundId && m.soundId !== '__stop__' ? `Sound: ${m.soundId}` : '',
          m.reaction ? `FX: ${m.reaction}` : ''
        ].filter(Boolean).join(' · ') || 'Multi-Engine Combo',
        badge: 'Makro',
        run: () => window.runStudioMacro?.(m)
      });
    }
  });

  // 2b. Instant Soundboard Playback from Strg+K (v5.0.0)
  if (q && Array.isArray(allSoundboardSounds)) {
    allSoundboardSounds.forEach((snd) => {
      const nameL = (snd.name || '').toLowerCase();
      const trigL = Array.isArray(snd.triggers) ? snd.triggers.join(' ').toLowerCase() : '';
      if (nameL.includes(q) || trigL.includes(q) || (q.startsWith('sound') && q.length >= 5)) {
        items.push({
          icon: snd.icon || '🔊',
          title: `Sound abspielen: ${snd.name}`,
          sub: `${trigL || 'Soundboard Pad'} — direkt abspielen`,
          badge: 'Soundboard',
          run: () => {
            if (window.soundEngine) window.soundEngine.playSound(snd);
            showToast(`🔊 Spiele: ${snd.name}`, '#6366f1');
          }
        });
      }
    });
  }

  // 3. Navigation Tabs
  document.querySelectorAll('.sidebar .nav-btn').forEach((btn) => {
    const tabId = btn.dataset.tab;
    if (guestMode && AUTH_ONLY_TABS.has(tabId)) return;
    const text = btn.textContent.replace(/\s+/g, ' ').trim();
    const ico = btn.querySelector('.nav-icon')?.textContent || '📂';
    if (!q || text.toLowerCase().includes(q) || (tabId && tabId.toLowerCase().includes(q))) {
      items.push({
        icon: ico,
        title: `Tab öffnen: ${text}`,
        sub: `Wechselt direkt zur Ansicht "${text}"`,
        badge: 'Navigation',
        run: () => switchToTab(tabId)
      });
    }
  });

  // 4. Known Streamers (Quick & Joined Channels)
  const knownStreamers = new Set([
    ...(settings.joinedChannels || []),
    ...(settings.streamQuickChannels || [])
  ]);
  knownStreamers.forEach((ch) => {
    const clean = cleanChannelInput(ch);
    if (!clean || clean === cleanQ) return;
    if (!q || clean.includes(q) || 'stream kanal'.includes(q)) {
      items.push({
        icon: '🟣',
        title: `Zu Kanal wechseln: #${clean}`,
        sub: `Öffnet Stream & Chat für #${clean}`,
        badge: 'Kanal',
        run: () => {
          openStreamerInNewTab(clean);
          loadTwitchPlayerChannel(clean);
        }
      });
    }
  });

  // 5. Voice Changer Presets
  if (Array.isArray(vcPresetsList)) {
    vcPresetsList.forEach((p) => {
      if (q && ((p.name || '').toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q) || 'voice stimme'.includes(q))) {
        items.push({
          icon: p.icon || '🎭',
          title: `Voice Preset aktivieren: ${p.name}`,
          sub: p.description || 'Echtzeit Voice-Changer Stimme aktivieren',
          badge: 'Voice DSP',
          run: () => {
            switchToTab('tab-voicechanger');
            setTimeout(() => {
              const card = document.querySelector(`.voice-card[data-voice-id="${p.id}"] .voice-btn-activate`);
              if (card) card.click();
            }, 80);
          }
        });
      }
    });
  }

  return items.slice(0, 18);
}

function renderCommandPaletteResults(query = '') {
  const container = document.getElementById('commandPaletteResults');
  if (!container) return;
  cmdPaletteFilteredActions = buildCommandPaletteCatalog(query);
  if (cmdPaletteSelectedIndex >= cmdPaletteFilteredActions.length) {
    cmdPaletteSelectedIndex = 0;
  }

  if (cmdPaletteFilteredActions.length === 0) {
    container.innerHTML = `<div class="hint" style="padding:24px;text-align:center;">Keine passenden Befehle oder Kanäle gefunden.</div>`;
    return;
  }

  container.innerHTML = '';
  cmdPaletteFilteredActions.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = `cmd-palette-item ${idx === cmdPaletteSelectedIndex ? 'selected' : ''}`;
    row.innerHTML = `
      <div class="cmd-item-left">
        <div class="cmd-item-icon">${item.icon || '⚡'}</div>
        <div>
          <div class="cmd-item-title">${escapeHtml(item.title)}</div>
          <div class="cmd-item-sub">${escapeHtml(item.sub || '')}</div>
        </div>
      </div>
      <span class="cmd-item-badge">${escapeHtml(item.badge || 'Aktion')}</span>
    `;
    row.addEventListener('mouseenter', () => {
      cmdPaletteSelectedIndex = idx;
      container.querySelectorAll('.cmd-palette-item').forEach((el, i) => {
        el.classList.toggle('selected', i === idx);
      });
    });
    row.addEventListener('click', () => {
      closeCommandPalette();
      playUiCyberSound('click');
      if (typeof item.run === 'function') item.run();
    });
    container.appendChild(row);
  });
  const selectedEl = container.querySelector('.cmd-palette-item.selected');
  if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
    selectedEl.scrollIntoView({ block: 'nearest' });
  }
}

// ==========================================================================
// v6.2.0: 1-KLICK STUDIO-MAKRO ENGINE (FACE + VOICE + SOUND + REAKTION)
// ==========================================================================
window.runStudioMacro = async function runStudioMacro(macroOrId) {
  const list = Array.isArray(settings.studioMacros) ? settings.studioMacros : [];
  const macro = typeof macroOrId === 'string'
    ? list.find((m) => m.id === macroOrId)
    : macroOrId;
  if (!macro) return false;

  const actions = [];
  // 1. Face Filter & Reaction
  const targetFace = macro.filterId || macro.faceFilter || '';
  if (targetFace && typeof window.selectFaceFilter === 'function') {
    window.selectFaceFilter(targetFace, true, true);
    actions.push(`🎭 ${targetFace}`);
  }
  if (macro.reaction && typeof window.triggerFaceReaction === 'function') {
    window.triggerFaceReaction(macro.reaction);
    actions.push(`⚡ ${macro.reaction}`);
  }

  // 2. Voice Changer Preset (or stop if '__stop__')
  if (macro.voicePreset === '__stop__') {
    if (window.voiceChanger && window.voiceChanger.isActive) {
      try { await window.voiceChanger.stop(); } catch (_) {}
      if (typeof updateVoiceMasterButtonUI === 'function') updateVoiceMasterButtonUI(false);
    }
    actions.push('🎙️ Voice AUS');
  } else if (macro.voicePreset) {
    try {
      if (!vcPresetsList || vcPresetsList.length === 0) await loadVoicePresets();
      const target = (vcPresetsList || []).find((p) => p.id === macro.voicePreset)
        || (vcPresetsList || []).find((p) => (p.name || '').toLowerCase().includes(String(macro.voicePreset).toLowerCase()));
      if (target) {
        if (typeof activateVoicePresetById === 'function') {
          await activateVoicePresetById(target.id);
        } else {
          const btn = document.querySelector(`#vcPresetsGrid .voice-card[data-voice-id="${target.id}"] .voice-btn-activate`);
          if (btn) btn.click();
        }
        actions.push(`🎙️ ${target.name}`);
      }
    } catch (_) {}
  }

  // 3. Soundboard Pad (or stopAll)
  if (macro.stopAllSounds || macro.soundId === '__stop__') {
    try { window.soundEngine?.stopAllSounds?.(); } catch (_) {}
    actions.push('🔇 Sounds Stop');
  } else if (macro.soundId && window.soundEngine) {
    const snd = (allSoundboardSounds || []).find((s) => s.id === macro.soundId || (s.name || '').toLowerCase().includes(String(macro.soundId).toLowerCase()));
    if (snd) {
      try { window.soundEngine.playSound(snd); } catch (_) {}
      actions.push(`🔊 ${snd.name}`);
    }
  }

  if (typeof showToast === 'function') {
    showToast(`${macro.icon || '⚡'} Makro "${macro.name}" gestartet${actions.length ? ' · ' + actions.join(' · ') : ''}`, '#a855f7');
  }
  // If user is currently in Ome.tv Apps-Tab, auto-route BOTH 3D-Cam AND Voice Mic immediately!
  const appsPane = document.getElementById('tab-apps');
  if (appsPane && appsPane.classList.contains('active')) {
    if (targetFace && typeof window.routeOmeTvToStudio3DCam === 'function') {
      window.routeOmeTvToStudio3DCam(true);
    }
    if (typeof window.syncOmeTvMicRouting === 'function') {
      window.syncOmeTvMicRouting(true);
    }
  }
  return true;
};

function bindV370UIEvents() {
  // Ambilight Toggle
  const ambilightBtn = document.getElementById('twitchTabAmbilightBtn');
  const stage = document.getElementById('twitchStageContainer');
  if (ambilightBtn && stage) {
    ambilightBtn.addEventListener('click', () => {
      const next = !stage.classList.contains('ambilight-active');
      stage.classList.toggle('ambilight-active', next);
      ambilightBtn.classList.toggle('active', next);
      settings.ambilightEnabled = next;
      saveSettingsPatch({ ambilightEnabled: next }, true);
      showToast(next ? '✨ Ambilight Cinema-Beleuchtung aktiviert' : 'Ambilight ausgeschaltet', '#a855f7');
    });
  }

  // Dual-Stream Controls
  const dualBtn = document.getElementById('twitchTabDualStreamBtn');
  if (dualBtn) {
    dualBtn.addEventListener('click', () => toggleDualStreamMode());
  }

  const dualLoadBtn = document.getElementById('dualStreamLoadBtn');
  const dualInput = document.getElementById('dualStreamSecondInput');
  if (dualLoadBtn && dualInput) {
    dualLoadBtn.addEventListener('click', () => loadDualSecondStream(dualInput.value));
    dualInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadDualSecondStream(dualInput.value);
      }
    });
  }

  const dualSwapBtn = document.getElementById('dualStreamSwapBtn');
  if (dualSwapBtn) {
    dualSwapBtn.addEventListener('click', () => {
      const ch1 = currentTwitchPlayerChannel || 'crew_sun79';
      const ch2 = currentDualSecondChannel || 'papaplatte';
      loadTwitchPlayerChannel(ch2, true);
      loadDualSecondStream(ch1);
      showToast(`⇄ Streams getauscht: #${ch2} ⇄ #${ch1}`, '#00f5d4');
    });
  }

  const dualCloseBtn = document.getElementById('dualStreamCloseBtn');
  if (dualCloseBtn) {
    dualCloseBtn.addEventListener('click', () => toggleDualStreamMode(false));
  }

  // Periodic 30-second live metadata refresh when Twitch Live tab is open
  setInterval(() => {
    const pane = document.getElementById('tab-twitch-player');
    if (pane && pane.classList.contains('active') && currentTwitchPlayerChannel) {
      loadTwitchPlayerChannel(currentTwitchPlayerChannel, false);
    }
  }, 30000);

  // Command Palette (Ctrl+K)
  const cmdBtn = document.getElementById('topbarCommandPaletteBtn');
  if (cmdBtn) cmdBtn.addEventListener('click', openCommandPalette);

  const closeCmdBtn = document.getElementById('closeCommandPaletteBtn');
  if (closeCmdBtn) closeCmdBtn.addEventListener('click', closeCommandPalette);

  const cmdModal = document.getElementById('commandPaletteModal');
  if (cmdModal) {
    cmdModal.addEventListener('click', (e) => {
      if (e.target === cmdModal) closeCommandPalette();
    });
  }

  const cmdInput = document.getElementById('commandPaletteInput');
  if (cmdInput) {
    cmdInput.addEventListener('input', (e) => {
      cmdPaletteSelectedIndex = 0;
      renderCommandPaletteResults(e.target.value);
    });
    cmdInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (cmdPaletteFilteredActions.length > 0) {
          cmdPaletteSelectedIndex = (cmdPaletteSelectedIndex + 1) % cmdPaletteFilteredActions.length;
          renderCommandPaletteResults(cmdInput.value);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (cmdPaletteFilteredActions.length > 0) {
          cmdPaletteSelectedIndex = (cmdPaletteSelectedIndex - 1 + cmdPaletteFilteredActions.length) % cmdPaletteFilteredActions.length;
          renderCommandPaletteResults(cmdInput.value);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = cmdPaletteFilteredActions[cmdPaletteSelectedIndex];
        if (chosen && typeof chosen.run === 'function') {
          closeCommandPalette();
          playUiCyberSound('click');
          chosen.run();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeCommandPalette();
      }
    });
  }

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const modal = document.getElementById('commandPaletteModal');
      if (modal && modal.style.display === 'flex') closeCommandPalette();
      else openCommandPalette();
    }
  });
}

function bindV500UIEvents() {
  // 1. Guest Chat Login Banner Button
  document.getElementById('btnGuestChatLogin')?.addEventListener('click', () => {
    switchToTab('tab-auth');
  });

  // 2. Smart Chat Highlights Filter & Settings
  const hlBtn = document.getElementById('toggleChatHighlightsOnlyBtn');
  if (hlBtn) {
    hlBtn.addEventListener('click', () => {
      const list = document.getElementById('liveChatList');
      if (!list) return;
      const only = list.classList.toggle('chat-highlights-only');
      hlBtn.classList.toggle('active', only);
      showToast(only ? '⭐ Chat zeigt jetzt nur Highlight- & Mention-Nachrichten' : 'Alle Chat-Nachrichten wieder sichtbar', '#fbbf24');
    });
  }

  const reevaluateChatHighlights = () => {
    const words = Array.isArray(settings.chatHighlightWords)
      ? settings.chatHighlightWords.map((w) => String(w || '').trim().toLowerCase()).filter(Boolean)
      : [];
    const currentCh = (settings.channel || '').toLowerCase();
    const currentAuth = (settings.authUsername || '').toLowerCase();
    let count = 0;
    document.querySelectorAll('#liveChatList .chat-item').forEach((el) => {
      const txt = el.dataset.text || '';
      const hit = words.some((w) => txt.includes(w))
        || (currentAuth && txt.includes('@' + currentAuth))
        || (currentCh && txt.includes('@' + currentCh));
      el.classList.toggle('is-highlight', hit);
      el.classList.toggle('mention-highlight', hit);
      el.dataset.isHighlight = hit ? '1' : '0';
      if (hit) count++;
    });
    window.__chatHighlightCount = count;
    const btn = document.getElementById('toggleChatHighlightsOnlyBtn');
    if (btn) btn.textContent = count > 0 ? `⭐ Highlights (${count})` : '⭐ Highlights';
  };

  let hlDebounce = null;
  document.getElementById('chatHighlightWordsInput')?.addEventListener('input', (e) => {
    const raw = e.target.value || '';
    const list = raw.split(',').map((w) => w.trim()).filter(Boolean);
    settings.chatHighlightWords = list;
    reevaluateChatHighlights();
    clearTimeout(hlDebounce);
    hlDebounce = setTimeout(() => saveSettingsPatch({ chatHighlightWords: list }, true), 300);
  });

  const syncChatSoundBellUI = () => {
    const bellBtn = document.getElementById('btnChatQuickSoundMute');
    if (!bellBtn) return;
    const anyOn = settings.chatMessageSoundEnabled === true || settings.chatHighlightSound === true;
    bellBtn.textContent = anyOn ? '🔔' : '🔕';
    bellBtn.classList.toggle('active', anyOn);
    bellBtn.title = anyOn
      ? 'Chat-Nachrichtentöne sind AN (Klicken zum sofortigen Stummschalten)'
      : 'Chat-Nachrichtentöne sind AUS (Klicken zum Einschalten oder in ⚙️ fein einstellen)';
  };
  window.syncChatSoundBellUI = syncChatSoundBellUI;
  syncChatSoundBellUI();

  document.getElementById('btnChatQuickSoundMute')?.addEventListener('click', () => {
    const anyOn = settings.chatMessageSoundEnabled === true || settings.chatHighlightSound === true;
    const next = !anyOn;
    settings.chatMessageSoundEnabled = next;
    settings.chatHighlightSound = next;
    setCheck('chatMessageSoundToggle', next);
    setCheck('chatHighlightSoundToggle', next);
    saveSettingsPatch({ chatMessageSoundEnabled: next, chatHighlightSound: next }, true);
    syncChatSoundBellUI();
    showToast(next ? '🔔 Chat-Nachrichtentöne eingeschaltet' : '🔕 Alle Chat-Nachrichtentöne stummgeschaltet', next ? '#10b981' : '#94a3b8');
  });

  document.getElementById('chatMessageSoundToggle')?.addEventListener('change', (e) => {
    settings.chatMessageSoundEnabled = e.target.checked;
    saveSettingsPatch({ chatMessageSoundEnabled: e.target.checked }, true);
    syncChatSoundBellUI();
  });

  document.getElementById('chatHighlightSoundToggle')?.addEventListener('change', (e) => {
    settings.chatHighlightSound = e.target.checked;
    saveSettingsPatch({ chatHighlightSound: e.target.checked }, true);
    syncChatSoundBellUI();
  });

  // 3. Stream Sleep-Timer (Aus -> 15m -> 30m -> 60m -> Aus)
  let sleepInterval = null;
  let sleepEndsAt = 0;
  let sleepStepIdx = 0;
  const SLEEP_STEPS = [0, 15, 30, 60];
  const sleepBtn = document.getElementById('twitchTabSleepTimerBtn');
  const updateSleepBtn = () => {
    if (!sleepBtn) return;
    if (!sleepEndsAt) {
      sleepBtn.textContent = '⏱️ Sleep: Aus';
      sleepBtn.classList.remove('active');
      return;
    }
    const remMs = sleepEndsAt - Date.now();
    if (remMs <= 0) {
      clearInterval(sleepInterval);
      sleepInterval = null;
      sleepEndsAt = 0;
      sleepStepIdx = 0;
      sleepBtn.textContent = '⏱️ Sleep: Aus';
      sleepBtn.classList.remove('active');
      if (typeof setStreamMutedState === 'function') setStreamMutedState(true, true);
      if (window.soundEngine) window.soundEngine.stopAllSounds();
      triggerEmergencyStopClient?.(false);
      showToast('🌙 Sleep-Timer abgelaufen: Stream & TTS automatisch stummgeschaltet!', '#6366f1');
      return;
    }
    const mins = Math.max(1, Math.ceil(remMs / 60000));
    sleepBtn.textContent = `⏱️ Sleep: ${mins}m`;
    sleepBtn.classList.add('active');
  };
  if (sleepBtn) {
    sleepBtn.addEventListener('click', () => {
      sleepStepIdx = (sleepStepIdx + 1) % SLEEP_STEPS.length;
      const mins = SLEEP_STEPS[sleepStepIdx];
      if (sleepInterval) { clearInterval(sleepInterval); sleepInterval = null; }
      if (mins === 0) {
        sleepEndsAt = 0;
        updateSleepBtn();
        showToast('⏱️ Sleep-Timer deaktiviert', '#94a3b8');
      } else {
        sleepEndsAt = Date.now() + mins * 60000;
        updateSleepBtn();
        sleepInterval = setInterval(updateSleepBtn, 15000);
        showToast(`🌙 Sleep-Timer aktiv: Stream & TTS schalten sich in ${mins} Min. stumm`, '#6366f1');
      }
    });
  }

  // 4. System- & Audio-Gesundheitscheck (Studio -> Info)
  window.runStudioHealthCheck = async () => {
    const modeEl = document.getElementById('healthModeVal');
    const pingEl = document.getElementById('healthPingVal');
    const audioEl = document.getElementById('healthAudioVal');
    const engEl = document.getElementById('healthEnginesVal');
    const verEl = document.getElementById('infoAppVersionDisplay');
    if (verEl) verEl.textContent = `v${currentAppVersion}`;

    const isLogged = Boolean(settings.authUsername && settings.authOAuthToken);
    if (modeEl) {
      modeEl.textContent = isLogged
        ? `👑 Streamer-Modus (@${settings.authDisplayName || settings.authUsername})`
        : '🔒 Gast-Modus (Anonym)';
    }

    let pingMs = null;
    try {
      const t0 = performance.now();
      const r = await fetch('/api/settings');
      if (r.ok) pingMs = Math.max(1, Math.round(performance.now() - t0));
    } catch (_) {}
    if (pingEl) {
      pingEl.textContent = pingMs !== null ? `🟢 Online (${pingMs} ms)` : '🔴 Nicht erreichbar';
    }

    let mics = 0, outs = 0, hasCable = false, hasVm = false;
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      mics = devs.filter((d) => d.kind === 'audioinput').length;
      outs = devs.filter((d) => d.kind === 'audiooutput').length;
      hasCable = devs.some((d) => /cable/i.test(d.label || ''));
      hasVm = devs.some((d) => /voicemeeter/i.test(d.label || ''));
    } catch (_) {}
    if (audioEl) {
      const extras = [hasCable ? 'VB-Cable' : '', hasVm ? 'VoiceMeeter' : ''].filter(Boolean).join(' + ');
      audioEl.textContent = `${mics} Mics · ${outs} Ausgänge${extras ? ` (${extras})` : ''}`;
    }

    const sbCount = Array.isArray(allSoundboardSounds) ? allSoundboardSounds.length : 0;
    const vcCount = Array.isArray(vcPresetsList) ? vcPresetsList.length : 0;
    if (engEl) {
      engEl.textContent = `${sbCount} Sounds · ${vcCount || 70} Stimmen · Anti-Doppelton AN`;
    }

    return {
      version: currentAppVersion,
      mode: isLogged ? `streamer:@${settings.authUsername}` : 'guest',
      pingMs,
      mics,
      outs,
      hasCable,
      hasVm,
      soundboardCount: sbCount,
      voicePresetCount: vcCount || 70
    };
  };

  document.getElementById('btnHealthRunCheck')?.addEventListener('click', async () => {
    await window.runStudioHealthCheck();
    showToast('🩺 System- & Audio-Diagnose aktualisiert!', '#10b981');
  });
  document.getElementById('btnHealthReloadAudio')?.addEventListener('click', async () => {
    await loadAudioDevices();
    await window.runStudioHealthCheck();
    showToast('🔊 Audio-Geräte neu eingelesen!', '#00f5d4');
  });
  document.getElementById('btnHealthCopyReport')?.addEventListener('click', async () => {
    const rep = await window.runStudioHealthCheck();
    const txt = `StreamPulse Studio v${rep.version} Diagnose\nModus: ${rep.mode}\nServer-Ping: ${rep.pingMs ?? 'n/a'} ms\nAudio: ${rep.mics} Mikrofone, ${rep.outs} Ausgänge (VB-Cable: ${rep.hasCable ? 'Ja' : 'Nein'}, VoiceMeeter: ${rep.hasVm ? 'Ja' : 'Nein'})\nEngines: ${rep.soundboardCount} Sounds, ${rep.voicePresetCount} Voice Presets`;
    try {
      await navigator.clipboard.writeText(txt);
      showToast('📋 Diagnosebericht in Zwischenablage kopiert!', '#10b981');
    } catch (_) {
      showToast('Diagnose erstellt (siehe Karten)', '#6366f1');
    }
  });

  // 5. Intelligentes Auto-Audio-Routing (erkennt VoiceMeeter, Discord, OBS, Wave Link, Sonar, TeamSpeak)
  window.runAutoAudioDetect = async ({ apply = false, silent = false, devices = null } = {}) => {
    try {
      const rawDevs = Array.isArray(devices)
        ? devices
        : (await navigator.mediaDevices.enumerateDevices().catch(() => []));
      const inputs = rawDevs
        .filter((d) => d.kind === 'audioinput')
        .map((d) => ({ deviceId: d.deviceId, label: d.label || '', groupId: d.groupId || '' }));
      const outputs = rawDevs
        .filter((d) => d.kind === 'audiooutput')
        .map((d) => ({ deviceId: d.deviceId, label: d.label || '', groupId: d.groupId || '' }));

      const res = await fetch('/api/audio/auto-detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs, outputs })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || !data.ok || !data.plan) return null;

      const { plan, apps = [] } = data;
      window.__lastAutoAudioPlan = plan;

      // Feed live mixer state (VoiceMeeter running & cable A1 monitor state) directly into SoundEngine!
      if (window.soundEngine && typeof window.soundEngine.setActiveMixerState === 'function') {
        window.soundEngine.setActiveMixerState(plan.activeMixerState || null);
      }

      // Render live detected PC apps & routing banner in Soundboard
      const strip = document.getElementById('sbAutoAudioStatusStrip');
      const headEl = document.getElementById('sbAutoAudioHeadline');
      const hintEl = document.getElementById('sbAutoAudioHint');
      const appsEl = document.getElementById('sbAutoAudioApps');
      if (strip && headEl && hintEl && appsEl) {
        strip.style.display = 'flex';
        strip.classList.toggle('is-ready', Boolean(plan.hasVirtualOut));
        headEl.textContent = plan.headline;
        hintEl.textContent = plan.discordInputHint || plan.detail;
        appsEl.innerHTML = apps.length
          ? apps.map((a) => `<span class="sb-detected-app-pill">${a.icon} ${escapeHtml(a.label)}</span>`).join('')
          : '<span class="sb-detected-app-pill">🖥️ Standard PC-Audio</span>';
      }

      if (apply && plan.patch) {
        if (window.voiceChanger && window.voiceChanger.isActive && window.voiceChanger._vmToken) {
          if (!silent) showToast('Voice Changer zuerst ausschalten, bevor VoiceMeeter-Routing automatisch umgestellt wird.', '#f59e0b');
          return data;
        }
        const patch = { ...plan.patch };
        Object.assign(settings, patch);
        await saveSettingsPatch(patch, true);

        const dcToggle = document.getElementById('discordAudioRoutingToggle');
        if (dcToggle) dcToggle.checked = Boolean(patch.discordAudioRouting);
        const dcSel = document.getElementById('discordAudioDeviceSelect');
        if (dcSel && patch.discordAudioDeviceId) dcSel.value = patch.discordAudioDeviceId;
        const sbMonSel = document.getElementById('sbLocalMonitorModeSelect');
        if (sbMonSel) sbMonSel.value = 'auto';
        const sbOutSel = document.getElementById('soundboardAudioDeviceSelect');
        if (sbOutSel && patch.soundboardAudioDeviceId) sbOutSel.value = patch.soundboardAudioDeviceId;

        const vcMic = document.getElementById('vcInputDeviceSelect');
        if (vcMic && patch.voiceChangerInputDeviceId) vcMic.value = patch.voiceChangerInputDeviceId;
        const vcOut = document.getElementById('vcOutputDeviceSelect');
        if (vcOut && patch.voiceChangerOutputDeviceId) vcOut.value = patch.voiceChangerOutputDeviceId;
        const vcMon = document.getElementById('vcMonitorDeviceSelect');
        if (vcMon && patch.voiceChangerMonitorDeviceId) vcMon.value = patch.voiceChangerMonitorDeviceId;
        const vcVmToggle = document.getElementById('vcVoiceMeeterModeToggle');
        if (vcVmToggle) vcVmToggle.checked = Boolean(patch.voiceChangerVoicemeeterMode);
        const vcVmStrip = document.getElementById('vcVoiceMeeterStripSelect');
        if (vcVmStrip) vcVmStrip.value = String(patch.voiceChangerVoicemeeterStrip ?? 0);

        if (window.soundEngine) {
          window.soundEngine.setMainSinkId(patch.soundboardAudioDeviceId || 'default');
          window.soundEngine.setLocalMonitorMode('auto');
          window.soundEngine.setDiscordRouting(
            Boolean(patch.discordAudioRouting),
            patch.discordAudioDeviceId || '',
            (settings.discordVolume ?? 80) / 100
          );
        }
        if (window.voiceChanger) {
          if (patch.voiceChangerInputDeviceId) window.voiceChanger.inputDeviceId = patch.voiceChangerInputDeviceId;
          if (patch.voiceChangerOutputDeviceId) window.voiceChanger.outputDeviceId = patch.voiceChangerOutputDeviceId;
          if (patch.voiceChangerMonitorDeviceId) window.voiceChanger.monitorDeviceId = patch.voiceChangerMonitorDeviceId;
          if (window.voiceChanger.isActive) {
            window.voiceChanger.updateDiscordSink?.().catch(() => {});
            window.voiceChanger.updateMonitorSink?.().catch(() => {});
          }
        }
        if (typeof window.syncOmeTvMicRouting === 'function') window.syncOmeTvMicRouting(true);
        if (typeof window.updateSoundboardRoutingHint === 'function') window.updateSoundboardRoutingHint();

        if (!silent) {
          showToast(`⚡ ${plan.headline} · ${plan.discordInputHint}`, plan.hasVirtualOut ? '#10b981' : '#f59e0b');
        }
      } else if (typeof window.updateSoundboardRoutingHint === 'function') {
        window.updateSoundboardRoutingHint();
      }
      return data;
    } catch (err) {
      if (!silent) showToast('Auto-Setup Fehler: ' + err.message, '#ef4444');
      return null;
    }
  };

  const wireAutoSetupBtn = (id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳ Erkenne…';
      try {
        await loadAudioDevices(true);
        await window.runAutoAudioDetect({ apply: true, silent: false });
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  };
  wireAutoSetupBtn('btnSbAutoAudioSetup');
  wireAutoSetupBtn('btnVcAutoAudioSetup');

  // Auto re-detect when user plugs in headset/mic or starts/stops virtual cables
  if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      clearTimeout(window.__spDevChangeTimer);
      window.__spDevChangeTimer = setTimeout(() => {
        loadAudioDevices(true);
      }, 600);
    });
  }
}

bindV500UIEvents();
loadVoices();
loadFollowedChannels();
loadAudioDevices();
initSoundboardStudioDeck();
refreshSoundboardTab();
bindUIEvents();
bindV357UIEvents();
bindV358UIEvents();
bindV366UIEvents();
bindV370UIEvents();
updateAuthProfileUI();
fetch('/api/settings').then((r) => (r.ok ? r.json() : null)).then((s) => {
  if (s && typeof s === 'object' && !window.__wsInitReceived) {
    populateSettingsUI(s);
  }
}).catch(() => {});
connectWebSocket();
fetch('/api/stream/pip-status').then(r => r.json()).then(d => {
  if (d && d.open) updateStreamPipButtonState(true);
}).catch(() => {});

// Global AudioContext user-gesture unlocker (ensures Web Audio is active on first user interaction)
['click', 'keydown', 'mousedown', 'touchstart'].forEach((evType) => {
  window.addEventListener(evType, () => {
    try {
      if (window.soundEngine && window.soundEngine.ctx && window.soundEngine.ctx.state === 'suspended') {
        window.soundEngine.ctx.resume().catch(() => {});
      }
      if (window.voiceChanger && window.voiceChanger.ctx && window.voiceChanger.ctx.state === 'suspended') {
        window.voiceChanger.ctx.resume().catch(() => {});
      }
    } catch (e) {}
  }, { passive: true });
});
