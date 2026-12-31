const { app, BrowserWindow, session, screen, shell, Tray, Menu, globalShortcut, desktopCapturer } = require('electron');
const path = require('path');

// Ensure canonical userData directory across all versions and installers
if (app && typeof app.setName === 'function') {
  app.setName('StreamPulse Studio');
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-ipc-flooding-protection');

const { startServer, registerWindowControllers, triggerEmergencyStop, notifyOverlayStatus, notifyStreamPipStatus, broadcastHotkeyAction } = require('./server');
const { hasAiVoiceWork, shutdownAiVoices } = require('./server');
const { notifySettingsChanged } = require('./server');
const settingsManager = require('./settings-manager');
const twitchManager = require('./twitch-client');

let mainWindow = null;
let overlayWindow = null;
let popupWindow = null;
let authWindow = null;
let streamPiPWindow = null;
let modWindow = null;
let tray = null;
let isQuitting = false;
let popupDragModeActive = false;
let activePort = 3333;
let splitCamSelection = { sourceId: '', includeAudio: true };

process.on('uncaughtException', (err) => {
  console.error('[Main] Abgefangener Fehler:', err);
});

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getAvailableDisplays() {
  try {
    const displays = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    return displays.map((d, idx) => ({
      index: idx,
      id: d.id,
      label: `Monitor ${idx + 1} (${d.bounds.width}x${d.bounds.height})${d.id === primaryId ? ' - Hauptbildschirm' : ''}`,
      width: d.bounds.width,
      height: d.bounds.height
    }));
  } catch (e) {
    return [{ index: 0, label: 'Hauptbildschirm (Standard)', width: 1920, height: 1080 }];
  }
}

function applyClickThrough(win, ignore) {
  if (!win || win.isDestroyed()) return;
  // CRITICAL: NEVER pass { forward: true } on Windows!
  // { forward: true } installs a global WH_MOUSE_LL low-level mouse hook that breaks clicking
  // minimized apps out of the Windows System Tray and blocks interaction with other windows.
  win.setIgnoreMouseEvents(Boolean(ignore));
}

function computePopupBounds(settings) {
  const displays = screen.getAllDisplays();
  const displayIdx = Math.max(0, Math.min(displays.length - 1, Number(settings.popupDisplayIndex) || 0));
  const targetDisplay = displays[displayIdx] || screen.getPrimaryDisplay();
  const workArea = targetDisplay.workArea;

  const width = Math.max(260, Math.min(1000, Number(settings.popupWidth) || 410));
  const height = Math.max(180, Math.min(workArea.height, Math.min(1200, Number(settings.popupHeight) || 560)));

  if (settings.popupPosition === 'custom' && settings.popupCustomX !== null && settings.popupCustomY !== null) {
    // Clamp custom popup strictly inside workArea so it NEVER covers the Windows Taskbar / System Tray!
    const rawX = Math.round(Number(settings.popupCustomX));
    const rawY = Math.round(Number(settings.popupCustomY));
    const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
    const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);
    return {
      x: Math.max(workArea.x, Math.min(maxX, rawX)),
      y: Math.max(workArea.y, Math.min(maxY, rawY)),
      width,
      height
    };
  }

  const offsetX = Number(settings.popupOffsetX) || 24;
  const offsetY = Number(settings.popupOffsetY) || 24;
  const pos = settings.popupPosition || 'top-right';

  let x = workArea.x + workArea.width - width - offsetX;
  let y = workArea.y + offsetY;

  if (pos === 'top-left') {
    x = workArea.x + offsetX;
    y = workArea.y + offsetY;
  } else if (pos === 'top-center') {
    x = workArea.x + Math.round((workArea.width - width) / 2);
    y = workArea.y + offsetY;
  } else if (pos === 'middle-left') {
    x = workArea.x + offsetX;
    y = workArea.y + Math.round((workArea.height - height) / 2);
  } else if (pos === 'middle-center') {
    x = workArea.x + Math.round((workArea.width - width) / 2);
    y = workArea.y + Math.round((workArea.height - height) / 2);
  } else if (pos === 'middle-right') {
    x = workArea.x + workArea.width - width - offsetX;
    y = workArea.y + Math.round((workArea.height - height) / 2);
  } else if (pos === 'bottom-right') {
    x = workArea.x + workArea.width - width - offsetX;
    y = workArea.y + workArea.height - height - offsetY;
  } else if (pos === 'bottom-left') {
    x = workArea.x + offsetX;
    y = workArea.y + workArea.height - height - offsetY;
  } else if (pos === 'bottom-center') {
    x = workArea.x + Math.round((workArea.width - width) / 2);
    y = workArea.y + workArea.height - height - offsetY;
  }

  return { x, y, width, height };
}

