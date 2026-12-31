'use strict';

/**
 * DeskPulse Studio <-> StreamPulse Studio Additive Backend Bridge (v6.5.0)
 *
 * Isolated, zero-dependency CommonJS module using only Node.js built-ins
 * (`http`, `fs`, `path`, `child_process`).
 *
 * Verified against DeskPulse Studio `src-tauri/src/phone_sync.rs`:
 * - Default loopback HTTP port: 47821
 * - Auth header: `X-DP-Token: <token>` (also accepts `Authorization: Bearer` / `?token=`)
 * - Endpoints used:
 *   - GET  /api/lan-autopair       -> { ok, pcName, ip, port, token, version, autoPairLan }
 *   - GET  /api/telemetry          -> { ok, telemetry, media, audio, states: { gamingMode, fencesVisible, ... } }
 *   - GET  /api/design             -> { ok, accentColor, themeId, surfaceStyle, mode, ... }
 *   - GET  /api/apps               -> { pinned, windows } (used to locate DeskPulse Studio hwnd for focus)
 *   - POST /api/focus-window       -> { hwnd }
 *   - POST /api/deskpulse-toggle   -> { key: 'gamingMode' | 'fencesVisible' | 'cleanDesktop' | ... }
 *   - POST /api/media              -> { action: 'play-pause' | 'play' | 'pause' | 'prev' | 'next' | 'mute' | 'stop' }
 *   - POST /api/volume             -> { volume: 0..100 }
 *   - POST /api/ai                 -> { prompt, includeScreen? }
 *
 * Notes for future Pulse Suite agents:
 * - DeskPulse Studio currently exposes runtime state under `/api/telemetry` and theme tokens
 *   under `/api/design` (there is no `/api/state` route in `phone_sync.rs`).
 * - `/api/deskpulse-toggle` with `{ key: 'fencesVisible' }` matches `phone_sync.rs`'s `"clean"` alias
 *   and actually toggles fences in `lib.rs` (whereas `/api/action { action: 'clean-desktop' }` has no
 *   matching arm in `win32_shell::run_system_action` yet).
 * - If DeskPulse Studio adds `POST /api/pulse-suite/focus`, `focus` / `open_studio` tries it first
 *   and falls back to `/api/apps` + `/api/focus-window`.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const DESKPULSE_HOST = '127.0.0.1';
const DESKPULSE_PORT = 47821;
const DESKPULSE_RELEASE_URL = 'https://github.com/bengessert-ui/DeskPulse-Studio/releases/latest';

const EXE_CACHE_TTL_MS = 15_000;
const AUTH_CACHE_TTL_MS = 60_000;
const PROBE_TIMEOUT_MS = 450;
const ACTION_TIMEOUT_MS = 4_000;
const AI_TIMEOUT_MS = 15_000;

const VALID_MEDIA_ACTIONS = new Set(['play-pause', 'play', 'pause', 'prev', 'next', 'mute', 'stop']);
const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

let exeCache = { path: null, checkedAt: 0 };
let authCache = null; // { token, version, pcName, port, cachedAt }

/**
 * Checks standard Windows installation paths for `deskpulse-studio.exe`.
 * Result is cached for 15 seconds.
 * @returns {string|null} Full path to executable, or null if not found.
 */
function detectDeskPulseExe() {
  const now = Date.now();
  if (now - exeCache.checkedAt < EXE_CACHE_TTL_MS) {
    return exeCache.path;
  }

  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'DeskPulse Studio', 'deskpulse-studio.exe'));
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'DeskPulse Studio', 'deskpulse-studio.exe'));
  }
  if (process.env.ProgramFiles) {
    candidates.push(path.join(process.env.ProgramFiles, 'DeskPulse Studio', 'deskpulse-studio.exe'));
  }
  if (process.env['ProgramFiles(x86)']) {
    candidates.push(path.join(process.env['ProgramFiles(x86)'], 'DeskPulse Studio', 'deskpulse-studio.exe'));
  }

  let found = null;
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        found = candidate;
        break;
      }
    } catch (_) {
      // Ignore permission/IO errors while probing candidate paths.
    }
  }

  exeCache = { path: found, checkedAt: now };
  return found;
}

