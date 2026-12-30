const fs = require('fs');
const path = require('path');
const os = require('os');
const {effectiveSettings,routeProfilePatch}=require('./lite-mode');

function getCanonicalSettingsDir() {
  // 1. Electron app.getPath('userData') if electron is available
  try {
    const electron = require('electron');
    const app = electron.app || (electron.remote && electron.remote.app);
    if (app && typeof app.getPath === 'function') {
      const userDir = app.getPath('userData');
      if (userDir) {
        if (!fs.existsSync(userDir)) fs.mkdirSync(userDir, { recursive: true });
        return userDir;
      }
    }
  } catch (e) {}

  // 2. Canonical Windows AppData path
  if (process.env.APPDATA) {
    const dir = path.join(process.env.APPDATA, 'StreamPulse Studio');
    if (!fs.existsSync(dir)) {
      try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    }
    return dir;
  }

  // 3. Fallback home dir
  const fallback = path.join(os.homedir(), '.streampulse-studio');
  if (!fs.existsSync(fallback)) {
    try { fs.mkdirSync(fallback, { recursive: true }); } catch (e) {}
  }
  return fallback;
}

function getAllCandidateSettingsPaths() {
  const candidates = [];
  const canonicalDir = getCanonicalSettingsDir();
  candidates.push(path.join(canonicalDir, 'settings.json'));
  candidates.push(path.join(canonicalDir, 'settings.json.bak'));
  candidates.push(path.join(canonicalDir, 'settings.update-safe.json'));
  candidates.push(path.join(canonicalDir, 'settings.pre-update.json'));

  // Portable executable dir if running in electron portable
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    candidates.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'settings.json'));
    candidates.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'settings.update-safe.json'));
    candidates.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'streampulse-data', 'settings.json'));
  }

  // AppData candidates on Windows (for migration from any previous release)
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'StreamPulse Studio', 'settings.json'));
    candidates.push(path.join(process.env.APPDATA, 'StreamPulse Studio', 'settings.update-safe.json'));
    candidates.push(path.join(process.env.APPDATA, 'StreamPulse-Studio-Portable', 'settings.json'));
    candidates.push(path.join(process.env.APPDATA, 'streampulse-studio', 'settings.json'));
    candidates.push(path.join(process.env.APPDATA, 'TwitchChatTTS', 'settings.json'));
    candidates.push(path.join(process.env.APPDATA, 'Twitch Chat TTS', 'settings.json'));
  }

  // LocalAppData
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'streampulse-studio', 'settings.json'));
    candidates.push(path.join(process.env.LOCALAPPDATA, 'StreamPulse Studio', 'settings.json'));
  }

  // Local directory
  candidates.push(path.join(__dirname, '..', 'settings.json'));
  candidates.push(path.join(process.cwd(), 'settings.json'));

  // Deduplicate
  return Array.from(new Set(candidates.map((p) => path.resolve(p))));
}

const SETTINGS_FILE = path.join(getCanonicalSettingsDir(), 'settings.json');