function registerGlobalHotkeys(settings) {
  try {
    globalShortcut.unregisterAll();
    if (!settings || settings.hotkeysEnabled === false) {
      return;
    }

    const safeRegister = (key, action, handler) => {
      const cleanKey = String(key || '').trim();
      if (!cleanKey) return;
      try {
        globalShortcut.register(cleanKey, async () => {
          console.log(`[Hotkeys] Global Shortcut "${cleanKey}" getriggert -> Aktion: ${action}`);
          try {
            if (typeof handler === 'function') {
              await handler();
            }
          } catch (e) {
            console.warn(`[Hotkeys] Handler Fehler für ${action}:`, e.message);
          }
          if (typeof broadcastHotkeyAction === 'function') {
            broadcastHotkeyAction(action, cleanKey);
          }
          if (mainWindow && mainWindow.webContents) {
            mainWindow.webContents.send('global-hotkey-trigger', { action, key: cleanKey });
          }
        });
      } catch (e) {
        console.warn(`[Hotkeys] Konnte Shortcut "${cleanKey}" nicht registrieren:`, e.message);
      }
    };

    // 1. TTS Steuerung (nur registrieren, wenn vom Nutzer explizit belegt!)
    safeRegister(settings.hotkeyEmergencyMute, 'emergency_mute', () => {
      if (typeof triggerEmergencyStop === 'function') triggerEmergencyStop();
    });

    safeRegister(settings.hotkeyPauseResumeTTS, 'pause_resume_tts');

    safeRegister(settings.hotkeySkipTTS, 'skip_tts');
    safeRegister(settings.hotkeyClearQueue, 'clear_queue');
    safeRegister(settings.hotkeyVolumeUp, 'volume_up');
    safeRegister(settings.hotkeyVolumeDown, 'volume_down');

    // 2. Overlays & Player
    safeRegister(settings.hotkeyToggleOverlay, 'toggle_overlay', () => {
      toggleOverlayWindow();
    });

    safeRegister(settings.hotkeyTogglePip, 'toggle_pip', () => {
      toggleStreamPipWindow();
    });

    safeRegister(settings.hotkeyToggleTheater, 'toggle_theater');

    // 3. Voice Changer & Mikrofon
    safeRegister(settings.hotkeyToggleVoiceChanger, 'toggle_voice_changer');
    safeRegister(settings.hotkeyVoiceNextPreset, 'voice_next_preset');
    safeRegister(settings.hotkeyVoicePrevPreset, 'voice_prev_preset');
    safeRegister(settings.hotkeyVoiceMuteMic, 'voice_mute_mic');

    // 4. Soundboard Quick Slots
    safeRegister(settings.hotkeySoundSlot1, 'sound_slot_1');
    safeRegister(settings.hotkeySoundSlot2, 'sound_slot_2');
    safeRegister(settings.hotkeySoundSlot3, 'sound_slot_3');
    safeRegister(settings.hotkeySoundSlot4, 'sound_slot_4');

    // 5. Twitch Aktionen
    safeRegister(settings.hotkeyCreateClip, 'create_clip', async () => {
      try {
        if (twitchManager && typeof twitchManager.createClip === 'function') {
          await twitchManager.createClip();
        }
      } catch (e) {
        console.warn('[Hotkeys] Clip creation error:', e);
      }
    });

    safeRegister(settings.hotkeyStreamMarker, 'stream_marker', async () => {
      try {
        if (twitchManager && typeof twitchManager.createStreamMarker === 'function') {
          await twitchManager.createStreamMarker(null, 'In-Game Highlight');
        }
      } catch (e) {
        console.warn('[Hotkeys] Stream marker error:', e);
      }
    });
  } catch (err) {
    console.warn('[Hotkeys] Error registering shortcuts:', err.message);
  }
}

async function createMainWindow() {
  const iconPath = path.join(__dirname, '..', 'public', 'icon.png');
  const settings = settingsManager.get();

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 920,
    minWidth: settings.liteMode ? 640 : 1040,
    minHeight: settings.liteMode ? 600 : 720,
    title: `StreamPulse ${settings.liteMode ? 'Lite' : 'Studio'} ${app.getVersion()}`,
    icon: iconPath,
    show: !settings.startMinimized,
    backgroundColor: '#090b10',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,
      backgroundThrottling: false,
      partition: 'persist:twitch_user'
    }
  });

  mainWindow.setMenuBarVisibility(false);

  // Attach Face-Filter camera bridge preload to embedded Apps Hub <webview> (Ome.tv & Web Apps)
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    if (params && params.partition === 'persist:streampulse_apps') {
      webPreferences.preload = path.join(__dirname, 'apps-webview-preload.js');
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = false; // Allows clean getUserMedia canvas hook inside page world
      webPreferences.backgroundThrottling = false; // CRITICAL: Never freeze Ome.tv cam/audio when switching tabs!
    }
  });

  mainWindow.webContents.on('console-message', (e, level, msg) => {
    console.log('[Renderer]', msg);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.includes('overlay.html')) {
      createOverlayWindow();
      return { action: 'deny' };
    }
    if (url.includes('stream-pip.html')) {
      toggleStreamPiPWindow();
      return { action: 'deny' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    const currentSettings = settingsManager.get();
    if (!isQuitting && currentSettings.closeToTray) {
      event.preventDefault();
      // Safety: immediately disconnect any live Ome.tv session before hiding to tray!
      mainWindow.webContents.executeJavaScript('if (typeof window.stopOmeTvInBackground === "function") window.stopOmeTvInBackground("Tray");', false).catch(() => {});
      mainWindow.hide();
      return false;
    }
    mainWindow = null;
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
    if (modWindow && !modWindow.isDestroyed()) modWindow.close();
    if (popupWindow && !popupWindow.isDestroyed()) popupWindow.close();
    if (streamPiPWindow && !streamPiPWindow.isDestroyed()) streamPiPWindow.close();
    if (authWindow && !authWindow.isDestroyed()) authWindow.close();
  });

  mainWindow.on('minimize', (event) => {
    const currentSettings = settingsManager.get();
    if (currentSettings.minimizeToTray) {
      event.preventDefault();
      mainWindow.webContents.executeJavaScript('if (typeof window.stopOmeTvInBackground === "function") window.stopOmeTvInBackground("Tray");', false).catch(() => {});
      mainWindow.hide();
    }
  });

  await mainWindow.loadURL(`http://127.0.0.1:${activePort}/${settings.liteMode ? 'lite.html' : 'index.html'}`);
}

