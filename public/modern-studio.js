// ==========================================================================
// STREAMPULSE STUDIO NEXT - 6-HUB ICON DOCK, SUB-NAV, CONTROL CENTER & PRO RGB
// ==========================================================================
(() => {
  const $ = (id) => document.getElementById(id);

  // Clean Lucide-style monochrome SVG icons (18-20px, stroke 1.8)
  const ICONS = {
    live: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>`,
    audio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/></svg>`,
    soundboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
    voice: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`,
    streamer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
    studio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
    user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    panelRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/></svg>`,
    sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><circle cx="12" cy="4" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="14" cy="20" r="2"/></svg>`,
    bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`,
    tv: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>`,
    lite: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`,
    palette: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`,
    layoutSwitch: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>`,
    shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    broadcast: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 18v3"/><circle cx="12" cy="11" r="2.2"/></svg>`,
    compass: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`,
    messageSquare: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
    sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>`,
    face: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>`,
    apps: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`
  };

  // Crystal-Clear 2-World Architecture (6-Icon Dock, 100% separate Own Stream vs. Watched Channels):
  // World 1 — SCHAUEN (Fremde Streams, die du schaust):
  //   Streams (Twitch Live, Kategorien, Gefolgte | Watch-TTS, Filter, Overlay, Popups)
  //   Mod (Fremde Kanäle wo du Stream-Mod bist + Pop-out Mod-Fenster)
  //   Sounds (Soundboard & YouTube), Voice (Voice Changer)
  // World 2 — STREAMEN (100 % FIX auf deinen eigenen Kanal!):
  //   Stream (OBS Overlays, OBS Regie, Streamer-Tools, Chat-Bot, Aktivitäten, Statistik | Eigener TTS, Filter, Overlay, Popups, Eigener Mod)
  // App — Studio (Design, Einstellungen, Hotkeys, Twitch Login, Changelog, Info)
  const MODERN_HUBS = [
    {
      id: 'discover',
      group: 'watch',
      scope: 'watch',
      label: 'Streams',
      title: 'Geschaute Streams',
      contextHint: 'Fremde Streams schauen',
      icon: ICONS.compass,
      tabs: [
        { id: 'tab-twitch-player', label: 'Twitch Live', scope: 'watch' },
        { id: 'tab-categories', label: 'Kategorien', scope: 'watch' },
        { id: 'tab-followed', label: 'Gefolgte Kanäle', scope: 'watch' },
        { id: 'tab-voice', label: 'TTS & Stimme', scope: 'watch', sepBefore: true },
        { id: 'tab-filters', label: 'Filter', scope: 'watch' },
        { id: 'tab-overlay', label: 'Overlay', scope: 'watch' },
        { id: 'tab-popups', label: 'Popups', scope: 'watch' }
      ]
    },
    {
      id: 'mod_watch',
      group: 'watch',
      scope: 'watch',
      label: 'Mod',
      title: 'Mod · Fremde Kanäle',
      contextHint: 'Fremde Kanäle (wo du Mod bist)',
      icon: ICONS.shield,
      tabs: [
        { id: 'tab-moderation', label: 'Fremde Mod-Kanäle', scope: 'watch' }
      ]
    },
    {
      id: 'soundboard',
      group: 'watch',
      label: 'Sounds',
      title: 'Soundboard Studio',
      icon: ICONS.soundboard,
      tabs: [
        { id: 'tab-soundboard', label: 'Pro Soundboard & YouTube' }
      ]
    },
    {
      id: 'voice',
      group: 'watch',
      label: 'Voice',
      title: 'Voice Changer & KI',
      icon: ICONS.voice,
      tabs: [
        { id: 'tab-voicechanger', label: 'Echtzeit Voice Changer' }
      ]
    },
    {
      id: 'face',
      group: 'watch',
      label: 'Face',
      title: 'Kamera & Face-Filter Studio',
      icon: ICONS.face,
      tabs: [
        { id: 'tab-facefilter', label: 'Face-Filter & 3D-Masken' },
        { id: 'tab-camera-studio', label: 'Kamera & Hintergrund (Standard)' }
      ]
    },
    {
      id: 'apps',
      group: 'watch',
      label: 'Apps',
      title: 'Ome.tv & Web-Apps Hub',
      icon: ICONS.apps,
      tabs: [
        { id: 'tab-apps', label: 'Ome.tv & Apps (Live Fun-Bar)' }
      ]
    },
    {
      id: 'mystream',
      group: 'creator',
      scope: 'own',
      label: 'Stream',
      title: 'Mein eigener Stream',
      contextHint: 'Fix · Eigener Kanal',
      icon: ICONS.broadcast,
      tabs: [
        { id: 'tab-obs-overlays', label: 'OBS Overlays', scope: 'own' },
        { id: 'tab-obs', label: 'OBS Regie', scope: 'own' },
        { id: 'tab-streamer', label: 'Streamer-Tools', scope: 'own' },
        { id: 'tab-bot', label: 'Chat-Bot', scope: 'own' },
        { id: 'tab-activity', label: 'Aktivitäten', scope: 'own' },
        { id: 'tab-stats', label: 'Statistik', scope: 'own' },
        { id: 'tab-voice', label: 'TTS & Stimme', scope: 'own', sepBefore: true },
        { id: 'tab-filters', label: 'Filter', scope: 'own' },
        { id: 'tab-overlay', label: 'Overlay', scope: 'own' },
        { id: 'tab-popups', label: 'Popups', scope: 'own' },
        { id: 'tab-moderation', label: 'Mod', scope: 'own' }
      ]
    },
    {
      id: 'studio',
      group: 'app',
      label: 'Studio',
      title: 'App & Design',
      icon: ICONS.studio,
      tabs: [
        { id: 'tab-appearance', label: 'Design & RGB' },
        { id: 'tab-appsettings', label: 'Einstellungen' },
        { id: 'tab-hotkeys', label: 'Hotkeys' },
        { id: 'tab-auth', label: 'Twitch Login' },
        { id: 'tab-changelog', label: 'Changelog' },
        { id: 'tab-info', label: 'Info' }
      ]
    }
  ];

  // Register 6 curated Modern Studio themes into APP_THEMES
  const EXTRA_MODERN_THEMES = {
    obsidian_minimal: {
      name: 'Obsidian Minimal',
      primary: '#6366f1',
      accent: '#22d3ee',
      bgDark: '#070709',
      bgPanel: '#0e0e12',
      bgCard: '#14141a',
      bgInput: '#0a0a0d',
      textMain: '#f4f4f5',
      textMuted: '#9898a6'
    },
    linear_slate: {
      name: 'Linear Graphite',
      primary: '#818cf8',
      accent: '#38bdf8',
      bgDark: '#0b0c10',
      bgPanel: '#111218',
      bgCard: '#171922',
      bgInput: '#0d0e14',
      textMain: '#f8fafc',
      textMuted: '#94a3b8'
    },
    apple_frost: {
      name: 'Apple Frost Glass',
      primary: '#0ea5e9',
      accent: '#34d399',
      bgDark: '#080d14',
      bgPanel: '#0f1620',
      bgCard: '#16202d',
      bgInput: '#0b121b',
      textMain: '#f1f5f9',
      textMuted: '#94a3b8'
    },
    mono_oled: {
      name: 'Monochrome OLED',
      primary: '#e4e4e7',
      accent: '#38bdf8',
      bgDark: '#000000',
      bgPanel: '#08080a',
      bgCard: '#111114',
      bgInput: '#050507',
      textMain: '#ffffff',
      textMuted: '#a1a1aa'
    },
    nordic_indigo: {
      name: 'Nordic Indigo',
      primary: '#7c3aed',
      accent: '#2dd4bf',
      bgDark: '#090910',
      bgPanel: '#10101b',
      bgCard: '#161625',
      bgInput: '#0c0c14',
      textMain: '#f4f4f8',
      textMuted: '#a1a1b5'
    },
    rose_studio: {
      name: 'Rose Carbon',
      primary: '#f43f5e',
      accent: '#fb923c',
      bgDark: '#0b080a',
      bgPanel: '#130e12',
      bgCard: '#1b1419',
      bgInput: '#0e0a0d',
      textMain: '#faf5f7',
      textMuted: '#b5a3ab'
    }
  };

  if (typeof window.APP_THEMES === 'object' && window.APP_THEMES) {
    Object.assign(window.APP_THEMES, EXTRA_MODERN_THEMES);
  }

  const DESIGN_VIBES = {
    ultra_minimal: {
      label: 'Ultra Minimal',
      patch: {
        uiDesignMode: 'modern',
        appTheme: 'obsidian_minimal',
        appPrimaryColor: '#6366f1',
        appAccentColor: '#22d3ee',
        appBgColor: '#070709',
        appCardColor: '#14141a',
        appTextColor: '#f4f4f5',
        appFontFamily: 'Plus Jakarta Sans',
        appBgPattern: 'solid',
        appRgbMode: 'off',
        appRgbBorder: false,
        appRgbScope: 'accent',
        appBorderRadius: 14,
        appGlassBlur: 18,
        appGlowStrength: 8,
        appUiDensity: 'normal'
      }
    },
    rgb_pro: {
      label: 'RGB Pro Studio',
      patch: {
        uiDesignMode: 'modern',
        appTheme: 'nordic_indigo',
        appPrimaryColor: '#7c3aed',
        appAccentColor: '#2dd4bf',
        appBgColor: '#08080d',
        appCardColor: '#14141f',
        appTextColor: '#f4f4f8',
        appFontFamily: 'Space Grotesk',
        appBgPattern: 'prism_ribbon',
        appRgbMode: 'prism',
        appRgbBorder: true,
        appRgbScope: 'cards',
        appRgbSpeed: 5,
        appRgbIntensity: 75,
        appBorderRadius: 14,
        appGlassBlur: 18,
        appGlowStrength: 18
      }
    },
    frosted_arctic: {
      label: 'Frosted Glass',
      patch: {
        uiDesignMode: 'modern',
        appTheme: 'apple_frost',
        appPrimaryColor: '#0ea5e9',
        appAccentColor: '#34d399',
        appBgColor: '#080d14',
        appCardColor: '#16202d',
        appTextColor: '#f1f5f9',
        appFontFamily: 'Inter',
        appBgPattern: 'silk_orbs',
        appRgbMode: 'aurora_edge',
        appRgbBorder: true,
        appRgbScope: 'accent',
        appRgbSpeed: 3,
        appRgbIntensity: 55,
        appBorderRadius: 16,
        appGlassBlur: 26,
        appGlowStrength: 12
      }
    },
    pure_oled: {
      label: 'Pure Black OLED',
      patch: {
        uiDesignMode: 'modern',
        appTheme: 'mono_oled',
        appPrimaryColor: '#6366f1',
        appAccentColor: '#38bdf8',
        appBgColor: '#000000',
        appCardColor: '#111114',
        appTextColor: '#ffffff',
        appFontFamily: 'Inter',
        appBgPattern: 'solid',
        appRgbMode: 'accent_breathe',
        appRgbBorder: true,
        appRgbScope: 'accent',
        appRgbSpeed: 3,
        appRgbIntensity: 50,
        appBorderRadius: 12,
        appGlassBlur: 12,
        appGlowStrength: 6
      }
    },
    cyber_neon: {
      label: 'Cyber Neon',
      patch: {
        uiDesignMode: 'modern',
        appTheme: 'cyberpunk',
        appPrimaryColor: '#ff007f',
        appAccentColor: '#00f0ff',
        appBgColor: '#080a10',
        appCardColor: '#141722',
        appTextColor: '#ffffff',
        appFontFamily: 'Space Grotesk',
        appBgPattern: 'cyber_aurora',
        appRgbMode: 'cyber_wave',
        appRgbBorder: true,
        appRgbScope: 'full',
        appRgbSpeed: 6,
        appRgbIntensity: 85,
        appBorderRadius: 14,
        appGlassBlur: 18,
        appGlowStrength: 22
      }
    },
    emerald_calm: {
      label: 'Emerald Studio',
      patch: {
        uiDesignMode: 'modern',
        appTheme: 'emerald_matrix',
        appPrimaryColor: '#10b981',
        appAccentColor: '#34d399',
        appBgColor: '#070c09',
        appCardColor: '#101915',
        appTextColor: '#ecfdf5',
        appFontFamily: 'Plus Jakarta Sans',
        appBgPattern: 'silk_orbs',
        appRgbMode: 'accent_breathe',
        appRgbBorder: true,
        appRgbScope: 'accent',
        appRgbSpeed: 2,
        appRgbIntensity: 48,
        appBorderRadius: 14,
        appGlassBlur: 20,
        appGlowStrength: 10
      }
    }
  };

  function getSettingsSafe() {
    if (typeof window.__spSettings === 'object' && window.__spSettings) return window.__spSettings;
    if (typeof window.settings === 'object' && window.settings) return window.settings;
    return {};
  }

  function persistPatch(patch) {
    if (typeof window.saveSettingsPatch === 'function') {
      window.saveSettingsPatch(patch, false);
    } else {
      Object.assign(getSettingsSafe(), patch);
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      }).catch(() => {});
    }
  }

  function toast(msg, color = '#6366f1') {
    if (typeof window.showToast === 'function') window.showToast(msg, color);
  }

  // Strip noisy leading emojis across headings, labels & buttons in Modern Mode (100% restored in Classic!)
  const LEADING_EMOJI_RE = /^[\p{Extended_Pictographic}\uFE0F\u200D\u2600-\u27BF\s]+/u;
  function applyHeadingHygiene(isModern) {
    const selectors = [
      '.pane-header h2',
      '.card > h3',
      '.card-title-row h3',
      '.form-group > label',
      '.label-val > label',
      '.subtab-btn',
      '.sb-mode-btn > span:first-child',
      '.sb-mode-count',
      '.sb-drop-actions .btn',
      '.pane-header .btn',
      '.chat-action-strip .mini-tag-btn',
      '.queue-header strong',
      '#topbarEmergencyMuteBtn',
      '#toggleOverlayBtn'
    ].join(', ');
    document.querySelectorAll(selectors).forEach((el) => {
      if (el.children.length > 0 || el.dataset.dynamicLabel === 'true') return;
      if (!el.dataset.origText) {
        el.dataset.origText = el.textContent;
      }
      if (isModern) {
        const cleaned = el.dataset.origText.replace(LEADING_EMOJI_RE, '').trim();
        if (cleaned) el.textContent = cleaned;
      } else {
        el.textContent = el.dataset.origText;
      }
    });
  }

  // Find which Hub owns a given tab ID (honoring activeStudioScope: 'own' vs 'watch'!)
  function findHubForTab(tabId) {
    const scope = window.activeStudioScope === 'watch' ? 'watch' : 'own';
    const scopedMatch = MODERN_HUBS.find((h) => h.scope === scope && h.tabs.some((t) => t.id === tabId));
    if (scopedMatch) return scopedMatch;
    return MODERN_HUBS.find((h) => h.tabs.some((t) => t.id === tabId)) || MODERN_HUBS[0];
  }

  function getActiveTabId() {
    const activePane = document.querySelector('.tab-pane.active');
    return activePane ? activePane.id : 'tab-voice';
  }

  // Build & inject the Modern Navigation Shell (6-Hub Dock, Sub-Nav Bar, Topbar Controls & Control Center)
  let shellBuilt = false;
  function ensureModernShell() {
    if (shellBuilt) return;
    const workspace = $('appWorkspace');
    const contentArea = document.querySelector('.settings-area');
    const quickActions = document.querySelector('.topbar-QuickActions');
    if (!workspace || !contentArea || !quickActions) return;
    shellBuilt = true;

    // Default collapsed Soundboard Settings in Modern Mode so Pads appear immediately above the fold!
    document.body.classList.add('modern-sb-settings-collapsed');
    const sbLocal = $('soundboardLocalContainer');
    const sbFirstCard = sbLocal?.querySelector(':scope > .card.highlight-card');
    if (sbLocal && sbFirstCard && !$('modernSbSettingsToggleBtn')) {
      const sbToggle = document.createElement('button');
      sbToggle.type = 'button';
      sbToggle.id = 'modernSbSettingsToggleBtn';
      sbToggle.className = 'modern-sb-settings-toggle modern-only-el';
      sbToggle.innerHTML = '<span>Audio, Lautstärke &amp; Discord-Routing Einstellungen</span><span id="modernSbSettingsArrow">Anzeigen ▾</span>';
      sbToggle.addEventListener('click', () => {
        const collapsed = document.body.classList.toggle('modern-sb-settings-collapsed');
        const arrow = $('modernSbSettingsArrow');
        if (arrow) arrow.textContent = collapsed ? 'Anzeigen ▾' : 'Ausblenden ▴';
      });
      sbLocal.insertBefore(sbToggle, sbFirstCard);

      // Clicking Discord status pill in Soundboard header auto-expands settings drawer
      $('sbQuickDiscordStatus')?.addEventListener('click', () => {
        document.body.classList.remove('modern-sb-settings-collapsed');
        const arrow = $('modernSbSettingsArrow');
        if (arrow) arrow.textContent = 'Ausblenden ▴';
      });
    }

    // Collapse Voice Changer heavy routing drawer by default in Modern Mode (keeps Live Meter + Presets above the fold!)
    const vcToggleBtn = $('vcToggleRoutingDrawerBtn');
    const vcToggleArrow = $('vcToggleRoutingArrow');
    if (vcToggleBtn && !vcToggleBtn.dataset.modernWired) {
      vcToggleBtn.dataset.modernWired = '1';
      document.body.classList.add('modern-vc-routing-collapsed');
      const syncVcDrawerLabel = () => {
        const collapsed = document.body.classList.contains('modern-vc-routing-collapsed');
        if (vcToggleArrow) vcToggleArrow.textContent = collapsed ? '▾' : '▴';
        vcToggleBtn.classList.toggle('active', !collapsed);
      };
      vcToggleBtn.addEventListener('click', () => {
        document.body.classList.toggle('modern-vc-routing-collapsed');
        syncVcDrawerLabel();
      });
      syncVcDrawerLabel();

      // Clicking the visible routing summary pill expands the setup drawer directly;
      // Start errors also auto-expand so the user can fix the device right away.
      const vcRouteSummary = $('vcRouteSummary');
      const vcStartError = $('vcStartError');
      if (vcRouteSummary) {
        vcRouteSummary.style.cursor = 'pointer';
        vcRouteSummary.title = 'Klicken, um Mikrofon- & Audio-Routing-Einstellungen zu öffnen';
        vcRouteSummary.addEventListener('click', () => {
          document.body.classList.remove('modern-vc-routing-collapsed');
          syncVcDrawerLabel();
        });
      }
      if (vcStartError && typeof MutationObserver !== 'undefined') {
        new MutationObserver(() => {
          if (!vcStartError.hidden) {
            document.body.classList.remove('modern-vc-routing-collapsed');
            syncVcDrawerLabel();
          }
        }).observe(vcStartError, { attributes: true, attributeFilter: ['hidden'] });
      }
    }

    // 1. Slim Grouped SVG Icon Dock (Strict separation: Zuschauen/Audio vs. Mod & Mein Stream)
    const dock = document.createElement('nav');
    dock.id = 'modernHubDock';
    dock.className = 'modern-hub-dock modern-only-el';
    dock.setAttribute('aria-label', 'Hauptbereiche');

    const topGroup = document.createElement('div');
    topGroup.className = 'modern-hub-group';
    const watchLbl = document.createElement('div');
    watchLbl.className = 'modern-hub-group-label is-watch';
    watchLbl.textContent = 'SCHAUEN';
    topGroup.appendChild(watchLbl);

    let insertedCreatorDivider = false;
    let insertedAppDivider = false;
    MODERN_HUBS.forEach((hub) => {
      if (hub.group === 'creator' && !insertedCreatorDivider) {
        insertedCreatorDivider = true;
        const div = document.createElement('div');
        div.className = 'modern-hub-divider is-creator';
        const lbl = document.createElement('div');
        lbl.className = 'modern-hub-group-label is-creator';
        lbl.textContent = 'STREAMEN';
        topGroup.appendChild(div);
        topGroup.appendChild(lbl);
      } else if (hub.group === 'app' && !insertedAppDivider) {
        insertedAppDivider = true;
        const div = document.createElement('div');
        div.className = 'modern-hub-divider';
        topGroup.appendChild(div);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `modern-hub-btn group-${hub.group}`;
      btn.dataset.hubId = hub.id;
      btn.title = hub.title;
      btn.innerHTML = `${hub.icon}<span>${hub.label}</span>`;
      btn.addEventListener('click', () => {
        btn.blur();
        if (hub.scope && typeof window.setStudioScope === 'function') {
          window.setStudioScope(hub.scope);
        }
        const currentTab = getActiveTabId();
        const target = hub.tabs.some((t) => t.id === currentTab) ? currentTab : hub.tabs[0].id;
        if (typeof window.switchToTab === 'function') window.switchToTab(target);
        syncModernNav(target);
      });
      topGroup.appendChild(btn);
    });

    const bottomGroup = document.createElement('div');
    bottomGroup.className = 'modern-hub-group';
    bottomGroup.innerHTML = `
      <div class="modern-hub-divider"></div>
      <button type="button" id="modernDockAccountBtn" class="modern-hub-btn compact-util" title="Twitch Konto & Streamer-Modus">
        ${ICONS.user}
        <span class="modern-hub-dot" id="modernDockAuthDot" style="display:none;"></span>
      </button>
      <button type="button" id="modernDockChatToggleBtn" class="modern-hub-btn compact-util" title="Stream & Chat Seitenleiste ein-/ausblenden">
        ${ICONS.panelRight}
      </button>
      <button type="button" id="modernDockClassicBtn" class="modern-hub-btn compact-util" title="Zum alten Classic-Design wechseln">
        ${ICONS.layoutSwitch}
      </button>
    `;
    dock.appendChild(topGroup);
    dock.appendChild(bottomGroup);
    workspace.insertBefore(dock, workspace.firstChild);

    // 2. Clean Horizontal Sub-Navigation Bar at top of .settings-area
    const subnav = document.createElement('div');
    subnav.id = 'modernSubnavBar';
    subnav.className = 'modern-subnav-bar modern-only-el';
    subnav.innerHTML = `
      <div class="modern-subnav-left">
        <span class="modern-subnav-hub-title" id="modernSubnavTitle">Audio</span>
        <span class="modern-subnav-sep">/</span>
        <div class="modern-subnav-pills" id="modernSubnavPills"></div>
      </div>
      <span class="modern-subnav-context-pill" id="modernSubnavContextPill" style="display:none;"></span>
    `;
    contentArea.insertBefore(subnav, contentArea.firstChild);

    // 3. Clean Modern Topbar Controls (Guest Mode Pill + Control Center Trigger + Chat Panel Toggle)
    const guestPill = document.createElement('button');
    guestPill.type = 'button';
    guestPill.id = 'modernGuestLoginPill';
    guestPill.className = 'modern-top-btn modern-guest-pill modern-only-el';
    guestPill.title = 'Du nutzt StreamPulse im Gast-Modus. Klicken zum Anmelden mit Twitch (schaltet Streamer- & Mod-Tools frei).';
    guestPill.innerHTML = `${ICONS.user}<span>Gast · Anmelden</span>`;
    guestPill.querySelector('svg').style.width = '13px';
    guestPill.querySelector('svg').style.height = '13px';
    guestPill.addEventListener('click', () => {
      if (typeof window.switchToTab === 'function') window.switchToTab('tab-auth');
      syncModernNav('tab-auth');
    });

    const healthBtn = document.createElement('button');
    healthBtn.type = 'button';
    healthBtn.id = 'modernHealthPillBtn';
    healthBtn.className = 'modern-top-btn modern-health-pill modern-only-el';
    healthBtn.title = 'System-Health Diagnose (Webcam, Virtual-Cam, Audio, OBS, Twitch) & 1-Klick Auto-Reparatur';
    healthBtn.innerHTML = '<span class="health-dot is-ok" id="modernHealthDot"></span><span>System</span>';

    const ccBtn = document.createElement('button');
    ccBtn.type = 'button';
    ccBtn.id = 'modernControlCenterBtn';
    ccBtn.className = 'modern-top-btn modern-only-el';
    ccBtn.title = 'Kontrollzentrum, Makro-Deck & Live Audio-Mixer öffnen';
    ccBtn.innerHTML = `${ICONS.sliders}<span>Tools</span>`;
    ccBtn.querySelector('svg').style.width = '14px';
    ccBtn.querySelector('svg').style.height = '14px';

    const chatTopBtn = document.createElement('button');
    chatTopBtn.type = 'button';
    chatTopBtn.id = 'modernTopChatToggleBtn';
    chatTopBtn.className = 'modern-top-btn icon-only modern-only-el active';
    chatTopBtn.title = 'Chat & Stream Panel ein-/ausblenden';
    chatTopBtn.innerHTML = ICONS.panelRight;
    chatTopBtn.querySelector('svg').style.width = '15px';
    chatTopBtn.querySelector('svg').style.height = '15px';

    const overlayBtn = $('toggleOverlayBtn');
    if (overlayBtn && overlayBtn.parentNode === quickActions) {
      quickActions.insertBefore(guestPill, overlayBtn);
      quickActions.insertBefore(healthBtn, overlayBtn);
      quickActions.insertBefore(ccBtn, overlayBtn);
      quickActions.insertBefore(chatTopBtn, overlayBtn);
    } else {
      quickActions.appendChild(guestPill);
      quickActions.appendChild(healthBtn);
      quickActions.appendChild(ccBtn);
      quickActions.appendChild(chatTopBtn);
    }

    // 3b. Unified 6-Tile System Health Drawer Modal (v6.2.0)
    const healthModal = document.createElement('div');
    healthModal.id = 'modernHealthDrawerModal';
    healthModal.className = 'modern-health-modal';
    healthModal.innerHTML = `
      <div class="modern-health-card">
        <div class="modern-health-head">
          <div>
            <strong>🩺 StreamPulse System-Health</strong>
            <span class="hint" id="modernHealthSummaryTxt">Prüfe Dienste, Treiber &amp; Verbindungen…</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" id="btnHealthFixAll" class="btn primary small">⚡ Alle Probleme beheben</button>
            <button type="button" id="btnHealthRefresh" class="btn secondary small">🔄 Prüfen</button>
            <button type="button" id="btnHealthClose" class="btn ghost small">✕</button>
          </div>
        </div>
        <div id="modernHealthGrid" class="health-drawer-grid"></div>
      </div>
    `;
    document.body.appendChild(healthModal);

    async function loadUnifiedHealth(openModal = false) {
      if (openModal) healthModal.classList.add('open');
      try {
        const res = await fetch('/api/health/unified');
        const data = await res.json();
        const score = Number(data.score ?? 0);
        const total = Number(data.total ?? (Array.isArray(data.tiles) ? data.tiles.length : 6));
        const allGood = total > 0 && score >= total - 1;
        const dot = $('modernHealthDot');
        if (dot) {
          dot.className = `health-dot ${allGood ? 'is-ok' : (score >= Math.ceil(total / 2) ? 'is-warn' : 'is-err')}`;
        }
        const sumEl = $('modernHealthSummaryTxt');
        if (sumEl) {
          sumEl.textContent = allGood
            ? `${score}/${total} Systeme bereit für Ome.tv, Discord & Twitch Live!`
            : `${score}/${total} Systeme OK — optionale Module können mit 1 Klick optimiert werden.`;
        }
        const grid = $('modernHealthGrid');
        if (grid && Array.isArray(data.tiles)) {
          grid.innerHTML = data.tiles.map((t) => {
            const stCls = t.ok ? 'ok' : (t.id === 'obs' ? 'info' : 'warn');
            return `
            <div class="health-tile status-${stCls}">
              <div class="health-tile-top">
                <strong>${t.title || t.label || t.id}</strong>
                <span class="health-badge status-${stCls}">${t.status || (t.ok ? 'OK' : 'Prüfen')}</span>
              </div>
              <div class="health-tile-detail">${t.detail || ''}</div>
            </div>`;
          }).join('');
        }
      } catch (_) {}
    }
    healthBtn.addEventListener('click', () => loadUnifiedHealth(true));
    $('btnHealthRefresh')?.addEventListener('click', () => loadUnifiedHealth(false));
    $('btnHealthClose')?.addEventListener('click', () => healthModal.classList.remove('open'));
    healthModal.addEventListener('click', (e) => { if (e.target === healthModal) healthModal.classList.remove('open'); });
    $('btnHealthFixAll')?.addEventListener('click', async () => {
      const btn = $('btnHealthFixAll');
      if (btn) btn.disabled = true;
      try {
        const res = await fetch('/api/health/fix-all', { method: 'POST' });
        const data = await res.json();
        toast(`✅ Auto-Fix ausgeführt: ${(data.actions || []).join(' · ') || 'System geprüft'}`, '#10b981');
        await loadUnifiedHealth(false);
      } catch (err) {
        toast(`⚠️ Auto-Fix Fehler: ${err.message}`, '#f59e0b');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    setTimeout(() => loadUnifiedHealth(false), 1800);

    // 4. Floating macOS-Style Control Center Popover + Live Audio-Kommandozentrale (v5.0.0)
    const popover = document.createElement('div');
    popover.id = 'modernControlCenter';
    popover.className = 'modern-cc-popover';
    popover.innerHTML = `
      <div class="modern-cc-head">
        <strong>Kontrollzentrum</strong>
        <span id="modernCcVersionLabel">v6.4.9</span>
      </div>
      <div class="modern-workspace-bar" id="modernWorkspaceModeBar" title="1-Klick Studio-Workflow wechseln">
        <button type="button" class="ws-mode-btn" data-ws-mode="troll">🎮 Ome.tv Troll</button>
        <button type="button" class="ws-mode-btn" data-ws-mode="streamer">🔴 Streamer</button>
        <button type="button" class="ws-mode-btn" data-ws-mode="watch">📺 Watch</button>
      </div>
      <div class="modern-cc-macros" id="modernCcMacroSection">
        <div class="modern-cc-mixer-title">1-Klick Makro-Kombos (Face + Voice + Sound)</div>
        <div class="modern-cc-macro-grid" id="modernCcMacroGrid"></div>
      </div>
      <div class="modern-cc-grid">
        <button type="button" class="modern-cc-tile" id="ccTileOverlay">
          <span class="modern-cc-tile-icon">${ICONS.messageSquare}</span>
          <strong>Chat-Overlay</strong>
          <small id="ccTileOverlaySub">Öffnen</small>
        </button>
        <button type="button" class="modern-cc-tile" id="ccTilePopups">
          <span class="modern-cc-tile-icon">${ICONS.bell}</span>
          <strong>Bildschirm-Popups</strong>
          <small id="ccTilePopupsSub">Aktiv</small>
        </button>
        <button type="button" class="modern-cc-tile" id="ccTileStreamPip">
          <span class="modern-cc-tile-icon">${ICONS.tv}</span>
          <strong>Stream-Popup</strong>
          <small id="ccTileStreamPipSub">Mini-Player</small>
        </button>
        <button type="button" class="modern-cc-tile" id="ccTileObsLinks">
          <span class="modern-cc-tile-icon">${ICONS.link}</span>
          <strong id="ccTileObsTitle">OBS Overlays</strong>
          <small id="ccTileObsSub">Browser-Links</small>
        </button>
        <button type="button" class="modern-cc-tile" id="ccTileLite">
          <span class="modern-cc-tile-icon">${ICONS.lite}</span>
          <strong>StreamPulse Lite</strong>
          <small>Kompakt-Modus</small>
        </button>
        <button type="button" class="modern-cc-tile" id="ccTileUpdates">
          <span class="modern-cc-tile-icon">${ICONS.refresh}</span>
          <strong>Updates prüfen</strong>
          <small id="ccTileUpdatesSub">Aktuell</small>
        </button>
      </div>
      <div class="modern-cc-mixer" id="modernCcAudioMixer">
        <div class="modern-cc-mixer-title">Live Audio-Mixer</div>
        <div class="modern-cc-mix-row">
          <span class="modern-cc-mix-lbl">TTS</span>
          <input type="range" id="ccMixTtsVol" min="0" max="100" value="85" class="styled-range">
          <span class="modern-cc-mix-val" id="ccMixTtsVal">85%</span>
          <button type="button" id="ccMixTtsToggle" class="modern-cc-mix-btn">AUS</button>
        </div>
        <div class="modern-cc-mix-row">
          <span class="modern-cc-mix-lbl">Sounds</span>
          <input type="range" id="ccMixSbVol" min="0" max="100" value="80" class="styled-range">
          <span class="modern-cc-mix-val" id="ccMixSbVal">80%</span>
          <button type="button" id="ccMixSbStop" class="modern-cc-mix-btn danger" title="Alle Soundboard-Sounds stoppen">Stopp</button>
        </div>
        <div class="modern-cc-mix-row">
          <span class="modern-cc-mix-lbl">Voice</span>
          <span class="modern-cc-mix-preset" id="ccMixVcPreset">Bereit</span>
          <button type="button" id="ccMixVcToggle" class="modern-cc-mix-btn">AUS</button>
        </div>
      </div>
      <div class="modern-cc-footer">
        <button type="button" id="ccBtnOpenDesign">${ICONS.palette}<span>Design &amp; RGB</span></button>
        <button type="button" id="ccBtnSwitchClassic">${ICONS.layoutSwitch}<span>Altes Design</span></button>
      </div>
    `;
    popover.querySelectorAll('svg').forEach((s) => { s.style.width = '15px'; s.style.height = '15px'; });
    document.body.appendChild(popover);

    // Wire Dock Utility Buttons
    $('modernDockAccountBtn')?.addEventListener('click', () => {
      if (typeof window.switchToTab === 'function') window.switchToTab('tab-auth');
      syncModernNav('tab-auth');
    });

    const toggleChatDock = () => {
      const hidden = document.body.classList.toggle('modern-chat-hidden');
      $('modernTopChatToggleBtn')?.classList.toggle('active', !hidden);
      $('modernDockChatToggleBtn')?.classList.toggle('active', !hidden);
    };
    $('modernDockChatToggleBtn')?.addEventListener('click', toggleChatDock);
    $('modernTopChatToggleBtn')?.addEventListener('click', toggleChatDock);
    $('modernDockChatToggleBtn')?.classList.add('active');

    $('modernDockClassicBtn')?.addEventListener('click', () => setDesignMode('classic'));

    // Make topbar connection status dot/pill interactive (jumps straight to TTS & Kanal)
    const connPill = $('connectionPill');
    if (connPill && !connPill.dataset.modernClickWired) {
      connPill.dataset.modernClickWired = '1';
      connPill.addEventListener('click', () => {
        if (typeof window.switchToTab === 'function') window.switchToTab('tab-voice');
        syncModernNav('tab-voice');
      });
    }

    // Modernize outdated emoji icons in TTS Queue buttons with crisp monochrome SVGs
    const swapQueueIcon = (id, svg) => {
      const el = $(id);
      if (!el || el.dataset.modernSvgWired) return;
      el.dataset.modernSvgWired = '1';
      el.innerHTML = svg;
    };
    swapQueueIcon('pauseTtsBtn', `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`);
    swapQueueIcon('skipTtsBtn', `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>`);
    swapQueueIcon('clearTtsBtn', `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`);
    if (typeof window.updateChatTabTtsButtonUI === 'function') {
      window.updateChatTabTtsButtonUI();
    }

    // Wire Control Center Toggle & Tiles
    const closePopover = () => {
      popover.classList.remove('open');
      ccBtn.classList.remove('active');
    };
    const syncControlCenterState = () => {
      const ovBtn = $('toggleOverlayBtn');
      const ovOpen = ovBtn ? /schließen/i.test(ovBtn.textContent || '') : false;
      $('ccTileOverlay')?.classList.toggle('active', ovOpen);
      if ($('ccTileOverlaySub')) $('ccTileOverlaySub').textContent = ovOpen ? 'Geöffnet' : 'Öffnen';

      const popBtn = $('quickPopupToggleBtn');
      const popOn = popBtn ? popBtn.classList.contains('active') : true;
      $('ccTilePopups')?.classList.toggle('active', popOn);
      if ($('ccTilePopupsSub')) $('ccTilePopupsSub').textContent = popOn ? 'Eingeschaltet' : 'Ausgeschaltet';

      const pipBtn = $('topbarStreamPopupBtn');
      const pipOn = pipBtn ? (pipBtn.classList.contains('is-open') || pipBtn.classList.contains('active')) : false;
      $('ccTileStreamPip')?.classList.toggle('active', pipOn);
      if ($('ccTileStreamPipSub')) $('ccTileStreamPipSub').textContent = pipOn ? 'Geöffnet' : 'Mini-Player';

      // Sync Workspace Mode Switcher
      const curWs = getSettingsSafe().workspaceMode || 'studio';
      popover.querySelectorAll('.ws-mode-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.wsMode === curWs);
      });

      // Render 1-Click Studio Macros inside Control Center
      const macroGrid = $('modernCcMacroGrid');
      const macros = Array.isArray(getSettingsSafe().studioMacros) ? getSettingsSafe().studioMacros : [];
      if (macroGrid && macros.length && !macroGrid.dataset.built) {
        macroGrid.dataset.built = '1';
        macroGrid.innerHTML = '';
        macros.slice(0, 6).forEach((m) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `macro-combo-btn${m.id === 'macro_panic' || m.id === 'panic_clean' ? ' is-panic' : ''}`;
          btn.textContent = `${m.icon || '⚡'} ${m.name}`;
          btn.addEventListener('click', () => {
            if (typeof window.runStudioMacro === 'function') window.runStudioMacro(m);
            closePopover();
          });
          macroGrid.appendChild(btn);
        });
      }

      const verBadge = $('headerAppVersionBadge');
      if (verBadge && $('modernCcVersionLabel')) {
        $('modernCcVersionLabel').textContent = verBadge.textContent.trim();
      }
      const s = getSettingsSafe();
      const isLogged = Boolean(s.authUsername && s.authOAuthToken);
      const authDot = $('modernDockAuthDot');
      if (authDot) {
        authDot.style.display = isLogged ? 'block' : 'none';
      }
      // Guest Mode adapts OBS tile into 1-click Twitch Login tile
      if ($('ccTileObsTitle') && $('ccTileObsSub')) {
        $('ccTileObsTitle').textContent = isLogged ? 'OBS Overlays' : 'Twitch Login';
        $('ccTileObsSub').textContent = isLogged ? 'Browser-Links' : 'Streamer freischalten';
      }

      // Sync Live Audio-Mixer inside Control Center
      const scope = isLogged ? (window.activeStudioScope || 'own') : 'watch';
      const prof = (scope === 'watch' && s.watchProfile) ? s.watchProfile : s;
      const ttsVol = Number(prof.volume ?? 85);
      const ttsOn = Boolean(prof.ttsEnabled);
      if ($('ccMixTtsVol')) $('ccMixTtsVol').value = String(ttsVol);
      if ($('ccMixTtsVal')) $('ccMixTtsVal').textContent = `${ttsVol}%`;
      if ($('ccMixTtsToggle')) {
        $('ccMixTtsToggle').textContent = ttsOn ? 'AN' : 'AUS';
        $('ccMixTtsToggle').classList.toggle('active', ttsOn);
      }

      const sbVol = Number(s.soundboardVolume ?? 80);
      if ($('ccMixSbVol')) $('ccMixSbVol').value = String(sbVol);
      if ($('ccMixSbVal')) $('ccMixSbVal').textContent = `${sbVol}%`;

      const vcOn = Boolean(window.voiceChanger && window.voiceChanger.isActive);
      if ($('ccMixVcToggle')) {
        $('ccMixVcToggle').textContent = vcOn ? 'LIVE' : 'AUS';
        $('ccMixVcToggle').classList.toggle('active', vcOn);
      }
      if ($('ccMixVcPreset')) {
        const badgeTxt = ($('vcActivePresetBadge')?.textContent || '').replace(/^(Preset|Labor):\s*/i, '').trim();
        $('ccMixVcPreset').textContent = badgeTxt || (s.voiceChangerActivePreset || 'Bereit');
      }
    };

    // Wire Workspace Mode Switcher (Ome.tv Troll / Streamer / Watch)
    $('modernWorkspaceModeBar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ws-mode]');
      if (!btn) return;
      const mode = btn.dataset.wsMode;
      persistPatch({ workspaceMode: mode });
      if (mode === 'troll') {
        document.body.classList.add('modern-chat-hidden');
        if (typeof window.switchToTab === 'function') window.switchToTab('tab-apps');
        syncModernNav('tab-apps');
        toast('🎮 Workspace: Ome.tv & Discord Troll-Modus (Apps Hub + Makro-Leiste fokussiert)', '#a855f7');
      } else if (mode === 'streamer') {
        document.body.classList.remove('modern-chat-hidden');
        if (typeof window.setStudioScope === 'function') window.setStudioScope('own');
        if (typeof window.switchToTab === 'function') window.switchToTab('tab-obs-overlays');
        syncModernNav('tab-obs-overlays');
        toast('🔴 Workspace: Live-Streamer Regie (Eigener Kanal + OBS Overlays + Live-Chat)', '#ef4444');
      } else {
        document.body.classList.remove('modern-chat-hidden');
        if (typeof window.setStudioScope === 'function') window.setStudioScope('watch');
        if (typeof window.switchToTab === 'function') window.switchToTab('tab-twitch-player');
        syncModernNav('tab-twitch-player');
        toast('📺 Workspace: Watch-Modus (Twitch Live-Player + Multi-Chat)', '#38bdf8');
      }
      closePopover();
    });

    // Wire Live Audio-Mixer inside Control Center
    $('ccMixTtsVol')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if ($('ccMixTtsVal')) $('ccMixTtsVal').textContent = `${val}%`;
      const mainVol = $('volumeSlider');
      if (mainVol) {
        mainVol.value = String(val);
        mainVol.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    $('ccMixTtsToggle')?.addEventListener('click', () => {
      const toggle = $('ttsEnabledToggle');
      if (toggle) {
        toggle.checked = !toggle.checked;
        toggle.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(syncControlCenterState, 60);
      }
    });
    $('ccMixSbVol')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if ($('ccMixSbVal')) $('ccMixSbVal').textContent = `${val}%`;
      const deckSlider = $('sbDeckVolSlider');
      if (deckSlider) {
        deckSlider.value = String(val);
        deckSlider.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (window.soundEngine) {
        window.soundEngine.setVolume(val / 100);
        persistPatch({ soundboardVolume: val });
      }
    });
    $('ccMixSbStop')?.addEventListener('click', () => {
      if (window.soundEngine) window.soundEngine.stopAllSounds();
      toast('Alle Soundboard-Sounds gestoppt', '#ef4444');
    });
    $('ccMixVcToggle')?.addEventListener('click', () => {
      $('btnToggleVoiceChangerMaster')?.click();
      setTimeout(syncControlCenterState, 250);
    });

    ccBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      syncControlCenterState();
      const willOpen = !popover.classList.contains('open');
      popover.classList.toggle('open', willOpen);
      ccBtn.classList.toggle('active', willOpen);
    });

    document.addEventListener('click', (e) => {
      if (popover.classList.contains('open') && !popover.contains(e.target) && !ccBtn.contains(e.target)) {
        closePopover();
      }
    });

    $('ccTileOverlay')?.addEventListener('click', () => {
      $('toggleOverlayBtn')?.click();
      setTimeout(syncControlCenterState, 120);
      closePopover();
    });
    $('ccTilePopups')?.addEventListener('click', () => {
      $('quickPopupToggleBtn')?.click();
      setTimeout(syncControlCenterState, 60);
    });
    $('ccTileStreamPip')?.addEventListener('click', () => {
      $('topbarStreamPopupBtn')?.click();
      setTimeout(syncControlCenterState, 120);
      closePopover();
    });
    $('ccTileObsLinks')?.addEventListener('click', () => {
      closePopover();
      const s = getSettingsSafe();
      const isLogged = Boolean(s.authUsername && s.authOAuthToken);
      const target = isLogged ? 'tab-obs-overlays' : 'tab-auth';
      if (typeof window.switchToTab === 'function') window.switchToTab(target);
      syncModernNav(target);
    });
    $('ccTileLite')?.addEventListener('click', () => {
      closePopover();
      $('topbarLiteModeBtn')?.click();
    });
    $('ccTileUpdates')?.addEventListener('click', () => {
      closePopover();
      $('topbarUpdateBtn')?.click();
    });
    $('ccBtnOpenDesign')?.addEventListener('click', () => {
      closePopover();
      if (typeof window.switchToTab === 'function') window.switchToTab('tab-appearance');
      syncModernNav('tab-appearance');
    });
    $('ccBtnSwitchClassic')?.addEventListener('click', () => {
      closePopover();
      setDesignMode('classic');
    });

    // Wire Pop-out Mod-Fenster triggers (Mod Center + Twitch Live Player)
    const openModWindowFor = async (channelName = '') => {
      const s = getSettingsSafe();
      const target = String(channelName || s.activeChatTab || s.channel || '').replace(/^#/, '').trim().toLowerCase();
      try {
        const res = await fetch('/api/mod-window/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: target })
        });
        const data = await res.json();
        if (data && data.ok) {
          toast(`Mod-Fenster geöffnet für #${target || 'Kanal'}`, '#10b981');
        } else {
          window.open(`/mod-window.html?channel=${encodeURIComponent(target)}`, 'StreamPulseModWindow', 'width=920,height=680');
        }
      } catch (_) {
        window.open(`/mod-window.html?channel=${encodeURIComponent(target)}`, 'StreamPulseModWindow', 'width=920,height=680');
      }
    };
    window.openStreamPulseModWindow = openModWindowFor;

    $('btnOpenPopoutModWindow')?.addEventListener('click', () => {
      const ch = typeof window.getActiveModChannel === 'function' ? window.getActiveModChannel() : '';
      openModWindowFor(ch);
    });
    $('twitchTabModWindowBtn')?.addEventListener('click', () => {
      const inp = $('twitchPlayerChannelInput') || $('twitchTabChannelInput');
      const ch = (inp && inp.value ? inp.value : '') || getSettingsSafe().activeChatTab || getSettingsSafe().channel || '';
      openModWindowFor(ch);
    });

    // Update Own-Channel badge inside Statistik tab
    const syncStatsChannelBadge = () => {
      const b = $('statsOwnChannelBadge');
      if (!b) return;
      const s = getSettingsSafe();
      const own = String(s.authUsername || s.channel || '').replace(/^#/, '').trim();
      b.textContent = own ? `Nur eigener Kanal (#${own})` : 'Nur eigener Kanal';
    };
    syncStatsChannelBadge();
    setInterval(syncStatsChannelBadge, 3000);

    // Build OBS Browser-Overlays Hub cards
    renderObsOverlayHub();
    $('obsOverlayChannelMode')?.addEventListener('change', renderObsOverlayHub);
    $('btnJumpObsRegie')?.addEventListener('click', () => {
      if (typeof window.switchToTab === 'function') window.switchToTab('tab-obs');
      syncModernNav('tab-obs');
    });
    $('btnObsPreviewClose')?.addEventListener('click', () => {
      const card = $('obsLivePreviewCard');
      const frame = $('obsOverlayPreviewFrame');
      if (card) card.style.display = 'none';
      if (frame) frame.src = 'about:blank';
    });

    // Observe active tab changes anywhere in app.js (clicks, Strg+K, deep links)
    const tabObserver = new MutationObserver(() => {
      syncModernNav(getActiveTabId());
    });
    document.querySelectorAll('.tab-pane').forEach((pane) => {
      tabObserver.observe(pane, { attributes: true, attributeFilter: ['class'] });
    });

    syncModernNav(getActiveTabId());
    setInterval(syncControlCenterState, 2000);
  }

  let currentPreviewWidget = 'popup';
  function renderObsOverlayHub() {
    const grid = $('obsOverlayCardsGrid');
    if (!grid) return;
    const origin = window.location.origin;
    const s = getSettingsSafe();
    const chanMode = $('obsOverlayChannelMode')?.value || 'own';
    const ownChannel = (s.authUsername || s.channel || '').toLowerCase().replace(/^#/, '');
    const popupQuery = (chanMode === 'own' && ownChannel)
      ? `/popup.html?obs=1&mute=1&channel=${encodeURIComponent(ownChannel)}`
      : '/popup.html?obs=1&mute=1';

    const overlays = [
      {
        id: 'popup',
        name: 'StreamPulse Chat-Popups',
        title: 'Chat-Popup Overlay',
        desc: 'Zeigt schwebende Chat-Popup-Karten mit deinem konfigurierten Design & Animation direkt im OBS-Stream.',
        icon: ICONS.bell,
        relPath: popupQuery,
        previewPath: popupQuery,
        width: 480,
        height: 720
      },
      {
        id: 'chat',
        name: 'StreamPulse Chat-Overlay',
        title: 'Transparenter Live-Chat',
        desc: 'Komplett transparenter Twitch-Chat inkl. 7TV/BTTV/FFZ-Emotes, Badges und deinem Chat-Overlay-Styling.',
        icon: ICONS.messageSquare,
        relPath: (chanMode === 'own' && ownChannel) ? `/overlay.html?obs=1&channel=${encodeURIComponent(ownChannel)}` : '/overlay.html?obs=1',
        previewPath: (chanMode === 'own' && ownChannel) ? `/overlay.html?obs=1&channel=${encodeURIComponent(ownChannel)}` : '/overlay.html?obs=1',
        width: 460,
        height: 700
      },
      {
        id: 'hype',
        name: 'StreamPulse Live Hype-Meter',
        title: 'Live Chat Hype-Meter',
        desc: 'Animiertes Echtzeit-Energiebarometer (0–100%), das auf Chat-Speed, Subs, Raids & Cheers reagiert!',
        icon: ICONS.sparkles,
        relPath: '/obs-widgets.html?widget=hype',
        previewPath: '/obs-widgets.html?widget=hype&preview=1',
        width: 460,
        height: 110
      },
      {
        id: 'alerts',
        name: 'StreamPulse Stream-Alerts',
        title: 'Stream Alert-Box',
        desc: 'Animierte Broadcast-Karten für neue Follower, Subs, Gift-Subs, Bits & Raids auf deinem eigenen Kanal.',
        icon: ICONS.sparkles,
        relPath: '/obs-widgets.html?widget=alerts',
        previewPath: '/obs-widgets.html?widget=alerts&preview=1',
        width: 620,
        height: 200
      },
      {
        id: 'soundboard',
        name: 'StreamPulse Soundboard-Badge',
        title: 'Soundboard Now-Playing',
        desc: 'Blendet live im Stream eine animierte Equalizer-Pill ein, sobald ein Soundboard- oder YouTube-Sound läuft.',
        icon: ICONS.soundboard,
        relPath: '/obs-widgets.html?widget=soundboard',
        previewPath: '/obs-widgets.html?widget=soundboard&preview=1',
        width: 500,
        height: 120
      },
      {
        id: 'ticker',
        name: 'StreamPulse Event-Ticker',
        title: 'Event-Ticker Leiste',
        desc: 'Zeigt dauerhaft deinen letzten Follower, letzten Sub und letzten Raid als moderne Broadcast-Leiste an.',
        icon: ICONS.broadcast,
        relPath: '/obs-widgets.html?widget=ticker',
        previewPath: '/obs-widgets.html?widget=ticker',
        width: 900,
        height: 90
      }
    ];

    grid.innerHTML = '';
    overlays.forEach((ov) => {
      const fullUrl = `${origin}${ov.relPath}`;
      const card = document.createElement('div');
      card.className = 'obs-overlay-card';
      card.innerHTML = `
        <div class="obs-ov-head">
          <div class="obs-ov-title-wrap">
            <div class="obs-ov-icon">${ov.icon}</div>
            <div>
              <h3 style="margin:0;font-size:14px;">${ov.title}</h3>
              <small class="hint">${ov.name}</small>
            </div>
          </div>
          <span class="obs-ov-size-badge">${ov.width} × ${ov.height}</span>
        </div>
        <p class="obs-ov-desc">${ov.desc}</p>
        <div class="obs-ov-url-row">
          <input type="text" class="obs-ov-url-input" readonly value="${fullUrl}">
          <button type="button" class="btn secondary btn-copy-ov">Kopieren</button>
        </div>
        <div class="obs-ov-actions">
          <button type="button" class="btn primary btn-obs-push">In OBS einfügen</button>
          <button type="button" class="btn secondary btn-ov-test">Live testen</button>
          <button type="button" class="btn ghost btn-ov-preview">Vorschau</button>
        </div>
      `;

      card.querySelector('.btn-copy-ov')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(fullUrl);
          toast(`OBS-Link für „${ov.title}“ kopiert!`, '#10b981');
        } catch (_) {
          const inp = card.querySelector('.obs-ov-url-input');
          inp?.select();
          document.execCommand('copy');
          toast(`OBS-Link für „${ov.title}“ kopiert!`, '#10b981');
        }
      });

      card.querySelector('.btn-obs-push')?.addEventListener('click', async () => {
        try {
          const res = await fetch('/api/obs/add-browser-source', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: ov.relPath, name: ov.name, width: ov.width, height: ov.height })
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || 'OBS ist nicht verbunden.');
          toast(`„${ov.name}“ direkt in deine aktive OBS-Szene eingefügt!`, '#10b981');
        } catch (err) {
          toast(`OBS-Hinweis: ${err.message} (Du kannst den Link jederzeit manuell kopieren!)`, '#f59e0b');
        }
      });

      card.querySelector('.btn-ov-test')?.addEventListener('click', async () => {
        const testType = ov.id === 'chat' ? 'popup' : ov.id;
        await fetch('/api/obs/widget-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ widget: testType })
        }).catch(() => {});
        toast(`Live-Test für „${ov.title}“ gesendet!`, '#6366f1');
      });

      card.querySelector('.btn-ov-preview')?.addEventListener('click', () => {
        currentPreviewWidget = ov.id === 'chat' ? 'popup' : ov.id;
        const previewCard = $('obsLivePreviewCard');
        const frame = $('obsOverlayPreviewFrame');
        if ($('obsLivePreviewTitle')) $('obsLivePreviewTitle').textContent = `Live-Vorschau · ${ov.title}`;
        if ($('obsLivePreviewUrlHint')) $('obsLivePreviewUrlHint').textContent = fullUrl;
        if (frame) frame.src = `${origin}${ov.previewPath}`;
        if (previewCard) {
          previewCard.style.display = 'block';
          previewCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });

      grid.appendChild(card);
    });

    const testBtn = $('btnObsPreviewTriggerTest');
    if (testBtn && !testBtn.dataset.bound) {
      testBtn.dataset.bound = '1';
      testBtn.addEventListener('click', () => {
        fetch('/api/obs/widget-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ widget: currentPreviewWidget })
        }).catch(() => {});
      });
    }
  }

  function syncModernNav(activeTabId) {
    const hub = findHubForTab(activeTabId);
    document.querySelectorAll('#modernHubDock .modern-hub-btn[data-hub-id]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hubId === hub.id);
    });

    const titleEl = $('modernSubnavTitle');
    const pillsEl = $('modernSubnavPills');
    const ctxEl = $('modernSubnavContextPill');
    if (titleEl) titleEl.textContent = hub.title;
    if (ctxEl) {
      const s = getSettingsSafe();
      const activeCh = (s.activeChatTab || s.channel || '').replace(/^#/, '');
      const ownCh = (s.authUsername || s.channel || '').replace(/^#/, '');
      const watchModCh = (s.watchProfile && s.watchProfile.modTargetChannel) || activeCh;
      ctxEl.classList.toggle('is-creator-ctx', hub.group === 'creator');
      if (hub.id === 'mod_watch') {
        ctxEl.style.display = 'inline-flex';
        ctxEl.innerHTML = watchModCh
          ? `Fremder Mod-Kanal:&nbsp;<strong>#${watchModCh}</strong>`
          : 'Fremde Kanäle (wo du Mod bist)';
      } else if (hub.id === 'mystream') {
        ctxEl.style.display = 'inline-flex';
        ctxEl.innerHTML = ownCh
          ? `Fix · Mein Kanal:&nbsp;<strong>#${ownCh}</strong>`
          : 'Fix · Mein eigener Stream';
      } else if (hub.id === 'discover') {
        ctxEl.style.display = 'inline-flex';
        ctxEl.innerHTML = activeCh
          ? `Geschaute Kanäle · Aktiv:&nbsp;<strong>#${activeCh}</strong>`
          : 'Twitch schauen · Fremde Streams';
      } else {
        ctxEl.style.display = 'none';
      }
    }
    if (pillsEl) {
      const s = getSettingsSafe();
      const isGuest = !(s.authUsername && s.authOAuthToken) && !s.showAllStreamerTabsWhenLoggedOut;
      const GUEST_HIDDEN_TABS = new Set(['tab-followed', 'tab-moderation', 'tab-obs-overlays', 'tab-obs', 'tab-streamer', 'tab-bot', 'tab-activity', 'tab-stats']);
      pillsEl.innerHTML = '';
      hub.tabs.forEach((t) => {
        if (isGuest && GUEST_HIDDEN_TABS.has(t.id)) return;
        if (t.sepBefore) {
          const sep = document.createElement('span');
          sep.className = 'modern-subnav-mini-sep';
          sep.setAttribute('aria-hidden', 'true');
          pillsEl.appendChild(sep);
        }
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `modern-subnav-pill${t.id === activeTabId ? ' active' : ''}`;
        pill.textContent = t.label;
        pill.addEventListener('click', () => {
          if (t.scope && typeof window.setStudioScope === 'function') {
            window.setStudioScope(t.scope);
          }
          if (typeof window.switchToTab === 'function') window.switchToTab(t.id);
          syncModernNav(t.id);
        });
        pillsEl.appendChild(pill);
      });
    }
    if (activeTabId === 'tab-obs-overlays') {
      renderObsOverlayHub();
    }
  }

  // Extra smooth GPU ambient canvas effects (silk_orbs & prism_ribbon)
  let extraCanvasFrame = null;
  let extraCanvasPattern = null;

  function stopExtraCanvas() {
    if (extraCanvasFrame) {
      cancelAnimationFrame(extraCanvasFrame);
      extraCanvasFrame = null;
    }
    extraCanvasPattern = null;
  }

  function runExtraAmbientCanvas(pattern) {
    const canvas = $('ambientEffectCanvas');
    if (!canvas) return false;
    if (pattern !== 'silk_orbs' && pattern !== 'prism_ribbon') {
      stopExtraCanvas();
      return false;
    }
    if (extraCanvasPattern === pattern && extraCanvasFrame) return true;
    stopExtraCanvas();
    extraCanvasPattern = pattern;
    canvas.style.display = 'block';
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const readThemeColors = () => {
      const cs = getComputedStyle(document.documentElement);
      return {
        primary: (cs.getPropertyValue('--primary') || '#6366f1').trim(),
        accent: (cs.getPropertyValue('--accent') || '#22d3ee').trim()
      };
    };

    if (pattern === 'silk_orbs') {
      let t = 0;
      const drawOrbs = () => {
        if (extraCanvasPattern !== 'silk_orbs') return;
        t += 0.004;
        if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) resize();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const { primary, accent } = readThemeColors();

        const orbs = [
          { x: 0.22 + 0.12 * Math.sin(t * 0.9), y: 0.25 + 0.1 * Math.cos(t * 0.7), r: 0.38, col: primary, alpha: 0.15 },
          { x: 0.78 + 0.1 * Math.cos(t * 0.6), y: 0.72 + 0.12 * Math.sin(t * 0.8), r: 0.42, col: accent, alpha: 0.11 },
          { x: 0.52 + 0.15 * Math.sin(t * 0.5 + 2), y: 0.48 + 0.12 * Math.cos(t * 0.6 + 1), r: 0.3, col: primary, alpha: 0.08 }
        ];
        orbs.forEach((o) => {
          const cx = canvas.width * o.x;
          const cy = canvas.height * o.y;
          const rad = Math.max(canvas.width, canvas.height) * o.r;
          const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, rad);
          g.addColorStop(0, o.col);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.save();
          ctx.globalAlpha = o.alpha;
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.restore();
        });
        extraCanvasFrame = requestAnimationFrame(drawOrbs);
      };
      drawOrbs();
      return true;
    }

    if (pattern === 'prism_ribbon') {
      let t = 0;
      const drawRibbon = () => {
        if (extraCanvasPattern !== 'prism_ribbon') return;
        t += 0.007;
        if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) resize();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (let b = 0; b < 3; b++) {
          ctx.beginPath();
          const hue = ((t * 36) + b * 95) % 360;
          ctx.strokeStyle = `hsla(${hue}, 85%, 62%, 0.14)`;
          ctx.lineWidth = 90 + b * 24;
          for (let x = 0; x <= canvas.width; x += 32) {
            const y = canvas.height * (0.3 + b * 0.2) + Math.sin(x * 0.0025 + t * (1 + b * 0.25) + b) * 75;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        extraCanvasFrame = requestAnimationFrame(drawRibbon);
      };
      drawRibbon();
      return true;
    }
    return false;
  }

  function applyModernStudioDesign(s = {}) {
    ensureModernShell();
    const mode = s.uiDesignMode === 'classic' ? 'classic' : 'modern';
    document.body.classList.toggle('ui-modern', mode === 'modern');
    document.body.classList.toggle('ui-classic', mode === 'classic');
    if (mode === 'classic') {
      document.body.classList.remove('modern-chat-hidden');
      $('modernControlCenter')?.classList.remove('open');
    }

    if (mode === 'modern') {
      const cmdBtn = $('topbarCommandPaletteBtn');
      if (cmdBtn && !cmdBtn.dataset.origHtml) {
        cmdBtn.dataset.origHtml = cmdBtn.innerHTML;
      }
      if (cmdBtn) cmdBtn.innerHTML = '<span class="cmd-k-hint">Strg+K</span>';
    } else {
      const cmdBtn = $('topbarCommandPaletteBtn');
      if (cmdBtn && cmdBtn.dataset.origHtml) cmdBtn.innerHTML = cmdBtn.dataset.origHtml;
    }

    applyHeadingHygiene(mode === 'modern');

    if (s.appFontFamily === 'Plus Jakarta Sans') {
      document.documentElement.style.setProperty('--app-font', "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif");
    } else if (s.appFontFamily === 'Space Grotesk') {
      document.documentElement.style.setProperty('--app-font', "'Space Grotesk', 'Inter', system-ui, sans-serif");
    }

    // RGB Engine
    let rgbMode = s.appRgbMode;
    if (!rgbMode) rgbMode = s.appRgbBorder ? 'prism' : 'off';
    const rgbScope = ['accent', 'cards', 'full'].includes(s.appRgbScope) ? s.appRgbScope : 'accent';
    const rgbSpeed = Math.max(1, Math.min(10, Number(s.appRgbSpeed ?? 4) || 4));
    const rgbIntensity = Math.max(10, Math.min(100, Number(s.appRgbIntensity ?? 65) || 65));

    const speedSec = (12.5 - rgbSpeed * 1.05).toFixed(2);
    document.documentElement.style.setProperty('--rgb-speed-sec', `${speedSec}s`);
    document.documentElement.style.setProperty('--rgb-opacity', (rgbIntensity / 100).toFixed(2));

    document.body.classList.remove(
      'rgb-mode-off', 'rgb-mode-prism', 'rgb-mode-accent_breathe',
      'rgb-mode-cyber_wave', 'rgb-mode-aurora_edge', 'rgb-mode-sunset_flow',
      'rgb-scope-accent', 'rgb-scope-cards', 'rgb-scope-full', 'rgb-border-enabled'
    );
    document.body.classList.add(`rgb-mode-${rgbMode}`, `rgb-scope-${rgbScope}`);

    // Sync Classic Topbar toggle button
    const topBtn = $('topbarDesignModeBtn');
    if (topBtn) {
      topBtn.innerHTML = mode === 'modern' ? '✨ Neu' : '✨ Neues Design';
      topBtn.title = mode === 'modern'
        ? 'Aktuell: Neues Clean-Design (Klicken für Classic)'
        : 'Zum neuen Clean & Minimalist Studio-Design wechseln';
    }

    $('btnDesignModeModern')?.classList.toggle('active', mode === 'modern');
    $('btnDesignModeClassic')?.classList.toggle('active', mode === 'classic');

    document.querySelectorAll('[data-rgb-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.rgbMode === rgbMode);
    });
    document.querySelectorAll('[data-rgb-scope]').forEach((b) => {
      b.classList.toggle('active', b.dataset.rgbScope === rgbScope);
    });
    if ($('appRgbSpeedSlider')) $('appRgbSpeedSlider').value = String(rgbSpeed);
    if ($('appRgbSpeedVal')) $('appRgbSpeedVal').textContent = `${rgbSpeed}/10`;
    if ($('appRgbIntensitySlider')) $('appRgbIntensitySlider').value = String(rgbIntensity);
    if ($('appRgbIntensityVal')) $('appRgbIntensityVal').textContent = `${rgbIntensity}%`;

    const pat = s.appBgPattern || 'mesh';
    if (pat === 'silk_orbs' || pat === 'prism_ribbon') {
      runExtraAmbientCanvas(pat);
    } else {
      stopExtraCanvas();
    }

    syncModernNav(getActiveTabId());
  }

  function updateSoundboardRoutingHint() {
    const pill = $('sbRoutingDiagPill');
    if (!pill || !window.soundEngine || typeof window.soundEngine.analyzeRouting !== 'function') return;
    const r = window.soundEngine.analyzeRouting(false);
    if (r.reason === 'mixer-auto-dedup' || r.reason === 'cable-via-mixer-dedup') {
      pill.className = 'sb-routing-diag-pill';
      pill.textContent = '✅ Anti-Doppelton aktiv: VoiceMeeter + Virtual Cable erkannt — Sound läuft 1× sauber über dein Discord-Gerät (kein Doppelton!).';
    } else if (r.reason === 'same-device-dedup') {
      pill.className = 'sb-routing-diag-pill';
      pill.textContent = '✅ Anti-Doppelton aktiv: Kopfhörer & Discord-Gerät sind identisch — Sound wird nur 1× abgespielt.';
    } else if (r.reason === 'monitor-off') {
      pill.className = 'sb-routing-diag-pill';
      pill.textContent = '🔇 Lokales Mithören AUS: Sounds gehen nur über dein Discord-Kabel raus (0% Doppelton).';
    } else if (r.reason === 'dual-synced') {
      pill.className = 'sb-routing-diag-pill';
      pill.textContent = '🎧 Synchronisierter Dual-Modus: Sounds starten zeitgleich auf Kopfhörer + virtuellem Discord-Kabel.';
    } else {
      pill.className = 'sb-routing-diag-pill warn';
      pill.textContent = 'ℹ️ Discord-Routing inaktiv oder kein virtuelles Kabel gewählt — Sounds laufen nur lokal auf deinen Kopfhörern.';
    }
  }

  function setDesignMode(mode) {
    const clean = mode === 'classic' ? 'classic' : 'modern';
    const cur = getSettingsSafe();
    cur.uiDesignMode = clean;
    applyModernStudioDesign(cur);
    persistPatch({ uiDesignMode: clean });
    toast(
      clean === 'modern'
        ? 'Neues Clean Studio Design aktiviert!'
        : 'Altes Classic Studio Design aktiviert!',
      clean === 'modern' ? '#6366f1' : '#9146ff'
    );
  }

  function bindModernStudio() {
    ensureModernShell();

    const quickSel = $('quickThemeSelect');
    if (quickSel) {
      Object.entries(EXTRA_MODERN_THEMES).forEach(([id, preset]) => {
        if (!quickSel.querySelector(`option[value="${id}"]`)) {
          const opt = document.createElement('option');
          opt.value = id;
          opt.textContent = preset.name;
          quickSel.insertBefore(opt, quickSel.firstChild);
        }
      });
    }

    $('topbarDesignModeBtn')?.addEventListener('click', () => {
      const curMode = getSettingsSafe().uiDesignMode === 'classic' ? 'classic' : 'modern';
      setDesignMode(curMode === 'modern' ? 'classic' : 'modern');
    });

    $('btnDesignModeModern')?.addEventListener('click', () => setDesignMode('modern'));
    $('btnDesignModeClassic')?.addEventListener('click', () => setDesignMode('classic'));

    document.querySelectorAll('[data-design-vibe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vibe = DESIGN_VIBES[btn.dataset.designVibe];
        if (!vibe) return;
        document.querySelectorAll('[data-design-vibe]').forEach((el) => el.classList.toggle('active', el === btn));
        const cur = getSettingsSafe();
        Object.assign(cur, vibe.patch);
        if (typeof window.applyAppAppearance === 'function') window.applyAppAppearance(cur);
        else applyModernStudioDesign(cur);
        if (typeof window.renderAppDesignPreview === 'function') window.renderAppDesignPreview();
        persistPatch(vibe.patch);
        toast(`Design-Paket „${vibe.label}“ aktiviert!`, vibe.patch.appPrimaryColor || '#6366f1');
      });
    });

    document.querySelectorAll('[data-rgb-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.rgbMode;
        const patch = { appRgbMode: mode, appRgbBorder: mode !== 'off' };
        Object.assign(getSettingsSafe(), patch);
        applyModernStudioDesign(getSettingsSafe());
        persistPatch(patch);
      });
    });

    document.querySelectorAll('[data-rgb-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const scope = btn.dataset.rgbScope;
        const patch = { appRgbScope: scope };
        Object.assign(getSettingsSafe(), patch);
        applyModernStudioDesign(getSettingsSafe());
        persistPatch(patch);
      });
    });

    $('appRgbSpeedSlider')?.addEventListener('input', (e) => {
      const val = Number(e.target.value) || 4;
      const patch = { appRgbSpeed: val };
      Object.assign(getSettingsSafe(), patch);
      applyModernStudioDesign(getSettingsSafe());
      persistPatch(patch);
    });

    $('appRgbIntensitySlider')?.addEventListener('input', (e) => {
      const val = Number(e.target.value) || 65;
      const patch = { appRgbIntensity: val };
      Object.assign(getSettingsSafe(), patch);
      applyModernStudioDesign(getSettingsSafe());
      persistPatch(patch);
    });

    $('sbLocalMonitorModeSelect')?.addEventListener('change', (e) => {
      const mode = e.target.value || 'auto';
      if (window.soundEngine && typeof window.soundEngine.setLocalMonitorMode === 'function') {
        window.soundEngine.setLocalMonitorMode(mode);
      }
      persistPatch({ soundboardLocalMonitor: mode });
      updateSoundboardRoutingHint();
      toast('Soundboard Anti-Doppelton-Modus aktualisiert!', '#10b981');
    });

    $('discordAudioRoutingToggle')?.addEventListener('change', () => setTimeout(updateSoundboardRoutingHint, 80));
    $('discordAudioDeviceSelect')?.addEventListener('change', () => setTimeout(updateSoundboardRoutingHint, 80));
    $('soundboardAudioDeviceSelect')?.addEventListener('change', () => setTimeout(updateSoundboardRoutingHint, 80));

    applyModernStudioDesign(getSettingsSafe());
    setTimeout(updateSoundboardRoutingHint, 800);
  }

  window.applyModernStudioDesign = applyModernStudioDesign;
  window.setStreamPulseDesignMode = setDesignMode;
  window.updateSoundboardRoutingHint = updateSoundboardRoutingHint;
  window.STREAMPULSE_DESIGN_VIBES = DESIGN_VIBES;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindModernStudio);
  } else {
    bindModernStudio();
  }
})();