const DEFAULT_SETTINGS = {
  liteMode: false,
  liteSettings: {},
  // Kanal & Favoriten & Multi-Tabs & Stream-Schnellzugriff
  channel: 'crew_sun79',
  favoriteChannels: ['crew_sun79'],
  joinedChannels: ['crew_sun79'],
  activeChatTab: 'crew_sun79',
  streamQuickChannels: ['crew_sun79', 'montanablack88', 'letshugotv', 'papaplatte', 'filow', 'bastighg', 'eliasn97'],
  ttsActiveChannelOnly: true, // true = standardmäßig nur den aktuell ausgewählten Chat-Tab vorlesen
  ttsOwnChannelOnly: true, // true = TTS liest nur Nachrichten aus dem eigenen Kanal (fremde geschaute Streams werden ignoriert)
  ttsDisabledChannels: [], // Kanäle, für die TTS stummgeschaltet ist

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
  updateRepo: 'bengessert-ui/streampulse-studio', // Automatischer GitHub Release Updater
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

  // TTS Grundeinstellungen (FIX für deinen eigenen Stream)
  ttsEnabled: false,
  voice: 'de-DE-KatjaNeural',
  volume: 85,
  rate: 5,
  pitch: 0,
  readUsername: true,
  usernameTemplate: '{user} sagt: {message}',

  // Getrenntes Profil für geschaute fremde Kanäle (SCHAUEN-Welt — 100 % unabhängig von Mein eigener Stream)
  watchProfile: {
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
  },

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

  // Globale Tastenkombinationen (In-Game Hotkeys) - standardmäßig alle unbelegt, Nutzer belegt selbst!
  hotkeysEnabled: true,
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
  hotkeyStreamMarker: '',
  sidebarCollapsed: false,

  // Soundboard & Chat-SFX (Große Bibliothek)
  soundboardEnabled: true,
  soundboardVolume: 80,
  soundboardCooldown: 4,
  soundboardUserCooldown: 8,
  soundboardRole: 'all', // 'all' | 'subs_vips_mods' | 'mods_only'
  soundboardChatTriggersEnabled: true,
  customSounds: [],

  // Soundboard Discord & Virtual Cable Routing (strikt isoliert für Soundboard)
  discordAudioRouting: false,
  discordAudioDeviceId: '',
  discordVolume: 80,
  discordSoundboardOnly: true, // Garantiert, dass Event-Sounds/Chat niemals nach Discord geleakt werden
  soundboardLocalMonitor: 'auto', // 'auto' | 'on' | 'off' — verhindert Doppelton bei VoiceMeeter / gleichem Gerät
  soundboardFavorites: [], // Favorisierte Soundboard-Pads (★ oben angepinnt)
  soundboardSingleMode: false, // true = stoppt vorherigen Sound automatisch (Single-Shot), false = Overlap
  soundboardFxMode: 'normal', // 'normal' | 'slowed' | 'deep' | 'nightcore' | 'chipmunk'

  // Event & Alert Sounds (Follower, Sub, Raid etc.) - Nur eigener Kanal & frei konfigurierbar
  activitySoundsEnabled: false, // Standardmäßig AUS (keine unerwarteten Sounds)
  activitySoundsVolume: 65,
  activityOnlyWhenLive: true, // Nur Events vom eigenen Kanal anzeigen/abspielen wenn man angemeldet & live ist
  activitySoundFollow: 'levelup',
  activitySoundFollowEnabled: true,
  activitySoundSub: 'subhorn',
  activitySoundSubEnabled: true,
  activitySoundRaid: 'hypetrain',
  activitySoundRaidEnabled: true,
  activitySoundBits: 'cheerbits',
  activitySoundBitsEnabled: true,
  showAllStreamerTabsWhenLoggedOut: false, // Im Basis-Modus (nicht angemeldet) nur Basis-Tabs anzeigen

  // Persistente UI-Zustände (Kategorien, Sortierung, Stream-Player, aktive Ansicht)
  activeMainTab: 'tab-live-watch',
  categoriesSort: 'popular',
  categoriesLayout: 'grid',
  followedSortOrder: 'viewers',
  ambilightEnabled: true,
  inAppStreamMuted: false,
  dualStreamChannel2: 'papaplatte',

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

  // Audio-Ausgang & Soundboard
  audioDeviceId: 'default',
  soundboardAudioDeviceId: 'default',

  // App-Design & Benutzeroberfläche (Vollständig anpassbar!)
  appTheme: 'twitch_violet', // 'twitch_violet' | 'cyberpunk' | 'midnight_oled' | 'emerald_matrix' | 'sunset_flame' | 'royal_gold' | 'ice_blizzard' | 'synthwave' | 'crimson_demon' | 'matrix_hacker' | 'galaxy_nebula' | 'gameboy_nostalgia' | 'custom'
  appPrimaryColor: '#9146ff',
  appAccentColor: '#00f5d4',
  appBgColor: '#090b10',
  appCardColor: '#141824',
  appTextColor: '#f1f5f9',
  appFontFamily: 'Inter', // 'Inter' | 'Poppins' | 'Orbitron' | 'JetBrains Mono'
  appBorderRadius: 14,
  appGlowStrength: 16,
  appBgPattern: 'mesh', // 'mesh' | 'grid' | 'dots' | 'solid' | 'matrix_rain' | 'cyber_aurora' | 'starlight_particles' | 'rgb_gaming_pulse'
  appUiDensity: 'normal', // 'compact' | 'normal' | 'relaxed'
  appGlassEffect: true,
  appAnimSpeed: 'ultra_smooth', // 'ultra_smooth' | 'cyber_snappy' | 'minimal' | 'off'
  appUiSounds: false,
  appUiSoundVolume: 35,
  appRgbBorder: false,
  appRgbMode: 'off', // 'off' | 'prism' | 'accent_breathe' | 'cyber_wave' | 'aurora_edge' | 'sunset_flow'
  appRgbScope: 'accent', // 'accent' | 'cards' | 'full'
  appRgbSpeed: 4, // 1..10
  appRgbIntensity: 65, // 10..100
  appGlassBlur: 16,
  uiDesignMode: 'modern', // 'modern' (Neu, Clean & Minimalist) | 'classic' (Alt)

  // Twitch Chat Design & Features
  chatShowTimestamps: true,
  chatShowBadges: true,
  chatRichEmotes: true,
  chatFontSize: 13,
  chatMessageSoundEnabled: false, // Standardmäßig AUS — kein Piepen bei geschauten Streams (getrennt von UI-Klicktönen!)
  chatHighlightWords: [], // Eigene Highlight-Schlagwörter (z. B. Giveaway, Name)
  chatHighlightSound: false, // Standardmäßig AUS — optionaler Ping-Ton nur bei eigenen Highlights / @Mentions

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
  overlayHeight: 640,

  // --- ECHTZEIT VOICE CHANGER & AUDIO-EFFEKTE ---
  voiceChangerEnabled: false,
  voiceChangerInputDeviceId: 'default', // Mikrofon
  voiceChangerOutputDeviceId: '', // Virtual Cable / Discord (z. B. CABLE Input)
  voiceChangerMonitorDeviceId: 'default', // Kopfhörer / Abhören
  voiceChangerMonitorEnabled: false, // Opt-in prevents audio feedback on virtual mixers.
  voiceChangerMonitorVolume: 75,
  voiceChangerNoiseSuppression: true,
  voiceChangerVoicemeeterMode: false,
  voiceChangerVoicemeeterStrip: 0,
  voiceChangerAiEnabled: false,
  voiceChangerAiModel: 'beatrice-jvs',
  voiceChangerAiSpeaker: 0,
  voiceChangerAiPitchMatch: true,
  voiceChangerMasterVolume: 100,
  voiceChangerPitch: 2.8, // Halbton-Schritte: -12 bis +12
  voiceChangerFormant: 22, // Formant / Resonanz: -100 bis +100
  voiceChangerRobot: 0, // Vocoder / Ring-Modulator: 0 - 100%
  voiceChangerDistortion: 0, // Verzerrung / Overdrive: 0 - 100%
  voiceChangerReverb: 0, // Halleffekt: 0 - 100%
  voiceChangerEcho: 0, // Echo / Delay: 0 - 100%
  voiceChangerNoiseGate: -55, // Sanft / Standardmäßig kein Muting
  voiceChangerEqBass: 2, // Bass-Boost: -12 bis +12 dB
  voiceChangerEqMid: 2,
  voiceChangerEqTreble: 4,
  voiceChangerActivePreset: 'bastighg',
  voiceChangerCustomPresets: [],
  voiceChangerFavorites: [],

  // --- FACE-FILTER STUDIO (SNAPCHAT-STYLE AR & VIDEO FX) + OME.TV KAMERA-FIX + APPS HUB ---
  faceFilterEnabled: false,
  faceFilterId: 'rainbow_puke',
  faceFilterCameraId: '',
  faceFilterMirror: true,
  faceFilterIntensity: 100,
  faceFilterOffsetY: 0,
  faceFilterScale: 100,
  faceFilterBrightness: 100,
  faceFilterContrast: 100,
  faceFilterSaturation: 100,
  faceFilterWarmth: 0, // -40 (cool) .. +40 (warm)
  faceFilterZoom: 100, // 100..160 digital webcam zoom
  faceFilterLookPreset: 'standard',
  faceFilterReactivity: 100,
  faceFilterVoiceReactive: true,
  faceFilterAutoRelease: true,
  faceFilterFavorites: [],
  faceFilterCustomAsset: null, // { url, anchor, name, scale, mode } — persists uploaded PNGs / 200k+ online masks!
  faceFilterLayerStack: false, // true = multi-layer stacking (Warp + 3D UV Mesh + AR Prop simultaneously!)
  faceFilterBgBlurEnabled: false, // 1-click ON/OFF toggle for Studio Bokeh Background Blur
  faceFilterBgBlur: 0, // 0..100 Studio Bokeh / Privacy Background Blur strength
  faceChatControlEnabled: false, // Viewer-triggered !filter / !react in own Twitch chat
  faceChatRole: 'subs_vips_mods', // 'all' | 'subs_vips_mods' | 'mods_only'
  faceChatCooldown: 15,
  faceChatAutoRevertSec: 15,
  workspaceMode: 'default', // 'default' | 'ometv_troll' | 'live_streamer' | 'watch_mode'
  studioMacros: [
    { id: 'macro_giga_troll', name: 'Giga-Troll', icon: '🤡', filterId: 'warp_big_mouth', voicePreset: 'chipmunk', reaction: 'shockwave', soundId: 'airhorn', color: '#f43f5e' },
    { id: 'macro_alien', name: 'Alien Invasion', icon: '👽', filterId: 'warp_alien_head', voicePreset: 'alien', reaction: 'laser', soundId: 'bruh', color: '#22c55e' },
    { id: 'macro_hype', name: 'Hype Overdrive', icon: '🔥', filterId: 'super_saiyan', voicePreset: 'epic', reaction: 'fire', soundId: 'hypetrain', color: '#f97316' },
    { id: 'macro_joker', name: '3D Joker Mode', icon: '🃏', filterId: 'mesh_joker', voicePreset: 'demon', reaction: 'confetti', soundId: 'vineboom', color: '#a855f7' },
    { id: 'macro_vip', name: 'VIP Money Rain', icon: '💸', filterId: 'money_rain', voicePreset: '', reaction: 'money', soundId: 'cash', color: '#eab308' },
    { id: 'macro_panic', name: 'Panic Anonym', icon: '🕵️', filterId: 'pixel_censor', voicePreset: '__stop__', reaction: '', soundId: '__stop__', color: '#38bdf8' }
  ],
  cameraFixEnabled: false,
  activeWebAppId: 'ytmusic',
  customWebApps: []
};

