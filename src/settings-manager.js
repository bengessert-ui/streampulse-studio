const fs = require('fs');
const path = require('path');

function getSettingsFilePath() {
  try {
    const electron = require('electron');
    const app = electron.app || (electron.remote && electron.remote.app);
    if (app && typeof app.getPath === 'function') {
      const userDir = app.getPath('userData');
      if (!fs.existsSync(userDir)) {
        fs.mkdirSync(userDir, { recursive: true });
      }
      return path.join(userDir, 'settings.json');
    }
  } catch (e) {}

  if (process.env.APPDATA) {
    const dir = path.join(process.env.APPDATA, 'TwitchChatTTS');
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      return path.join(dir, 'settings.json');
    } catch (e) {}
  }

  return path.join(__dirname, '..', 'settings.json');
}

const SETTINGS_FILE = getSettingsFilePath();

const DEFAULT_SETTINGS = {
  // Kanal & Favoriten & Multi-Tabs
  channel: 'crew_sun79',
  favoriteChannels: ['crew_sun79'],
  joinedChannels: ['crew_sun79'],
  activeChatTab: 'crew_sun79',
  ttsActiveChannelOnly: false, // true = nur den aktuell ausgewählten Chat-Tab vorlesen, false = alle offenen Tabs

  // Twitch Login / Auth für Moderation & Chat schreiben
  authUsername: '',
  authDisplayName: '',
  authAvatarUrl: '',
  authOAuthToken: '',
  authClientId: '',
  authUserId: '',
  authBroadcasterType: '',
  authDescription: '',
  authViewCount: 0,
  authFollowerCount: 0,

  // Fenster- & Hintergrund-Verhalten (Tray, Minimieren, Windows Autostart)
  autoStartWithWindows: false,
  startMinimized: false,
  closeToTray: true, // Beim Klick auf Schließen (X) ins Windows-Tray minimieren statt beenden
  minimizeToTray: false, // Beim Klick auf Minimieren ins Tray verstecken

  // Automatische Updates & Version
  autoCheckUpdates: true,
  updateRepo: 'bengessert-ui/twitch-chat-tts', // Automatischer GitHub Release Updater
  customUpdateUrl: '', // Alternativ eigene JSON Update-Feed URL

  // Layout-Größen (Resizable Chat & Sidebar per Maus-Drag & Slider)
  sidebarWidth: 235,
  chatPanelWidth: 380,

  // Stream-Player (In-App & Floating PiP)
  showStreamInApp: false,
  streamPipAlwaysOnTop: true,
  streamPipOpacity: 100, // 20 - 100 % Transparenz
  streamPipClickThrough: false,
  streamPipMuted: false,
  streamPipWidth: 480,
  streamPipHeight: 310,

  // Chat-Addons & Emotes (7TV, BetterTTV, FrankerFaceZ)
  emotes7tv: true,
  emotesBttv: true,
  emotesFfz: true,
  emotesTwitch: true,
  filterEmoteSpam: false, // Verhindert das Vorlesen reiner Emote-Ketten

  // TTS Grundeinstellungen
  ttsEnabled: true,
  voice: 'de-DE-KatjaNeural',
  volume: 85,
  rate: 5,
  pitch: 0,
  readUsername: true,
  usernameTemplate: '{user} sagt: {message}',

  // Erweiterte TTS Filter & Rollen-Berechtigungen (Spam-Schutz & Kanalpunkte)
  ttsAllowedRoles: 'all', // 'all' | 'followers_only' | 'subs_vips_mods' | 'mods_only' | 'whitelist_only'
  ttsWhitelistUsers: [],
  ttsChannelPointsOnly: false,
  ttsChannelPointsRewardTitle: 'TTS Sprachnachricht',
  ttsMaxPerUserPerMinute: 0, // 0 = unbegrenzt
  filterCommands: true,
  filterBots: true,
  botBlacklist: ['nightbot', 'streamelements', 'streamlabs', 'moobot', 'wizebot', 'fossabot', 'commanderroot', 'sery_bot'],
  mutedUsers: [],
  blockedWords: [],
  replaceLinks: true,
  linkReplacementText: 'ein Link',
  limitRepeatedChars: true,
  minLength: 2,
  maxLength: 200,
  userCooldownSeconds: 0,

  // Globale Tastenkombinationen (In-Game Hotkeys)
  hotkeysEnabled: true,
  hotkeyEmergencyMute: 'F8',
  hotkeyToggleOverlay: 'F9',
  hotkeyCreateClip: 'F10',
  hotkeyPauseResumeTTS: 'F7',
  sidebarCollapsed: false,

  // Soundboard & Chat-SFX (Große Bibliothek)
  soundboardEnabled: true,
  soundboardVolume: 80,
  soundboardCooldown: 4,
  soundboardUserCooldown: 8,
  soundboardRole: 'all', // 'all' | 'subs_vips_mods' | 'mods_only'
  soundboardChatTriggersEnabled: true,
  customSounds: [],

  // Soundboard Discord & Virtual Cable Routing
  discordAudioRouting: false,
  discordAudioDeviceId: '',
  discordVolume: 80,

  // Chat-Bot & Eigene Befehle & Timer
  botEnabled: true,
  botCommands: [],
  botTimers: [],

  // OBS Studio WebSocket Integration (v5)
  obsEnabled: true,
  obsHost: '127.0.0.1',
  obsPort: 4455,
  obsPassword: '',
  obsAutoConnect: true,

  // Übersetzer Einstellungen
  translateEnabled: true,
  targetLanguage: 'de',
  translateMode: 'auto_de',
  ignoredLanguages: [],
  readTranslatedOnly: true,

  // Audio-Ausgang
  audioDeviceId: 'default',

  // App-Design & Benutzeroberfläche (Vollständig anpassbar!)
  appTheme: 'twitch_violet', // 'twitch_violet' | 'cyberpunk' | 'midnight_oled' | 'emerald_matrix' | 'sunset_flame' | 'royal_gold' | 'ice_blizzard' | 'synthwave' | 'custom'
  appPrimaryColor: '#9146ff',
  appAccentColor: '#00f5d4',
  appBgColor: '#090b10',
  appCardColor: '#141824',
  appTextColor: '#f1f5f9',
  appFontFamily: 'Inter', // 'Inter' | 'Poppins' | 'Orbitron' | 'JetBrains Mono'
  appBorderRadius: 14,
  appGlowStrength: 16,
  appBgPattern: 'mesh', // 'mesh' | 'grid' | 'dots' | 'solid'
  appUiDensity: 'normal', // 'compact' | 'normal' | 'relaxed'
  appGlassEffect: true,

  // Bildschirm-Popups (On-Screen Notifications)
  popupEnabled: true,
  popupPosition: 'top-right', // 'top-left' | 'top-center' | 'top-right' | 'middle-left' | 'middle-center' | 'middle-right' | 'bottom-left' | 'bottom-center' | 'bottom-right' | 'custom'
  popupUseCustomPos: false,
  popupCustomX: null,
  popupCustomY: null,
  popupDisplayIndex: 0,
  popupOffsetX: 24,
  popupOffsetY: 24,
  popupWidth: 410,
  popupDuration: 7,
  popupMaxCount: 4,
  popupAnimation: 'bounce', // 'bounce' | 'slide' | 'elastic' | 'zoom' | 'flip' | 'glitch' | 'drop' | 'fade'
  popupStyle: 'cyber_neon', // 'cyber_neon' | 'gaming_rgb' | 'twitch_pro' | 'glass_frost' | 'esports_hud' | 'comic_pop' | 'gold_vip' | 'matrix_code' | 'minimal_pill' | 'light_clean'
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
  popupSoundVolume: 40,

  // Chat-Overlay Fenster & OBS (Vollständig einstellbar inkl. unsichtbarem Rahmen!)
  overlayTheme: 'transparent', // 'transparent' | 'dark_glass' | 'solid_dark' | 'neon_border' | 'custom'
  overlayTopbarMode: 'hover', // 'hover' (nur bei Mauskontakt sichtbar) | 'hidden' (komplett unsichtbar) | 'visible' (immer sichtbar)
  overlayBgColor: '#0c0e14',
  overlayBgOpacity: 0, // 0 = Hintergrund des Fensters komplett unsichtbar!
  overlayOuterBorderWidth: 0, // 0 = Äußerer Fenster-Rahmen komplett unsichtbar!
  overlayOuterBorderColor: '#9146ff',
  overlayOuterGlow: 0,
  overlayBubbleBgColor: '#121622',
  overlayBubbleBgOpacity: 82, // 0 = Nur schwebende Schrift ohne Box!
  overlayBubbleBorderWidth: 0, // 0 = Kein Rahmen um Nachrichten!
  overlayBubbleBorderColor: '#9146ff',
  overlayBubbleUseUserColor: false,
  overlayTextColor: '#f1f4fb',
  overlayAccentColor: '#9146ff',
  overlayTextShadow: 'strong', // 'strong' | 'soft' | 'none'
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
  overlayDirection: 'bottom-up',
  overlayAlwaysOnTop: true,
  overlayClickThrough: false,
  overlayWidth: 440,
  overlayHeight: 640
};