function updateAutostartSettings(settings) {
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(settings.autoStartWithWindows),
      openAsHidden: Boolean(settings.startMinimized)
    });
  } catch (e) {}
}

function createTray() {
  if (tray) return;
  const iconPath = path.join(__dirname, '..', 'public', 'icon.png');
  try {
    tray = new Tray(iconPath);
    tray.setToolTip('StreamPulse Studio - Next-Gen Twitch Audio & Stream Suite');
    updateTrayMenu();

    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });

    tray.on('click', () => {
      if (mainWindow) {
        if (mainWindow.isVisible()) {
          mainWindow.focus();
        } else {
          mainWindow.show();
        }
      }
    });
  } catch (e) {
    console.warn('Tray init warning:', e.message);
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const settings = settingsManager.get();
  const contextMenu = Menu.buildFromTemplate([
    { label: `StreamPulse ${settings.liteMode ? 'Lite' : 'Studio'} ${app.getVersion()}`, enabled: false },
    { label: settings.channel ? `Kanal: #${settings.channel}` : 'Kein Kanal verbunden', enabled: false },
    { type: 'separator' },
    {
      label: 'Hauptfenster anzeigen',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: '💬 Chat-Overlay ein/aus',
      click: () => toggleOverlayWindow()
    },
    {
      label: '📺 Stream PiP-Player ein/aus',
      visible: !settings.liteMode,
      click: () => toggleStreamPiPWindow(settings.channel || 'crew_sun79')
    },
    {
      label: settings.ttsEnabled ? '🔊 Sprachausgabe: Aktiv' : '🔇 Sprachausgabe: Stumm',
      click: () => {
        const next = !settings.ttsEnabled;
        notifySettingsChanged(settingsManager.save({ ttsEnabled: next }));
      }
    },
    { type: 'separator' },
    {
      label: 'Beenden (Komplett schließen)',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
}

function toggleStreamPiPWindow(channelName, explicitOpen = null) {
  const settings = settingsManager.get();
  if (settings.liteMode && explicitOpen !== false) return false;
  const ch = (channelName || settings.activeChatTab || settings.channel || 'crew_sun79').toLowerCase().replace(/^#/, '');

  if (streamPiPWindow && !streamPiPWindow.isDestroyed()) {
    if (explicitOpen === true) {
      if (streamPiPWindow.isMinimized()) streamPiPWindow.restore();
      streamPiPWindow.show();
      streamPiPWindow.focus();
      if (typeof notifyStreamPipStatus === 'function') notifyStreamPipStatus(true, ch);
      return true;
    } else if (explicitOpen === false) {
      streamPiPWindow.close();
      streamPiPWindow = null;
      if (typeof notifyStreamPipStatus === 'function') notifyStreamPipStatus(false);
      return false;
    } else {
      if (streamPiPWindow.isVisible()) {
        streamPiPWindow.close();
        streamPiPWindow = null;
        if (typeof notifyStreamPipStatus === 'function') notifyStreamPipStatus(false);
        return false;
      } else {
        streamPiPWindow.show();
        streamPiPWindow.focus();
        if (typeof notifyStreamPipStatus === 'function') notifyStreamPipStatus(true, ch);
        return true;
      }
    }
  }

  if (explicitOpen === false) return false;

  const iconPath = path.join(__dirname, '..', 'public', 'icon.png');
  const isPinned = settings.streamPipAlwaysOnTop !== false;
  const opacity = Math.max(0.15, Math.min(1, (Number(settings.streamPipOpacity ?? 100)) / 100));

  streamPiPWindow = new BrowserWindow({
    width: Number(settings.streamPipWidth) || 480,
    height: Number(settings.streamPipHeight) || 310,
    minWidth: 260,
    minHeight: 160,
    title: `Twitch Stream - #${ch}`,
    icon: iconPath,
    alwaysOnTop: isPinned,
    frame: false,
    transparent: true,
    backgroundColor: '#000000',
    resizable: true,
    hasShadow: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      partition: 'persist:twitch_user'
    }
  });

  streamPiPWindow.setAlwaysOnTop(isPinned, 'floating');
  streamPiPWindow.setVisibleOnAllWorkspaces(true);
  streamPiPWindow.setOpacity(opacity);

  if (settings.streamPipClickThrough) {
    applyClickThrough(streamPiPWindow, true);
  }

  streamPiPWindow.loadURL(`http://127.0.0.1:${activePort}/stream-pip.html?channel=${encodeURIComponent(ch)}`);

  if (typeof notifyStreamPipStatus === 'function') {
    notifyStreamPipStatus(true, ch);
  }

  // Remember size when user resizes the PiP window (debounced 300ms to prevent disk I/O stutter!)
  let pipResizeTimer = null;
  streamPiPWindow.on('resize', () => {
    if (!streamPiPWindow || streamPiPWindow.isDestroyed()) return;
    if (pipResizeTimer) clearTimeout(pipResizeTimer);
    pipResizeTimer = setTimeout(() => {
      if (!streamPiPWindow || streamPiPWindow.isDestroyed()) return;
      const [w, h] = streamPiPWindow.getSize();
      settingsManager.save({ streamPipWidth: w, streamPipHeight: h });
    }, 300);
  });

  streamPiPWindow.on('closed', () => {
    streamPiPWindow = null;
    if (typeof notifyStreamPipStatus === 'function') {
      notifyStreamPipStatus(false);
    }
  });

  return true;
}

function updateStreamPiPWindow(settings) {
  if (!streamPiPWindow || streamPiPWindow.isDestroyed()) return;
  const isPinned = settings.streamPipAlwaysOnTop !== false;
  streamPiPWindow.setAlwaysOnTop(isPinned, 'floating');
  streamPiPWindow.setVisibleOnAllWorkspaces(true);

  if (settings.streamPipOpacity !== undefined) {
    const op = Math.max(0.15, Math.min(1, Number(settings.streamPipOpacity) / 100));
    streamPiPWindow.setOpacity(op);
  }

  if (settings.streamPipClickThrough !== undefined) {
    applyClickThrough(streamPiPWindow, Boolean(settings.streamPipClickThrough));
  }

  if (settings.streamPipWidth && settings.streamPipHeight) {
    const [curW, curH] = streamPiPWindow.getSize();
    const targetW = Number(settings.streamPipWidth);
    const targetH = Number(settings.streamPipHeight);
    if (Math.abs(curW - targetW) > 5 || Math.abs(curH - targetH) > 5) {
      streamPiPWindow.setSize(targetW, targetH);
    }
  }
}

function isOverlayWindowOpen() {
  return Boolean(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible());
}

function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    if (overlayWindow.isMinimized()) overlayWindow.restore();
    overlayWindow.show();
    overlayWindow.focus();
    if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(true);
    return true;
  }

  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenW } = primaryDisplay.workAreaSize;
  const iconPath = path.join(__dirname, '..', 'public', 'icon.png');
  const settings = settingsManager.get();
  const w = Math.max(260, Math.min(1000, Number(settings.overlayWidth) || 440));
  const h = Math.max(200, Math.min(1200, Number(settings.overlayHeight) || 640));
  const posX = settings.overlayX !== undefined && settings.overlayX !== null ? Math.round(Number(settings.overlayX)) : Math.max(20, screenW - w - 30);
  const posY = settings.overlayY !== undefined && settings.overlayY !== null ? Math.round(Number(settings.overlayY)) : 60;

  overlayWindow = new BrowserWindow({
    width: w,
    height: h,
    x: posX,
    y: posY,
    minWidth: 240,
    minHeight: 180,
    title: 'Twitch Chat Overlay',
    icon: iconPath,
    frame: false,
    transparent: true,
    alwaysOnTop: settings.overlayAlwaysOnTop !== false,
    hasShadow: false,
    resizable: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,
      backgroundThrottling: false,
      partition: 'persist:twitch_user'
    }
  });

  overlayWindow.setAlwaysOnTop(settings.overlayAlwaysOnTop !== false, 'floating');
  overlayWindow.setVisibleOnAllWorkspaces(true);

  updateOverlayWindowSettings(settings);
  overlayWindow.loadURL(`http://127.0.0.1:${activePort}/overlay.html`);

  overlayWindow.once('ready-to-show', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.show();
      if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(true);
    }
  });

  overlayWindow.on('resize', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const [w, h] = overlayWindow.getSize();
    settingsManager.save({ overlayWidth: w, overlayHeight: h });
  });

  overlayWindow.on('moved', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const [x, y] = overlayWindow.getPosition();
    settingsManager.save({ overlayX: x, overlayY: y });
  });

  overlayWindow.on('show', () => {
    if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(true);
  });

  overlayWindow.on('hide', () => {
    if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(false);
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(false);
  });

  if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(true);
  return true;
}

function closeOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
    overlayWindow = null;
  }
  if (typeof notifyOverlayStatus === 'function') notifyOverlayStatus(false);
  return false;
}

function toggleOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    closeOverlayWindow();
    return false;
  } else {
    createOverlayWindow();
    return true;
  }
}

function updateOverlayWindowSettings(settings) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const clickThrough = Boolean(settings.overlayClickThrough);
  overlayWindow.setAlwaysOnTop(settings.overlayAlwaysOnTop !== false, 'floating');
  overlayWindow.setFocusable(!clickThrough);
  applyClickThrough(overlayWindow, clickThrough);
  const w = Math.max(240, Math.min(1200, Number(settings.overlayWidth) || 440));
  const h = Math.max(180, Math.min(1400, Number(settings.overlayHeight) || 640));
  const currentBounds = overlayWindow.getBounds();
  if (currentBounds.width !== w || currentBounds.height !== h) {
    overlayWindow.setSize(w, h);
  }
}

function createOrUpdatePopupWindow(settings) {
  if (!settings.popupEnabled && !popupDragModeActive) {
    if (popupWindow && !popupWindow.isDestroyed()) {
      applyClickThrough(popupWindow, true);
      popupWindow.hide();
    }
    return;
  }

  const bounds = computePopupBounds(settings);

  if (!popupWindow || popupWindow.isDestroyed()) {
    popupWindow = new BrowserWindow({
      ...bounds,
      title: 'Twitch On-Screen Popups',
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      focusable: popupDragModeActive,
      skipTaskbar: true,
      hasShadow: false,
      resizable: true,
      minWidth: 260,
      minHeight: 180,
      movable: true,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false
      }
    });

    popupWindow.setAlwaysOnTop(true, 'floating');
    applyClickThrough(popupWindow, !popupDragModeActive && settings.popupClickThrough !== false);
    popupWindow.loadURL(`http://127.0.0.1:${activePort}/popup.html`);

    popupWindow.once('ready-to-show', () => {
      if (!popupWindow || popupWindow.isDestroyed()) return;
      if (popupDragModeActive) {
        popupWindow.show();
      } else {
        popupWindow.showInactive();
      }
    });

    popupWindow.on('resize', () => {
      if (!popupWindow || popupWindow.isDestroyed()) return;
      const [w, h] = popupWindow.getSize();
      settingsManager.save({ popupWidth: w, popupHeight: h });
    });

    popupWindow.on('moved', () => {
      if (popupDragModeActive && popupWindow && !popupWindow.isDestroyed()) {
        const b = popupWindow.getBounds();
        settingsManager.save({
          popupPosition: 'custom',
          popupUseCustomPos: true,
          popupCustomX: b.x,
          popupCustomY: b.y
        });
      }
    });

    popupWindow.on('closed', () => {
      popupWindow = null;
    });
  } else {
    if (!popupDragModeActive) {
      popupWindow.setBounds(bounds);
    } else {
      popupWindow.setSize(bounds.width, bounds.height);
    }
    popupWindow.setFocusable(Boolean(popupDragModeActive));
    popupWindow.setAlwaysOnTop(true, 'floating');
    applyClickThrough(popupWindow, !popupDragModeActive && settings.popupClickThrough !== false);
    if (!popupWindow.isVisible()) {
      popupWindow.showInactive();
    }
  }
}