/**
 * Minimal silent HTTP JSON helper targeting loopback DeskPulse Studio.
 * Never throws or logs noisy errors when DeskPulse is offline.
 */
function httpJsonRequest({ method = 'GET', reqPath, port = DESKPULSE_PORT, body, token, timeoutMs = PROBE_TIMEOUT_MS }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    let payload = null;
    const headers = { Accept: 'application/json' };
    if (token) {
      headers['X-DP-Token'] = token;
    }
    if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }

    let req;
    try {
      req = http.request(
        {
          hostname: DESKPULSE_HOST,
          port,
          path: reqPath,
          method,
          headers
        },
        (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            let data = null;
            if (raw) {
              try {
                data = JSON.parse(raw);
              } catch (_) {
                return finish({ ok: false, statusCode: res.statusCode || 0, error: 'Invalid JSON response' });
              }
            }
            const statusCode = res.statusCode || 0;
            finish({
              ok: statusCode >= 200 && statusCode < 300,
              statusCode,
              data
            });
          });
          res.on('error', () => finish({ ok: false, statusCode: res.statusCode || 0, error: 'Response error' }));
        }
      );
    } catch (err) {
      return finish({ ok: false, statusCode: 0, error: err && err.message ? err.message : 'Request failed' });
    }

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      finish({ ok: false, statusCode: 0, error: 'timeout' });
    });

    req.on('error', (err) => {
      finish({ ok: false, statusCode: 0, error: err && err.code ? err.code : 'unreachable' });
    });

    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

/**
 * Probes `/api/lan-autopair` and refreshes the in-memory auth token cache.
 */
async function probeLanAutoPair() {
  const res = await httpJsonRequest({
    method: 'GET',
    reqPath: '/api/lan-autopair',
    port: DESKPULSE_PORT,
    timeoutMs: PROBE_TIMEOUT_MS
  });

  if (res.ok && res.data && res.data.ok && res.data.token) {
    const port = Number(res.data.port) || DESKPULSE_PORT;
    authCache = {
      token: String(res.data.token),
      version: res.data.version || null,
      pcName: res.data.pcName || null,
      port,
      cachedAt: Date.now()
    };
    return { reachable: true, autoPairDisabled: false, auth: authCache };
  }

  // DeskPulse responds with HTTP 403 JSON when running with LAN auto-pair disabled.
  if (res.statusCode === 403 && res.data && res.data.ok === false) {
    authCache = null;
    return { reachable: true, autoPairDisabled: true, auth: null };
  }

  authCache = null;
  return { reachable: false, autoPairDisabled: false, auth: null };
}

/**
 * Returns cached DeskPulse auth info or probes `/api/lan-autopair`.
 */
async function ensureDeskPulseAuth() {
  if (authCache && Date.now() - authCache.cachedAt < AUTH_CACHE_TTL_MS) {
    return authCache;
  }
  const probe = await probeLanAutoPair();
  return probe.auth;
}

/**
 * Sends an authenticated request to DeskPulse Studio, retrying once if the token rotated (401).
 */
async function deskPulseAuthedRequest({ method = 'GET', reqPath, body, timeoutMs = ACTION_TIMEOUT_MS }) {
  let auth = await ensureDeskPulseAuth();
  if (!auth) {
    return { ok: false, statusCode: 0, error: 'DeskPulse Studio is not reachable or auto-pair is disabled.' };
  }

  let res = await httpJsonRequest({
    method,
    reqPath,
    port: auth.port,
    body,
    token: auth.token,
    timeoutMs
  });

  if (res.statusCode === 401) {
    authCache = null;
    auth = await ensureDeskPulseAuth();
    if (!auth) {
      return { ok: false, statusCode: 401, error: 'DeskPulse Studio authentication failed.' };
    }
    res = await httpJsonRequest({
      method,
      reqPath,
      port: auth.port,
      body,
      token: auth.token,
      timeoutMs
    });
  }

  return res;
}

/**
 * Checks whether DeskPulse Studio is installed/running and reads live UI/state tokens.
 * Never throws or logs noisy errors when DeskPulse is closed.
 */
