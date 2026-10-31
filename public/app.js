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
function switchToTab(tabId) {
  if (!tabId) return;
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach((p) => {
    p.classList.toggle('active', p.id === tabId);
  });
  if (tabId === 'tab-streamer') {
    loadStreamerDashboard();
  } else if (tabId === 'tab-followed') {
    loadFollowedChannels();
  } else if (tabId === 'tab-info') {
    refreshInfoTab();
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
  }
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchToTab(btn.dataset.tab);
  });
});

// SAVE SETTINGS HELPER
let saveTimeout = null;
function saveSettingsPatch(patch, immediate = false) {
  settings = { ...settings, ...patch };
  applyAppAppearance(settings);
  renderAppDesignPreview();
  renderLivePopupPreview();
  renderLiveOverlayPreview();
  updateTopQuickButtons();

  const sendNow = async () => {
    try {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    } catch (e) {
      console.error('Save settings error:', e);
    }
  };

  if (immediate) {
    sendNow();
  } else {
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(sendNow, 180);
  }
}

const APP_THEMES = {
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

  let fontFam = "'Inter', system-ui, sans-serif";
  if (s.appFontFamily === 'Poppins') fontFam = "'Poppins', 'Inter', system-ui, sans-serif";
  else if (s.appFontFamily === 'Orbitron') fontFam = "'Orbitron', 'Inter', sans-serif";
  else if (s.appFontFamily === 'JetBrains Mono') fontFam = "'JetBrains Mono', monospace";

  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-hover', primary);
  root.style.setProperty('--accent', accent);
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

  // Background pattern wallpaper
  document.body.classList.remove('pattern-mesh', 'pattern-grid', 'pattern-dots', 'pattern-solid');
  document.body.classList.add(`pattern-${s.appBgPattern || 'mesh'}`);

  // Density
  document.body.classList.remove('density-compact', 'density-normal', 'density-relaxed');
  document.body.classList.add(`density-${s.appUiDensity || 'normal'}`);

  // Glass effect
  document.body.classList.toggle('glass-enabled', s.appGlassEffect !== false);

  // Sync quick theme dropdown in header
  const quickSel = document.getElementById('quickThemeSelect');
  if (quickSel) quickSel.value = themeId in APP_THEMES ? themeId : 'custom';

  // Sync active card in theme grid
  document.querySelectorAll('#themePresetGrid .theme-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.themeId === themeId);
  });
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

  box.style.background = settings.popupStyle === 'light_clean' ? '#ffffff' : bg;
  box.style.color = settings.popupStyle === 'light_clean' ? '#0f172a' : textCol;
  box.style.borderRadius = settings.popupStyle === 'minimal_pill' ? '26px' : `${radius}px`;
  box.style.border = `${borderW}px solid ${settings.popupStyle === 'gold_vip' ? '#fbbf24' : borderCol}`;
  box.style.boxShadow = `0 8px 24px rgba(0,0,0,0.5), 0 0 ${glow}px ${glow > 0 ? hexToRgba(borderCol, 55) : 'transparent'}`;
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

  box.style.background = hexToRgba(settings.overlayBgColor || '#0c0e14', bgOpacity);
  box.style.border = outerBorderW > 0
    ? `${outerBorderW}px solid ${outerBorderCol}`
    : '1px dashed rgba(255,255,255,0.15)';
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

  const bubbleBg = hexToRgba(settings.overlayBubbleBgColor || '#121622', settings.overlayBubbleBgOpacity ?? 82);
  const bubbleBorderW = Number(settings.overlayBubbleBorderWidth ?? 0);
  const bubbleBorderCol = settings.overlayBubbleBorderColor || '#9146ff';
  const textCol = settings.overlayTextColor || '#f1f4fb';
  const fontSize = Number(settings.overlayFontSize || 18);

  let shadow = 'none';
  if (settings.overlayTextShadow === 'strong') shadow = '0 2px 5px rgba(0,0,0,0.95), 0 0 2px #000';
  else if (settings.overlayTextShadow === 'soft') shadow = '0 1px 3px rgba(0,0,0,0.75)';

  [m1, m2].forEach((m, idx) => {
    m.style.background = bubbleBg;
    const bCol = (settings.overlayBubbleUseUserColor && idx === 0) ? '#10b981' : bubbleBorderCol;
    m.style.border = `${bubbleBorderW}px solid ${bCol}`;
    m.style.borderRadius = `${settings.overlayBorderRadius ?? 10}px`;
    m.style.color = textCol;
    m.style.fontSize = `${Math.min(22, fontSize)}px`;
    m.style.textShadow = shadow;
  });
}

