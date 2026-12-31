(function () {
  'use strict';

  const POLL_INTERVAL_MS = 8000;
  const REQUEST_TIMEOUT_MS = 4500;
  const RELEASES_URL = 'https://github.com/bengessert-ui/DeskPulse-Studio/releases/latest';
  const STYLE_ID = 'dp-eco-styles';
  const SIDEBAR_PILL_ID = 'dpEcoSidebarPill';
  const HUB_MOUNT_ID = 'pulseSuiteHubMount';
  const NAV_BADGE_ID = 'dpEcoNavBadge';
  const CARD_CONTAINER_IDS = ['pulseSuiteEcosystemSettings', 'pulseSuiteEcosystemInfo'];
  const ACCENT_SYNC_KEY = 'dp_eco_accent_sync_v1';
  const PROMO_DISMISSED_KEY = 'dp_eco_promo_dismissed';
  const DEFAULT_CHAT_PROMO =
    '⚡ Ich nutze StreamPulse Studio v6.6.0 + DeskPulse Studio (Pulse Suite) — die kostenlose Kombo für Twitch, April KI, Live-Wallpaper & PC-Steuerung! ' +
    RELEASES_URL;

  const SHOWCASE_FEATURES = [
    {
      icon: '🦀',
      title: 'Native Rust Core (~25 MB RAM)',
      desc: 'Ultraleicht, blitzschnell und ressourcenschonend im Hintergrund — volle FPS beim Gaming & Streamen.',
    },
    {
      icon: '🤖',
      title: 'April KI (Hey April & Barge-In)',
      desc: 'One-Shot Sprachassistent mit Echtzeit-Voice-Barge-In, System-Wissen und direkter Stream-Anbindung.',
    },
    {
      icon: '🌌',
      title: '3-Monitor 0-Lag Live Wallpapers',
      desc: '16 GPU-Shader & flüssige Multi-Monitor-Hintergründe mit automatischer Gaming-Pause.',
    },
    {
      icon: '🎨',
      title: '18 Glass Themes & Win11 Styler',
      desc: 'Moderne Glas-Optik, Taskbar-Styling, Smart-Kacheln & dynamischer Live-Accent-Sync zu StreamPulse.',
    },
    {
      icon: '🎛️',
      title: 'Voicemeeter Remote Mixer',
      desc: 'Hardware-nahe Kanal-Pegel, Auto-Audio-Routing & schnelle Presets direkt vom Desktop aus.',
    },
    {
      icon: '📱',
      title: 'Android Companion App',
      desc: 'Auto-Pair im LAN, Fernsteuerung für Stream & PC, Telemetrie-Monitor und Hype-Vibrations-Alerts.',
    },
  ];

  const COMPARISON_ROWS = [
    ['Neural Chat-TTS, Soundboard, Voice Changer & 3D Face-AR', '✅ Enthalten', '✅ Enthalten'],
    ['Live PC-Telemetrie (CPU, RAM, GPU, Volume & Media)', '—', '✅ Echtzeit-Bar im Hub'],
    ['Live Accent-Color Sync (--accent & --primary)', '—', '✅ Automatischer Abgleich'],
    ['OBS Go-Live / Stream-Ende → Gaming-Modus Automation', '—', '✅ Vollautomatisch'],
    ['Raid / Sub / Hype ≥ 75% → April-Popup & Handy-Vibration', '—', '✅ Live auf PC & Android'],
    ['April KI Inline-Chat & „Hey April“ Voice Barge-In', '—', '✅ Direkt steuerbar'],
    ['Twitch Chat-Promo Generator (!pulsesuite)', '✅ Enthalten', '✅ 1-Klick Chat-Post'],
  ];

  function readStorage(key, fallback) {
    try {
      const val = window.localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {}
  }

  const state = {
    lastStatus: null,
    hasLoaded: false,
    inFlight: false,
    rechecking: false,
    busyAction: '',
    aprilPrompt: '',
    aprilReply: '',
    aprilError: '',
    aprilBusy: false,
    microStatus: '',
    microTone: 'neutral',
    accentSyncEnabled: readStorage(ACCENT_SYNC_KEY, '0') === '1',
    accentApplied: false,
    origAccent: '',
    origPrimary: '',
    automations: {
      loaded: false,
      unavailable: false,
      savingKey: '',
      obsAutoGaming: false,
      obsRestoreGaming: false,
      hypeReaction: false,
      msg: '',
      tone: 'neutral',
    },
    chatPromo: {
      text: DEFAULT_CHAT_PROMO,
      busy: false,
      msg: '',
      tone: 'neutral',
    },
    pollTimer: null,
  };

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      @keyframes dpEcoBeam {
        0% { background-position: 0% 50%; opacity: 0.72; }
        50% { background-position: 100% 50%; opacity: 1; }
        100% { background-position: 0% 50%; opacity: 0.72; }
      }
      @keyframes dpEcoPulseGlow {
        0%, 100% { box-shadow: 0 0 10px rgba(139, 92, 246, 0.45), 0 0 22px rgba(0, 245, 212, 0.25); transform: scale(1); }
        50% { box-shadow: 0 0 18px rgba(0, 245, 212, 0.7), 0 0 32px rgba(139, 92, 246, 0.45); transform: scale(1.06); }
      }

      /* Sidebar Pill (both live status & dismissible discovery banner) */
      .dp-eco-sidebar-pill {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin: 8px 10px 4px;
        padding: 7px 9px;
        border-radius: 10px;
        border: 1px solid rgba(139, 92, 246, 0.38);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.18), rgba(0, 245, 212, 0.09));
        backdrop-filter: blur(10px);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        transition: border-color 0.2s ease, background 0.2s ease, transform 0.15s ease;
      }
      .dp-eco-sidebar-pill.is-visible { display: flex; }
      .dp-eco-sidebar-pill.is-promo {
        border-color: rgba(0, 245, 212, 0.36);
        background: linear-gradient(135deg, rgba(0, 245, 212, 0.12), rgba(139, 92, 246, 0.22));
      }
      .dp-eco-sidebar-pill:hover {
        border-color: rgba(0, 245, 212, 0.58);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.26), rgba(0, 245, 212, 0.16));
      }
      .dp-eco-pill-main {
        flex: 1;
        min-width: 0;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 0;
        margin: 0;
        border: 0;
        background: transparent;
        color: var(--text-main, #f1f5f9);
        font: inherit;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        text-align: left;
      }
      .dp-eco-pill-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dp-eco-pill-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        flex: 0 0 7px;
        background: rgba(148, 163, 184, 0.65);
        box-shadow: 0 0 0 2px rgba(148, 163, 184, 0.14);
      }
      .dp-eco-pill-dot.is-running {
        background: #22c55e;
        box-shadow: 0 0 8px rgba(34, 197, 94, 0.8), 0 0 0 2px rgba(34, 197, 94, 0.2);
      }
      .dp-eco-pill-mini-btn {
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 22px;
        padding: 0;
        border-radius: 7px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(15, 23, 42, 0.48);
        color: var(--text-main, #f8fafc);
        font-size: 11px;
        line-height: 1;
        cursor: pointer;
        transition: border-color 0.18s ease, background 0.18s ease;
      }
      .dp-eco-pill-mini-btn:hover {
        border-color: rgba(0, 245, 212, 0.6);
        background: rgba(0, 245, 212, 0.16);
      }
      .dp-eco-pill-mini-btn.is-active {
        border-color: rgba(34, 197, 94, 0.65);
        background: rgba(34, 197, 94, 0.22);
      }
      .dp-eco-pill-dismiss {
        border-color: transparent;
        background: transparent;
        color: var(--text-muted, #94a3b8);
        width: 18px;
        height: 18px;
        font-size: 11px;
      }
      .dp-eco-pill-dismiss:hover {
        color: #fff;
        background: rgba(255, 255, 255, 0.12);
        border-color: transparent;
      }
      .sidebar.collapsed .dp-eco-sidebar-pill {
        justify-content: center;
        padding: 7px 6px;
        margin: 8px 6px 4px;
      }
      .sidebar.collapsed .dp-eco-pill-label,
      .sidebar.collapsed .dp-eco-pill-mini-btn {
        display: none;
      }

      /* Shared Cards & Buttons */
      .dp-eco-card {
        position: relative;
        margin-top: 16px;
        padding: 18px 20px;
        border-radius: var(--app-card-radius, 14px);
        border: 1px solid rgba(139, 92, 246, 0.32);
        background:
          radial-gradient(circle at top right, rgba(0, 245, 212, 0.09), transparent 45%),
          radial-gradient(circle at bottom left, rgba(145, 70, 255, 0.13), transparent 52%),
          var(--bg-card, rgba(22, 27, 41, 0.92));
        backdrop-filter: blur(14px);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.24);
        color: var(--text-main, #f1f5f9);
      }
      .dp-eco-card.dp-eco-promo {
        border-color: rgba(0, 245, 212, 0.26);
        background:
          radial-gradient(circle at top right, rgba(145, 70, 255, 0.16), transparent 48%),
          radial-gradient(circle at bottom left, rgba(0, 194, 168, 0.11), transparent 52%),
          var(--bg-card, rgba(22, 27, 41, 0.88));
      }
      .dp-eco-card.dp-eco-compact {
        padding: 14px 18px;
      }
      .dp-eco-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .dp-eco-title-wrap { min-width: 200px; flex: 1; }
      .dp-eco-title {
        margin: 0;
        font-size: 15.5px;
        font-weight: 800;
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--text-main, #f8fafc);
      }
      .dp-eco-subtitle {
        margin: 5px 0 0;
        font-size: 12.5px;
        line-height: 1.5;
        color: var(--text-muted, #94a3b8);
      }
      .dp-eco-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: rgba(15, 23, 42, 0.55);
        color: var(--text-main, #e2e8f0);
        white-space: nowrap;
      }
      .dp-eco-badge.is-connected {
        border-color: rgba(34, 197, 94, 0.5);
        background: rgba(34, 197, 94, 0.16);
        color: #86efac;
      }
      .dp-eco-badge.is-ready {
        border-color: rgba(139, 92, 246, 0.5);
        background: rgba(139, 92, 246, 0.18);
        color: #ddd6fe;
      }
      .dp-eco-badge.is-promo {
        border-color: rgba(0, 245, 212, 0.45);
        background: rgba(0, 245, 212, 0.12);
        color: #5eead4;
      }
      .dp-eco-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
        margin-top: 12px;
      }
      .dp-eco-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        border: 1px solid var(--border-color, rgba(255, 255, 255, 0.1));
        background: rgba(9, 11, 16, 0.45);
        color: var(--text-main, #e2e8f0);
      }
      .dp-eco-chip.is-on {
        border-color: rgba(0, 245, 212, 0.42);
        color: #5eead4;
      }
      .dp-eco-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 12px;
      }
      .dp-eco-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 8px 13px;
        border-radius: 9px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(15, 23, 42, 0.65);
        color: var(--text-main, #f8fafc);
        font: inherit;
        font-size: 12.5px;
        font-weight: 700;
        text-decoration: none;
        cursor: pointer;
        transition: transform 0.12s ease, border-color 0.18s ease, background 0.18s ease, opacity 0.18s ease;
      }
      .dp-eco-btn:hover:not(:disabled) {
        transform: translateY(-1px);
        border-color: rgba(0, 245, 212, 0.55);
        background: rgba(0, 245, 212, 0.14);
      }
      .dp-eco-btn:disabled { opacity: 0.6; cursor: wait; }
      .dp-eco-btn-primary {
        border-color: rgba(145, 70, 255, 0.6);
        background: linear-gradient(135deg, rgba(145, 70, 255, 0.88), rgba(0, 194, 168, 0.8));
        color: #ffffff;
      }
      .dp-eco-btn-primary:hover:not(:disabled) {
        border-color: rgba(0, 245, 212, 0.85);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.98), rgba(0, 245, 212, 0.9));
      }
      .dp-eco-btn-active {
        border-color: rgba(34, 197, 94, 0.55);
        background: rgba(34, 197, 94, 0.2);
        color: #bbf7d0;
      }
      .dp-eco-btn-sm { padding: 6px 10px; font-size: 12px; }
      .dp-eco-btn-lg { padding: 11px 20px; font-size: 14px; border-radius: 11px; }

      /* Hub Container & Animated Dual-App Hero */
      .dp-eco-hub {
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding-bottom: 24px;
      }
      .dp-eco-hub .dp-eco-card { margin-top: 0; }
      .dp-eco-hero {
        position: relative;
        overflow: hidden;
        padding: 24px 26px;
        border-radius: var(--app-card-radius, 16px);
        border: 1px solid rgba(139, 92, 246, 0.42);
        background:
          radial-gradient(ellipse at 18% 20%, rgba(145, 70, 255, 0.26), transparent 52%),
          radial-gradient(ellipse at 82% 80%, rgba(0, 245, 212, 0.18), transparent 50%),
          linear-gradient(160deg, rgba(15, 23, 42, 0.92), rgba(22, 27, 41, 0.96));
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.34);
      }
      .dp-eco-hero-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 18px;
      }
      .dp-eco-hero-eyebrow {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--accent, #00f5d4);
      }
      .dp-eco-dual {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 18px;
        flex-wrap: wrap;
        margin: 4px 0 14px;
      }
      .dp-eco-app-node {
        display: flex;
        align-items: center;
        gap: 11px;
        padding: 12px 18px;
        border-radius: 14px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(9, 11, 16, 0.56);
        backdrop-filter: blur(10px);
        min-width: 215px;
      }
      .dp-eco-app-node.is-sp { border-color: rgba(145, 70, 255, 0.55); }
      .dp-eco-app-node.is-dp { border-color: rgba(0, 245, 212, 0.5); }
      .dp-eco-app-node-icon {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 20px;
        background: linear-gradient(135deg, rgba(145, 70, 255, 0.28), rgba(0, 245, 212, 0.2));
        border: 1px solid rgba(255, 255, 255, 0.14);
      }
      .dp-eco-app-node-title { font-size: 14.5px; font-weight: 800; color: #f8fafc; }
      .dp-eco-app-node-sub { font-size: 11.5px; color: var(--text-muted, #94a3b8); }
      .dp-eco-beam-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 120px;
        flex: 0 1 170px;
      }
      .dp-eco-beam-line {
        flex: 1;
        height: 4px;
        border-radius: 999px;
        background: linear-gradient(90deg, #9146ff, #00f5d4, #8b5cf6, #00f5d4);
        background-size: 260% 100%;
        animation: dpEcoBeam 2.4s linear infinite;
        box-shadow: 0 0 14px rgba(0, 245, 212, 0.45);
      }
      .dp-eco-beam-node {
        width: 32px;
        height: 32px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 15px;
        color: #ffffff;
        background: linear-gradient(135deg, #9146ff, #00c2a8);
        animation: dpEcoPulseGlow 2.4s ease-in-out infinite;
      }
      .dp-eco-hero-desc {
        text-align: center;
        margin: 0 auto;
        max-width: 720px;
        font-size: 13px;
        line-height: 1.55;
        color: var(--text-muted, #cbd5e1);
      }

      /* Live PC Telemetry Bar */
      .dp-eco-kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
        gap: 10px;
      }
      .dp-eco-kpi {
        padding: 12px 14px;
        border-radius: 12px;
        border: 1px solid rgba(255, 255, 255, 0.09);
        background: rgba(9, 11, 16, 0.46);
        backdrop-filter: blur(8px);
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }
      .dp-eco-kpi-wide { grid-column: span 2; }
      .dp-eco-kpi-label {
        font-size: 11px;
        font-weight: 700;
        color: var(--text-muted, #94a3b8);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .dp-eco-kpi-val {
        font-size: 17px;
        font-weight: 800;
        color: #f8fafc;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dp-eco-kpi-sub {
        font-size: 11px;
        color: var(--text-muted, #94a3b8);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      /* Two-Column Grid for Hub Panels */
      .dp-eco-grid-2 {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
        gap: 16px;
      }

      /* Toggle Switch Rows (Accent Sync & Automations) */
      .dp-eco-toggle-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin-top: 12px;
      }
      .dp-eco-toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 11px 13px;
        border-radius: 11px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: rgba(9, 11, 16, 0.42);
        cursor: pointer;
        transition: border-color 0.18s ease, background 0.18s ease;
      }
      .dp-eco-toggle-row:hover {
        border-color: rgba(0, 245, 212, 0.35);
        background: rgba(15, 23, 42, 0.62);
      }
      .dp-eco-toggle-text { min-width: 0; flex: 1; }
      .dp-eco-toggle-title { font-size: 13px; font-weight: 700; color: var(--text-main, #f8fafc); }
      .dp-eco-toggle-sub { font-size: 11.5px; color: var(--text-muted, #94a3b8); margin-top: 2px; }
      .dp-eco-switch {
        position: relative;
        width: 42px;
        height: 24px;
        flex: 0 0 42px;
      }
      .dp-eco-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
      .dp-eco-switch-slider {
        position: absolute;
        inset: 0;
        border-radius: 999px;
        background: rgba(100, 116, 139, 0.45);
        border: 1px solid rgba(255, 255, 255, 0.14);
        transition: background 0.2s ease, border-color 0.2s ease;
      }
      .dp-eco-switch-slider::before {
        content: '';
        position: absolute;
        width: 18px;
        height: 18px;
        left: 2px;
        top: 2px;
        border-radius: 999px;
        background: #f8fafc;
        transition: transform 0.2s ease;
      }
      .dp-eco-switch input:checked + .dp-eco-switch-slider {
        background: linear-gradient(135deg, var(--primary, #9146ff), var(--accent, #00f5d4));
        border-color: rgba(0, 245, 212, 0.6);
      }
      .dp-eco-switch input:checked + .dp-eco-switch-slider::before { transform: translateX(18px); }
      .dp-eco-swatch {
        display: inline-block;
        width: 14px;
        height: 14px;
        border-radius: 999px;
        vertical-align: -2px;
        margin-right: 4px;
        border: 1px solid rgba(255, 255, 255, 0.35);
      }

      /* Media Quick-Deck, Inputs, Replies */
      .dp-eco-media-group {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 3px;
        border-radius: 10px;
        background: rgba(9, 11, 16, 0.5);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .dp-eco-april {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
      }
      .dp-eco-april-input,
      .dp-eco-promo-input {
        width: 100%;
        padding: 9px 12px;
        border-radius: 9px;
        border: 1px solid var(--border-color, rgba(255, 255, 255, 0.14));
        background: var(--bg-input, #0d1018);
        color: var(--text-main, #f1f5f9);
        font: inherit;
        font-size: 12.5px;
        outline: none;
        box-sizing: border-box;
      }
      .dp-eco-april-input { flex: 1; min-width: 190px; width: auto; }
      .dp-eco-promo-input { min-height: 68px; resize: vertical; margin-top: 10px; line-height: 1.45; }
      .dp-eco-april-input:focus,
      .dp-eco-promo-input:focus {
        border-color: rgba(0, 245, 212, 0.65);
        box-shadow: 0 0 0 2px rgba(0, 245, 212, 0.16);
      }
      .dp-eco-reply {
        width: 100%;
        margin-top: 8px;
        padding: 10px 12px;
        border-radius: 9px;
        border: 1px solid rgba(139, 92, 246, 0.32);
        background: rgba(139, 92, 246, 0.11);
        color: var(--text-main, #e2e8f0);
        font-size: 12.5px;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .dp-eco-reply.is-error {
        border-color: rgba(248, 113, 113, 0.45);
        background: rgba(248, 113, 113, 0.1);
        color: #fecaca;
      }
      .dp-eco-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 10px;
      }
      .dp-eco-note {
        margin: 0;
        font-size: 11.5px;
        color: var(--text-muted, #94a3b8);
        font-style: italic;
      }
      .dp-eco-micro {
        font-size: 11.5px;
        font-weight: 600;
        color: var(--text-muted, #94a3b8);
      }
      .dp-eco-micro.is-ok { color: #6ee7b7; }
      .dp-eco-micro.is-err { color: #fca5a5; }

      /* Cross-Promo Showcase (when DeskPulse is NOT installed) */
      .dp-eco-showcase-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
        gap: 12px;
      }
      .dp-eco-feature-card {
        padding: 16px 17px;
        border-radius: 13px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background:
          linear-gradient(155deg, rgba(139, 92, 246, 0.12), rgba(0, 245, 212, 0.05)),
          rgba(15, 23, 42, 0.64);
        backdrop-filter: blur(12px);
        transition: transform 0.18s ease, border-color 0.2s ease, box-shadow 0.2s ease;
      }
      .dp-eco-feature-card:hover {
        transform: translateY(-3px);
        border-color: rgba(0, 245, 212, 0.45);
        box-shadow: 0 12px 26px rgba(0, 0, 0, 0.3);
      }
      .dp-eco-feature-icon { font-size: 24px; margin-bottom: 8px; }
      .dp-eco-feature-title { font-size: 13.5px; font-weight: 800; color: #f8fafc; margin: 0 0 5px; }
      .dp-eco-feature-desc { font-size: 12px; line-height: 1.5; color: var(--text-muted, #94a3b8); margin: 0; }
      .dp-eco-table-wrap { overflow-x: auto; margin-top: 12px; }
      .dp-eco-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
      }
      .dp-eco-table th,
      .dp-eco-table td {
        padding: 10px 12px;
        text-align: left;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .dp-eco-table th {
        font-size: 11.5px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-muted, #94a3b8);
        font-weight: 800;
      }
      .dp-eco-table td:nth-child(2) { color: #cbd5e1; white-space: nowrap; }
      .dp-eco-table td:nth-child(3) { color: #5eead4; font-weight: 700; white-space: nowrap; }
      .dp-eco-cta-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        flex-wrap: wrap;
        padding: 18px 20px;
      }

      @media (max-width: 720px) {
        .dp-eco-kpi-wide { grid-column: span 1; }
        .dp-eco-beam-wrap { display: none; }
      }
    `;
    document.head.appendChild(style);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toFiniteNum(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function isSafeCssColor(color) {
    if (typeof color !== 'string') return false;
    const trimmed = color.trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) || /^rgba?\(\s*[\d.\s,%]+\)$/.test(trimmed);
  }

  function notify(msg, tone) {
    state.microStatus = msg || '';
    state.microTone = tone || 'neutral';
    if (typeof window.showToast === 'function' && msg) {
      const color = tone === 'ok' ? '#00c2a8' : tone === 'err' ? '#ef4444' : '#8b5cf6';
      try {
        window.showToast(msg, color);
      } catch (_) {}
    }
    updateMicroLabels();
  }

  function updateMicroLabels() {
    document.querySelectorAll('.dp-eco-micro[data-dp-micro="global"]').forEach((el) => {
      el.textContent = state.microStatus;
      el.className = 'dp-eco-micro' + (state.microTone === 'ok' ? ' is-ok' : state.microTone === 'err' ? ' is-err' : '');
    });
  }

  function fetchJson(url, options) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    const opts = Object.assign({ cache: 'no-store' }, options || {});
    if (controller) opts.signal = controller.signal;
    return fetch(url, opts)
      .then(async (res) => {
        let data = null;
        try {
          data = await res.json();
        } catch (_) {
          data = null;
        }
        return { ok: res.ok, status: res.status, data };
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  }

  function emptyStatus() {
    return {
      installed: false,
      running: false,
      version: '',
      gaming: null,
      cleanDesktop: null,
      theme: '',
      accentColor: '',
      cpu: null,
      ram: null,
      gpuLoad: null,
      gpuTemp: null,
      volume: null,
      mediaTitle: '',
      mediaArtist: '',
    };
  }

  function normalizeStatus(raw) {
    if (!raw || typeof raw !== 'object') return emptyStatus();
    const nested = raw.state || raw.live || raw.pc || raw.status || {};
    const src = typeof nested === 'object' && nested !== null ? nested : {};
    const tel = (raw.telemetry && typeof raw.telemetry === 'object' ? raw.telemetry : src.telemetry) || {};
    const media = (raw.media && typeof raw.media === 'object' ? raw.media : src.media) || {};
    const audio = (raw.audio && typeof raw.audio === 'object' ? raw.audio : src.audio) || {};
    const design = (raw.design && typeof raw.design === 'object' ? raw.design : src.design) || {};

    const installed = raw.installed === true;
    const running = installed && (raw.running === true || src.running === true);
    const version = String(raw.version || src.version || '').trim().replace(/^v/i, '');

    let gaming = null;
    const gCandidates = [raw.gamingMode, raw.gaming_mode, raw.gaming, src.gamingMode, src.gaming_mode, src.gaming];
    for (let i = 0; i < gCandidates.length; i++) {
      if (typeof gCandidates[i] === 'boolean') {
        gaming = gCandidates[i];
        break;
      }
    }

    let cleanDesktop = null;
    const cCandidates = [
      raw.cleanDesktop,
      raw.clean_desktop,
      raw.desktopClean,
      raw.desktop_clean,
      src.cleanDesktop,
      src.clean_desktop,
      src.desktopClean,
      src.desktop_clean,
    ];
    for (let i = 0; i < cCandidates.length; i++) {
      if (typeof cCandidates[i] === 'boolean') {
        cleanDesktop = cCandidates[i];
        break;
      }
    }
    if (cleanDesktop === null) {
      if (typeof raw.fencesVisible === 'boolean') cleanDesktop = !raw.fencesVisible;
      else if (typeof src.fencesVisible === 'boolean') cleanDesktop = !src.fencesVisible;
      else {
        const modeStr = String(raw.desktopMode || raw.desktop_mode || src.desktopMode || src.desktop_mode || '').toLowerCase();
        if (modeStr.includes('clean')) cleanDesktop = true;
        else if (modeStr.includes('tile') || modeStr.includes('kachel') || modeStr.includes('grid')) cleanDesktop = false;
      }
    }

    const theme = String(raw.theme || raw.themeId || design.themeId || src.theme || '').trim();
    const rawAccent = String(raw.accentColor || raw.accent_color || design.accentColor || src.accentColor || '').trim();
    const accentColor = isSafeCssColor(rawAccent) ? rawAccent : '';

    return {
      installed,
      running,
      version,
      gaming,
      cleanDesktop,
      theme,
      accentColor,
      cpu: toFiniteNum(raw.cpu ?? tel.cpu ?? tel.cpuUsage ?? tel.cpuLoad),
      ram: toFiniteNum(raw.ram ?? tel.ram ?? tel.ramUsage ?? tel.ramPercent),
      gpuLoad: toFiniteNum(raw.gpuLoad ?? tel.gpuLoad ?? tel.gpuUsage ?? tel.gpu),
      gpuTemp: toFiniteNum(raw.gpuTemp ?? tel.gpuTemp ?? tel.gpuTemperature),
      volume: toFiniteNum(raw.volume ?? audio.volume ?? tel.volume),
      mediaTitle: String(raw.mediaTitle ?? media.title ?? tel.mediaTitle ?? '').trim(),
      mediaArtist: String(raw.mediaArtist ?? media.artist ?? tel.mediaArtist ?? '').trim(),
    };
  }

  /* ---------- Live Accent-Color Sync ---------- */
  function captureOriginalAccentColors() {
    const rootStyle = document.documentElement.style;
    state.origAccent = rootStyle.getPropertyValue('--accent');
    state.origPrimary = rootStyle.getPropertyValue('--primary');
  }

  function restoreOriginalAccentColors() {
    if (!state.accentApplied) return;
    const rootStyle = document.documentElement.style;
    if (state.origAccent && state.origAccent.trim()) {
      rootStyle.setProperty('--accent', state.origAccent);
    } else {
      rootStyle.removeProperty('--accent');
    }
    if (state.origPrimary && state.origPrimary.trim()) {
      rootStyle.setProperty('--primary', state.origPrimary);
    } else {
      rootStyle.removeProperty('--primary');
    }
    state.accentApplied = false;
  }

  function syncAccentColor(st) {
    if (!state.accentSyncEnabled) {
      restoreOriginalAccentColors();
      return;
    }
    const color = st && st.installed && st.running ? st.accentColor : '';
    if (!color || !isSafeCssColor(color)) return;
    if (!state.accentApplied) {
      captureOriginalAccentColors();
      state.accentApplied = true;
    }
    document.documentElement.style.setProperty('--accent', color);
    document.documentElement.style.setProperty('--primary', color);
  }

  function setAccentSync(enabled) {
    state.accentSyncEnabled = !!enabled;
    writeStorage(ACCENT_SYNC_KEY, state.accentSyncEnabled ? '1' : '0');
    if (state.accentSyncEnabled) {
      syncAccentColor(state.lastStatus);
      const hasColor = state.lastStatus && state.lastStatus.accentColor;
      notify(
        hasColor
          ? '🎨 Live Accent-Sync aktiv (' + state.lastStatus.accentColor + ')'
          : '🎨 Live Accent-Sync aktiviert — wartet auf DeskPulse-Farbe',
        'ok'
      );
    } else {
      restoreOriginalAccentColors();
      notify('🎨 Original-Farben wiederhergestellt', 'ok');
    }
    renderAll(true);
  }

  /* ---------- Tab Navigation Helper ---------- */
  function openPulseSuiteTab() {
    const navBtn = document.getElementById('navBtnPulseSuite');
    if (navBtn) {
      navBtn.click();
      return;
    }
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    const pane = document.getElementById('tab-pulse-suite');
    if (pane) pane.classList.add('active');
  }

  /* ---------- Nav Badge ---------- */
  function updateNavBadge(st) {
    const badge = document.getElementById(NAV_BADGE_ID);
    if (!badge) return;
    if (st && st.installed && st.running) {
      badge.textContent = 'LIVE';
      badge.style.background = 'rgba(34, 197, 94, 0.28)';
      badge.style.color = '#86efac';
    } else if (st && st.installed) {
      badge.textContent = 'BEREIT';
      badge.style.background = 'rgba(139, 92, 246, 0.34)';
      badge.style.color = '#e9d5ff';
    } else {
      badge.textContent = 'PRO';
      badge.style.background = 'rgba(0, 245, 212, 0.22)';
      badge.style.color = '#5eead4';
    }
  }

  /* ---------- Sidebar Pill / Dismissible Discovery Banner ---------- */
  function ensureSidebarPill() {
    let pill = document.getElementById(SIDEBAR_PILL_ID);
    if (pill) return pill;
    const footer = document.querySelector('.sidebar-footer');
    if (!footer || !footer.parentNode) return null;

    pill = document.createElement('div');
    pill.id = SIDEBAR_PILL_ID;
    pill.className = 'dp-eco-sidebar-pill';
    pill.setAttribute('role', 'region');
    pill.setAttribute('aria-label', 'DeskPulse Studio Schnellzugriff');

    pill.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dp-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-dp-action');
      if (action === 'open_hub') {
        openPulseSuiteTab();
      } else if (action === 'dismiss_promo') {
        e.stopPropagation();
        writeStorage(PROMO_DISMISSED_KEY, '1');
        renderSidebarPill(state.lastStatus);
      } else if (action === 'launch') {
        triggerLaunch();
      } else if (action === 'toggle_gaming') {
        e.stopPropagation();
        triggerAction('toggle_gaming');
      }
    });

    footer.parentNode.insertBefore(pill, footer);
    return pill;
  }

  function renderSidebarPill(st) {
    const pill = ensureSidebarPill();
    if (!pill) return;

    if (st && st.installed) {
      pill.classList.remove('is-promo');
      pill.classList.add('is-visible');
      pill.style.display = '';
      if (pill.dataset.dpMode !== 'installed') {
        pill.dataset.dpMode = 'installed';
        pill.innerHTML =
          '<button type="button" class="dp-eco-pill-main" data-dp-action="launch" title="DeskPulse Studio öffnen/fokussieren">' +
          '<span class="dp-eco-pill-dot" aria-hidden="true"></span>' +
          '<span class="dp-eco-pill-label">⚡ DeskPulse</span>' +
          '</button>' +
          '<button type="button" class="dp-eco-pill-mini-btn" data-dp-action="toggle_gaming" title="Gaming-Modus umschalten" aria-label="Gaming-Modus umschalten">🎮</button>';
      }
      const dot = pill.querySelector('.dp-eco-pill-dot');
      const gamingBtn = pill.querySelector('[data-dp-action="toggle_gaming"]');
      if (dot) dot.classList.toggle('is-running', st.running);
      if (gamingBtn) {
        gamingBtn.style.display = st.running ? 'inline-flex' : 'none';
        gamingBtn.classList.toggle('is-active', st.gaming === true);
        gamingBtn.title = st.gaming === true ? 'Gaming-Modus: AN (klicken zum Umschalten)' : 'Gaming-Modus umschalten';
      }
      return;
    }

    // NOT installed: show dismissible discovery banner unless dismissed
    if (readStorage(PROMO_DISMISSED_KEY, '0') === '1') {
      pill.classList.remove('is-visible');
      pill.style.display = 'none';
      return;
    }

    pill.classList.add('is-promo', 'is-visible');
    pill.style.display = '';
    if (pill.dataset.dpMode !== 'promo') {
      pill.dataset.dpMode = 'promo';
      pill.innerHTML =
        '<button type="button" class="dp-eco-pill-main" data-dp-action="open_hub" title="DeskPulse Studio entdecken">' +
        '<span class="dp-eco-pill-label">⚡ Kostenloses PC-Upgrade: DeskPulse Studio</span>' +
        '</button>' +
        '<button type="button" class="dp-eco-pill-mini-btn dp-eco-pill-dismiss" data-dp-action="dismiss_promo" title="Hinweis ausblenden" aria-label="Hinweis ausblenden">✕</button>';
    }
  }

  /* ---------- HTML Builders ---------- */
  function buildHeroHtml(st) {
    const installed = !!(st && st.installed);
    const running = installed && st.running;
    const badgeClass = running ? 'is-connected' : installed ? 'is-ready' : 'is-promo';
    const badgeText = running
      ? '✅ Pulse Suite · LIVE verbunden'
      : installed
        ? '🟣 DeskPulse installiert · Bereit'
        : '✨ Kostenloses Windows-11 Upgrade';

    return (
      '<section class="dp-eco-hero">' +
      '  <div class="dp-eco-hero-top">' +
      '    <span class="dp-eco-hero-eyebrow">⚡ PULSE SUITE ÖKOSYSTEM</span>' +
      '    <span class="dp-eco-badge ' + badgeClass + '">' + badgeText + '</span>' +
      '  </div>' +
      '  <div class="dp-eco-dual">' +
      '    <div class="dp-eco-app-node is-sp">' +
      '      <span class="dp-eco-app-node-icon">🎙️</span>' +
      '      <div>' +
      '        <div class="dp-eco-app-node-title">StreamPulse Studio v6.6.0</div>' +
      '        <div class="dp-eco-app-node-sub">Twitch · TTS · Voice · Face-AR</div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="dp-eco-beam-wrap" aria-hidden="true">' +
      '      <div class="dp-eco-beam-line"></div>' +
      '      <span class="dp-eco-beam-node">⇄</span>' +
      '      <div class="dp-eco-beam-line"></div>' +
      '    </div>' +
      '    <div class="dp-eco-app-node is-dp">' +
      '      <span class="dp-eco-app-node-icon">🖥️</span>' +
      '      <div>' +
      '        <div class="dp-eco-app-node-title">DeskPulse Studio' + (running && st.version ? ' v' + escapeHtml(st.version) : '') + '</div>' +
      '        <div class="dp-eco-app-node-sub">Rust Core · April KI · Wallpaper</div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '  <p class="dp-eco-hero-desc">' +
      (installed
        ? 'Beide Apps arbeiten als vernetzte Pulse Suite in Echtzeit zusammen — Telemetrie, Design-Sync, Stream-Automationen, April KI &amp; Mediensteuerung an einem Ort.'
        : 'Schalte mit dem kostenlosen DeskPulse Studio die volle Pulse Suite frei: Live-PC-Telemetrie, April KI, 0-Lag-Wallpaper, OBS-Automationen &amp; Android-App.') +
      '  </p>' +
      '</section>'
    );
  }

  function buildTelemetryHtml(st) {
    const cpuTxt = st.cpu !== null ? Math.round(st.cpu) + ' %' : '—';
    const ramTxt = st.ram !== null ? Math.round(st.ram) + ' %' : '—';
    const gpuLoadTxt = st.gpuLoad !== null ? Math.round(st.gpuLoad) + ' %' : '—';
    const gpuTempTxt = st.gpuTemp !== null ? Math.round(st.gpuTemp) + ' °C' : '—';
    const volTxt = st.volume !== null ? Math.round(st.volume) + ' %' : '—';
    const trackTitle = st.mediaTitle || (st.running ? 'Nichts aktiv' : 'Offline');
    const trackArtist = st.mediaArtist || (st.running ? 'Media-Player' : 'DeskPulse starten');

    return (
      '<section class="dp-eco-card">' +
      '  <div class="dp-eco-header" style="margin-bottom:12px;">' +
      '    <h3 class="dp-eco-title">📊 Live-PC-Telemetrie</h3>' +
      '    <div class="dp-eco-chips" style="margin-top:0;">' +
      (st.gaming !== null
        ? '<span class="dp-eco-chip ' + (st.gaming ? 'is-on' : '') + '">🎮 Gaming: ' + (st.gaming ? 'AN' : 'AUS') + '</span>'
        : '') +
      (st.cleanDesktop !== null
        ? '<span class="dp-eco-chip ' + (st.cleanDesktop ? 'is-on' : '') + '">✨ Desktop: ' + (st.cleanDesktop ? 'Clean' : 'Kacheln') + '</span>'
        : '') +
      (st.theme ? '<span class="dp-eco-chip">🎨 ' + escapeHtml(st.theme) + '</span>' : '') +
      '    </div>' +
      '  </div>' +
      '  <div class="dp-eco-kpi-grid">' +
      '    <div class="dp-eco-kpi"><span class="dp-eco-kpi-label">CPU</span><span class="dp-eco-kpi-val">' + escapeHtml(cpuTxt) + '</span></div>' +
      '    <div class="dp-eco-kpi"><span class="dp-eco-kpi-label">RAM</span><span class="dp-eco-kpi-val">' + escapeHtml(ramTxt) + '</span></div>' +
      '    <div class="dp-eco-kpi"><span class="dp-eco-kpi-label">GPU Last</span><span class="dp-eco-kpi-val">' + escapeHtml(gpuLoadTxt) + '</span></div>' +
      '    <div class="dp-eco-kpi"><span class="dp-eco-kpi-label">GPU Temp</span><span class="dp-eco-kpi-val">' + escapeHtml(gpuTempTxt) + '</span></div>' +
      '    <div class="dp-eco-kpi"><span class="dp-eco-kpi-label">Lautstärke</span><span class="dp-eco-kpi-val">' + escapeHtml(volTxt) + '</span></div>' +
      '    <div class="dp-eco-kpi dp-eco-kpi-wide"><span class="dp-eco-kpi-label">Now Playing</span><span class="dp-eco-kpi-val" style="font-size:14px;">' + escapeHtml(trackTitle) + '</span><span class="dp-eco-kpi-sub">' + escapeHtml(trackArtist) + '</span></div>' +
      '  </div>' +
      '</section>'
    );
  }

  function buildAutomationsHtml() {
    const a = state.automations;
    const rows = [
      {
        key: 'obsAutoGaming',
        title: '🎬 OBS Go-Live → DeskPulse Gaming-Modus AN',
        sub: 'Aktiviert automatisch maximale PC-Performance beim Start deines Streams.',
      },
      {
        key: 'obsRestoreGaming',
        title: '🔄 OBS Stream-Ende → Gaming-Modus AUS',
        sub: 'Stellt deinen normalen Desktop & Wallpaper nach dem Stream wieder her.',
      },
      {
        key: 'hypeReaction',
        title: '🔥 Raid / Sub / Hype ≥ 75% → DeskPulse April-Popup & Handy-Vibration',
        sub: 'Löst sofort eine visuelle April-Reaktion und Feedback in der Android-App aus.',
      },
    ];

    const listHtml = rows
      .map((r) => {
        const checked = a[r.key] ? ' checked' : '';
        const disabled = a.savingKey === r.key ? ' disabled' : '';
        return (
          '<label class="dp-eco-toggle-row">' +
          '  <div class="dp-eco-toggle-text">' +
          '    <div class="dp-eco-toggle-title">' + r.title + '</div>' +
          '    <div class="dp-eco-toggle-sub">' + r.sub + '</div>' +
          '  </div>' +
          '  <span class="dp-eco-switch">' +
          '    <input type="checkbox" data-dp-auto="' + r.key + '"' + checked + disabled + ' />' +
          '    <span class="dp-eco-switch-slider"></span>' +
          '  </span>' +
          '</label>'
        );
      })
      .join('');

    const statusMsg = a.msg
      ? '<span class="dp-eco-micro ' + (a.tone === 'ok' ? 'is-ok' : a.tone === 'err' ? 'is-err' : '') + '">' + escapeHtml(a.msg) + '</span>'
      : a.unavailable
        ? '<span class="dp-eco-micro">Automationen-Endpunkt aktuell nicht aktiv</span>'
        : '<span class="dp-eco-micro">Gespeichert in pulse-suite-config.json</span>';

    return (
      '<section class="dp-eco-card">' +
      '  <div class="dp-eco-header">' +
      '    <div>' +
      '      <h3 class="dp-eco-title">⚡ Live Stream-Automationen</h3>' +
      '      <p class="dp-eco-subtitle">Reagiert automatisch auf OBS-Status und Twitch-Hype-Events.</p>' +
      '    </div>' +
      '  </div>' +
      '  <div class="dp-eco-toggle-list">' + listHtml + '</div>' +
      '  <div class="dp-eco-footer"><span class="dp-eco-note">Separate Konfiguration — deine settings.json bleibt unberührt.</span>' + statusMsg + '</div>' +
      '</section>'
    );
  }

  function buildChatPromoGeneratorHtml() {
    const p = state.chatPromo;
    const msgCls = p.tone === 'ok' ? ' is-ok' : p.tone === 'err' ? ' is-err' : '';
    return (
      '<section class="dp-eco-card">' +
      '  <div class="dp-eco-header">' +
      '    <div>' +
      '      <h3 class="dp-eco-title">📣 Twitch Chat-Promo Generator</h3>' +
      '      <p class="dp-eco-subtitle">Teile deinen <code>!pulsesuite</code> Shoutout mit 1 Klick im Chat oder kopiere ihn als Bot-Command.</p>' +
      '    </div>' +
      '  </div>' +
      '  <textarea class="dp-eco-promo-input" data-dp-promo-text placeholder="Shoutout-Text für !pulsesuite …">' + escapeHtml(p.text) + '</textarea>' +
      '  <div class="dp-eco-actions">' +
      '    <button type="button" class="dp-eco-btn dp-eco-btn-primary" data-dp-action="chat_promo"' + (p.busy ? ' disabled' : '') + '>' +
      (p.busy ? '⏳ Sende…' : '📣 Jetzt im Twitch-Chat teilen') +
      '</button>' +
      '    <button type="button" class="dp-eco-btn" data-dp-action="copy_bot_cmd">📋 Als Bot-Command kopieren</button>' +
      '  </div>' +
      '  <div class="dp-eco-footer">' +
      '    <span class="dp-eco-note">Bot-Command-Format: <code>!addcom !pulsesuite …</code></span>' +
      '    <span class="dp-eco-micro' + msgCls + '">' + escapeHtml(p.msg) + '</span>' +
      '  </div>' +
      '</section>'
    );
  }

  function buildQuickDeckAndAprilHtml(st) {
    const gamingBtnClass = st.gaming === true ? 'dp-eco-btn dp-eco-btn-active' : 'dp-eco-btn';
    const cleanBtnClass = st.cleanDesktop === true ? 'dp-eco-btn dp-eco-btn-active' : 'dp-eco-btn';
    const swatchHtml = st.accentColor
      ? '<span class="dp-eco-swatch" style="background:' + escapeHtml(st.accentColor) + '"></span><code>' + escapeHtml(st.accentColor) + '</code>'
      : 'wartet auf aktive Farbe';
    const replyHtml = state.aprilError
      ? '<div class="dp-eco-reply is-error">⚠️ ' + escapeHtml(state.aprilError) + '</div>'
      : state.aprilReply
        ? '<div class="dp-eco-reply">🤖 ' + escapeHtml(state.aprilReply) + '</div>'
        : '';

    return (
      '<section class="dp-eco-card">' +
      '  <div class="dp-eco-header">' +
      '    <div>' +
      '      <h3 class="dp-eco-title">🤖 April KI &amp; PC Quick-Deck</h3>' +
      '      <p class="dp-eco-subtitle">Direktsteuerung für Desktop, Medienwiedergabe, Design-Sync und April KI.</p>' +
      '    </div>' +
      '  </div>' +
      '  <div class="dp-eco-actions">' +
      '    <button type="button" class="dp-eco-btn dp-eco-btn-primary" data-dp-action="launch"' + (state.busyAction === 'launch' ? ' disabled' : '') + '>🚀 DeskPulse öffnen</button>' +
      '    <button type="button" class="' + gamingBtnClass + '" data-dp-action="toggle_gaming"' + (state.busyAction === 'toggle_gaming' ? ' disabled' : '') + '>🎮 Gaming-Modus</button>' +
      '    <button type="button" class="' + cleanBtnClass + '" data-dp-action="clean_desktop"' + (state.busyAction === 'clean_desktop' ? ' disabled' : '') + '>✨ Clean Desktop</button>' +
      '    <div class="dp-eco-media-group" role="group" aria-label="Mediensteuerung">' +
      '      <button type="button" class="dp-eco-btn dp-eco-btn-sm" data-dp-media="prev" title="Vorheriger Titel">⏮️</button>' +
      '      <button type="button" class="dp-eco-btn dp-eco-btn-sm" data-dp-media="play-pause" title="Wiedergabe / Pause">⏯️</button>' +
      '      <button type="button" class="dp-eco-btn dp-eco-btn-sm" data-dp-media="next" title="Nächster Titel">⏭️</button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="dp-eco-toggle-list">' +
      '    <label class="dp-eco-toggle-row">' +
      '      <div class="dp-eco-toggle-text">' +
      '        <div class="dp-eco-toggle-title">🎨 Live Accent-Color Sync</div>' +
      '        <div class="dp-eco-toggle-sub">Übernimmt die aktive DeskPulse-Akzentfarbe (' + swatchHtml + ') für <code>--accent</code> &amp; <code>--primary</code>.</div>' +
      '      </div>' +
      '      <span class="dp-eco-switch">' +
      '        <input type="checkbox" data-dp-accent-sync' + (state.accentSyncEnabled ? ' checked' : '') + ' />' +
      '        <span class="dp-eco-switch-slider"></span>' +
      '      </span>' +
      '    </label>' +
      '  </div>' +
      '  <form class="dp-eco-april" data-dp-form="ask_april">' +
      '    <input type="text" class="dp-eco-april-input" name="prompt" placeholder="🤖 April fragen … (z. B. Wie läuft mein System?)" value="' + escapeHtml(state.aprilPrompt) + '" autocomplete="off" />' +
      '    <button type="submit" class="dp-eco-btn"' + (state.aprilBusy ? ' disabled' : '') + '>' + (state.aprilBusy ? '⏳ Denke…' : '🤖 April fragen') + '</button>' +
      replyHtml +
      '  </form>' +
      '  <div class="dp-eco-footer">' +
      '    <p class="dp-eco-note">DeskPulse Taskbar, Kontrollfeld, April KI &amp; Handy-App sind automatisch verbunden.</p>' +
      '    <span class="dp-eco-micro' + (state.microTone === 'ok' ? ' is-ok' : state.microTone === 'err' ? ' is-err' : '') + '" data-dp-micro="global">' + escapeHtml(state.microStatus) + '</span>' +
      '  </div>' +
      '</section>'
    );
  }

  function buildHubInstalledHtml(st) {
    return (
      '<div class="dp-eco-hub">' +
      buildHeroHtml(st) +
      buildTelemetryHtml(st) +
      buildQuickDeckAndAprilHtml(st) +
      '<div class="dp-eco-grid-2">' +
      buildAutomationsHtml() +
      buildChatPromoGeneratorHtml() +
      '</div>' +
      '</div>'
    );
  }

  function buildHubPromoHtml(st) {
    const featuresHtml = SHOWCASE_FEATURES.map(
      (f) =>
        '<div class="dp-eco-feature-card">' +
        '  <div class="dp-eco-feature-icon">' + f.icon + '</div>' +
        '  <h4 class="dp-eco-feature-title">' + escapeHtml(f.title) + '</h4>' +
        '  <p class="dp-eco-feature-desc">' + escapeHtml(f.desc) + '</p>' +
        '</div>'
    ).join('');

    const rowsHtml = COMPARISON_ROWS.map(
      (row) => '<tr><td>' + escapeHtml(row[0]) + '</td><td>' + escapeHtml(row[1]) + '</td><td>' + escapeHtml(row[2]) + '</td></tr>'
    ).join('');

    return (
      '<div class="dp-eco-hub">' +
      buildHeroHtml(st) +
      '<section class="dp-eco-card dp-eco-promo">' +
      '  <div class="dp-eco-cta-bar">' +
      '    <a class="dp-eco-btn dp-eco-btn-primary dp-eco-btn-lg" href="' + RELEASES_URL + '" target="_blank" rel="noopener">⬇️ Kostenlos auf GitHub herunterladen</a>' +
      '    <button type="button" class="dp-eco-btn dp-eco-btn-lg" data-dp-action="recheck"' + (state.rechecking ? ' disabled' : '') + '>' +
      (state.rechecking ? '⏳ Prüfe…' : '🔄 Erneut prüfen') +
      '</button>' +
      '  </div>' +
      '  <div class="dp-eco-footer" style="justify-content:center;margin-top:0;">' +
      '    <span class="dp-eco-micro' + (state.microTone === 'ok' ? ' is-ok' : state.microTone === 'err' ? ' is-err' : '') + '" data-dp-micro="global">' + escapeHtml(state.microStatus) + '</span>' +
      '  </div>' +
      '</section>' +
      '<div class="dp-eco-showcase-grid">' + featuresHtml + '</div>' +
      '<section class="dp-eco-card">' +
      '  <h3 class="dp-eco-title">🚀 Was du mit beiden Apps freischaltest</h3>' +
      '  <div class="dp-eco-table-wrap">' +
      '    <table class="dp-eco-table">' +
      '      <thead><tr><th>Feature / Workflow</th><th>StreamPulse allein</th><th>Pulse Suite Kombo</th></tr></thead>' +
      '      <tbody>' + rowsHtml + '</tbody>' +
      '    </table>' +
      '  </div>' +
      '</section>' +
      '</div>'
    );
  }

  function buildCompactCardHtml(st) {
    const installed = !!(st && st.installed);
    if (installed) {
      const badgeClass = st.running ? 'is-connected' : 'is-ready';
      const badgeText = st.running ? '✅ Verbunden' : 'Bereit';
      return (
        '<div class="dp-eco-card dp-eco-compact">' +
        '  <div class="dp-eco-header" style="align-items:center;">' +
        '    <div class="dp-eco-title-wrap">' +
        '      <h3 class="dp-eco-title">⚡ Pulse Suite · DeskPulse Studio</h3>' +
        '      <p class="dp-eco-subtitle">Telemetrie, Live Accent-Sync, Stream-Automationen, April KI &amp; Chat-Promo im eigenen Hub.</p>' +
        '    </div>' +
        '    <span class="dp-eco-badge ' + badgeClass + '">' + badgeText + '</span>' +
        '    <div class="dp-eco-actions" style="margin-top:0;">' +
        '      <button type="button" class="dp-eco-btn dp-eco-btn-primary dp-eco-btn-sm" data-dp-action="open_hub">⚡ Pulse Suite Hub öffnen</button>' +
        '      <button type="button" class="dp-eco-btn dp-eco-btn-sm" data-dp-action="launch"' + (state.busyAction === 'launch' ? ' disabled' : '') + '>🚀 Starten</button>' +
        '    </div>' +
        '  </div>' +
        '</div>'
      );
    }
    return (
      '<div class="dp-eco-card dp-eco-promo dp-eco-compact">' +
      '  <div class="dp-eco-header" style="align-items:center;">' +
      '    <div class="dp-eco-title-wrap">' +
      '      <h3 class="dp-eco-title">⚡ Entdecke DeskPulse Studio</h3>' +
      '      <p class="dp-eco-subtitle">Die kostenlose native Rust Windows-11 Suite mit April KI, Live-Wallpapern &amp; Handy-App — perfekt gekoppelt mit StreamPulse.</p>' +
      '    </div>' +
      '    <div class="dp-eco-actions" style="margin-top:0;">' +
      '      <button type="button" class="dp-eco-btn dp-eco-btn-primary dp-eco-btn-sm" data-dp-action="open_hub">✨ Features ansehen</button>' +
      '      <a class="dp-eco-btn dp-eco-btn-sm" href="' + RELEASES_URL + '" target="_blank" rel="noopener">⬇️ GitHub</a>' +
      '    </div>' +
      '  </div>' +
      '</div>'
    );
  }

  /* ---------- Event Binding & Rendering ---------- */
  function isUserTypingInEcoInput() {
    const active = document.activeElement;
    if (!active || !active.classList) return false;
    return active.classList.contains('dp-eco-april-input') || active.classList.contains('dp-eco-promo-input');
  }

  function bindContainerEvents(container) {
    if (!container || container.dataset.dpBound === '1') return;
    container.dataset.dpBound = '1';

    container.addEventListener('click', (e) => {
      const mediaBtn = e.target.closest('button[data-dp-media]');
      if (mediaBtn) {
        triggerMedia(mediaBtn.getAttribute('data-dp-media'));
        return;
      }
      const btn = e.target.closest('button[data-dp-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-dp-action');
      if (action === 'open_hub') openPulseSuiteTab();
      else if (action === 'launch') triggerLaunch();
      else if (action === 'toggle_gaming' || action === 'clean_desktop') triggerAction(action);
      else if (action === 'chat_promo') triggerChatPromo();
      else if (action === 'copy_bot_cmd') copyBotCommand();
      else if (action === 'recheck') triggerRecheck();
    });

    container.addEventListener('change', (e) => {
      const target = e.target;
      if (!target) return;
      if (target.hasAttribute('data-dp-accent-sync')) {
        setAccentSync(target.checked);
      } else if (target.hasAttribute('data-dp-auto')) {
        const key = target.getAttribute('data-dp-auto');
        saveAutomation(key, target.checked);
      }
    });

    container.addEventListener('input', (e) => {
      const target = e.target;
      if (!target) return;
      if (target.classList && target.classList.contains('dp-eco-april-input')) {
        state.aprilPrompt = target.value;
      } else if (target.hasAttribute('data-dp-promo-text')) {
        state.chatPromo.text = target.value;
      }
    });

    container.addEventListener('submit', (e) => {
      const form = e.target.closest('form[data-dp-form="ask_april"]');
      if (!form) return;
      e.preventDefault();
      const input = form.querySelector('.dp-eco-april-input');
      const prompt = (input ? input.value : state.aprilPrompt).trim();
      if (!prompt) {
        notify('Bitte eine Frage für April eingeben.', 'err');
        return;
      }
      state.aprilPrompt = prompt;
      triggerApril(prompt);
    });
  }

  function renderAll(force) {
    const st = state.lastStatus;
    updateNavBadge(st);
    renderSidebarPill(st);
    syncAccentColor(st);
    if (!state.hasLoaded && !force) return;

    const compactHtml = buildCompactCardHtml(st);
    CARD_CONTAINER_IDS.forEach((id) => {
      const container = document.getElementById(id);
      if (!container) return;
      bindContainerEvents(container);
      container.innerHTML = compactHtml;
    });

    if (!force && isUserTypingInEcoInput()) return;

    const hub = document.getElementById(HUB_MOUNT_ID);
    if (hub) {
      bindContainerEvents(hub);
      hub.innerHTML = st && st.installed ? buildHubInstalledHtml(st) : buildHubPromoHtml(st);
    }
  }

  /* ---------- Actions & API Calls ---------- */
  function extractReplyText(data) {
    if (!data) return '';
    if (typeof data === 'string') return data.trim();
    const candidates = [
      data.reply,
      data.answer,
      data.message,
      data.text,
      data.result && data.result.reply,
      data.result && data.result.answer,
      data.result && data.result.message,
      data.result && data.result.text,
      data.data && data.data.reply,
      data.data && data.data.answer,
      data.data && data.data.message,
    ];
    for (let i = 0; i < candidates.length; i++) {
      if (typeof candidates[i] === 'string' && candidates[i].trim()) {
        return candidates[i].trim();
      }
    }
    return '';
  }

  async function loadAutomations() {
    try {
      const res = await fetchJson('/api/deskpulse/automations');
      if (res.ok && res.data && typeof res.data === 'object') {
        const src = res.data.automations && typeof res.data.automations === 'object' ? res.data.automations : res.data;
        state.automations.obsAutoGaming = Boolean(src.obsAutoGaming);
        state.automations.obsRestoreGaming = Boolean(src.obsRestoreGaming);
        state.automations.hypeReaction = Boolean(src.hypeReaction);
        state.automations.loaded = true;
        state.automations.unavailable = false;
      } else {
        state.automations.unavailable = true;
      }
    } catch (_) {
      state.automations.unavailable = true;
    }
  }

  async function saveAutomation(key, value) {
    if (!key) return;
    const prev = state.automations[key];
    state.automations[key] = !!value;
    state.automations.savingKey = key;
    state.automations.msg = '';
    renderAll(true);

    const payload = {
      obsAutoGaming: state.automations.obsAutoGaming,
      obsRestoreGaming: state.automations.obsRestoreGaming,
      hypeReaction: state.automations.hypeReaction,
    };

    try {
      const res = await fetchJson('/api/deskpulse/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok && (!res.data || res.data.ok !== false)) {
        state.automations.unavailable = false;
        state.automations.msg = '✅ Gespeichert';
        state.automations.tone = 'ok';
      } else {
        state.automations[key] = prev;
        state.automations.msg = (res.data && res.data.error) || 'Speichern fehlgeschlagen';
        state.automations.tone = 'err';
      }
    } catch (_) {
      state.automations[key] = prev;
      state.automations.msg = 'Endpunkt nicht erreichbar';
      state.automations.tone = 'err';
    } finally {
      state.automations.savingKey = '';
      renderAll(true);
    }
  }

  async function triggerChatPromo() {
    if (state.chatPromo.busy) return;
    const text = String(state.chatPromo.text || '').trim();
    if (!text) {
      state.chatPromo.msg = 'Bitte zuerst einen Text eingeben.';
      state.chatPromo.tone = 'err';
      renderAll(true);
      return;
    }
    state.chatPromo.busy = true;
    state.chatPromo.msg = '';
    renderAll(true);
    try {
      const res = await fetchJson('/api/pulse-suite/chat-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (res.ok && (!res.data || res.data.ok !== false)) {
        state.chatPromo.msg = '✅ Im Twitch-Chat geteilt!';
        state.chatPromo.tone = 'ok';
        notify('📣 Pulse Suite Shoutout im Chat gesendet', 'ok');
      } else {
        state.chatPromo.msg = (res.data && res.data.error) || 'Konnte nicht im Chat gesendet werden.';
        state.chatPromo.tone = 'err';
      }
    } catch (_) {
      state.chatPromo.msg = 'Chat-Promo-Endpunkt nicht erreichbar.';
      state.chatPromo.tone = 'err';
    } finally {
      state.chatPromo.busy = false;
      renderAll(true);
    }
  }

  async function copyBotCommand() {
    const text = String(state.chatPromo.text || '').trim();
    const cmd = '!addcom !pulsesuite ' + text;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(cmd);
        copied = true;
      }
    } catch (_) {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = cmd;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (_) {}
    }
    state.chatPromo.msg = copied ? '📋 Bot-Command kopiert!' : 'Kopieren fehlgeschlagen.';
    state.chatPromo.tone = copied ? 'ok' : 'err';
    if (copied) notify('📋 !addcom !pulsesuite kopiert', 'ok');
    renderAll(true);
  }

  async function triggerLaunch() {
    if (state.busyAction) return;
    state.busyAction = 'launch';
    renderAll(true);
    try {
      const res = await fetchJson('/api/deskpulse/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok && (!res.data || res.data.ok !== false)) {
        notify('🚀 DeskPulse Studio wird geöffnet …', 'ok');
      } else {
        notify((res.data && res.data.error) || 'DeskPulse konnte nicht gestartet werden.', 'err');
      }
    } catch (_) {
      notify('DeskPulse-Brücke nicht erreichbar.', 'err');
    } finally {
      state.busyAction = '';
      renderAll(true);
      setTimeout(pollStatus, 700);
    }
  }

  async function triggerAction(action) {
    if (state.busyAction) return;
    state.busyAction = action;
    renderAll(true);
    try {
      const res = await fetchJson('/api/deskpulse/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.ok && (!res.data || res.data.ok !== false)) {
        const label =
          action === 'toggle_gaming'
            ? '🎮 Gaming-Modus umgeschaltet'
            : action === 'clean_desktop'
              ? '✨ Desktop-Ansicht aktualisiert'
              : 'Aktion ausgeführt';
        notify(label, 'ok');
      } else {
        notify((res.data && res.data.error) || 'Aktion konnte nicht ausgeführt werden.', 'err');
      }
    } catch (_) {
      notify('DeskPulse antwortet gerade nicht.', 'err');
    } finally {
      state.busyAction = '';
      renderAll(true);
      setTimeout(pollStatus, 450);
    }
  }

  async function triggerMedia(key) {
    if (!key) return;
    try {
      const res = await fetchJson('/api/deskpulse/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'media', payload: { key, action: key } }),
      });
      if (res.ok && (!res.data || res.data.ok !== false)) {
        notify('🎵 Media-Befehl gesendet', 'ok');
        setTimeout(pollStatus, 350);
      } else {
        notify((res.data && res.data.error) || 'Media-Steuerung fehlgeschlagen.', 'err');
      }
    } catch (_) {
      notify('DeskPulse antwortet gerade nicht.', 'err');
    }
  }

  async function triggerApril(prompt) {
    if (state.aprilBusy) return;
    state.aprilBusy = true;
    state.aprilError = '';
    state.aprilReply = '';
    renderAll(true);
    try {
      const res = await fetchJson('/api/deskpulse/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ask_april', payload: { prompt } }),
      });
      if (res.ok && (!res.data || res.data.ok !== false)) {
        state.aprilReply = extractReplyText(res.data) || 'Anfrage an April gesendet.';
        notify('🤖 April hat geantwortet', 'ok');
      } else {
        state.aprilError = (res.data && res.data.error) || 'April konnte nicht antworten.';
        notify(state.aprilError, 'err');
      }
    } catch (_) {
      state.aprilError = 'Verbindung zu April fehlgeschlagen.';
      notify(state.aprilError, 'err');
    } finally {
      state.aprilBusy = false;
      renderAll(true);
    }
  }

  async function triggerRecheck() {
    if (state.rechecking) return;
    state.rechecking = true;
    renderAll(true);
    await pollStatus();
    state.rechecking = false;
    if (state.lastStatus && state.lastStatus.installed) {
      notify('✅ DeskPulse Studio erkannt!', 'ok');
    } else {
      notify('DeskPulse Studio wurde noch nicht erkannt.', 'neutral');
    }
    renderAll(true);
  }

  async function pollStatus() {
    if (state.inFlight) return;
    state.inFlight = true;
    try {
      const res = await fetchJson('/api/deskpulse/status');
      state.lastStatus = res.ok ? normalizeStatus(res.data) : emptyStatus();
      if (state.lastStatus.installed && !state.automations.loaded && !state.automations.unavailable) {
        await loadAutomations();
      }
    } catch (_) {
      state.lastStatus = emptyStatus();
    } finally {
      state.hasLoaded = true;
      state.inFlight = false;
      renderAll(false);
    }
  }

  function init() {
    injectStyles();
    ensureSidebarPill();
    pollStatus();
    if (!state.pollTimer) {
      state.pollTimer = setInterval(pollStatus, POLL_INTERVAL_MS);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