async function getDeskPulseStatus() {
  const exePath = detectDeskPulseExe();
  const probe = await probeLanAutoPair();

  if (probe.reachable && probe.auth) {
    const { token, version, pcName, port } = probe.auth;
    const [telemetryRes, designRes] = await Promise.all([
      httpJsonRequest({ method: 'GET', reqPath: '/api/telemetry', port, token, timeoutMs: PROBE_TIMEOUT_MS }),
      httpJsonRequest({ method: 'GET', reqPath: '/api/design', port, token, timeoutMs: PROBE_TIMEOUT_MS })
    ]);

    const states = telemetryRes.ok && telemetryRes.data && telemetryRes.data.states ? telemetryRes.data.states : {};
    const design = designRes.ok && designRes.data ? designRes.data : {};

    return {
      installed: true,
      running: true,
      version,
      pcName,
      exePath,
      gamingMode: typeof states.gamingMode === 'boolean' ? states.gamingMode : null,
      fencesVisible: typeof states.fencesVisible === 'boolean' ? states.fencesVisible : null,
      themeId: typeof design.themeId === 'string' ? design.themeId : null,
      accentColor: typeof design.accentColor === 'string' ? design.accentColor : null,
      url: DESKPULSE_RELEASE_URL
    };
  }

  if (probe.reachable && probe.autoPairDisabled) {
    return {
      installed: true,
      running: true,
      autoPairDisabled: true,
      exePath,
      url: DESKPULSE_RELEASE_URL
    };
  }

  if (exePath) {
    return {
      installed: true,
      running: false,
      exePath,
      url: DESKPULSE_RELEASE_URL
    };
  }

  return {
    installed: false,
    running: false,
    url: DESKPULSE_RELEASE_URL
  };
}

/**
 * Attempts to focus a running DeskPulse Studio window cleanly.
 */
async function focusRunningDeskPulse() {
  // Prefer dedicated Pulse Suite focus route if present in this DeskPulse version.
  const suiteFocus = await deskPulseAuthedRequest({
    method: 'POST',
    reqPath: '/api/pulse-suite/focus',
    body: {},
    timeoutMs: 1_500
  });
  if (suiteFocus.ok) {
    return { ok: true, result: suiteFocus.data || { focused: true } };
  }

  // Fallback: locate a DeskPulse window via /api/apps and bring it to front with /api/focus-window.
  const appsRes = await deskPulseAuthedRequest({
    method: 'GET',
    reqPath: '/api/apps',
    timeoutMs: 1_500
  });
  if (appsRes.ok && appsRes.data && Array.isArray(appsRes.data.windows)) {
    const match = appsRes.data.windows.find((win) => {
      if (!win || win.hwnd == null) return false;
      const haystack = `${win.title || ''} ${win.name || ''} ${win.exe || ''} ${win.processName || ''}`.toLowerCase();
      return haystack.includes('deskpulse');
    });
    if (match) {
      const focusRes = await deskPulseAuthedRequest({
        method: 'POST',
        reqPath: '/api/focus-window',
        body: { hwnd: match.hwnd },
        timeoutMs: 1_500
      });
      if (focusRes.ok) {
        return { ok: true, result: { focused: true, hwnd: match.hwnd } };
      }
    }
  }

  return { ok: false, error: 'DeskPulse Studio focus endpoint is unavailable.' };
}

/**
 * Spawns DeskPulse Studio detached if installed.
 */