class SettingsManager {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    this.load();
  }

  load() {
    try {
      const candidates = getAllCandidateSettingsPaths();
      let bestParsed = null;
      let usedSourceFile = null;

      // 1. Sort candidates by most recently modified (mtimeMs) so the latest saved settings always win,
      // while still merging any missing arrays/tokens from older backup files!
      const existingCandidates = [];
      for (const candidate of candidates) {
        if (!fs.existsSync(candidate)) continue;
        try {
          const stat = fs.statSync(candidate);
          if (stat.size > 5) {
            existingCandidates.push({ path: candidate, mtimeMs: stat.mtimeMs || 0 });
          }
        } catch (e) {}
      }
      existingCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (const item of existingCandidates) {
        const candidate = item.path;
        try {
          const content = fs.readFileSync(candidate, 'utf-8').trim();
          if (content && content.length > 5) {
            const parsed = JSON.parse(content);
            if (!bestParsed) {
              bestParsed = parsed;
              usedSourceFile = candidate;
            } else {
              // Deep-merge user data from candidate into bestParsed if candidate has valuable user customization
              if (Array.isArray(parsed.joinedChannels) && parsed.joinedChannels.length > (bestParsed.joinedChannels || []).length) {
                bestParsed.joinedChannels = parsed.joinedChannels;
              }
              if (Array.isArray(parsed.favoriteChannels) && parsed.favoriteChannels.length > (bestParsed.favoriteChannels || []).length) {
                bestParsed.favoriteChannels = parsed.favoriteChannels;
              }
              if (Array.isArray(parsed.streamQuickChannels) && parsed.streamQuickChannels.length > (bestParsed.streamQuickChannels || []).length) {
                bestParsed.streamQuickChannels = parsed.streamQuickChannels;
              }
              if (!bestParsed.authOAuthToken && parsed.authOAuthToken) {
                bestParsed.authOAuthToken = parsed.authOAuthToken;
                bestParsed.authClientId = parsed.authClientId;
                bestParsed.authUsername = parsed.authUsername;
                bestParsed.authDisplayName = parsed.authDisplayName;
                bestParsed.authUserId = parsed.authUserId;
                bestParsed.authAvatarUrl = parsed.authAvatarUrl;
              }
              if (Array.isArray(parsed.customSounds) && parsed.customSounds.length > 0 && (!Array.isArray(bestParsed.customSounds) || bestParsed.customSounds.length === 0)) {
                bestParsed.customSounds = parsed.customSounds;
              }
              if (Array.isArray(parsed.voiceChangerCustomPresets) && parsed.voiceChangerCustomPresets.length > 0 && (!Array.isArray(bestParsed.voiceChangerCustomPresets) || bestParsed.voiceChangerCustomPresets.length === 0)) {
                bestParsed.voiceChangerCustomPresets = parsed.voiceChangerCustomPresets;
              }
              if (Array.isArray(parsed.botCommands) && parsed.botCommands.length > 0 && (!Array.isArray(bestParsed.botCommands) || bestParsed.botCommands.length === 0)) {
                bestParsed.botCommands = parsed.botCommands;
              }
              if (Array.isArray(parsed.botTimers) && parsed.botTimers.length > 0 && (!Array.isArray(bestParsed.botTimers) || bestParsed.botTimers.length === 0)) {
                bestParsed.botTimers = parsed.botTimers;
              }
            }
          }
        } catch (e) {}
      }

      // 2. Parse and merge with defaults
      if (bestParsed) {
        this.settings = { ...DEFAULT_SETTINGS, ...bestParsed };

        // Ensure channel is always in joinedChannels and activeChatTab is valid
        const mainCh = String(this.settings.channel || 'crew_sun79').trim().toLowerCase();
        const joined = Array.isArray(this.settings.joinedChannels) ? this.settings.joinedChannels.map((c) => String(c).trim().toLowerCase()).filter(Boolean) : [];
        if (mainCh && !joined.includes(mainCh)) {
          joined.unshift(mainCh);
        }
        this.settings.joinedChannels = Array.from(new Set(joined));

        if (!this.settings.activeChatTab || (this.settings.activeChatTab !== 'all' && !this.settings.joinedChannels.includes(String(this.settings.activeChatTab).toLowerCase()))) {
          this.settings.activeChatTab = this.settings.joinedChannels[0] || 'crew_sun79';
        }

        // Ensure streamQuickChannels has valid default
        if (!Array.isArray(this.settings.streamQuickChannels) || this.settings.streamQuickChannels.length === 0) {
          this.settings.streamQuickChannels = ['crew_sun79', 'montanablack88', 'letshugotv', 'papaplatte', 'filow', 'bastighg', 'eliasn97'];
        }

        if (this.settings.obsHost === 'localhost' || !this.settings.obsHost) {
          this.settings.obsHost = '127.0.0.1';
        }
        if (!this.settings.updateRepo || this.settings.updateRepo === 'bengessert-ui/twitch-chat-tts') {
          this.settings.updateRepo = 'bengessert-ui/streampulse-studio';
        }
        if (bestParsed.obsAutoConnect === undefined || bestParsed.obsAutoConnect === false) {
          this.settings.obsAutoConnect = true;
        }

        // Auto-heal Soundboard & Main audio output device:
        // If soundboardAudioDeviceId was set to virtual cable (same as discordAudioDeviceId), reset to 'default' so streamer always hears local sounds!
        if (this.settings.soundboardAudioDeviceId && this.settings.discordAudioDeviceId && this.settings.soundboardAudioDeviceId === this.settings.discordAudioDeviceId) {
          this.settings.soundboardAudioDeviceId = 'default';
        }
        if (this.settings.audioDeviceId && this.settings.discordAudioDeviceId && this.settings.audioDeviceId === this.settings.discordAudioDeviceId) {
          this.settings.audioDeviceId = 'default';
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

        // Immediately write verified state back to disk & backup
        this.save();
      } else {
        // First run: save defaults
        this.save();
      }
    } catch (err) {
      console.warn('[SettingsManager] Error loading settings:', err.message);
      this.settings = { ...DEFAULT_SETTINGS };
    }
    return this.settings;
  }

  save(newSettings = {}) {
    newSettings=routeProfilePatch(this.settings,newSettings);
    const mergedWatchProfile = newSettings.watchProfile
      ? { ...DEFAULT_SETTINGS.watchProfile, ...(this.settings.watchProfile || {}), ...newSettings.watchProfile }
      : { ...DEFAULT_SETTINGS.watchProfile, ...(this.settings.watchProfile || {}) };
    this.settings = { ...this.settings, ...newSettings, watchProfile: mergedWatchProfile };
    try {
      const dir = path.dirname(SETTINGS_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const jsonStr = JSON.stringify(this.settings, null, 2);

      // Create backup before overwrite if current file is valid
      if (fs.existsSync(SETTINGS_FILE)) {
        try {
          fs.copyFileSync(SETTINGS_FILE, SETTINGS_FILE + '.bak');
          fs.copyFileSync(SETTINGS_FILE, path.join(dir, 'settings.update-safe.json'));
        } catch (e) {}
      }

      // Resilient write with copy & direct-write fallback for Windows file-locking/EPERM
      const writeWithFallback = (targetFile) => {
        try {
          const targetDir = path.dirname(targetFile);
          if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
          const tmp = `${targetFile}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
          fs.writeFileSync(tmp, jsonStr, 'utf-8');
          try {
            fs.renameSync(tmp, targetFile);
          } catch (rErr) {
            // Windows EPERM / lock fallback: copy over and remove tmp
            fs.copyFileSync(tmp, targetFile);
            try { fs.unlinkSync(tmp); } catch (uErr) {}
          }
        } catch (wErr) {
          try { fs.writeFileSync(targetFile, jsonStr, 'utf-8'); } catch (dwErr) {}
        }
      };

      writeWithFallback(SETTINGS_FILE);
      writeWithFallback(path.join(dir, 'settings.update-safe.json'));

      // Mirror to legacy APPDATA folder if different
      if (process.env.APPDATA) {
        try {
          const altDir = path.join(process.env.APPDATA, 'streampulse-studio');
          if (altDir !== dir) {
            writeWithFallback(path.join(altDir, 'settings.json'));
            writeWithFallback(path.join(altDir, 'settings.update-safe.json'));
          }
        } catch (ae) {}
      }

      // Mirror to portable executable folder if running in portable mode
      if (process.env.PORTABLE_EXECUTABLE_DIR && fs.existsSync(process.env.PORTABLE_EXECUTABLE_DIR)) {
        try {
          writeWithFallback(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'settings.json'));
          writeWithFallback(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'settings.update-safe.json'));
          writeWithFallback(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'streampulse-data', 'settings.json'));
        } catch (pe) {}
      }

      // Clean up orphaned tmp files in settings dir
      try {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (file.startsWith('settings.json.tmp.')) {
            try { fs.unlinkSync(path.join(dir, file)); } catch (e) {}
          }
        }
      } catch (cleanErr) {}
    } catch (err) {
      console.error('[SettingsManager] Failed to save settings:', err.message);
    }
    return this.get();
  }

  set(newSettings = {}) {
    return this.save(newSettings);
  }

  get() {
    return effectiveSettings(this.settings);
  }
  getRaw(){return this.settings;}

  getSettingsFilePath() {
    return SETTINGS_FILE;
  }

  getSettingsDir() {
    return getCanonicalSettingsDir();
  }

  reset() {
    this.settings = { ...DEFAULT_SETTINGS };
    this.save({});
    return this.settings;
  }
}

module.exports = new SettingsManager();