// POPULATE UI FROM SETTINGS
function populateSettingsUI(s) {
  settings = { ...settings, ...s };

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = v;
  };
  const setCheck = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.checked = !!v;
  };
  const setText = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };

  setVal('channelInput', s.channel || 'crew_sun79');
  setCheck('ttsEnabledToggle', s.ttsEnabled !== false);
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
  setText('popupBgOpacityVal', `${s.popupBgOpacity ?? 92}%`);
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

  document.querySelectorAll('#popupPosGrid .pos-cell').forEach((cell) => {
    cell.classList.toggle('active', !s.popupUseCustomPos && cell.dataset.pos === (s.popupPosition || 'top-right'));
  });

  // Overlay & Frame
  setVal('overlayTopbarModeSelect', s.overlayTopbarMode || 'hover');
  setVal('overlayBgOpacitySlider', s.overlayBgOpacity ?? 0);
  setText('overlayBgOpacityVal', (s.overlayBgOpacity ?? 0) === 0 ? '0% (Unsichtbar)' : `${s.overlayBgOpacity}%`);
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

  // Stream PiP Settings
  setCheck('streamPipAlwaysOnTopToggle', s.streamPipAlwaysOnTop !== false);
  setCheck('streamPipClickThroughToggle', !!s.streamPipClickThrough);
  const pipOpacityPct = Math.round((s.streamPipOpacity !== undefined ? s.streamPipOpacity : 1) * 100);
  setVal('streamPipOpacitySlider', pipOpacityPct);
  setText('streamPipOpacityVal', `${pipOpacityPct}%`);

  setVal('overlayBubbleBgOpacitySlider', s.overlayBubbleBgOpacity ?? 82);
  setText('overlayBubbleBgOpacityVal', (s.overlayBubbleBgOpacity ?? 82) === 0 ? '0% (Nur Schrift!)' : `${s.overlayBubbleBgOpacity ?? 82}%`);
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

  // Tray & Windows Autostart
  setCheck('closeToTrayToggle', s.closeToTray !== false);
  setCheck('minimizeToTrayToggle', !!s.minimizeToTray);
  setCheck('autoStartWithWindowsToggle', !!s.autoStartWithWindows);
  setCheck('startMinimizedToggle', !!s.startMinimized);

  // Automatische Updates & Version
  setVal('updateRepoInput', s.updateRepo || 'bengessert-ui/twitch-chat-tts');
  setVal('customUpdateUrlInput', s.customUpdateUrl || '');
  setCheck('autoCheckUpdatesToggle', s.autoCheckUpdates !== false);
  setVal('infoRepoInput', s.updateRepo || 'bengessert-ui/twitch-chat-tts');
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
  }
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
  renderLivePopupPreview();
  renderLiveOverlayPreview();
  updateTopQuickButtons();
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
function renderChatTabs(channels, activeTab = 'all') {
  const bar = document.getElementById('chatTabsBar');
  const topbar = document.getElementById('topbarChatTabs');

  if (bar) {
    bar.innerHTML = '';

    // All Channels Tab
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `channel-tab-pill ${activeTab === 'all' ? 'active' : ''}`;
    allBtn.dataset.tabChannel = 'all';
    allBtn.title = 'Alle Kanäle anzeigen';
    allBtn.innerHTML = `
      <span class="tab-favicon">🌟</span>
      <span class="tab-text">Alle</span>
    `;
    allBtn.addEventListener('click', () => switchChatTab('all'));
    bar.appendChild(allBtn);

    // Individual Channel Tabs
    channels.forEach((ch) => {
      const clean = cleanChannelInput(ch);
      if (!clean) return;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `channel-tab-pill ${activeTab === clean ? 'active' : ''}`;
      tab.dataset.tabChannel = clean;
      tab.title = `Kanal #${clean}`;

      // Check if channel is currently live
      const isLive = Array.isArray(followedChannelsCache) && followedChannelsCache.some(f => f.user_login?.toLowerCase() === clean.toLowerCase() && f.is_live);

      const iconHtml = isLive
        ? '<span class="tab-live-pulse" title="🔴 LIVE"></span>'
        : '<span class="tab-favicon">💬</span>';

      const closeHtml = channels.length > 1
        ? '<span class="close-tab-x" title="Kanal verlassen">✕</span>'
        : '';

      tab.innerHTML = `
        ${iconHtml}
        <span class="tab-text">#${clean}</span>
        ${closeHtml}
      `;

      const closeSpan = tab.querySelector('.close-tab-x');
      if (closeSpan) {
        closeSpan.addEventListener('click', async (e) => {
          e.stopPropagation();
          await partChannelTab(clean);
        });
      }

      tab.addEventListener('click', () => switchChatTab(clean));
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

  // Also render topbar tabs (Browser Style: Opera / Chrome / Explorer)
  if (topbar) {
    topbar.innerHTML = '';

    // Topbar: All Channels
    const topAll = document.createElement('button');
    topAll.type = 'button';
    topAll.className = `topbar-tab-pill ${activeTab === 'all' ? 'active' : ''}`;
    topAll.dataset.tabChannel = 'all';
    topAll.title = 'Alle offenen Chat-Kanäle anzeigen';
    topAll.innerHTML = `
      <span class="tab-favicon">🌟</span>
      <span class="tab-text">Alle Chats</span>
    `;
    topAll.addEventListener('click', () => switchChatTab('all'));
    topbar.appendChild(topAll);

    // Topbar: Channel Pills
    channels.forEach((ch) => {
      const clean = cleanChannelInput(ch);
      if (!clean) return;
      const topTab = document.createElement('button');
      topTab.type = 'button';
      topTab.className = `topbar-tab-pill ${activeTab === clean ? 'active' : ''}`;
      topTab.dataset.tabChannel = clean;
      topTab.title = `Kanal #${clean}`;

      // Check if channel is currently live
      const isLive = Array.isArray(followedChannelsCache) && followedChannelsCache.some(f => f.user_login?.toLowerCase() === clean.toLowerCase() && f.is_live);
      
      const iconHtml = isLive
        ? '<span class="tab-live-pulse" title="🔴 LIVE"></span>'
        : '<span class="tab-favicon">📺</span>';

      const closeHtml = channels.length > 1
        ? '<span class="topbar-tab-close-x" title="Kanal schließen">✕</span>'
        : '';

      topTab.innerHTML = `
        ${iconHtml}
        <span class="tab-text">#${clean}</span>
        ${closeHtml}
      `;

      const closeX = topTab.querySelector('.topbar-tab-close-x');
      if (closeX) {
        closeX.addEventListener('click', async (e) => {
          e.stopPropagation();
          await partChannelTab(clean);
        });
      }

      topTab.addEventListener('click', () => switchChatTab(clean));
      topbar.appendChild(topTab);
    });
  }
}

function switchChatTab(targetChannel) {
  settings.activeChatTab = targetChannel;
  saveSettingsPatch({ activeChatTab: targetChannel }, true);

  document.querySelectorAll('#chatTabsBar .channel-tab-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tabChannel === targetChannel);
  });
  document.querySelectorAll('#topbarChatTabs .topbar-tab-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tabChannel === targetChannel);
  });

  filterChatMessagesByTab(targetChannel);

  if (settings.showStreamInApp) {
    updateInAppStreamState(true, targetChannel !== 'all' ? targetChannel : settings.channel);
  }

  showToast(targetChannel === 'all' ? 'Chat-Ansicht: Alle Kanäle' : `Chat-Ansicht: #${targetChannel}`, '#9146ff');
}

function filterChatMessagesByTab(activeTab) {
  const currentTab = activeTab || settings.activeChatTab || 'all';
  document.querySelectorAll('#liveChatList .chat-item').forEach((item) => {
    const ch = (item.dataset.channel || '').toLowerCase();
    if (currentTab === 'all' || !ch || ch === currentTab.toLowerCase()) {
      item.style.display = 'flex';
    } else {
      item.style.display = 'none';
    }
  });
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
      settings.joinedChannels = data.channels || [];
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
      settings.joinedChannels = data.channels || [];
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

function updateInAppStreamState(show, channel) {
  const container = document.getElementById('inAppStreamContainer');
  const iframe = document.getElementById('mainStreamIframe');
  const title = document.getElementById('inAppStreamTitle');
  const toggleBtn = document.getElementById('toggleInAppStreamBtn');

  if (toggleBtn) {
    toggleBtn.classList.toggle('active', !!show);
  }

  if (!container || !iframe) return;

  if (show) {
    const ch = cleanChannelInput(channel || settings.activeChatTab || settings.channel || 'crew_sun79');
    const safeCh = (ch && ch !== 'all') ? ch : cleanChannelInput(settings.channel || 'crew_sun79');
    container.style.display = 'block';
    if (title) title.textContent = `📺 Live Stream (#${safeCh})`;
    iframe.src = `https://player.twitch.tv/?channel=${safeCh}&parent=localhost&parent=127.0.0.1&muted=true`;
  } else {
    container.style.display = 'none';
    iframe.src = '';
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

async function loadAudioDevices() {
  const sel = document.getElementById('audioDeviceSelect');
  if (!sel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    sel.innerHTML = '<option value="default">Standard-Ausgabegerät (Windows)</option>';
    outputs.forEach((d, i) => {
      if (d.deviceId === 'default') return;
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `Lautsprecher / Ausgang ${i + 1}`;
      sel.appendChild(opt);
    });
    if (settings.audioDeviceId) sel.value = settings.audioDeviceId;
  } catch (e) {}
}

// TTS QUEUE & PLAYBACK ENGINE
function shouldReadMessage(msg) {
  if (settings.ttsEnabled === false) return false;
  const user = (msg.username || '').toLowerCase();
  const text = (msg.originalText || '').trim();
  if (!text) return false;

  // Filter emote spam (if message consists entirely of emotes and setting is active)
  if (settings.filterEmoteSpam && msg.isOnlyEmotes) return false;

  // Active channel tab only check
  if (settings.ttsActiveChannelOnly && settings.activeChatTab && settings.activeChatTab !== 'all') {
    const msgChan = (msg.channel || '').toLowerCase();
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

function formatSpokenText(msg) {
  let content = (settings.translateEnabled !== false && msg.translatedText)
    ? msg.translatedText
    : msg.originalText;

  if (settings.replaceLinks !== false) {
    content = content.replace(/https?:\/\/\S+/gi, settings.linkReplacementText || 'ein Link');
  }
  if (settings.limitRepeatedChars !== false) {
    content = content.replace(/(.)\1{4,}/g, '$1$1$1');
  }

  if (settings.readUsername !== false) {
    const tpl = settings.usernameTemplate || '{user} sagt: {message}';
    return tpl.replace('{user}', msg.username || 'Jemand').replace('{message}', content);
  }
  return content;
}

function enqueueTTS(text, label = '') {
  ttsQueue.push({ text, label });
  updateQueueUI();
  processTTSQueue();
}

function updateQueueUI() {
  const badge = document.getElementById('queueCountBadge');
  if (badge) badge.textContent = String(ttsQueue.length);
}

async function processTTSQueue() {
  if (isSpeaking || isPaused || ttsQueue.length === 0) return;

  const item = ttsQueue.shift();
  updateQueueUI();
  isSpeaking = true;

  const bar = document.getElementById('nowSpeakingBar');
  if (bar) bar.textContent = `🔊 Spricht: ${item.text}`;

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: item.text,
        voice: settings.voice || 'de-DE-KatjaNeural',
        rate: settings.rate ?? 5,
        pitch: settings.pitch ?? 0
      })
    });

    if (!res.ok) throw new Error('TTS Server Fehler');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    audio.volume = Math.max(0, Math.min(1, (Number(settings.volume ?? 85)) / 100));

    if (settings.audioDeviceId && settings.audioDeviceId !== 'default' && typeof audio.setSinkId === 'function') {
      try {
        await audio.setSinkId(settings.audioDeviceId);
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

// RENDER CHAT MESSAGE IN LIVE PANEL
function appendLiveChatMessage(msg) {
  const list = document.getElementById('liveChatList');
  if (!list || !msg) return;

  const hint = list.querySelector('.empty-chat-hint');
  if (hint) hint.remove();

  while (list.children.length >= 120) {
    list.removeChild(list.firstElementChild);
  }

  const rawText = msg.originalText || msg.rawMessage || msg.message || '';
  const msgChannel = (msg.channel || settings.channel || '').toLowerCase().replace(/^#/, '');

  const item = document.createElement('div');
  item.className = 'chat-item';
  if (msg.id) item.dataset.msgId = msg.id;
  item.dataset.username = (msg.username || '').toLowerCase();
  item.dataset.text = rawText.toLowerCase();
  item.dataset.channel = msgChannel;

  // Active channel tab filtering (mit Selbstheilung falls activeChatTab veraltet ist)
  let activeTab = (settings.activeChatTab || 'all').toLowerCase().replace(/^#/, '');
  const joinedLower = Array.isArray(settings.joinedChannels)
    ? settings.joinedChannels.map((c) => String(c).toLowerCase().replace(/^#/, ''))
    : [];
  if (activeTab !== 'all' && !joinedLower.includes(activeTab)) {
    activeTab = 'all';
    settings.activeChatTab = 'all';
  }
  if (!msg.isBot && activeTab !== 'all' && msgChannel && msgChannel !== activeTab) {
    item.style.display = 'none';
  }

  const d = msg.timestamp ? new Date(msg.timestamp) : new Date();
  const timeStr = isNaN(d.getTime())
    ? String(msg.timestamp || '')
    : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const badgesHtml = Array.isArray(msg.badges)
    ? msg.badges.map((b) => `<span class="chat-badge ${b.toLowerCase()}">${b}</span>`).join('')
    : '';

  const chanTag = msgChannel ? `<span class="chat-channel-tag">#${escapeHtml(msgChannel)}</span>` : '';

  const transHtml = (msg.wasTranslated && msg.translatedText && msg.translatedText !== rawText)
    ? `<div class="chat-orig-sub">🌍 Übersetzt (${(msg.detectedLang || '').toUpperCase()}): ${escapeHtml(msg.translatedText)}</div>`
    : '';

  const renderedContent = msg.messageHtml || escapeHtml(rawText);
  const displayUsername = msg.displayName || msg.username || 'User';

  item.innerHTML = `
    <div class="chat-item-top">
      <div class="chat-user-wrap">
        ${chanTag}
        ${badgesHtml}
        <span class="chat-username" style="color:${msg.color || '#a970ff'}">${escapeHtml(displayUsername)}</span>
      </div>
      <span class="chat-time">${timeStr}</span>
    </div>
    <div class="chat-msg-text">${renderedContent}</div>
    ${transHtml}
    <div class="chat-mod-bar">
      <button type="button" class="mini-btn speak-btn" title="Jetzt vorlesen">🔊 Vorlesen</button>
      <button type="button" class="mini-btn mute-btn" title="User für TTS stummschalten">🔇 Mute</button>
      <button type="button" class="mini-btn del-btn danger" title="Nachricht löschen">🗑️</button>
      <button type="button" class="mini-btn to1-btn danger" title="1 Min. Timeout">1m</button>
      <button type="button" class="mini-btn to10-btn danger" title="10 Min. Timeout">10m</button>
      <button type="button" class="mini-btn ban-btn danger" title="Permanent bannen">🚫</button>
    </div>
  `;

  item.querySelector('.speak-btn').addEventListener('click', () => {
    enqueueTTS(formatSpokenText({ ...msg, originalText: rawText }), msg.username);
  });

  item.querySelector('.mute-btn').addEventListener('click', () => {
    const u = (msg.username || '').toLowerCase();
    const current = Array.isArray(settings.mutedUsers) ? settings.mutedUsers : [];
    if (!current.includes(u)) {
      const next = [...current, u];
      saveSettingsPatch({ mutedUsers: next }, true);
      document.getElementById('mutedUsersInput').value = next.join(', ');
      showToast(`${msg.username} für TTS stummgeschaltet`, '#f59e0b');
    }
  });

  item.querySelector('.del-btn').addEventListener('click', async () => {
    if (!msg.id) return;
    const res = await fetch('/api/mod/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: msg.id })
    });
    const data = await res.json();
    if (res.ok) {
      item.remove();
      showToast('Nachricht gelöscht', '#10b981');
    } else {
      showToast(data.error || 'Fehler beim Löschen', '#ef4444');
    }
  });

  item.querySelector('.to1-btn').addEventListener('click', () => modTimeoutUser(msg.username, 60));
  item.querySelector('.to10-btn').addEventListener('click', () => modTimeoutUser(msg.username, 600));
  item.querySelector('.ban-btn').addEventListener('click', () => modBanUser(msg.username));

  list.appendChild(item);
  list.scrollTop = list.scrollHeight;
}

async function modTimeoutUser(username, duration) {
  const res = await fetch('/api/mod/timeout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, duration })
  });
  const data = await res.json();
  if (res.ok) showToast(`⏱️ ${username} für ${duration}s gesperrt`, '#10b981');
  else showToast(data.error || 'Mod-Fehler (Bist du eingeloggt & Mod?)', '#ef4444');
}

async function modBanUser(username) {
  const res = await fetch('/api/mod/ban', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username })
  });
  const data = await res.json();
  if (res.ok) showToast(`🚫 ${username} gebannt`, '#10b981');
  else showToast(data.error || 'Mod-Fehler', '#ef4444');
}

async function runModAction(action, payload = {}) {
  const res = await fetch('/api/mod/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload })
  });
  const data = await res.json();
  if (res.ok) showToast(`✅ Mod-Aktion ausgeführt: ${action}`, '#10b981');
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
let currentAppVersion = '3.4.0';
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
    repoInput.value = settings.updateRepo || 'bengessert-ui/twitch-chat-tts';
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
let currentSoundCat = 'all';
let currentSoundSearch = '';

function renderSoundboard(sounds = allSoundboardSounds, cat = currentSoundCat, query = currentSoundSearch) {
  if (Array.isArray(sounds) && sounds.length > 0) {
    allSoundboardSounds = sounds;
  } else if ((!allSoundboardSounds || allSoundboardSounds.length === 0) && Array.isArray(window.DEFAULT_BUILTIN_SOUNDS)) {
    allSoundboardSounds = [...window.DEFAULT_BUILTIN_SOUNDS];
  }
  const grid = document.getElementById('soundboardGrid');
  if (!grid) return;

  const q = String(query || '').toLowerCase().trim();
  const filtered = allSoundboardSounds.filter((s) => {
    let matchesCat = false;
    if (cat === 'all') matchesCat = true;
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

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="hint" style="grid-column: 1 / -1; padding: 24px; text-align: center;">Keine Sounds gefunden.</div>';
    return;
  }

  grid.innerHTML = '';
  filtered.forEach((snd) => {
    const card = document.createElement('div');
    card.className = 'sound-card';
    card.dataset.soundId = snd.id;

    const mainTrigger = Array.isArray(snd.triggers) && snd.triggers.length > 0 ? snd.triggers[0] : '!sound';
    const catBadge = (snd.category || 'meme').toUpperCase();

    card.innerHTML = `
      <div class="sound-card-top">
        <span class="sound-card-icon">${snd.icon || '🔊'}</span>
        <span class="sound-card-cat-badge">${escapeHtml(catBadge)}</span>
      </div>
      <div class="sound-card-name" title="${escapeHtml(snd.name)}">${escapeHtml(snd.name)}</div>
      <div class="sound-card-bottom">
        <span class="sound-card-trigger" title="Chat-Befehl">${escapeHtml(mainTrigger)}</span>
        <span class="sound-play-badge">▶️ Play</span>
      </div>
    `;

    card.addEventListener('click', () => {
      if (window.soundEngine) {
        window.soundEngine.playSound(snd);
      }
      card.classList.add('playing');
      setTimeout(() => card.classList.remove('playing'), 600);

      fetch('/api/soundboard/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ soundId: snd.id, isManual: true })
      }).catch(() => {});
    });

    grid.appendChild(card);
  });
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

// --- DISCORD AUDIO ROUTING HELPER ---
async function loadAudioDevices() {
  const select = document.getElementById('discordAudioDeviceSelect');
  if (!select) return;

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      select.innerHTML = '<option value="">Audio-Routing nicht verfügbar</option>';
      return;
    }

    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');

    if (audioOutputs.length === 0) {
      select.innerHTML = '<option value="">Keine Audio-Ausgänge gefunden</option>';
      return;
    }

    select.innerHTML = '';
    const defOpt = document.createElement('option');
    defOpt.value = 'default';
    defOpt.textContent = '🔊 Standard-Audiogerät (System)';
    select.appendChild(defOpt);

    let foundSaved = false;
    let recommendedId = '';

    audioOutputs.forEach((dev, idx) => {
      if (dev.deviceId === 'default') return;
      const opt = document.createElement('option');
      opt.value = dev.deviceId;
      const label = dev.label || `Ausgabegerät ${idx + 1}`;
      opt.textContent = `🎧 ${label}`;

      // Highlight Virtual Cable / Voicemeeter
      const lower = label.toLowerCase();
      if (lower.includes('cable') || lower.includes('voicemeeter') || lower.includes('virtual')) {
        opt.textContent = `⭐ ${label} (Empfohlen für Discord)`;
        if (!recommendedId) recommendedId = dev.deviceId;
      }

      if (settings.discordAudioDeviceId && settings.discordAudioDeviceId === dev.deviceId) {
        opt.selected = true;
        foundSaved = true;
      }
      select.appendChild(opt);
    });

    if (!foundSaved && settings.discordAudioDeviceId) {
      const customOpt = document.createElement('option');
      customOpt.value = settings.discordAudioDeviceId;
      customOpt.textContent = `🎧 Gespeichertes Gerät (${settings.discordAudioDeviceId.slice(0, 14)}...)`;
      customOpt.selected = true;
      select.appendChild(customOpt);
    } else if (!foundSaved && recommendedId && !settings.discordAudioDeviceId) {
      select.value = recommendedId;
      saveSettingsPatch({ discordAudioDeviceId: recommendedId }, true);
      if (window.soundEngine) window.soundEngine.setDiscordSinkId(recommendedId);
    }
  } catch (err) {
    console.warn('Fehler beim Laden der Audiogeräte:', err);
    select.innerHTML = '<option value="">Geräte-Zugriff nicht gestattet</option>';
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

  if (currentBotCommands.length === 0) {
    list.innerHTML = '<div class="hint" style="padding:16px; text-align:center;">Keine Chat-Befehle vorhanden. Klicke oben auf "+ Neuer Befehl".</div>';
    return;
  }

  list.innerHTML = '';
  currentBotCommands.forEach((cmd, idx) => {
    const item = document.createElement('div');
    item.className = 'leaderboard-item';
    item.innerHTML = `
      <div style="font-family:'JetBrains Mono', monospace; font-weight:800; color:var(--accent); min-width:80px;">${cmd.trigger}</div>
      <div style="flex:1; font-size:12px; color:#cbd5e1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${cmd.response}</div>
      <span class="hint">${cmd.cooldown || 5}s CD</span>
      <button type="button" class="q-btn danger delete-cmd-btn" data-idx="${idx}" title="Löschen" style="margin-left:8px;">🗑️</button>
    `;
    item.querySelector('.delete-cmd-btn').addEventListener('click', () => {
      currentBotCommands.splice(idx, 1);
      saveBotCommands();
    });
    list.appendChild(item);
  });
}

function renderBotTimers(timers = currentBotTimers) {
  currentBotTimers = timers || [];
  const list = document.getElementById('botTimersList');
  if (!list) return;

  if (currentBotTimers.length === 0) {
    list.innerHTML = '<div class="hint" style="padding:16px; text-align:center;">Keine Intervall-Timer eingerichtet.</div>';
    return;
  }

  list.innerHTML = '';
  currentBotTimers.forEach((t, idx) => {
    const item = document.createElement('div');
    item.className = 'leaderboard-item';
    item.innerHTML = `
      <input type="checkbox" class="timer-enable-chk" ${t.enabled ? 'checked' : ''} data-idx="${idx}">
      <div style="font-weight:700; color:#fff; min-width:120px;">${t.name}</div>
      <div style="flex:1; font-size:12px; color:#94a3b8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${t.message}</div>
      <span class="hint">alle ${t.intervalMinutes || 20}m</span>
      <button type="button" class="q-btn danger delete-timer-btn" data-idx="${idx}" title="Löschen" style="margin-left:8px;">🗑️</button>
    `;
    item.querySelector('.timer-enable-chk').addEventListener('change', (e) => {
      currentBotTimers[idx].enabled = e.target.checked;
      saveBotTimers();
    });
    item.querySelector('.delete-timer-btn').addEventListener('click', () => {
      currentBotTimers.splice(idx, 1);
      saveBotTimers();
    });
    list.appendChild(item);
  });
}

async function saveBotCommands() {
  renderBotCommands();
  try {
    await fetch('/api/bot/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: currentBotCommands })
    });
    showToast('✅ Chat-Befehle gespeichert!');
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
    showToast('✅ Intervall-Timer gespeichert!');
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
  allActivityEvents.unshift(evt);
  if (allActivityEvents.length > 100) allActivityEvents.pop();
  updateActivityBadge();
  renderActivityFeed();

  if (isNew && activitySoundsEnabled && window.soundEngine) {
    try {
      if (evt.type === 'follow') {
        window.soundEngine.playSound({ soundId: 'levelup' });
      } else if (evt.type === 'sub' || evt.type === 'resub' || evt.type === 'subgift') {
        window.soundEngine.playSound({ soundId: 'subhorn' });
      } else if (evt.type === 'raid') {
        window.soundEngine.playSound({ soundId: 'hypetrain' });
      } else if (evt.type === 'cheer' || evt.type === 'bits') {
        window.soundEngine.playSound({ soundId: 'cheerbits' });
      } else {
        window.soundEngine.playSound({ soundId: 'coin' });
      }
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

async function sendModAction(action, payload = {}) {
  try {
    const res = await fetch('/api/mod/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload })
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
let allFollowedChannels = [];
let currentFollowedFilter = 'all';
let followedSearchQuery = '';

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
  } catch (err) {
    console.warn('[Followed] Fehler beim Laden:', err);
  }

  updateFollowedCounts();
  renderFollowedChannels();
}

function updateFollowedCounts() {
  const allCount = allFollowedChannels.length;
  const liveCount = allFollowedChannels.filter((c) => c.isLive).length;
  const favCount = allFollowedChannels.filter((c) => c.isFavorite).length;

  const elAll = document.getElementById('followedCountAll');
  const elLive = document.getElementById('followedCountLive');
  const elFavs = document.getElementById('followedCountFavs');
  const badge = document.getElementById('followedLiveCountBadge');

  if (elAll) elAll.textContent = allCount;
  if (elLive) elLive.textContent = liveCount;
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
  const filtered = allFollowedChannels.filter((c) => {
    if (currentFollowedFilter === 'live' && !c.isLive) return false;
    if (currentFollowedFilter === 'favs' && !c.isFavorite) return false;
    if (q) {
      const matchName = (c.displayName || '').toLowerCase().includes(q) || (c.login || '').toLowerCase().includes(q);
      const matchGame = (c.gameName || '').toLowerCase().includes(q);
      const matchTitle = (c.title || '').toLowerCase().includes(q);
      if (!matchName && !matchGame && !matchTitle) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-channels-hint">
        <p>Keine passenden Kanäle gefunden.</p>
        <p style="font-size:12px; margin-top:6px; opacity:0.7;">Füge oben einfach einen beliebigen Kanalnamen hinzu oder melde dich im Twitch-Profil an!</p>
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
    const viewersText = ch.isLive ? `🔴 LIVE (${Number(ch.viewerCount || 0).toLocaleString()})` : '⚫ Offline';
    const followersStr = Number(ch.followerCount || 0) > 0 ? `👥 ${Number(ch.followerCount).toLocaleString()}` : '';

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
            <button type="button" class="followed-hover-btn primary btn-quick-connect" title="Chat &amp; Vorlesen sofort verbinden">
              💬 Chat &amp; TTS
            </button>
            <button type="button" class="followed-hover-btn btn-quick-inapp" title="In-App Stream einblenden">
              📺 In-App
            </button>
            <button type="button" class="followed-hover-btn btn-quick-pip" title="Picture-in-Picture Stream öffnen">
              🪟 PiP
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
        <button type="button" class="footer-btn btn-footer-connect">💬 Verbinden</button>
        <button type="button" class="footer-btn btn-footer-external">🔗 Twitch.tv ↗</button>
      </div>
    `;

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
        connectToChannel(ch.login);
        switchToTab('tab-voice');
      });
    }

    const inAppBtn = card.querySelector('.btn-quick-inapp');
    if (inAppBtn) {
      inAppBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        updateInAppStreamState(true, ch.login);
        showToast(`📺 Stream #${ch.login} in der App geladen!`, '#00f5d4');
      });
    }

    const pipBtn = card.querySelector('.btn-quick-pip');
    if (pipBtn) {
      pipBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await fetch('/api/stream/toggle-pip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: ch.login })
        });
        showToast(`🪟 Picture-in-Picture für #${ch.login} geöffnet!`, '#00f5d4');
      });
    }

    const footerConnect = card.querySelector('.btn-footer-connect');
    if (footerConnect) {
      footerConnect.addEventListener('click', (e) => {
        e.stopPropagation();
        connectToChannel(ch.login);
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
// IN-GAME HOTKEYS & RECORDER
// ==========================================================================
let activeHotkeyRecorder = null;

function syncHotkeysUI(s) {
  if (!s) return;
  const muteBtn = document.getElementById('btnRecordEmergencyMute');
  const overlayBtn = document.getElementById('btnRecordToggleOverlay');
  const clipBtn = document.getElementById('btnRecordCreateClip');
  const pauseBtn = document.getElementById('btnRecordPauseTTS');
  const toggle = document.getElementById('hotkeysEnabledToggle');

  if (muteBtn) muteBtn.textContent = s.hotkeyEmergencyMute || 'F8';
  if (overlayBtn) overlayBtn.textContent = s.hotkeyToggleOverlay || 'F9';
  if (clipBtn) clipBtn.textContent = s.hotkeyCreateClip || 'F10';
  if (pauseBtn) pauseBtn.textContent = s.hotkeyPauseResumeTTS || 'F7';
  if (toggle) toggle.checked = s.hotkeysEnabled !== false;
}

function setupHotkeyRecorders() {
  const recordButtons = [
    document.getElementById('btnRecordEmergencyMute'),
    document.getElementById('btnRecordToggleOverlay'),
    document.getElementById('btnRecordCreateClip'),
    document.getElementById('btnRecordPauseTTS')
  ].filter(Boolean);

  recordButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activeHotkeyRecorder && activeHotkeyRecorder !== btn) {
        activeHotkeyRecorder.classList.remove('recording');
        syncHotkeysUI(settings);
      }
      activeHotkeyRecorder = btn;
      btn.classList.add('recording');
      btn.textContent = '⌨️ Taste drücken...';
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
    else if (e.code.startsWith('F') && !isNaN(e.code.slice(1))) key = e.code;
    else if (e.key === ' ') key = 'Space';

    parts.push(key);
    const accelerator = parts.join('+');
    const settingKey = activeHotkeyRecorder.dataset.setting;

    activeHotkeyRecorder.classList.remove('recording');
    activeHotkeyRecorder.textContent = accelerator;
    activeHotkeyRecorder = null;

    saveSettingsPatch({ [settingKey]: accelerator }, true);
    showToast(`⌨️ Hotkey aktualisiert: ${accelerator}`, '#00f5d4');
  });

  // Hotkey Test Buttons
  const testMute = document.getElementById('btnTestEmergencyMute');
  if (testMute) testMute.addEventListener('click', () => triggerEmergencyStopClient());

  const testOverlay = document.getElementById('btnTestToggleOverlay');
  if (testOverlay) testOverlay.addEventListener('click', () => {
    toggleOverlayWindow();
  });

  const testClip = document.getElementById('btnTestCreateClip');
  if (testClip) testClip.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/streamer/clip', { method: 'POST' });
      const d = await res.json();
      if (d.ok) showToast('🎬 Sofort-Clip erfolgreich erstellt!', '#10b981');
      else showToast(d.error || 'Clip fehlgeschlagen', '#ef4444');
    } catch (err) {
      showToast('Clip fehlgeschlagen', '#ef4444');
    }
  });

  const testPause = document.getElementById('btnTestPauseTts');
  if (testPause) testPause.addEventListener('click', () => {
    const next = !settings.ttsEnabled;
    saveSettingsPatch({ ttsEnabled: next }, true);
    showToast(next ? '🔊 TTS aktiviert' : '⏸️ TTS pausiert', next ? '#10b981' : '#f59e0b');
  });

  const hotkeysToggle = document.getElementById('hotkeysEnabledToggle');
  if (hotkeysToggle) {
    hotkeysToggle.addEventListener('change', (e) => {
      saveSettingsPatch({ hotkeysEnabled: e.target.checked }, true);
    });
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

  // Voice & Audio
  document.getElementById('ttsEnabledToggle').addEventListener('change', (e) => saveSettingsPatch({ ttsEnabled: e.target.checked }, true));
  document.getElementById('voiceSelect').addEventListener('change', (e) => saveSettingsPatch({ voice: e.target.value }, true));
  document.getElementById('volumeSlider').addEventListener('input', (e) => {
    document.getElementById('volumeVal').textContent = `${e.target.value}%`;
    saveSettingsPatch({ volume: Number(e.target.value) });
  });
  document.getElementById('rateSlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('rateVal').textContent = `${v >= 0 ? '+' : ''}${v}%`;
    saveSettingsPatch({ rate: v });
  });
  document.getElementById('pitchSlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('pitchVal').textContent = `${v >= 0 ? '+' : ''}${v} Hz`;
    saveSettingsPatch({ pitch: v });
  });
  document.getElementById('audioDeviceSelect').addEventListener('change', (e) => saveSettingsPatch({ audioDeviceId: e.target.value }, true));
  document.getElementById('refreshAudioBtn').addEventListener('click', loadAudioDevices);
  document.getElementById('readUsernameToggle').addEventListener('change', (e) => saveSettingsPatch({ readUsername: e.target.checked }, true));
  document.getElementById('usernameTemplateInput').addEventListener('input', (e) => saveSettingsPatch({ usernameTemplate: e.target.value }));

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
    document.getElementById('popupBgOpacityVal').textContent = `${e.target.value}%`;
    saveSettingsPatch({ popupBgOpacity: Number(e.target.value) });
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
  document.getElementById('popupDurationInput').addEventListener('change', (e) => saveSettingsPatch({ popupDuration: Number(e.target.value) }, true));
  document.getElementById('popupMaxCountInput').addEventListener('change', (e) => saveSettingsPatch({ popupMaxCount: Number(e.target.value) }, true));

  document.getElementById('popupUseGradientToggle').addEventListener('change', (e) => saveSettingsPatch({ popupUseGradient: e.target.checked }, true));
  document.getElementById('popupUseUserColorBorderToggle').addEventListener('change', (e) => saveSettingsPatch({ popupUseUserColorBorder: e.target.checked }, true));
  document.getElementById('popupShowAvatarToggle').addEventListener('change', (e) => saveSettingsPatch({ popupShowAvatar: e.target.checked }, true));
  document.getElementById('popupShowBadgesToggle').addEventListener('change', (e) => saveSettingsPatch({ popupShowBadges: e.target.checked }, true));
  document.getElementById('popupShowTimerBarToggle').addEventListener('change', (e) => saveSettingsPatch({ popupShowTimerBar: e.target.checked }, true));
  document.getElementById('popupClickThroughToggle').addEventListener('change', (e) => saveSettingsPatch({ popupClickThrough: e.target.checked }, true));
  document.getElementById('popupSoundEnabledToggle').addEventListener('change', (e) => saveSettingsPatch({ popupSoundEnabled: e.target.checked }, true));

  // Overlay & Invisible Frame Controls
  document.getElementById('presetGhostOverlayBtn').addEventListener('click', () => {
    const ghostPatch = {
      overlayTopbarMode: 'hover',
      overlayBgOpacity: 0,
      overlayOuterBorderWidth: 0,
      overlayOuterGlow: 0,
      overlayBubbleBorderWidth: 0,
      overlayTextShadow: 'strong'
    };
    populateSettingsUI({ ...settings, ...ghostPatch });
    saveSettingsPatch(ghostPatch, true);
    showToast('👻 Geister-Modus aktiviert: Äußerer Rahmen & Hintergrund sind jetzt 100% unsichtbar!', '#00f5d4');
  });

  document.getElementById('overlayTopbarModeSelect').addEventListener('change', (e) => saveSettingsPatch({ overlayTopbarMode: e.target.value }, true));
  document.getElementById('overlayBgOpacitySlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    document.getElementById('overlayBgOpacityVal').textContent = v === 0 ? '0% (Unsichtbar)' : `${v}%`;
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
    document.getElementById('overlayBubbleBgOpacityVal').textContent = v === 0 ? '0% (Nur Schrift!)' : `${v}%`;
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

  // 1-Click Direct OAuth Window Login (No code needed!)
  const directWinBtn = document.getElementById('startDirectWindowAuthBtn');
  if (directWinBtn) {
    directWinBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/auth/device-start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ directOAuth: true })
        });
        showToast('🪟 Login-Fenster geöffnet! Nach dem Anmelden wirst du automatisch verbunden.', '#00f5d4');
      } catch (e) {
        showToast('Fehler beim Öffnen des Login-Fensters', '#ef4444');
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
      btn.textContent = '🔑 Jetzt mit 1-Klick im Browser anmelden (Google / Twitch)';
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
        btn.textContent = '🔑 Jetzt mit 1-Klick im Browser anmelden (Google / Twitch)';
      }
      showToast('Login-Start fehlgeschlagen: ' + e.message, '#ef4444');
    }
  });

  document.getElementById('reopenDeviceUrlBtn').addEventListener('click', async () => {
    await fetch('/api/auth/device-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useInAppWindow: false })
    });
  });

  document.getElementById('openInAppChromeBtn').addEventListener('click', async () => {
    await fetch('/api/auth/device-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useInAppWindow: true })
    });
  });

  document.getElementById('saveManualAuthBtn').addEventListener('click', () => {
    const u = document.getElementById('authUsernameInput').value.trim();
    const t = document.getElementById('authTokenInput').value.trim();
    saveSettingsPatch({ authUsername: u, authDisplayName: u, authOAuthToken: t }, true);
    updateAuthProfileUI();
    showToast('🔑 Manuelle Zugangsdaten gespeichert!');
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
    document.getElementById('pauseTtsBtn').textContent = isPaused ? '▶️' : '⏸️';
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
    const res = await fetch('/api/chat/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Nachricht konnte nicht gesendet werden', '#ef4444');
    }
  });

  // App Appearance & Theme Studio Events
  const quickTheme = document.getElementById('quickThemeSelect');
  if (quickTheme) {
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
      const p = APP_THEMES.twitch_violet;
      const patch = {
        appTheme: 'twitch_violet',
        appPrimaryColor: p.primary,
        appAccentColor: p.accent,
        appBgColor: p.bgDark,
        appCardColor: p.bgCard,
        appTextColor: p.textMain,
        appFontFamily: 'Inter',
        appBorderRadius: 14,
        appGlowStrength: 16,
        appBgPattern: 'mesh',
        appUiDensity: 'normal',
        appGlassEffect: true
      };
      saveSettingsPatch(patch, true);
      populateSettingsUI({ ...settings, ...patch });
      showToast('🔄 Design auf Standard (Twitch Violet) zurückgesetzt!');
    });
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
      const next = !settings.showStreamInApp;
      settings.showStreamInApp = next;
      updateInAppStreamState(next, settings.activeChatTab || settings.channel);
      saveSettingsPatch({ showStreamInApp: next }, true);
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
      const val = Number(e.target.value) || 100;
      const opacityValEl = document.getElementById('streamPipOpacityVal');
      if (opacityValEl) opacityValEl.textContent = `${val}%`;
      const opacity = val / 100;
      saveSettingsPatch({ streamPipOpacity: opacity });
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
        const mbTrans = ((pct / 100) * 68.4).toFixed(1);
        if (modalPPct) modalPPct.textContent = `${pct}%`;
        if (modalPFill) modalPFill.style.width = `${pct}%`;
        if (modalPTxt) modalPTxt.textContent = `Lade StreamPulse Setup v${currentAppVersion} herunter: ${mbTrans} MB von 68.4 MB`;

        if (pct >= 100) {
          clearInterval(demoTimer);
          setUpdatePipelineStep(3);
          if (modalPTxt) modalPTxt.textContent = '✅ Setup-Paket verifiziert & bereit zur Installation!';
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
      const repo = settings.updateRepo || 'bengessert-ui/twitch-chat-tts';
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
        window.soundEngine.initContext();
        window.soundEngine.setDiscordRouting(true, settings.discordAudioDeviceId || 'default', (settings.discordVolume ?? 80) / 100);
        window.soundEngine.playSound({ id: 'airhorn', audioSrc: '/sounds/airhorn.mp3' });
      }
      showToast('🎵 Test-Sound an Discord gesendet!', '#9146ff');
    });
  }

  const btnRefreshAudio = document.getElementById('btnRefreshAudioDevices');
  if (btnRefreshAudio) {
    btnRefreshAudio.addEventListener('click', async () => {
      await loadAudioDevices();
      showToast('Audiogeräte aktualisiert!', '#10b981');
    });
  }

  const btnStopSounds = document.getElementById('btnStopAllSounds');
  if (btnStopSounds) {
    btnStopSounds.addEventListener('click', () => {
      if (window.soundEngine && window.soundEngine.ctx) {
        window.soundEngine.ctx.suspend().then(() => {
          setTimeout(() => {
            if (window.soundEngine.ctx) window.soundEngine.ctx.resume().catch(() => {});
          }, 300);
        }).catch(() => {});
      }
      showToast('⏹️ Alle Soundboard-Sounds gestoppt');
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

  const btnAddBotCmd = document.getElementById('btnAddBotCommandBtn');
  if (btnAddBotCmd) {
    btnAddBotCmd.addEventListener('click', () => {
      const trigger = prompt('Befehls-Name eingeben (z.B. !socials oder !discord):', '!');
      if (!trigger || trigger.trim() === '!') return;
      const response = prompt(`Antwort-Text für ${trigger} eingeben:`, 'Folgt mir gerne auf meinen Kanälen!');
      if (!response) return;

      currentBotCommands.push({
        id: 'cmd_' + Date.now(),
        trigger: trigger.trim(),
        response: response.trim(),
        cooldown: 10,
        enabled: true
      });
      saveBotCommands();
    });
  }

  const btnAddBotTmr = document.getElementById('btnAddBotTimerBtn');
  if (btnAddBotTmr) {
    btnAddBotTmr.addEventListener('click', () => {
      const name = prompt('Name für den Timer (z.B. Discord-Reminder):', 'Discord-Reminder');
      if (!name) return;
      const msg = prompt('Nachricht, die in den Chat gesendet werden soll:', 'Kommt gerne auf unseren Discord-Server: https://discord.gg/...');
      if (!msg) return;
      const mins = Number(prompt('Intervall in Minuten:', '20')) || 20;

      currentBotTimers.push({
        id: 'timer_' + Date.now(),
        name: name.trim(),
        message: msg.trim(),
        intervalMinutes: mins,
        minChatLines: 4,
        enabled: true
      });
      saveBotTimers();
    });
  }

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

  // ACTIVITY FEED EVENT LISTENERS
  const btnToggleActSound = document.getElementById('btnToggleActivitySound');
  if (btnToggleActSound) {
    btnToggleActSound.addEventListener('click', () => {
      activitySoundsEnabled = !activitySoundsEnabled;
      btnToggleActSound.textContent = activitySoundsEnabled ? '🔔 Event-Sounds: AN' : '🔕 Event-Sounds: AUS';
      btnToggleActSound.classList.toggle('active', activitySoundsEnabled);
      showToast(activitySoundsEnabled ? '🔔 Event-Sounds aktiviert' : '🔕 Event-Sounds stummgeschaltet');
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
      await fetch('/api/mod/clear', { method: 'POST' });
      logModAction('🧹 Chat komplett geleert (/clear).');
      showToast('🧹 Chat geleert (/clear)', '#00f5d4');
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
      const res = await fetch('/api/mod/timeout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, duration: sec, reason })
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
        const res = await fetch('/api/mod/ban', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: u, reason })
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
      const res = await fetch('/api/mod/unban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u })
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
      const res = await fetch('/api/mod/timeout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, duration: 1, reason: 'Purge' })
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
}

// WEBSOCKET CONNECTION
function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onmessage = (event) => {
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
        if (window.soundEngine) {
          window.soundEngine.playSound(payload.data);
        }
        const card = document.querySelector(`.sound-card[data-sound-id="${payload.data.soundId}"]`);
        if (card) {
          card.classList.add('playing');
          setTimeout(() => card.classList.remove('playing'), 700);
        }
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
      } else if (payload.type === 'settingsUpdated') {
        populateSettingsUI(payload.data);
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
        showToast(`🎉 Erfolgreich angemeldet als @${payload.data.displayName || payload.data.username}!`, '#10b981');
        loadStreamerDashboard();
      } else if (payload.type === 'chatMessage') {
        appendLiveChatMessage(payload.data);
        if (shouldReadMessage(payload.data)) {
          enqueueTTS(formatSpokenText(payload.data), payload.data.username);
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

  ws.onclose = () => setTimeout(connectWebSocket, 2500);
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

  if (pill && txt) {
    pill.classList.toggle('connected', isConn);
    pill.classList.toggle('connecting', isConnecting && !isConn);
    pill.classList.toggle('disconnected', !isConn && !isConnecting);
    if (isConn) {
      txt.textContent = `Verbunden: #${st.channel}`;
    } else if (isConnecting) {
      txt.textContent = `Verbinde mit #${st.channel || ''}...`;
    } else {
      txt.textContent = st.error ? `Fehler: ${st.error}` : 'Nicht verbunden';
    }
  }
  if (chBadge && st.channel) {
    chBadge.textContent = `#${st.channel}`;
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
    updateAuthProfileUI();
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

loadVoices();
loadFollowedChannels();
loadAudioDevices();
refreshSoundboardTab();
bindUIEvents();
connectWebSocket();
fetch('/api/stream/pip-status').then(r => r.json()).then(d => {
  if (d && d.open) updateStreamPipButtonState(true);
}).catch(() => {});