function spawnDeskPulse(exePath) {
  try {
    const child = spawn(exePath, [], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return { ok: true, exePath };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Failed to launch DeskPulse Studio.' };
  }
}

/**
 * Triggers an action on DeskPulse Studio.
 * @param {string} action
 * @param {object} [payload]
 * @returns {Promise<{ ok: boolean, action: string, result?: any, error?: string }>}
 */
async function triggerDeskPulseAction(action, payload = {}) {
  const act = String(action || '').trim().toLowerCase();
  const safePayload = payload && typeof payload === 'object' ? payload : {};

  switch (act) {
    case 'launch':
    case 'focus':
    case 'open_studio': {
      const status = await getDeskPulseStatus();
      if (!status.running) {
        const exePath = status.exePath || detectDeskPulseExe();
        if (!exePath) {
          return { ok: false, action: act, error: 'DeskPulse Studio is not installed.' };
        }
        const launched = spawnDeskPulse(exePath);
        return launched.ok
          ? { ok: true, action: act, result: { launched: true, exePath } }
          : { ok: false, action: act, error: launched.error };
      }

      const focused = await focusRunningDeskPulse();
      if (focused.ok) {
        return { ok: true, action: act, result: focused.result };
      }
      if (act === 'launch') {
        return { ok: true, action: act, result: { alreadyRunning: true } };
      }
      return { ok: false, action: act, error: focused.error };
    }

    case 'toggle_gaming': {
      const res = await deskPulseAuthedRequest({
        method: 'POST',
        reqPath: '/api/deskpulse-toggle',
        body: { key: 'gamingMode' }
      });
      return res.ok && (!res.data || res.data.ok !== false)
        ? { ok: true, action: act, result: res.data || { ok: true } }
        : { ok: false, action: act, error: (res.data && res.data.error) || res.error || 'Toggle gaming mode failed.' };
    }

    case 'clean_desktop':
    case 'toggle_fences': {
      const res = await deskPulseAuthedRequest({
        method: 'POST',
        reqPath: '/api/deskpulse-toggle',
        body: { key: 'fencesVisible' }
      });
      return res.ok && (!res.data || res.data.ok !== false)
        ? { ok: true, action: act, result: res.data || { ok: true } }
        : { ok: false, action: act, error: (res.data && res.data.error) || res.error || 'Toggle desktop fences failed.' };
    }

    case 'ask_april': {
      const prompt = String(safePayload.prompt ?? safePayload.text ?? '').trim();
      if (!prompt) {
        return { ok: false, action: act, error: 'Prompt is required.' };
      }
      const res = await deskPulseAuthedRequest({
        method: 'POST',
        reqPath: '/api/ai',
        body: { prompt, includeScreen: Boolean(safePayload.includeScreen) },
        timeoutMs: AI_TIMEOUT_MS
      });
      return res.ok && (!res.data || res.data.ok !== false)
        ? { ok: true, action: act, result: res.data }
        : { ok: false, action: act, error: (res.data && res.data.error) || res.error || 'April AI request failed.' };
    }

    case 'media': {
      const mediaAction = String(safePayload.action || safePayload.command || '').trim().toLowerCase();
      if (!VALID_MEDIA_ACTIONS.has(mediaAction)) {
        return { ok: false, action: act, error: 'Invalid media action.' };
      }
      const res = await deskPulseAuthedRequest({
        method: 'POST',
        reqPath: '/api/media',
        body: { action: mediaAction, deviceName: 'StreamPulse Studio' }
      });
      return res.ok && (!res.data || res.data.ok !== false)
        ? { ok: true, action: act, result: res.data }
        : { ok: false, action: act, error: (res.data && res.data.error) || res.error || 'Media action failed.' };
    }

    case 'volume': {
      const rawVolume = Number(safePayload.volume ?? safePayload.value);
      if (!Number.isFinite(rawVolume)) {
        return { ok: false, action: act, error: 'Invalid volume value.' };
      }
      const volume = Math.round(Math.max(0, Math.min(100, rawVolume)));
      const res = await deskPulseAuthedRequest({
        method: 'POST',
        reqPath: '/api/volume',
        body: { volume }
      });
      return res.ok && (!res.data || res.data.ok !== false)
        ? { ok: true, action: act, result: res.data }
        : { ok: false, action: act, error: (res.data && res.data.error) || res.error || 'Volume change failed.' };
    }

    default:
      return { ok: false, action: act, error: `Unknown DeskPulse action: ${act || '(empty)'}` };
  }
}

function isLoopbackRequest(req) {
  const remote = String((req && req.socket && req.socket.remoteAddress) || (req && req.ip) || '');
  return LOOPBACK_ADDRS.has(remote);
}

function requireLoopback(req, res, next) {
  if (!isLoopbackRequest(req)) {
    return res.status(403).json({ ok: false, error: 'Loopback access only.' });
  }
  next();
}

function safeCall(fn, fallback = null) {
  if (typeof fn !== 'function') return fallback;
  try {
    return fn();
  } catch (_) {
    return fallback;
  }
}

/**
 * Mounts additive Pulse Suite & DeskPulse Studio bridge routes on the Express app.
 * Leaves all existing StreamPulse Studio routes untouched.
 *
 * @param {import('express').Express} app
 * @param {object} deps
 */
function mountPulseSuiteRoutes(app, deps = {}) {
  const getControllers = () => {
    if (typeof deps.getWindowControllers === 'function') {
      return deps.getWindowControllers() || {};
    }
    return deps.windowControllers || {};
  };

  app.get('/api/pulse-suite/info', requireLoopback, (req, res) => {
    const controllers = getControllers();
    const sounds = safeCall(() => deps.soundboardManager && deps.soundboardManager.getAllSounds(), []);
    res.json({
      ok: true,
      app: 'StreamPulse Studio',
      version: (deps.pkg && deps.pkg.version) || null,
      twitch: safeCall(() => deps.twitchManager && deps.twitchManager.getStatus(), null),
      obs: safeCall(() => deps.obsManager && deps.obsManager.getStatus(), null),
      stats: safeCall(() => deps.statsManager && deps.statsManager.getStats(), null),
      soundsCount: Array.isArray(sounds) ? sounds.length : 0,
      overlayOpen: Boolean(safeCall(() => controllers.isOverlayOpen && controllers.isOverlayOpen(), false))
    });
  });

  app.post('/api/pulse-suite/focus', requireLoopback, (req, res) => {
    const controllers = getControllers();
    if (typeof controllers.focusMainWindow !== 'function') {
      return res.json({ ok: false, error: 'focusMainWindow controller is not available.' });
    }
    const focused = Boolean(safeCall(() => controllers.focusMainWindow(), false));
    res.json({ ok: focused, focused });
  });

  app.post('/api/pulse-suite/overlay-toggle', requireLoopback, (req, res) => {
    const controllers = getControllers();
    if (typeof controllers.toggleOverlay !== 'function') {
      return res.json({ ok: false, error: 'toggleOverlay controller is not available.' });
    }
    const toggleResult = safeCall(() => controllers.toggleOverlay(), undefined);
    const overlayOpen =
      typeof controllers.isOverlayOpen === 'function'
        ? Boolean(safeCall(() => controllers.isOverlayOpen(), false))
        : Boolean(toggleResult);
    res.json({ ok: true, overlayOpen });
  });

  app.post('/api/pulse-suite/say', requireLoopback, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const text = String(body.text ?? body.message ?? '').trim();
    if (!text) {
      return res.status(400).json({ ok: false, error: 'Text is required.' });
    }

    const sample = {
      id: `pulse-suite-${Date.now()}`,
      username: String(body.username || 'DeskPulse Studio').trim() || 'DeskPulse Studio',
      color: String(body.color || '#38bdf8').trim() || '#38bdf8',
      badges: Array.isArray(body.badges) ? body.badges.slice(0, 4).map(String) : ['SUITE'],
      originalText: text,
      translatedText: text,
      wasTranslated: false,
      detectedLang: String(body.lang || 'de').trim() || 'de',
      timestamp: new Date().toISOString()
    };

    if (typeof deps.broadcast === 'function') {
      safeCall(() => deps.broadcast('popupTest', sample));
    }
    res.json({ ok: true, text });
  });

  app.get('/api/deskpulse/status', requireLoopback, async (req, res) => {
    const status = await getDeskPulseStatus();
    res.json(status);
  });

  app.post('/api/deskpulse/action', requireLoopback, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await triggerDeskPulseAction(body.action, body.payload || {});
    res.json(result);
  });

  app.post('/api/deskpulse/launch', requireLoopback, async (req, res) => {
    const result = await triggerDeskPulseAction('launch', {});
    res.json(result);
  });
}

module.exports = {
  detectDeskPulseExe,
  getDeskPulseStatus,
  triggerDeskPulseAction,
  mountPulseSuiteRoutes
};
