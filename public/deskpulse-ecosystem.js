(function () {
  'use strict';

  const POLL_INTERVAL_MS = 8000;
  const REQUEST_TIMEOUT_MS = 4500;
  const RELEASES_URL = 'https://github.com/bengessert-ui/DeskPulse-Studio/releases/latest';
  const STYLE_ID = 'dp-eco-styles';
  const SIDEBAR_PILL_ID = 'dpEcoSidebarPill';
  const CARD_CONTAINER_IDS = ['pulseSuiteEcosystemSettings', 'pulseSuiteEcosystemInfo'];

  const state = {
    lastStatus: null,
    hasLoaded: false,
    inFlight: false,
    busyAction: '',
    aprilPrompt: '',
    aprilReply: '',
    aprilError: '',
    aprilBusy: false,
    microStatus: '',
    microTone: 'neutral',
    pollTimer: null,
  };

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .dp-eco-sidebar-pill {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin: 8px 10px 4px;
        padding: 7px 9px;
        border-radius: 10px;
        border: 1px solid rgba(139, 92, 246, 0.35);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.16), rgba(0, 245, 212, 0.08));
        backdrop-filter: blur(10px);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        transition: border-color 0.2s ease, background 0.2s ease, transform 0.15s ease;
      }
      .dp-eco-sidebar-pill.is-visible {
        display: flex;
      }
      .dp-eco-sidebar-pill:hover {
        border-color: rgba(0, 245, 212, 0.5);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.24), rgba(0, 245, 212, 0.14));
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
        font-size: 12px;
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
        width: 24px;
        height: 24px;
        padding: 0;
        border-radius: 7px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(15, 23, 42, 0.48);
        color: var(--text-main, #f8fafc);
        font-size: 12px;
        line-height: 1;
        cursor: pointer;
        transition: border-color 0.18s ease, background 0.18s ease, transform 0.12s ease;
      }
      .dp-eco-pill-mini-btn:hover {
        border-color: rgba(0, 245, 212, 0.6);
        background: rgba(0, 245, 212, 0.16);
      }
      .dp-eco-pill-mini-btn.is-active {
        border-color: rgba(34, 197, 94, 0.65);
        background: rgba(34, 197, 94, 0.22);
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

      .dp-eco-card {
        position: relative;
        margin-top: 16px;
        padding: 18px 20px;
        border-radius: var(--app-card-radius, 14px);
        border: 1px solid rgba(139, 92, 246, 0.34);
        background:
          radial-gradient(circle at top right, rgba(0, 245, 212, 0.11), transparent 44%),
          radial-gradient(circle at bottom left, rgba(145, 70, 255, 0.16), transparent 52%),
          var(--bg-card, rgba(22, 27, 41, 0.92));
        backdrop-filter: blur(14px);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.26);
        color: var(--text-main, #f1f5f9);
      }
      .dp-eco-card.dp-eco-promo {
        border-color: rgba(0, 245, 212, 0.26);
        background:
          radial-gradient(circle at top right, rgba(145, 70, 255, 0.18), transparent 48%),
          radial-gradient(circle at bottom left, rgba(0, 194, 168, 0.12), transparent 52%),
          var(--bg-card, rgba(22, 27, 41, 0.88));
      }
      .dp-eco-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .dp-eco-title-wrap {
        min-width: 220px;
        flex: 1;
      }
      .dp-eco-title {
        margin: 0;
        font-size: 16px;
        font-weight: 800;
        letter-spacing: 0.01em;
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
        padding: 5px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: rgba(15, 23, 42, 0.55);
        color: var(--text-main, #e2e8f0);
        white-space: nowrap;
      }
      .dp-eco-badge.is-connected {
        border-color: rgba(34, 197, 94, 0.45);
        background: rgba(34, 197, 94, 0.15);
        color: #86efac;
      }
      .dp-eco-badge.is-ready {
        border-color: rgba(139, 92, 246, 0.45);
        background: rgba(139, 92, 246, 0.16);
        color: #ddd6fe;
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
        gap: 8px;
        margin-top: 14px;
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
        border-color: rgba(0, 245, 212, 0.52);
        background: rgba(0, 245, 212, 0.14);
      }
      .dp-eco-btn:disabled {
        opacity: 0.6;
        cursor: wait;
      }
      .dp-eco-btn-primary {
        border-color: rgba(145, 70, 255, 0.6);
        background: linear-gradient(135deg, rgba(145, 70, 255, 0.85), rgba(0, 194, 168, 0.78));
        color: #ffffff;
      }
      .dp-eco-btn-primary:hover:not(:disabled) {
        border-color: rgba(0, 245, 212, 0.8);
        background: linear-gradient(135deg, rgba(139, 92, 246, 0.96), rgba(0, 245, 212, 0.88));
      }
      .dp-eco-btn-active {
        border-color: rgba(34, 197, 94, 0.55);
        background: rgba(34, 197, 94, 0.2);
        color: #bbf7d0;
      }
      .dp-eco-april {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
      }
      .dp-eco-april-input {
        flex: 1;
        min-width: 190px;
        padding: 8px 11px;
        border-radius: 9px;
        border: 1px solid var(--border-color, rgba(255, 255, 255, 0.12));
        background: var(--bg-input, #0d1018);
        color: var(--text-main, #f1f5f9);
        font: inherit;
        font-size: 12.5px;
        outline: none;
      }
      .dp-eco-april-input:focus {
        border-color: rgba(0, 245, 212, 0.6);
        box-shadow: 0 0 0 2px rgba(0, 245, 212, 0.16);
      }
      .dp-eco-reply {
        width: 100%;
        margin-top: 8px;
        padding: 9px 12px;
        border-radius: 9px;
        border: 1px solid rgba(139, 92, 246, 0.28);
        background: rgba(139, 92, 246, 0.1);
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
        margin-top: 12px;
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
      .dp-eco-micro.is-ok {
        color: #6ee7b7;
      }
      .dp-eco-micro.is-err {
        color: #fca5a5;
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
    document.querySelectorAll('.dp-eco-micro').forEach((el) => {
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

  function normalizeStatus(raw) {
    if (!raw || typeof raw !== 'object') {
      return { installed: false, running: false, version: '', gaming: null, cleanDesktop: null, theme: '' };
    }
    const nested = raw.state || raw.live || raw.pc || raw.status || {};
    const src = typeof nested === 'object' && nested !== null ? nested : {};

    const installed = raw.installed === true;
    const running = installed && (raw.running === true || src.running === true);
    const version = String(raw.version || src.version || '').trim().replace(/^v/i, '');

    let gaming = null;
    if (typeof raw.gamingMode === 'boolean') gaming = raw.gamingMode;
    else if (typeof raw.gaming_mode === 'boolean') gaming = raw.gaming_mode;
    else if (typeof raw.gaming === 'boolean') gaming = raw.gaming;
    else if (typeof src.gamingMode === 'boolean') gaming = src.gamingMode;
    else if (typeof src.gaming_mode === 'boolean') gaming = src.gaming_mode;
    else if (typeof src.gaming === 'boolean') gaming = src.gaming;

    let cleanDesktop = null;
    if (typeof raw.cleanDesktop === 'boolean') cleanDesktop = raw.cleanDesktop;
    else if (typeof raw.clean_desktop === 'boolean') cleanDesktop = raw.clean_desktop;
    else if (typeof raw.desktopClean === 'boolean') cleanDesktop = raw.desktopClean;
    else if (typeof raw.desktop_clean === 'boolean') cleanDesktop = raw.desktop_clean;
    else if (typeof src.cleanDesktop === 'boolean') cleanDesktop = src.cleanDesktop;
    else if (typeof src.clean_desktop === 'boolean') cleanDesktop = src.clean_desktop;
    else if (typeof src.desktopClean === 'boolean') cleanDesktop = src.desktopClean;
    else if (typeof src.desktop_clean === 'boolean') cleanDesktop = src.desktop_clean;
    else {
      const modeStr = String(raw.desktopMode || raw.desktop_mode || src.desktopMode || src.desktop_mode || '').toLowerCase();
      if (modeStr.includes('clean')) cleanDesktop = true;
      else if (modeStr.includes('tile') || modeStr.includes('kachel') || modeStr.includes('grid')) cleanDesktop = false;
    }

    const theme = String(raw.theme || src.theme || '').trim();

    return { installed, running, version, gaming, cleanDesktop, theme };
  }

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
    pill.innerHTML =
      '<button type="button" class="dp-eco-pill-main" data-dp-action="launch" title="DeskPulse Studio öffnen/fokussieren">' +
      '<span class="dp-eco-pill-dot" aria-hidden="true"></span>' +
      '<span class="dp-eco-pill-label">⚡ DeskPulse</span>' +
      '</button>' +
      '<button type="button" class="dp-eco-pill-mini-btn" data-dp-action="toggle_gaming" title="Gaming-Modus umschalten" aria-label="Gaming-Modus umschalten" style="display:none;">🎮</button>';

    pill.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dp-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-dp-action');
      if (action === 'launch') {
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

    if (!st || !st.installed) {
      pill.classList.remove('is-visible');
      pill.style.display = 'none';
      return;
    }

    pill.style.display = '';
    pill.classList.add('is-visible');

    const dot = pill.querySelector('.dp-eco-pill-dot');
    const gamingBtn = pill.querySelector('[data-dp-action="toggle_gaming"]');
    if (dot) {
      dot.classList.toggle('is-running', st.running);
    }
    if (gamingBtn) {
      gamingBtn.style.display = st.running ? 'inline-flex' : 'none';
      gamingBtn.classList.toggle('is-active', st.gaming === true);
      gamingBtn.title = st.gaming === true ? 'Gaming-Modus: AN (klicken zum Umschalten)' : 'Gaming-Modus umschalten';
    }
  }

  function buildInstalledCardHtml(st) {
    const badgeClass = st.running ? 'is-connected' : 'is-ready';
    const badgeText = st.running ? '✅ Pulse Suite · Verbunden' : 'Installiert · Bereit';

    const chips = [];
    if (st.running) {
      if (st.version) {
        chips.push('<span class="dp-eco-chip">v' + escapeHtml(st.version) + '</span>');
      }
      if (st.gaming !== null) {
        chips.push(
          '<span class="dp-eco-chip ' +
            (st.gaming ? 'is-on' : '') +
            '">🎮 Gaming: ' +
            (st.gaming ? 'AN' : 'AUS') +
            '</span>'
        );
      }
      if (st.cleanDesktop !== null) {
        chips.push(
          '<span class="dp-eco-chip ' +
            (st.cleanDesktop ? 'is-on' : '') +
            '">✨ Desktop: ' +
            (st.cleanDesktop ? 'Clean' : 'Kacheln') +
            '</span>'
        );
      }
      if (st.theme) {
        chips.push('<span class="dp-eco-chip">🎨 ' + escapeHtml(st.theme) + '</span>');
      }
    }

    const gamingBtnClass = st.gaming === true ? 'dp-eco-btn dp-eco-btn-active' : 'dp-eco-btn';
    const cleanBtnClass = st.cleanDesktop === true ? 'dp-eco-btn dp-eco-btn-active' : 'dp-eco-btn';
    const replyHtml = state.aprilError
      ? '<div class="dp-eco-reply is-error">⚠️ ' + escapeHtml(state.aprilError) + '</div>'
      : state.aprilReply
        ? '<div class="dp-eco-reply">🤖 ' + escapeHtml(state.aprilReply) + '</div>'
        : '';

    return (
      '<div class="dp-eco-card">' +
      '  <div class="dp-eco-header">' +
      '    <div class="dp-eco-title-wrap">' +
      '      <h3 class="dp-eco-title">⚡ Pulse Suite · DeskPulse Studio</h3>' +
      '      <p class="dp-eco-subtitle">Direkte Steuerung deiner lokalen DeskPulse Windows-Suite direkt aus StreamPulse Studio.</p>' +
      '    </div>' +
      '    <span class="dp-eco-badge ' + badgeClass + '">' + badgeText + '</span>' +
      '  </div>' +
      (chips.length ? '  <div class="dp-eco-chips">' + chips.join('') + '</div>' : '') +
      '  <div class="dp-eco-actions">' +
      '    <button type="button" class="dp-eco-btn dp-eco-btn-primary" data-dp-action="launch"' +
      (state.busyAction === 'launch' ? ' disabled' : '') +
      '>🚀 DeskPulse öffnen</button>' +
      '    <button type="button" class="' + gamingBtnClass + '" data-dp-action="toggle_gaming"' +
      (state.busyAction === 'toggle_gaming' ? ' disabled' : '') +
      '>🎮 Gaming-Modus</button>' +
      '    <button type="button" class="' + cleanBtnClass + '" data-dp-action="clean_desktop"' +
      (state.busyAction === 'clean_desktop' ? ' disabled' : '') +
      '>✨ Clean Desktop</button>' +
      '  </div>' +
      '  <form class="dp-eco-april" data-dp-form="ask_april">' +
      '    <input type="text" class="dp-eco-april-input" name="prompt" placeholder="🤖 April fragen … (z. B. Wie läuft mein System?)" value="' +
      escapeHtml(state.aprilPrompt) +
      '" autocomplete="off" />' +
      '    <button type="submit" class="dp-eco-btn"' +
      (state.aprilBusy ? ' disabled' : '') +
      '>' +
      (state.aprilBusy ? '⏳ Denke…' : '🤖 April fragen') +
      '</button>' +
      replyHtml +
      '  </form>' +
      '  <div class="dp-eco-footer">' +
      '    <p class="dp-eco-note">DeskPulse Taskbar, Kontrollfeld, April KI &amp; Handy-App sind automatisch mit StreamPulse Studio verbunden.</p>' +
      '    <span class="dp-eco-micro' +
      (state.microTone === 'ok' ? ' is-ok' : state.microTone === 'err' ? ' is-err' : '') +
      '">' +
      escapeHtml(state.microStatus) +
      '</span>' +
      '  </div>' +
      '</div>'
    );
  }

  function buildPromoCardHtml() {
    return (
      '<div class="dp-eco-card dp-eco-promo">' +
      '  <div class="dp-eco-header">' +
      '    <div class="dp-eco-title-wrap">' +
      '      <h3 class="dp-eco-title">⚡ Entdecke DeskPulse Studio</h3>' +
      '      <p class="dp-eco-subtitle">Die kostenlose native Rust Windows-11 Desktop-Suite mit April KI-Assistent, Live-Wallpapern, Smart-Kacheln &amp; Handy-Fernbedienung. Mit beiden Apps entsteht die vernetzte Pulse Suite!</p>' +
      '    </div>' +
      '    <a class="dp-eco-btn dp-eco-btn-primary" href="' + RELEASES_URL + '" target="_blank" rel="noopener">⬇️ DeskPulse ansehen</a>' +
      '  </div>' +
      '</div>'
    );
  }

  function isUserTypingInEcoInput() {
    const active = document.activeElement;
    return !!(active && active.classList && active.classList.contains('dp-eco-april-input'));
  }

  function bindCardEvents(container) {
    if (container.dataset.dpBound === '1') return;
    container.dataset.dpBound = '1';

    container.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-dp-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-dp-action');
      if (action === 'launch') {
        triggerLaunch();
      } else if (action === 'toggle_gaming' || action === 'clean_desktop') {
        triggerAction(action);
      }
    });

    container.addEventListener('input', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('dp-eco-april-input')) {
        state.aprilPrompt = e.target.value;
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

  function renderCards(force) {
    const st = state.lastStatus;
    if (!state.hasLoaded && !force) return;
    if (!force && isUserTypingInEcoInput()) return;

    const html = st && st.installed ? buildInstalledCardHtml(st) : buildPromoCardHtml();
    CARD_CONTAINER_IDS.forEach((id) => {
      const container = document.getElementById(id);
      if (!container) return;
      bindCardEvents(container);
      container.innerHTML = html;
    });
  }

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

  async function triggerLaunch() {
    if (state.busyAction) return;
    state.busyAction = 'launch';
    renderCards(true);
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
      renderCards(true);
      setTimeout(pollStatus, 700);
    }
  }

  async function triggerAction(action) {
    if (state.busyAction) return;
    state.busyAction = action;
    renderCards(true);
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
      renderCards(true);
      setTimeout(pollStatus, 450);
    }
  }

  async function triggerApril(prompt) {
    if (state.aprilBusy) return;
    state.aprilBusy = true;
    state.aprilError = '';
    state.aprilReply = '';
    renderCards(true);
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
      renderCards(true);
    }
  }

  async function pollStatus() {
    if (state.inFlight) return;
    state.inFlight = true;
    try {
      const res = await fetchJson('/api/deskpulse/status');
      state.lastStatus = res.ok ? normalizeStatus(res.data) : { installed: false, running: false, version: '', gaming: null, cleanDesktop: null, theme: '' };
    } catch (_) {
      state.lastStatus = { installed: false, running: false, version: '', gaming: null, cleanDesktop: null, theme: '' };
    } finally {
      state.hasLoaded = true;
      state.inFlight = false;
      renderSidebarPill(state.lastStatus);
      renderCards(false);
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