class SettingsManager {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    this.load();
  }

  load() {
    try {
      const localFile = path.join(__dirname, '..', 'settings.json');
      if (!fs.existsSync(SETTINGS_FILE) && fs.existsSync(localFile)) {
        try {
          const content = fs.readFileSync(localFile, 'utf-8');
          fs.writeFileSync(SETTINGS_FILE, content, 'utf-8');
        } catch (e) {}
      }

      if (fs.existsSync(SETTINGS_FILE)) {
        const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        this.settings = { ...DEFAULT_SETTINGS, ...parsed };

        // Ensure channel is always in joinedChannels and activeChatTab is valid
        const mainCh = String(this.settings.channel || 'crew_sun79').trim().toLowerCase();
        const joined = Array.isArray(this.settings.joinedChannels) ? this.settings.joinedChannels.map((c) => String(c).trim().toLowerCase()).filter(Boolean) : [];
        if (mainCh && !joined.includes(mainCh)) {
          joined.unshift(mainCh);
        }
        this.settings.joinedChannels = Array.from(new Set(joined));

        if (!this.settings.activeChatTab || (this.settings.activeChatTab !== 'all' && !this.settings.joinedChannels.includes(String(this.settings.activeChatTab).toLowerCase()))) {
          this.settings.activeChatTab = 'all';
        }
        // If activeChatTab doesn't match the primary connected channel, default to 'all' so messages are never hidden on startup
        if (this.settings.activeChatTab !== 'all' && this.settings.activeChatTab.toLowerCase() !== mainCh) {
          this.settings.activeChatTab = 'all';
        }

        if (this.settings.obsHost === 'localhost' || !this.settings.obsHost) {
          this.settings.obsHost = '127.0.0.1';
        }
        if (parsed.obsAutoConnect === undefined || parsed.obsAutoConnect === false) {
          this.settings.obsAutoConnect = true;
        }

        // Recover official Helix token if web cookie overwrote it
        if (this.settings.authClientId === 'kimne78kx3ncx6brgo4mv6wki5h1ko' && process.env.APPDATA) {
          const legacyPath = path.join(process.env.APPDATA, 'Twitch Chat TTS', 'settings.json');
          if (fs.existsSync(legacyPath)) {
            try {
              const leg = JSON.parse(fs.readFileSync(legacyPath, 'utf-8'));
              if (leg.authOAuthToken && leg.authClientId && leg.authClientId !== 'kimne78kx3ncx6brgo4mv6wki5h1ko') {
                this.settings.authOAuthToken = leg.authOAuthToken;
                this.settings.authClientId = leg.authClientId;
              }
            } catch (e) {}
          }
        }
      } else {
        this.save();
      }
    } catch (err) {
      console.warn('Could not read settings file, using defaults:', err.message);
      this.settings = { ...DEFAULT_SETTINGS };
    }
    return this.settings;
  }

  save(newSettings = {}) {
    this.settings = { ...this.settings, ...newSettings };
    try {
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(this.settings, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to save settings:', err.message);
    }
    return this.settings;
  }

  get() {
    return this.settings;
  }
}

module.exports = new SettingsManager();