function setPopupDragMode(enabled) {
  popupDragModeActive = Boolean(enabled);
  const settings = settingsManager.get();
  if (!popupWindow || popupWindow.isDestroyed()) {
    createOrUpdatePopupWindow(settings);
  }
  if (popupWindow && !popupWindow.isDestroyed()) {
    if (popupDragModeActive) {
      popupWindow.setFocusable(true);
      applyClickThrough(popupWindow, false);
      popupWindow.show();
    } else {
      const b = popupWindow.getBounds();
      settingsManager.save({
        popupPosition: 'custom',
        popupUseCustomPos: true,
        popupCustomX: b.x,
        popupCustomY: b.y,
        popupWidth: b.width,
        popupHeight: b.height
      });
      popupWindow.setFocusable(false);
      applyClickThrough(popupWindow, settings.popupClickThrough !== false);
    }
  }
}

function openAuthWindow(url, onTokenCaptured) {
  if (authWindow && !authWindow.isDestroyed()) {
    try {
      authWindow.destroy();
    } catch (e) {}
    authWindow = null;
  }

  const targetInitialUrl = url || 'https://www.twitch.tv/login';
  const isActivateFlow = String(targetInitialUrl).includes('/activate');

  const iconPath = path.join(__dirname, '..', 'public', 'icon.png');
  authWindow = new BrowserWindow({
    width: 680,
    height: 800,
    title: 'Twitch Anmeldung & Autorisierung (Google / Twitch)',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      partition: 'persist:twitch_user'
    }
  });

  // Standard Chrome User-Agent so Google & Twitch OAuth work cleanly
  authWindow.webContents.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  const userSession = session.fromPartition('persist:twitch_user');
  let tokenHandled = false;

  const handleCapturedWebToken = async (tokenValue, shouldClose = true) => {
    if (!tokenValue || tokenHandled) return;
    if (typeof twitchManager.setSessionToken === 'function') {
      twitchManager.setSessionToken(tokenValue);
    }
    settingsManager.save({ authSessionToken: tokenValue });

    // Falls wir im Device-Activate-Flow sind, speichere das Session-Cookie schon mal als Fallback,
    // aber lass den Nutzer im Fenster auf "Aktivieren / Autorisieren" klicken (oder nutze es sofort, falls noch nicht eingeloggt)
    if (!shouldClose) {
      if (!twitchManager.isAuthenticated) {
        const val = await twitchManager.validateToken(tokenValue);
        if (val && val.valid) {
          twitchManager.emit('status', twitchManager.getStatus());
        }
      }
      return;
    }

    const val = await twitchManager.validateToken(tokenValue);
    if (val && val.valid) {
      tokenHandled = true;
      if (typeof onTokenCaptured === 'function') {
        onTokenCaptured(tokenValue);
      } else {
        twitchManager.emit('authSuccess', val);
        const targetCh = twitchManager.currentChannel || val.login;
        if (targetCh) {
          await twitchManager.connect(targetCh, true).catch(() => {});
        }
      }
      setTimeout(() => closeAuthWindow(), 350);
    }
  };

  const onCookieChanged = async (event, cookie, cause, removed) => {
    if (removed) return;
    if (cookie && cookie.domain && cookie.domain.includes('twitch.tv') && cookie.name === 'auth-token') {
      if (cookie.value) {
        console.log('[Twitch] auth-token Cookie erfasst!');
        await handleCapturedWebToken(cookie.value, !isActivateFlow);
      }
    }
  };
  userSession.cookies.on('changed', onCookieChanged);

  const checkExistingCookiesOnNav = async (navUrl) => {
    try {
      if (!navUrl || tokenHandled) return;
      const u = String(navUrl).toLowerCase();
      if (!u.includes('twitch.tv')) return;
      const isLoginPage = u.includes('/login') || u.includes('/signup') || u.includes('passport.twitch.tv');
      if (isLoginPage) return;

      const cookies = await userSession.cookies.get({ name: 'auth-token' });
      const authCookie = Array.isArray(cookies)
        ? cookies.find((c) => c.domain && c.domain.includes('twitch.tv') && c.value)
        : null;

      if (authCookie && authCookie.value) {
        const currentlyOnActivate = u.includes('/activate');
        await handleCapturedWebToken(authCookie.value, !currentlyOnActivate);
      }

      // Komfort-Helfer auf twitch.tv/activate: Wenn der 8-stellige Code bereits in der URL steht,
      // automatisch auf den ersten "Aktivieren"-Button klicken, damit direkt "Autorisieren" erscheint
      if (u.includes('/activate') && authWindow && !authWindow.isDestroyed()) {
        authWindow.webContents.executeJavaScript(`
          (function() {
            try {
              const btn = document.querySelector('button[data-a-target="activate-device-button"]') ||
                          document.querySelector('form button[type="submit"]');
              const inp = document.querySelector('input[name="user-code"], input[data-a-target="user-code-input"], input[type="text"]');
              if (btn && (!inp || (inp.value && inp.value.trim().length >= 6)) && !window.__spAutoActivated) {
                window.__spAutoActivated = true;
                setTimeout(() => btn.click(), 300);
              }
            } catch (e) {}
          })();
        `).catch(() => {});
      }
    } catch (e) {}
  };

  const checkUrlForToken = (navUrl) => {
    if (!navUrl) return;
    const match = String(navUrl).match(/[#?&]access_token=([^&]+)/i);
    if (match && match[1]) {
      const token = decodeURIComponent(match[1]);
      tokenHandled = true;
      if (typeof onTokenCaptured === 'function') {
        onTokenCaptured(token);
      } else {
        handleCapturedWebToken(token, true);
      }
      setTimeout(() => closeAuthWindow(), 250);
      return;
    }
    checkExistingCookiesOnNav(navUrl);
  };

  authWindow.webContents.on('will-redirect', (event, navUrl) => checkUrlForToken(navUrl));
  authWindow.webContents.on('did-redirect-navigation', (event, navUrl) => checkUrlForToken(navUrl));
  authWindow.webContents.on('did-navigate', (event, navUrl) => checkUrlForToken(navUrl));
  authWindow.webContents.on('did-navigate-in-page', (event, navUrl) => checkUrlForToken(navUrl));
  authWindow.webContents.on('did-finish-load', () => {
    if (authWindow && !authWindow.isDestroyed()) {
      checkExistingCookiesOnNav(authWindow.webContents.getURL());
    }
  });

  authWindow.loadURL(targetInitialUrl);

  authWindow.on('closed', () => {
    authWindow = null;
    userSession.cookies.removeListener('changed', onCookieChanged);
    checkTwitchSessionCookies(true);
  });
}

async function checkTwitchSessionCookies(emitSuccessIfNew = false) {
  try {
    const s = settingsManager.get();
    const userSession = session.fromPartition('persist:twitch_user');
    const cookies = await userSession.cookies.get({ name: 'auth-token' });
    const authCookie = Array.isArray(cookies)
      ? cookies.find((c) => c.domain && c.domain.includes('twitch.tv') && c.value)
      : null;

    if (authCookie && authCookie.value) {
      if (typeof twitchManager.setSessionToken === 'function') {
        twitchManager.setSessionToken(authCookie.value);
      }
      if (!s.authSessionToken) {
        settingsManager.save({ authSessionToken: authCookie.value });
      }
    }

    // Überschreibe niemals einen bereits gültigen offiziellen Device/API-Token mit dem Web-Browser-Cookie!
    if (s.authOAuthToken && s.authOAuthToken !== 'manual_user' && s.authClientId && s.authClientId !== 'kimne78kx3ncx6brgo4mv6wki5h1ko') {
      await twitchManager.validateToken(s.authOAuthToken).catch(() => {});
      return;
    }

    if (authCookie && authCookie.value) {
      console.log('[Twitch] Gespeicherter auth-token Cookie gefunden');
      const wasAuthed = twitchManager.isAuthenticated;
      const val = await twitchManager.validateToken(authCookie.value);
      if (val && val.valid && (emitSuccessIfNew || !wasAuthed)) {
        twitchManager.emit('authSuccess', val);
        const targetCh = twitchManager.currentChannel || val.login;
        if (targetCh) {
          await twitchManager.connect(targetCh, true).catch(() => {});
        }
      }
    }
  } catch (e) {}
}

function closeAuthWindow() {
  if (authWindow && !authWindow.isDestroyed()) {
    authWindow.close();
    authWindow = null;
  }
}

function createModWindow(channelName = '') {
  const settings = settingsManager.get();
  const ch = String(channelName || settings.activeChatTab || settings.channel || '').replace(/^#/, '').trim().toLowerCase();
  const url = `http://127.0.0.1:${activePort}/mod-window.html${ch ? `?channel=${encodeURIComponent(ch)}` : ''}`;

  if (modWindow && !modWindow.isDestroyed()) {
    modWindow.loadURL(url).catch(() => {});
    modWindow.show();
    modWindow.focus();
    return true;
  }

  const iconPath = path.join(__dirname, '..', 'public', 'icon.png');
  modWindow = new BrowserWindow({
    width: 920,
    height: 680,
    minWidth: 680,
    minHeight: 500,
    title: ch ? `StreamPulse Mod-Fenster · #${ch}` : 'StreamPulse Mod-Fenster',
    icon: iconPath,
    backgroundColor: '#09090d',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  modWindow.setMenuBarVisibility(false);
  modWindow.loadURL(url).catch(() => {});
  modWindow.on('closed', () => { modWindow = null; });
  return true;
}

function closeModWindow() {
  if (modWindow && !modWindow.isDestroyed()) {
    modWindow.close();
    modWindow = null;
  }
}

function setModWindowPinned(pinned) {
  if (modWindow && !modWindow.isDestroyed()) {
    modWindow.setAlwaysOnTop(Boolean(pinned), 'floating');
  }
}

registerWindowControllers({
  prepareAppModeChange: (liteMode) => {
    if (popupDragModeActive) setPopupDragMode(false);
    if (liteMode) {
      if (streamPiPWindow && !streamPiPWindow.isDestroyed()) streamPiPWindow.close();
      closeModWindow();
      closeAuthWindow();
    }
  },
  switchAppMode: (liteMode) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setMinimumSize(liteMode ? 640 : 1040, liteMode ? 600 : 720);
      mainWindow.setTitle(`StreamPulse ${liteMode ? 'Lite' : 'Studio'} ${app.getVersion()}`);
      mainWindow.loadURL(`http://127.0.0.1:${activePort}/${liteMode ? 'lite.html' : 'index.html'}`).catch(error => console.warn('[Ansicht]', error.message));
    }
  },
  openOverlay: createOverlayWindow,
  closeOverlay: closeOverlayWindow,
  toggleOverlay: toggleOverlayWindow,
  isOverlayOpen: isOverlayWindowOpen,
  focusMainWindow: () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return true;
    }
    return false;
  },
  isStreamPiPOpen: () => Boolean(streamPiPWindow && !streamPiPWindow.isDestroyed() && streamPiPWindow.isVisible()),
  toggleStreamPiP: toggleStreamPiPWindow,
  updateStreamPiP: updateStreamPiPWindow,
  openModWindow: createModWindow,
  closeModWindow: closeModWindow,
  setModWindowPinned: setModWindowPinned,
  updateOverlayWindow: updateOverlayWindowSettings,
  updatePopupWindow: createOrUpdatePopupWindow,
  setPopupDragMode: setPopupDragMode,
  getDisplays: getAvailableDisplays,
  openExternalUrl: (url) => shell.openExternal(url),
  getCaptureSources: async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: 220, height: 124 },
        fetchWindowIcons: false
      });
      const list = sources
        .filter((s) => s && s.id && s.name && !/StreamPulse Studio/i.test(s.name))
        .map((s) => ({
          id: s.id,
          name: s.name,
          isDiscord: /discord/i.test(s.name),
          isScreen: s.id.startsWith('screen:'),
          thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : ''
        }));
      // Put Discord windows right at the top for 1-click Co-Host Split-Cam!
      list.sort((a, b) => (b.isDiscord ? 2 : b.isScreen ? 0 : 1) - (a.isDiscord ? 2 : a.isScreen ? 0 : 1));
      return list;
    } catch (err) {
      console.warn('[CaptureSources] Error:', err.message);
      return [];
    }
  },
  setSplitCamSource: (cfg = {}) => {
    splitCamSelection = {
      sourceId: String(cfg.sourceId || ''),
      includeAudio: cfg.includeAudio !== false
    };
    return splitCamSelection;
  },
  clearAppsSession: async () => {
    try {
      const appsSess = session.fromPartition('persist:streampulse_apps');
      if (appsSess) {
        await appsSess.clearStorageData({ storages: ['cookies', 'localstorage', 'sessionstorage', 'serviceworkers'] });
        await appsSess.clearCache();
      }
      return true;
    } catch (_) {
      return false;
    }
  },
  openAuthWindow: openAuthWindow,
  closeAuthWindow: closeAuthWindow,
  updateTray: updateTrayMenu,
  updateAutostart: updateAutostartSettings,
  updateHotkeys: registerGlobalHotkeys,
  appQuit: () => {
    isQuitting = true;
    app.quit();
  }
});

