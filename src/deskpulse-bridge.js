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
const EVENT_TIMEOUT_MS = 800;
const AI_TIMEOUT_MS = 15_000;

const HYPE_THRESHOLD = 75;
const HYPE_COOLDOWN_MS = 180_000;
const ACTIVITY_COOLDOWN_MS = 30_000;
const ACTIVITY_TYPE_RE = /raid|sub|resub|gift|cheer|bits/;

const DEFAULT_AUTOMATIONS = Object.freeze({
  obsAutoGaming: false,
  obsRestoreGaming: false,
  hypeReaction: true,
  chatPromoText: '⚡ Mein Setup läuft mit der kostenlosen Pulse Suite — StreamPulse Studio + DeskPulse Studio: https://github.com/bengessert-ui'
});

const VALID_MEDIA_ACTIONS = new Set(['play-pause', 'play', 'pause', 'prev', 'next', 'mute', 'stop']);
const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

let exeCache = { path: null, checkedAt: 0 };
let authCache = null; // { token, version, pcName, port, cachedAt }
let automationsAttached = false;
let lastObsStreaming = null;
let lastHypeEventAt = 0;
let lastActivityEventAt = 0;

/**
 * Resolves the dedicated Pulse Suite automation config file path.
 * Strictly isolated from `settings.json`.
 */
function getPulseSuiteConfigPath() {
  if (process.env.APPDATA && process.env.APPDATA.trim()) {
    return path.join(process.env.APPDATA, 'StreamPulse Studio', 'pulse-suite-config.json');
  }
  return path.join(__dirname, '..', 'pulse-suite-config.json');
}

function normalizeAutomations(raw, base = DEFAULT_AUTOMATIONS) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fallback = base && typeof base === 'object' ? base : DEFAULT_AUTOMATIONS;
  const rawPromo = typeof src.chatPromoText === 'string' ? src.chatPromoText.trim() : undefined;
  const basePromo = typeof fallback.chatPromoText === 'string' && fallback.chatPromoText.trim()
    ? fallback.chatPromoText.trim()
    : DEFAULT_AUTOMATIONS.chatPromoText;

  return {
    obsAutoGaming: typeof src.obsAutoGaming === 'boolean' ? src.obsAutoGaming : Boolean(fallback.obsAutoGaming),
    obsRestoreGaming: typeof src.obsRestoreGaming === 'boolean' ? src.obsRestoreGaming : Boolean(fallback.obsRestoreGaming),
    hypeReaction: typeof src.hypeReaction === 'boolean' ? src.hypeReaction : Boolean(fallback.hypeReaction),
    chatPromoText: (rawPromo !== undefined && rawPromo.length > 0 ? rawPromo : basePromo).slice(0, 500)
  };
}

/**
 * Loads Pulse Suite automation settings safely from `pulse-suite-config.json`.
 */
function loadAutomations() {
  const cfgPath = getPulseSuiteConfigPath();
  try {
    if (!fs.existsSync(cfgPath)) {
      return { ...DEFAULT_AUTOMATIONS };
    }
    const raw = fs.readFileSync(cfgPath, 'utf8');
    if (!raw || !raw.trim()) {
      return { ...DEFAULT_AUTOMATIONS };
    }
    const parsed = JSON.parse(raw);
    return normalizeAutomations(parsed, DEFAULT_AUTOMATIONS);
  } catch (_) {
    return { ...DEFAULT_AUTOMATIONS };
  }
}

/**
 * Merges and persists Pulse Suite automation settings atomically to `pulse-suite-config.json`.
 */
function saveAutomations(patch = {}) {
  const current = loadAutomations();
  const next = normalizeAutomations(patch, current);
  const cfgPath = getPulseSuiteConfigPath();
  const dir = path.dirname(cfgPath);
  const serialized = JSON.stringify(next, null, 2);

  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${cfgPath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, cfgPath);
    } catch (_) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch (__) {
        // Ignore cleanup failure.
      }
      fs.writeFileSync(cfgPath, serialized, 'utf8');
    }
  } catch (_) {
    // Keep silent on filesystem errors so callers never crash.
  }

  return next;
}

function toFiniteNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function extractRichTelemetry(telemetryPayload) {
  const root = telemetryPayload && typeof telemetryPayload === 'object' ? telemetryPayload : {};
  const telemetry = root.telemetry && typeof root.telemetry === 'object' ? root.telemetry : {};
  const media = root.media && typeof root.media === 'object' ? root.media : {};
  const audio = root.audio && typeof root.audio === 'object' ? root.audio : {};

  const rawCpu = toFiniteNumberOrNull(telemetry.cpuPercent ?? telemetry.cpu);
  const rawRam = toFiniteNumberOrNull(telemetry.memPercent ?? telemetry.ramPercent);
  const rawGpuLoad = toFiniteNumberOrNull(telemetry.gpuPercent ?? telemetry.gpu);
  const rawGpuTemp = toFiniteNumberOrNull(telemetry.gpuTemp);
  const rawVolume = toFiniteNumberOrNull(audio.volume);

  return {
    cpu: rawCpu !== null ? Math.round(rawCpu) : null,
    ram: rawRam !== null ? Math.round(rawRam) : null,
    gpuLoad: rawGpuLoad !== null ? Math.round(rawGpuLoad) : null,
    gpuTemp: rawGpuTemp !== null && rawGpuTemp > 0 ? Math.round(rawGpuTemp) : null,
    volume: rawVolume !== null ? Math.round(Math.max(0, Math.min(100, rawVolume))) : null,
    mediaTitle: typeof media.title === 'string' ? media.title : '',
    mediaArtist: typeof media.artist === 'string' ? media.artist : ''
  };
}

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

    const telemetryData = telemetryRes.ok && telemetryRes.data ? telemetryRes.data : {};
    const states = telemetryData.states && typeof telemetryData.states === 'object' ? telemetryData.states : {};
    const design = designRes.ok && designRes.data ? designRes.data : {};
    const rich = extractRichTelemetry(telemetryData);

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
      url: DESKPULSE_RELEASE_URL,
      ...rich,
      automations: loadAutomations()
    };
  }

  if (probe.reachable && probe.autoPairDisabled) {
    return {
      installed: true,
      running: true,
      autoPairDisabled: true,
      exePath,
      url: DESKPULSE_RELEASE_URL,
      automations: loadAutomations()
    };
  }

  if (exePath) {
    return {
      installed: true,
      running: false,
      exePath,
      url: DESKPULSE_RELEASE_URL,
      automations: loadAutomations()
    };
  }

  return {
    installed: false,
    running: false,
    url: DESKPULSE_RELEASE_URL,
    automations: loadAutomations()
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
 * Silently forwards a Pulse Suite automation event to DeskPulse Studio (`POST /api/pulse-suite/event`).
 * Uses cached `X-DP-Token` with auto-refresh via `/api/lan-autopair` and an 800ms timeout.
 */
async function sendDeskPulseEvent({ eventType, title, message }) {
  try {
    await deskPulseAuthedRequest({
      method: 'POST',
      reqPath: '/api/pulse-suite/event',
      body: {
        eventType: String(eventType || 'info'),
        title: String(title || 'Pulse Suite'),
        message: String(message || '')
      },
      timeoutMs: EVENT_TIMEOUT_MS
    });
  } catch (_) {
    // Silent by design when DeskPulse is offline or endpoint is unavailable.
  }
}

async function getDeskPulseGamingModeState() {
  try {
    const res = await deskPulseAuthedRequest({
      method: 'GET',
      reqPath: '/api/telemetry',
      timeoutMs: EVENT_TIMEOUT_MS
    });
    if (res.ok && res.data && res.data.states && typeof res.data.states.gamingMode === 'boolean') {
      return res.data.states.gamingMode;
    }
  } catch (_) {
    // Ignore transient errors.
  }
  return null;
}

function formatTwitchActivityEvent(kind, evt) {
  const user = String((evt && (evt.displayName || evt.username)) || '').trim();
  const who = user || 'Jemand';

  if (kind.includes('raid')) {
    const viewers = Number(evt && evt.viewers);
    const countPart = Number.isFinite(viewers) && viewers > 0 ? ` mit ${Math.round(viewers)} Zuschauern` : '';
    return {
      title: '🚀 Raid!',
      message: `${who} raidet den Stream${countPart}!`
    };
  }

  if (kind.includes('massgift')) {
    const count = Number(evt && (evt.count || evt.amount));
    const countPart = Number.isFinite(count) && count > 0 ? `${Math.round(count)} Gift-Subs` : 'Gift-Subs';
    return {
      title: '🎁 Sub-Bomb!',
      message: `${who} verschenkt ${countPart}!`
    };
  }

  if (kind.includes('gift')) {
    const recipient = String((evt && evt.recipient) || '').trim();
    const toPart = recipient ? ` an ${recipient}` : '';
    return {
      title: '🎁 Gift-Sub!',
      message: `${who} hat einen Sub${toPart} verschenkt!`
    };
  }

  if (kind.includes('resub')) {
    const months = Number(evt && (evt.months || evt.amount));
    const monthsPart = Number.isFinite(months) && months > 0 ? ` (${Math.round(months)} Monate)` : '';
    return {
      title: '⭐ Resub!',
      message: `${who} ist weiterhin Sub${monthsPart}!`
    };
  }

  if (kind.includes('cheer') || kind.includes('bits')) {
    const bits = Number(evt && (evt.bits || evt.amount));
    const bitsPart = Number.isFinite(bits) && bits > 0 ? `${Math.round(bits)} Bits` : 'Bits';
    return {
      title: '💎 Bits!',
      message: `${who} hat ${bitsPart} gecheert!`
    };
  }

  const tier = String((evt && evt.tier) || '').trim();
  const tierPart = tier ? ` (${tier})` : '';
  return {
    title: '⭐ Neuer Sub!',
    message: `${who} hat abonniert${tierPart}!`
  };
}

/**
 * Attaches read-only event-driven Pulse Suite automation listeners (guarded against duplicates).
 */
function attachPulseSuiteAutomations(deps = {}) {
  if (automationsAttached) {
    return;
  }
  automationsAttached = true;

  const { obsManager, statsManager, twitchManager } = deps;

  if (obsManager && typeof obsManager.on === 'function') {
    const initialObs = safeCall(() => obsManager.getStatus && obsManager.getStatus(), null);
    if (initialObs && typeof initialObs.isStreaming === 'boolean') {
      lastObsStreaming = initialObs.isStreaming;
    }

    obsManager.on('status', (st) => {
      if (!st || typeof st.isStreaming !== 'boolean') return;
      const prev = lastObsStreaming;
      const next = st.isStreaming;
      lastObsStreaming = next;
      if (prev === null || prev === next) return;

      const cfg = loadAutomations();
      if (prev === false && next === true && cfg.obsAutoGaming) {
        (async () => {
          const gamingOn = await getDeskPulseGamingModeState();
          if (gamingOn === false) {
            await deskPulseAuthedRequest({
              method: 'POST',
              reqPath: '/api/deskpulse-toggle',
              body: { key: 'gamingMode' },
              timeoutMs: EVENT_TIMEOUT_MS
            });
          }
          await sendDeskPulseEvent({
            eventType: 'obs_live',
            title: 'StreamPulse Live!',
            message: 'OBS Stream gestartet — Gaming-Modus aktiviert.'
          });
        })().catch(() => {});
      } else if (prev === true && next === false && cfg.obsRestoreGaming) {
        (async () => {
          const gamingOn = await getDeskPulseGamingModeState();
          if (gamingOn === true) {
            await deskPulseAuthedRequest({
              method: 'POST',
              reqPath: '/api/deskpulse-toggle',
              body: { key: 'gamingMode' },
              timeoutMs: EVENT_TIMEOUT_MS
            });
          }
          await sendDeskPulseEvent({
            eventType: 'obs_end',
            title: 'Stream beendet',
            message: 'OBS Stream gestoppt — Gaming-Modus wieder aus.'
          });
        })().catch(() => {});
      }
    });
  }

  if (statsManager && typeof statsManager.on === 'function') {
    statsManager.on('hypeUpdated', (h) => {
      const hypeScore = Number((h && (h.hypeScore ?? h.score)) || 0);
      if (!Number.isFinite(hypeScore) || hypeScore < HYPE_THRESHOLD) return;
      const cfg = loadAutomations();
      if (!cfg.hypeReaction) return;
      const now = Date.now();
      if (now - lastHypeEventAt < HYPE_COOLDOWN_MS) return;
      lastHypeEventAt = now;
      sendDeskPulseEvent({
        eventType: 'hype',
        title: '🔥 Hype-Alarm!',
        message: `StreamPulse Hype bei ${Math.round(hypeScore)}%!`
      }).catch(() => {});
    });
  }

  if (twitchManager && typeof twitchManager.on === 'function') {
    twitchManager.on('activity', (evt) => {
      const cfg = loadAutomations();
      if (!cfg.hypeReaction) return;
      const kind = String((evt && (evt.type || evt.kind)) || '').toLowerCase();
      if (!ACTIVITY_TYPE_RE.test(kind)) return;
      const now = Date.now();
      if (now - lastActivityEventAt < ACTIVITY_COOLDOWN_MS) return;
      lastActivityEventAt = now;
      const { title, message } = formatTwitchActivityEvent(kind, evt);
      sendDeskPulseEvent({ eventType: kind, title, message }).catch(() => {});
    });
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
  attachPulseSuiteAutomations(deps);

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

  app.post('/api/pulse-suite/chat-promo', requireLoopback, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const customText = typeof body.text === 'string' ? body.text.trim() : '';
    const text = (customText || loadAutomations().chatPromoText || '').trim().slice(0, 500);
    if (!text) {
      return res.json({ ok: false, error: 'Kein Promo-Text konfiguriert.' });
    }

    const tm = deps.twitchManager;
    const status = safeCall(() => tm && tm.getStatus && tm.getStatus(), null);
    if (!tm || typeof tm.sendChatMessage !== 'function' || !status || !status.connected || !status.isAuthenticated) {
      return res.json({ ok: false, error: 'Twitch ist aktuell nicht verbunden oder nicht angemeldet.' });
    }

    const targetChannel = String(status.channel || '').trim();
    if (!targetChannel) {
      return res.json({ ok: false, error: 'Twitch ist aktuell nicht verbunden oder nicht angemeldet.' });
    }

    try {
      await tm.sendChatMessage(text, targetChannel);
      return res.json({ ok: true, channel: targetChannel, text });
    } catch (err) {
      return res.json({ ok: false, error: (err && err.message) || 'Twitch-Nachricht konnte nicht gesendet werden.' });
    }
  });

  app.get('/api/deskpulse/automations', requireLoopback, (req, res) => {
    res.json({ ok: true, automations: loadAutomations() });
  });

  app.post('/api/deskpulse/automations', requireLoopback, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const automations = saveAutomations(body);
    res.json({ ok: true, automations });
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
  loadAutomations,
  saveAutomations,
  attachPulseSuiteAutomations,
  mountPulseSuiteRoutes
};