let aiShutdownPending = false;
let aiShutdownFinished = false;
app.on('before-quit', (event) => {
  isQuitting = true;
  if (hasAiVoiceWork() && !aiShutdownFinished) {
    event.preventDefault();
    if (!aiShutdownPending) {
      aiShutdownPending = true;
      shutdownAiVoices().catch(error => console.warn('[AI] Shutdown:', error.message)).finally(() => { aiShutdownFinished = true; app.quit(); });
    }
  }
  try {
    settingsManager.save();
  } catch (e) {}
});

app.on('will-quit', () => {
  try {
    settingsManager.save();
    globalShortcut.unregisterAll();
  } catch (e) {}
});

app.whenReady().then(async () => {
  // Grant microphone, camera & media permissions to defaultSession, twitch_user & dedicated Apps Hub partition (Ome.tv!)
  if (session) {
    const appsSession = session.fromPartition('persist:streampulse_apps');
    const sessions = [session.defaultSession, session.fromPartition('persist:twitch_user'), appsSession].filter(Boolean);
    sessions.forEach((sess) => {
      sess.setPermissionCheckHandler(() => true);
      sess.setPermissionRequestHandler((webContents, permission, callback) => {
        callback(true);
      });
      if (typeof sess.setDisplayMediaRequestHandler === 'function') {
        sess.setDisplayMediaRequestHandler(async (_request, callback) => {
          try {
            const sources = await desktopCapturer.getSources({ types: ['window', 'screen'] });
            let target = null;
            if (splitCamSelection.sourceId) {
              target = sources.find((s) => s.id === splitCamSelection.sourceId);
            }
            if (!target) {
              target = sources.find((s) => /discord/i.test(s.name || '')) || sources[0];
            }
            if (!target) return callback({});
            const grant = { video: target };
            if (splitCamSelection.includeAudio !== false) {
              grant.audio = 'loopback';
            }
            callback(grant);
          } catch (_) {
            callback({});
          }
        });
      }
    });
    if (appsSession) {
      // Allow standard web popups inside the Apps Hub session; Google Sign-In requires the user's real external browser (Chrome/Edge)
      app.on('web-contents-created', (_ev, contents) => {
        if (!contents || contents.session !== appsSession) return;
        contents.setWindowOpenHandler(({ url }) => {
          if (!url || !/^https?:\/\//i.test(url)) return { action: 'deny' };
          return {
            action: 'allow',
            overrideBrowserWindowOptions: {
              width: 520,
              height: 700,
              autoHideMenuBar: true,
              title: 'Anmeldung — StreamPulse Apps',
              webPreferences: {
                partition: 'persist:streampulse_apps',
                nodeIntegration: false,
                contextIsolation: true
              }
            }
          };
        });
      });
    }
  }

  try {
    activePort = await startServer(3333);
  } catch (err) {
    console.error('Server Start Error:', err);
  }

  const initialSettings = settingsManager.get();
  updateAutostartSettings(initialSettings);
  registerGlobalHotkeys(initialSettings);
  createTray();

  await createMainWindow();
  createOrUpdatePopupWindow(initialSettings);
  // Run Twitch cookie validation asynchronously after mainWindow renders (cuts cold-start boot by 1-3s!)
  checkTwitchSessionCookies().catch(() => {});

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  const currentSettings = settingsManager.get();
  if (!currentSettings.closeToTray && process.platform !== 'darwin') {
    app.quit();
  }
});
